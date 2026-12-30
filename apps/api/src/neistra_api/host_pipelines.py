"""Project-local pipeline drafts and portable templates. No dispatch or producer writes."""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, FiniteFloat, JsonValue
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .compute_profiles import LocalProfile, ProfileName
from .environment_policy import Digest, _parse, _Record
from .host_adapter import HostError, Payload
from .host_api import _active, _public, _tool
from .host_catalog import HostCatalog, HostCatalogCache
from .host_incorporation import supported_sdf_coordinates
from .host_reuse import ResultBinding, reusable
from .host_review import RoleBindings, _settings
from .host_runs import path_for, read, validate_compute
from .host_snapshots import EntryBinding
from .host_uploads import UploadBinding, resolve_upload
from .models import Project, StructureEntry
from .project_service import InvalidProjectOperationError, RevisionConflictError
from .settings import Settings
from .trajectory_files import _check_path, _lock, _write_json

Key = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}$")]
Revision = Annotated[int, Field(ge=0, le=2**53 - 1)]
_MAX_BYTES = 1024**2
_PRIVATE = re.compile(
    r"password|passwd|secret|credential|token|api[_-]?key|private[_-]?key|command|"
    r"executable|script|shell|(^|_)(cmd|argv|env|path|url|binary)($|_)",
    re.I,
)


class Link(_Record):
    stage: Key
    output: Key


class Node(_Record):
    id: Key
    tool_id: str = Field(
        min_length=3,
        max_length=512,
        pattern=r"^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$",
    )
    descriptor_fingerprint: Digest
    links: dict[Key, Link] = Field(max_length=64)
    auto_import: bool


class Stage(Node):
    # Carry unresolved template choices across draft saves. Removing a name
    # explicitly accepts omission. A direct binding or link also satisfies it.
    placeholders: list[Key] = Field(default_factory=list, max_length=64, exclude_if=lambda v: not v)
    setting_placeholders: list[Key] = Field(
        default_factory=list, max_length=256, exclude_if=lambda v: not v
    )
    compute_placeholder: bool = Field(default=False, exclude_if=lambda v: not v)
    settings: dict[Key, JsonValue] = Field(max_length=256)
    inputs: RoleBindings = Field(max_length=64)
    compute: LocalProfile | None


class Graph(_Record):
    compute_placeholder: bool = Field(default=False, exclude_if=lambda v: not v)
    name: ProfileName
    stages: list[Stage] = Field(min_length=1, max_length=32)
    compute: LocalProfile | None


class State(_Record):
    revision: Revision
    expected_revision: Revision
    graph: Graph | None


class Recovery(_Record):
    fingerprint: Digest | None = None


class _Journal(_Record):
    schema_version: int = Field(ge=1, le=1)
    project_id: str
    state: State


class PortableStage(Node):
    placeholders: list[Key] = Field(max_length=64)
    setting_placeholders: list[Key] = Field(max_length=256)
    compute_placeholder: bool
    settings: dict[Key, bool | int | FiniteFloat] = Field(max_length=256)


class Template(_Record):
    schema_version: int = Field(ge=1, le=1)
    name: ProfileName
    compute_placeholder: bool
    stages: list[PortableStage] = Field(min_length=1, max_length=32)


def _portable(stage: Stage) -> PortableStage:
    values = {k: v for k, v in stage.settings.items() if isinstance(v, (int, float))}
    return PortableStage.model_validate(
        {
            **stage.model_dump(include=set(Node.model_fields)),
            "placeholders": list(stage.inputs),
            "settings": values,
            "setting_placeholders": sorted(stage.settings.keys() - values.keys()),
            "compute_placeholder": stage.compute is not None,
        }
    )


def _range(value: Payload) -> tuple[int, int]:
    lo, hi = value["minimum"], value["maximum"]
    if hi is None:
        hi = 2**53
    if type(lo) is not int or type(hi) is not int or not 0 <= lo <= hi or hi < 1:
        raise HostError("invalid_port_cardinality")
    return lo, hi


def _file_binding(spec: Payload) -> bool:
    return spec["binding"] in ("file", "files") or (
        spec["binding"] == "selector"
        and spec.get("scalar_file") is True
        and _range(spec["items"])[1] == 1
    )


def _edge(output: Payload, target: Payload) -> None:
    source, dest = output["semantics"], target["semantics"]
    a, b = _range(source["records_per_item"])
    x, y = _range(dest["records_per_item"])
    if (
        not isinstance(output["kind"], str)
        or not output["kind"].strip()
        or not isinstance(source["role"], str)
        or not source["role"].strip()
        or output["kind"] != target["kind"]
        or output["kind"] == "directory"
        or output["required"] is not True
        or source["reusable"] is not True
        or source["representation"] not in ("table", "structure", "pose", "trajectory", "artifact")
        or source["format"] not in dest["formats"]
        or not _file_binding(dest)
        or (source["format"] == "sdf" and not supported_sdf_coordinates(source))
        or dest["constraints"]
        or _range(source["items"]) != (1, 1)
        or not x <= a <= b <= y
    ):
        raise HostError("incompatible_pipeline_link")


def _safe_setting(value: JsonValue, depth: int = 0) -> None:
    if depth > 12:
        raise HostError("setting_too_deep")
    if isinstance(value, dict):
        for key, child in value.items():
            if _PRIVATE.search(key):
                raise HostError("unmanaged_setting")
            _safe_setting(child, depth + 1)
    elif isinstance(value, list):
        for child in value:
            _safe_setting(child, depth + 1)
    elif isinstance(value, str) and re.search(r"[\x00-\x1f`;$|<>]", value):
        raise HostError("unmanaged_setting")


def _validate_stage(
    stage: Stage | PortableStage,
    tool: Payload,
    prior: dict[str, dict[str, Payload]],
    complete: bool,
) -> None:
    if tool["operation"] != "batch" or tool["blockers"]["setup"] or tool["blockers"]["execution"]:
        raise HostError("unsupported_pipeline_tool")
    if stage.auto_import:
        outputs = [p["semantics"] for p in tool["outputs"] if p["semantics"]]
        if any(spec.get("coordinate_frame") == "regenerated" for spec in outputs):
            raise HostError("regenerated_coordinates_require_review")
        if not any(
            spec.get("purpose") == "primary"
            and spec.get("format") == "sdf"
            and spec.get("representation") == "structure"
            and supported_sdf_coordinates(spec)
            for spec in outputs
        ):
            raise HostError("no_primary_structure_output")
    missing = set(stage.setting_placeholders)
    if len(missing) != len(stage.setting_placeholders) or (
        isinstance(stage, PortableStage) and missing & stage.settings.keys()
    ):
        raise HostError("duplicate_setting")
    fields = stage.settings.keys() | missing
    if fields - tool["schema"]["properties"].keys() or any(_PRIVATE.search(k) for k in fields):
        raise HostError("unmanaged_setting")
    if (
        complete
        and isinstance(stage, Stage)
        and (
            missing - stage.settings.keys()
            or set(stage.placeholders) - stage.inputs.keys() - stage.links.keys()
            or (stage.compute_placeholder and stage.compute is None)
        )
    ):
        raise HostError("unresolved_template_choices")
    for key, value in stage.settings.items():
        schema = tool["schema"]["properties"][key]
        kind = schema.get("type")
        if (
            (kind == "boolean" and type(value) is not bool)
            or (kind == "integer" and type(value) is not int)
            or (kind == "number" and type(value) not in (int, float))
            or (kind == "string" and not isinstance(value, str))
            or (kind == "object" and not isinstance(value, dict))
            or (kind == "array" and not isinstance(value, list))
            or ("enum" in schema and value not in schema["enum"])
        ):
            raise HostError("invalid_pipeline_setting")
        if type(value) in (int, float) and (
            value < schema.get("minimum", value)
            or value > schema.get("maximum", value)
            or value <= schema.get("exclusiveMinimum", float("-inf"))
            or value >= schema.get("exclusiveMaximum", float("inf"))
        ):
            raise HostError("invalid_pipeline_setting")
        _safe_setting(value)
        _settings(value)
    if complete and set(tool["schema"]["required"]) - tool["defaults"].keys() - fields:
        raise HostError("missing_setting")
    inputs = stage.inputs if isinstance(stage, Stage) else dict.fromkeys(stage.placeholders)
    ports = {p["name"]: p for p in tool["inputs"]}
    if (
        len(ports) != len(tool["inputs"])
        or (inputs.keys() | stage.links.keys() | set(stage.placeholders)) - ports.keys()
    ):
        raise HostError("unknown_input")
    if inputs.keys() & stage.links.keys() or len(set(stage.placeholders)) != len(
        stage.placeholders
    ):
        raise HostError("duplicate_input")
    groups: dict[str, tuple[str, int]] = {}
    for name, port in ports.items():
        spec = port["semantics"]
        linked = stage.links.get(name)
        present = linked is not None or name in inputs
        group = spec["alternative_group"]
        if group:
            rule, count = groups.get(group, (spec["group_rule"], 0))
            if rule != spec["group_rule"] or rule not in ("at_most_one", "exactly_one"):
                raise HostError("invalid_input_choice")
            groups[group] = (rule, count + int(present))
        if not present:
            if complete and port["required"] and not group:
                raise HostError("missing_input")
            continue
        if (
            not isinstance(spec["role"], str)
            or not spec["role"].strip()
            or type(spec["ordered"]) is not bool
            or (not _file_binding(spec) and spec["binding"] not in ("value", "values"))
            or spec["paired_group"]
            or (spec["constraints"] and not _file_binding(spec))
            or spec["preparation"] not in ("optional", "forbidden")
            or not isinstance(spec["formats"], list)
            or not spec["formats"]
            or not all(isinstance(f, str) and f.strip() for f in spec["formats"])
        ):
            raise HostError("unsupported_binding")
        lo, hi = _range(spec["items"])
        if spec["binding"] in ("file", "value") and hi != 1:
            raise HostError("invalid_port_cardinality")
        _range(spec["records_per_item"])
        if linked:
            if linked.stage not in prior or linked.output not in prior[linked.stage]:
                raise HostError("unknown_or_forward_dependency")
            _edge(prior[linked.stage][linked.output], port)
            if not lo <= 1 <= hi:
                raise HostError("incompatible_pipeline_link")
        elif isinstance(stage, Stage):
            items = stage.inputs[name]
            if not items or not lo <= len(items) <= min(hi, 256):
                raise HostError("invalid_input_count")
            a, b = _range(spec["records_per_item"])
            for item in items:
                if isinstance(item, str) != (spec["binding"] in ("value", "values")):
                    raise HostError("incompatible_binding")
                if isinstance(item, (str, EntryBinding)) and not a <= 1 <= b:
                    raise HostError("incompatible_binding")
                if isinstance(item, str):
                    _public(item)
                    if not item.strip():
                        raise HostError("empty_value")
                if isinstance(item, EntryBinding) and "sdf" not in spec["formats"]:
                    raise HostError("incompatible_structure")
                if isinstance(item, ResultBinding) and item.format not in spec["formats"]:
                    raise HostError("incompatible_result")
    for rule, count in groups.values():
        if count > 1 or (complete and rule == "exactly_one" and count != 1):
            raise HostError("invalid_input_choice")


def _validate(graph: Graph | Template, catalog: HostCatalog, *, complete: bool) -> None:
    if (
        complete
        and isinstance(graph, Graph)
        and graph.compute_placeholder
        and graph.compute is None
    ):
        raise HostError("unresolved_template_choices")
    prior: dict[str, dict[str, Payload]] = {}
    for stage in graph.stages:
        if stage.id in prior:
            raise HostError("duplicate_stage")
        raw = catalog.resolve(stage.tool_id, catalog.digest, stage.descriptor_fingerprint)
        tool = _tool(raw)
        _validate_stage(stage, tool, prior, complete)
        outputs = {p["name"]: p for p in tool["outputs"]}
        if len(outputs) != len(tool["outputs"]):
            raise HostError("ambiguous_output")
        prior[stage.id] = outputs


def _bindings(settings: Settings, session: Session, project: str, graph: Graph) -> None:
    validate_compute(settings, graph.compute)
    seen: set[EntryBinding | UploadBinding | ResultBinding] = set()
    for stage in graph.stages:
        if stage.compute is not None:
            validate_compute(settings, stage.compute)
        for items in stage.inputs.values():
            for item in items:
                if isinstance(item, str) or item in seen:
                    continue
                seen.add(item)
                if len(seen) > 256:
                    raise HostError("too_many_pipeline_artifacts")
                if isinstance(item, EntryBinding):
                    entry = session.get(StructureEntry, item.entry_id)
                    if (
                        not entry
                        or entry.project_id != project
                        or entry.current_artifact_id != item.artifact_id
                        or entry.trajectory
                        or entry.conformer_count != 1
                        or any(w["code"] == "missing_coordinates" for w in entry.warnings)
                    ):
                        raise HostError("stale_pipeline_entry")
                elif isinstance(item, UploadBinding):
                    resolve_upload(settings, project, item)
                else:
                    if reusable(read(path_for(settings, project, item.run_id)), item.index) != item:
                        raise HostError("stale_result")


def _path(settings: Settings, project: str) -> Path:
    root = settings.data_dir / "host-pipelines"
    if root.resolve() != root:
        raise HostError("invalid_pipeline_storage")
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = _check_path(root)
    if os.name == "posix" and (info.st_uid != os.geteuid() or info.st_mode & 0o077):
        raise HostError("private_pipeline_storage_required")
    return root / (hashlib.sha256(project.encode()).hexdigest() + ".json")


def _load(path: Path, project: str, revision: int) -> State:
    try:
        info = _check_path(path)
    except FileNotFoundError:
        return State(revision=0, expected_revision=revision, graph=None)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > _MAX_BYTES:
        raise HostError("invalid_pipeline_journal")
    journal = _parse(_Journal, path.read_bytes())
    if journal.project_id != project:
        raise HostError("pipeline_project_mismatch")
    return journal.state


def _save(session: Session, path: Path, project: str, body: State) -> State:
    lock = path.with_suffix(".lock")
    if lock.is_symlink() or lock.is_junction():
        raise HostError("invalid_pipeline_lock")
    with lock.open("a+b") as lease:
        lease.seek(0)
        _lock(lease)
        if _load(path, project, body.expected_revision).revision != body.revision:
            raise HostError("pipeline_changed")
        # Serialize the short publication step with project edits without a history write.
        try:
            matched = session.scalar(
                update(Project)
                .where(Project.id == project, Project.revision == body.expected_revision)
                .values(revision=body.expected_revision)
                .returning(Project.id)
            )
            if not matched:
                raise HostError("project_changed")
            state = State(
                revision=body.revision + 1,
                expected_revision=body.expected_revision,
                graph=body.graph,
            )
            record = _Journal(schema_version=1, project_id=project, state=state)
            _write_json(path, record.model_dump(mode="json"))
            if os.name == "posix":
                fd = os.open(path.parent, os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
            return state
        finally:
            session.rollback()


def _revision(session: Session, project: str) -> int:
    revision = session.scalar(select(Project.revision).where(Project.id == project))
    if revision is None:
        raise HTTPException(404, "Project not found.")
    return revision


def _bounded(body: State | Template) -> None:
    if len(json.dumps(body.model_dump(), allow_nan=False)) > _MAX_BYTES - 1024:
        raise HostError("pipeline_too_large")


@contextmanager
def _errors() -> Iterator[None]:
    try:
        yield
        return
    except HostError as exc:
        code = exc.code
    except (
        LookupError,
        RevisionConflictError,
        ValueError,
        TypeError,
        AttributeError,
        RecursionError,
        InvalidProjectOperationError,
    ):
        code = "invalid_pipeline_or_descriptor"
    except OSError:
        code = "pipeline_storage_unavailable"
    raise HTTPException(
        409, detail={"code": code, "message": code.replace("_", " ").capitalize() + "."}
    )


def pipeline_router(settings: Settings, session_dependency: Callable[..., object]) -> APIRouter:
    router = APIRouter(prefix="/api/v1/projects/{project_id}/host/pipeline")
    cache = HostCatalogCache()

    def check(graph: Graph | Template, *, complete: bool) -> None:
        env = _active(settings)
        _validate(graph, cache.discover(env), complete=complete)
        if _active(settings) != env:
            raise HostError("environment_changed")

    def verify(session: Session, project: str, body: State, *, complete: bool) -> Path:
        if _revision(session, project) != body.expected_revision:
            raise HostError("project_changed")
        path = _path(settings, project)
        if _load(path, project, body.expected_revision).revision != body.revision:
            raise HostError("pipeline_changed")
        if body.graph:
            check(body.graph, complete=complete)
            _bindings(settings, session, project, body.graph)
        return path

    @router.get("")
    def load(project_id: str, session: Session = Depends(session_dependency)) -> State:
        with _errors():
            revision = _revision(session, project_id)
            return _load(_path(settings, project_id), project_id, revision)

    @router.put("")
    def save(project_id: str, body: State, session: Session = Depends(session_dependency)) -> State:
        with _errors():
            _bounded(body)
            path = verify(session, project_id, body, complete=False)
            return _save(session, path, project_id, body)

    @router.post("/review")
    def review(
        project_id: str, body: State, session: Session = Depends(session_dependency)
    ) -> Payload:
        from .host_pipeline_execution import review_graph

        with _errors():
            _bounded(body)
            path = verify(session, project_id, body, complete=True)
            if not body.graph or _load(path, project_id, body.expected_revision) != body:
                raise HostError("save_pipeline_before_review")
            return review_graph(settings, session, project_id, body.expected_revision, body.graph)

    @router.post("/{key}/recovery")
    def recover(
        project_id: str, key: str, body: Recovery, session: Session = Depends(session_dependency)
    ) -> Payload:
        from .host_pipeline_execution import recovery

        with _errors():
            _revision(session, project_id)
            return recovery(
                settings, session, path_for(settings, project_id, key), body.fingerprint
            )

    @router.post("/export")
    def export(
        project_id: str, body: State, session: Session = Depends(session_dependency)
    ) -> Template:
        with _errors():
            _bounded(body)
            verify(session, project_id, body, complete=True)
            if not body.graph:
                raise HostError("empty_pipeline")
            return Template(
                schema_version=1,
                name=body.graph.name,
                compute_placeholder=body.graph.compute is not None,
                stages=[_portable(s) for s in body.graph.stages],
            )

    @router.post("/import")
    def restore(
        project_id: str, body: Template, session: Session = Depends(session_dependency)
    ) -> Graph:
        with _errors():
            _revision(session, project_id)
            _bounded(body)
            check(body, complete=True)
            stages = [
                Stage.model_validate(
                    {
                        **s.model_dump(),
                        "inputs": {},
                        "compute": None,
                    }
                )
                for s in body.stages
            ]
            return Graph(
                name=body.name,
                stages=stages,
                compute=None,
                compute_placeholder=body.compute_placeholder,
            )

    return router
