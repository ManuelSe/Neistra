"""Bind one immutable graph to a Host parent and retain each completed stage once."""

from __future__ import annotations

import re
from dataclasses import asdict, replace
from pathlib import Path
from uuid import uuid4

from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy.orm import Session

from .environment_api import managed
from .host_adapter import HostError, HostSession, Payload
from .host_api import _active
from .host_artifacts import HostAsset, TransferError, adopt_host_asset
from .host_catalog import _catalog, _fingerprint
from .host_pipelines import Graph
from .host_review import DraftRequest, _capture, _token, _verify
from .host_runs import Run, _require_capacity, locked, path_for, save, validate_compute
from .host_settings import producer_review
from .host_snapshots import _check_revision
from .settings import Settings


def _check(host: HostSession) -> None:
    if not {
        "pipeline.v1",
        "monitor.v1",
        "lookup",
        "pipeline.capabilities",
        "pipeline.results",
        "pipeline.plan_resume",
        "pipeline.resume",
    }.issubset(host.capabilities):
        raise HostError("pipeline_execution_unavailable")
    caps = host.request("pipeline.capabilities", {})
    if caps.get("version") != 1 or "file" not in caps.get("bindings", []):
        raise HostError("pipeline_file_bindings_unavailable")


def review_graph(
    settings: Settings, session: Session, project: str, revision: int, graph: Graph
) -> Payload:
    env = _active(settings)
    target = replace(env, threads=graph.compute.cpus) if graph.compute else env
    stages = []
    expected = {}
    sources = []
    warnings = []
    inputs: Payload = {}
    bindings: Payload = {}
    ports = []
    outputs = []
    with HostSession(target, timeout=60) as host:
        _check(host)
        catalog = _catalog(host)
        for stage in graph.stages:
            if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]{0,63}", stage.id):
                raise HostError("unsupported_stage_id")
            if stage.compute is not None and stage.compute != graph.compute:
                raise HostError("use_pipeline_compute_for_all_stages")
            if stage.auto_import:
                raise HostError("turn_off_stage_auto_import")
            tool = catalog.resolve(stage.tool_id, catalog.digest, stage.descriptor_fingerprint)
            declared = {p["name"]: p["semantics"] for p in tool["inputs"]}
            if any(s["binding"] != "file" for s in declared.values()):
                raise HostError("pipeline_requires_single_file_ports")
            draft = DraftRequest(
                expected_revision=revision,
                tool_id=stage.tool_id,
                catalog_digest=catalog.digest,
                descriptor_fingerprint=stage.descriptor_fingerprint,
                inputs=stage.inputs,
                settings=stage.settings,
            )
            request, assets, origin, notices = _capture(
                session, settings, project, host, tool, draft, declared
            )
            warnings.extend(notices)
            names = []
            for port in tool["outputs"]:
                name = port["name"]
                if (
                    port["kind"] == "directory"
                    or port.get("path_collection_column")
                    or not port["required"]
                ):
                    continue
                if not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", name):
                    raise HostError("unsupported_output_name")
                names.append(name)
                key = f"{stage.id}.{name}"
                # A parent cannot attest cross-stage record correspondence. Keep
                # the original typed descriptor inside the frozen stage only.
                outputs.append({"name": key, "result_path_key": key, "semantics": None})
            if not names or len(outputs) > 4096:
                raise HostError("pipeline_requires_declared_file_outputs")
            links = {k: f"{v.stage}.{v.output}" for k, v in stage.links.items()}
            stages.append({**request, "id": stage.id, "links": links, "outputs": names})
            expected[stage.id] = (tool, assets, origin)
        wire = {"version": 1, "compute": "local", "stages": stages}
        result = host.request("review", {"graph": wire})
        snapshot = result["snapshot"]
        token = _token(result["review"])
        if (
            _fingerprint(snapshot) != result["fingerprint"]
            or snapshot["graph"] != wire
            or snapshot["compute"] != "local"
            or snapshot["stages"].keys() != expected.keys()
        ):
            raise HostError("invalid_graph_review")
        effective = {}
        summaries = {}
        for item, original in zip(stages, graph.stages, strict=True):
            sid = item["id"]
            tool, assets, origin = expected[sid]
            evidence = snapshot["stages"][sid]
            for name in item["links"]:
                if evidence["inputs"].get(name) != [{"pending": True}]:
                    raise HostError("invalid_deferred_input")
                assets[name] = [{"pending": True}]
            _verify(
                {"review": token, "snapshot": evidence, "fingerprint": _fingerprint(evidence)},
                tool,
                origin,
                assets,
            )
            effective[sid] = evidence["settings"]
            summary, notes = producer_review(evidence)
            if summary:
                summaries[sid] = summary
            warnings.extend({**note, "stage": sid} for note in notes)
            for source in origin:
                name = source["input"]
                key = f"{sid}.{name}"
                sources.append({**source, "input": key})
                inputs[key] = evidence["inputs"][name]
                bindings[key] = original.model_dump()["inputs"][name]
                ports.append({"name": key, "semantics": {"role": source["role"]}})
    _check_revision(session, project, revision)
    if _active(settings) != env:
        raise HostError("environment_changed")
    # Keep the producer snapshot verbatim. The additional names scope port identities
    # for ordinary result readers, archive export and retention.
    view = {
        "pipeline": snapshot,
        "descriptor": {"id": "pipeline/run", "inputs": ports, "outputs": outputs},
        "inputs": inputs,
        "settings": effective,
    }
    run = Run(
        project_id=project,
        environment=env.digest,
        review=token,
        snapshot=view,
        fingerprint=_fingerprint(view),
        sources=sources,
        warnings=warnings,
        draft={
            "tool_id": "pipeline/run",
            "expected_revision": revision,
            "inputs": bindings,
            "settings": {},
            "compute": graph.compute.model_dump() if graph.compute else None,
            "graph": graph.model_dump(),
        },
    )
    save(path_for(settings, project, run.id), run)
    return dict(
        id=run.id,
        fingerprint=run.confirmation,
        effective=effective,
        warnings=warnings,
        producer_review=summaries,
    )


def retain(
    host: HostSession, run: Run, store: LocalArtifactStore, limit: int, report: Payload
) -> None:
    """Keep stable download indices even when independent branches finish out of order."""
    stages = run.snapshot["pipeline"]["graph"]["stages"]
    report["rows"] = list(run.rows)
    try:
        page = host.request("pipeline.results", {"job": run.job, "offset": 0, "limit": len(stages)})
        if (
            page["job"] != run.job
            or page["total"] != len(stages)
            or len(page["rows"]) != len(stages)
        ):
            raise HostError("invalid_pipeline_results")
        previous = {row["name"]: row for row in run.rows}
        limit -= sum(row["record"]["size"] for row in run.rows)
        observed = []
        children = {c["job"]: c for c in report["monitor"]["children"]}
        seen = set()
        for stage, row in zip(stages, page["rows"], strict=True):
            sid = stage["id"]
            phase = row["phase"]
            if (
                row["stage"] != sid
                or row["links"] != stage["links"]
                or phase
                not in (
                    "pending",
                    "preparing",
                    "prepared",
                    "retrying",
                    "submitting",
                    "submitted",
                    "completed",
                    "failed",
                    "cancelled",
                )
            ):
                raise HostError("invalid_stage_result")
            job = row.get("job")
            if job is not None and (not isinstance(job, str) or not 0 < len(job) <= 512):
                raise HostError("invalid_stage_result")
            alias = _fingerprint(job)[:16] if job else None
            child = children.get(alias)
            if phase == "completed" and (
                not child or child["status"] != "COMPLETED" or child["pipeline_stage"] != sid
            ):
                raise HostError("unconfirmed_stage_owner")
            expected = stage["outputs"] if phase == "completed" else []
            if set(row["outputs"]) != set(expected):
                raise HostError("invalid_stage_outputs")
            observed.append(dict(stage=sid, phase=phase, child=alias))
            for name in expected:
                asset = HostAsset.model_validate(row["outputs"][name])
                key = f"{sid}.{name}"
                seen.add(key)
                if key in previous:
                    old = previous[key]
                    if (
                        old["record"]["sha256"] != asset.sha256
                        or old["record"]["size"] != asset.size
                        or old["suffix"] != asset.suffix
                        or old["child"] != alias
                    ):
                        raise HostError("changed_stage_output")
                    continue
                record = adopt_host_asset(store, host, asset, remaining_bytes=limit)
                limit -= record.size
                report["rows"].append(
                    dict(
                        kind="artifact",
                        name=key,
                        available=True,
                        record=asdict(record),
                        suffix=asset.suffix,
                        stage=sid,
                        child=alias,
                    )
                )
        if previous.keys() - seen or (
            report["status"] == "COMPLETED" and any(s["phase"] != "completed" for s in observed)
        ):
            raise HostError("incomplete_pipeline_results")
        run.stages = observed
    except (HostError, TransferError, KeyError, ValueError, TypeError, AttributeError) as exc:
        report["complete"] = False
        report["error"] = (
            exc.code if isinstance(exc, (HostError, TransferError)) else "invalid_stage_result"
        )


def recovery(settings: Settings, session: Session, path: Path, confirmation: str | None) -> Payload:
    """Recheck the plan before reserving another attempt of the same parent."""
    from sqlalchemy import update

    from .models import Project

    with locked(path) as run:
        if not run.can_review_recovery:
            raise HostError("recovery_unavailable")
        profile = run.compute
        validate_compute(settings, profile)
        env = _active(settings)
        if env.digest != run.environment:
            raise HostError("restore_pipeline_environment")
        with HostSession(env, timeout=60) as host:
            _check(host)
            state = host.request("status", {"job": run.job})
            if (
                state.get("job") != run.job
                or state.get("status") != run.status
                or state.get("uncertain") is not False
            ):
                raise HostError("refresh_pipeline_status")
            plan = host.request("pipeline.plan_resume", {"job": run.job})
        if (
            plan["job"] != run.job
            or not re.fullmatch("[a-f0-9]{64}", plan["fingerprint"])
            or type(plan["eligible"]) is not bool
            or type(plan["blocked"]) is not int
            or not isinstance(plan["tasks"], list)
            or len(plan["tasks"]) > 512
        ):
            raise HostError("invalid_recovery_plan")
        tasks = []
        for task in plan["tasks"]:
            if not re.fullmatch(r"[A-Za-z0-9 _-]{1,96}", task["action"]):
                raise HostError("invalid_recovery_plan")
            tasks.append({"job": _fingerprint(task["job"])[:16], "action": task["action"]})
        if confirmation is None:
            return dict(
                eligible=plan["eligible"],
                blocked=plan["blocked"],
                fingerprint=plan["fingerprint"],
                tasks=tasks,
            )
        if not plan["eligible"] or plan["blocked"] or plan["fingerprint"] != confirmation:
            raise HostError("stale_recovery_plan")
        try:
            if not session.scalar(
                update(Project)
                .where(Project.id == run.project_id)
                .values(revision=Project.revision)
                .returning(Project.id)
            ):
                raise HostError("unknown_project")
            _require_capacity(settings, path)
            path.with_suffix(".pending").touch(mode=0o600)
            managed(settings).pin(run.id, run.environment)
            run.resume = {
                "job": run.job,
                "key": uuid4().hex,
                "fingerprint": confirmation,
                "previous": run.status,
                "attempt": state.get("attempt"),
                "sent": False,
            }
            run.status = "RESUMING"
            run.error = None
            run.cancel = False
            run.complete = False
            run.log_offsets = []
            save(path, run)
            return run.summary()
        finally:
            session.rollback()


def resume_attempt(settings: Settings, path: Path, run: Run, host: HostSession) -> None:
    """Retry only the reviewed operation. Observe the parent before replaying a lost reply."""
    intent = run.resume
    if not intent or not run.job or run.job != intent.get("job"):
        raise HostError("invalid_resume_intent")
    if intent["sent"]:
        state = host.request("status", {"job": run.job})
        if state.get("job") != run.job:
            raise HostError("invalid_job_status")
        if (state.get("attempt") and state["attempt"] != intent["attempt"]) or state.get(
            "status"
        ) in ("PENDING", "RUNNING"):
            run.resume = None
            run.status = "PENDING"
            save(path, run)
            return
        if (
            intent.get("rejected")
            and state.get("uncertain") is False
            and state.get("status") == intent["previous"]
        ):
            # A stale reviewed plan is never a new authorization to launch work.
            plan = host.request("pipeline.plan_resume", {"job": run.job})
            if plan.get("job") == run.job and plan.get("fingerprint") != intent["fingerprint"]:
                run.resume = None
                run.status = intent["previous"]
                run.complete = True
                raise HostError("review_recovery_again")
        if run.cancel:
            host.request("cancel", {"job": run.job})
            raise HostError("recovery_unconfirmed")
    validate_compute(settings, run.compute)
    if not intent["sent"]:
        intent["sent"] = True
        save(path, run)
    request = {k: intent[k] for k in ("job", "key", "fingerprint")}
    try:
        resumed = host.request("pipeline.resume", request)
    except HostError as exc:
        if exc.code == "operation_failed":
            intent["rejected"] = True
        raise
    if resumed.get("job") != run.job:
        raise HostError("unconfirmed_pipeline_resume")
    run.resume = None
    run.status = "PENDING"
    save(path, run)
