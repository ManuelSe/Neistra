"""Public installed tool metadata and target-local readiness for workspace clients."""

from __future__ import annotations

import re
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from .environment_api import managed
from .environment_policy import Digest
from .host_adapter import HostEnvironment, HostError, HostSession, Payload
from .host_catalog import HostCatalogCache
from .host_runtime import runtime_environment
from .settings import Settings

Target = Literal["planning", "local", "allocated"]


ProviderLabel = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.+!-]{0,199}$")]


class WorkbenchProvider(BaseModel):
    """Only expose the resolution and release identity supplied by the host."""

    model_config = ConfigDict(strict=True)
    status: Literal[
        "ready",
        "workspace_required",
        "absent",
        "ambiguous",
        "invalid_metadata",
        "discovery_failed",
        "load_failed",
        "invalid_provider",
        "description_failed",
    ]
    distribution: ProviderLabel | None
    version: ProviderLabel | None


class ReadinessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    tool_id: str = Field(min_length=3, max_length=512)
    catalog_digest: Digest
    descriptor_fingerprint: Digest
    target: Target


class Requirement(BaseModel):
    model_config = ConfigDict(strict=True)
    name: str
    kind: str
    versions: str
    required: bool
    required_without_input: str | None = Field(default=None, min_length=1, max_length=256)
    administrator: bool
    remedy: str


class Observation(BaseModel):
    model_config = ConfigDict(strict=True)
    requirement: Requirement
    observed: str | None
    status: Literal["ready", "missing", "incompatible", "failed", "timeout", "unknown"]


class Report(BaseModel):
    model_config = ConfigDict(strict=True)
    target: Target
    status: Literal["ready", "blocked", "unknown"]
    checks: list[Observation]
    reason: str | None = None


def _active(settings: Settings) -> HostEnvironment:
    try:
        store = managed(settings)
    except HTTPException:
        raise HostError("not_configured") from None
    active = store.active()
    if not active:
        raise HostError("no_active_environment")
    return runtime_environment(
        settings.data_dir, store.prefix(active.digest), active.digest, create=True
    )


def _public(value: object) -> None:
    """Reject path-bearing declaration data, including nested defaults and keys."""
    if isinstance(value, str):
        if value.startswith("#/$defs/") and re.fullmatch(r"#/\$defs/[\w.-]+", value):
            return
        if re.search(
            r"(?:^|[\s(\[=:'\"])(?:/|\.{1,2}/|~/|[a-zA-Z]:[\\/])|\\\\|[\x00-\x08]",
            value,
        ):
            raise ValueError("Nonportable metadata")
    elif isinstance(value, list):
        for item in value:
            _public(item)
    elif isinstance(value, dict):
        for key, item in value.items():
            _public(key)
            _public(item)


def _schema(schema: Payload, editable: set[str]) -> Payload:
    properties = {k: v for k, v in schema.get("properties", {}).items() if k in editable}
    definitions: Payload = {}

    def visit(value: object) -> None:
        if isinstance(value, dict):
            if "$ref" in value:
                ref = value["$ref"]
                if not isinstance(ref, str) or not ref.startswith("#/$defs/"):
                    raise ValueError("Unsupported schema reference")
                key = ref.removeprefix("#/$defs/")
                if key not in definitions:
                    definitions[key] = schema["$defs"][key]
                    visit(definitions[key])
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for item in value:
                visit(item)

    visit(properties)
    return {
        "type": "object",
        "properties": properties,
        "$defs": definitions,
        "required": [name for name in schema.get("required", []) if name in editable],
    }


def _groups(groups: list[Payload], names: dict[str, str]) -> list[Payload]:
    result = []
    for group in groups:
        fields = [names[k] for k in group["fields"] if k in names]
        if not fields:
            continue
        result.append(
            {
                "title": group["title"],
                "description": group.get("description", ""),
                "advanced": group.get("advanced", False),
                "step": group.get("step", "method"),
                "fields": fields,
                "show_when": {names[k]: v for k, v in group.get("show_when", {}).items()},
            }
        )
    return result


def _port(port: Payload) -> Payload:
    declaration = {key: port[key] for key in ("name", "kind", "required")}
    declaration["description"] = port.get("description")
    semantics = port.get("semantics")
    if semantics is not None:
        keys = (
            "role",
            "formats",
            "binding",
            "items",
            "records_per_item",
            "ordered",
            "alternative_group",
            "group_rule",
            "paired_group",
            "preparation",
            "constraints",
            "format",
            "representation",
            "purpose",
            "ordering",
            "columns",
            "unit",
            "coordinate_frame",
            "topology_port",
            "receptor",
            "reusable",
        )
        semantics = {k: semantics[k] for k in keys if k in semantics}
    declaration["semantics"] = semantics
    return declaration


class EditorDescriptor(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=256)
    version: int = Field(ge=1, le=1)
    sha256: Digest
    sandbox: Literal["allow-scripts"]
    fields: list[str] = Field(min_length=1, max_length=256)


def private_editor_settings(tool: Payload) -> bool:
    """An editor may coexist with standalone settings only outside client control."""
    workbench = tool.get("workbench", {})
    required = (tool["spec"].get("setup") or {}).get("required", [])
    names = [s["config_field"] for s in workbench.get("settings", [])]
    return bool(
        workbench.get("editor")
        and "editor.v1" in required
        and names
        and all(isinstance(name, str) and name.strip() for name in names)
        and len(set(names)) == len(names)
        and all(
            tool["ownership"].get(name) == "producer" and name not in tool["spec"]["editable"]
            for name in names
        )
    )


def _editor_providers(tool: Payload, editable: set[str], editor: EditorDescriptor) -> bool:
    """Permit independent override maps frozen before the editor session starts."""
    providers = tool["workbench"]["settings"]
    fields = [s["config_field"] for s in providers]
    if len(set(fields)) != len(fields):
        return False
    for provider in providers:
        name = provider["config_field"]
        managed = provider.get("managed_fields", [])
        if (
            name not in editable
            or tool["schema"]["properties"].get(name, {}).get("type") != "object"
            or not isinstance(managed, list)
            or not all(isinstance(k, str) and k for k in managed)
            or set(managed).intersection(editor.fields)
        ):
            return False
    return True


def _tool(tool: Payload) -> Payload:
    workbench = tool.get("workbench", {})
    # Earlier hosts did not report provider resolution, even for rich tools.
    evidence = None
    if "workbench_provider" in tool:
        provider = WorkbenchProvider.model_validate(tool["workbench_provider"])
        identified = provider.status in {
            "ready",
            "load_failed",
            "invalid_provider",
            "description_failed",
        }
        if (
            ("workbench" in tool) != (provider.status == "ready")
            or (provider.distribution is not None) != identified
            or (provider.version is not None) != identified
        ):
            raise ValueError("Inconsistent workbench provider evidence")
        evidence = provider.model_dump()
    editable = {k for k in tool["spec"]["editable"] if tool["ownership"].get(k) == "client"}
    required = (tool["spec"].get("setup") or {}).get("required", [])
    editor = None
    blockers = {k: list(tool["blockers"][k]) for k in ("setup", "execution", "results")}
    if not isinstance(required, list) or not all(isinstance(k, str) for k in required):
        raise ValueError("Invalid setup requirements")
    if any(k.startswith("editor.") and k != "editor.v1" for k in required):
        blockers["setup"].append("unsupported:editor_version")
        editable.clear()
    if "editor.v1" in required:
        try:
            editor = EditorDescriptor.model_validate(workbench.get("editor"))
            if len(set(editor.fields)) != len(editor.fields) or not editable.issuperset(
                editor.fields
            ):
                raise ValueError
            _public(editor.model_dump())
            editable.difference_update(editor.fields)
            if (
                workbench.get("settings")
                and not private_editor_settings(tool)
                and not _editor_providers(tool, editable, editor)
            ):
                blockers["setup"].append("unsupported:editor_with_settings_provider")
        except ValueError:
            editor = None
            editable.clear()
            if "missing:editor.v1" not in blockers["setup"]:
                blockers["setup"].append("missing:editor.v1")
    names = {k: k for k in editable}
    inputs = {p["config_field"]: p["name"] for p in tool["inputs"]}
    public: Payload = {
        "id": tool["id"],
        "title": workbench.get("title") or tool["id"],
        "description": workbench.get("description") or "",
        "descriptor_fingerprint": tool["descriptor_fingerprint"],
        "operation": tool["spec"]["operation"],
        "provider": {k: tool["provider"][k] for k in ("distribution", "version")},
        "workbench_provider": evidence,
        "schema": _schema(tool["schema"], editable),
        "defaults": {k: v for k, v in tool["defaults"].items() if k in editable},
        "inputs": [_port(p) for p in tool["inputs"]],
        "outputs": [_port(p) for p in tool["outputs"]],
        "groups": _groups(workbench.get("groups", []), names),
        "settings": [
            {"config_field": s["config_field"], "title": s["title"]}
            for s in workbench.get("settings", [])
            if s["config_field"] in editable
        ],
        "input_choices": [
            {
                "id": choice["id"],
                "title": choice["title"],
                "alternatives": _groups(choice["alternatives"], names | inputs),
            }
            for choice in workbench.get("input_choices", [])
        ],
        "blockers": blockers,
        **({"editor": editor.model_dump()} if editor else {}),
    }
    retained = tool["spec"].get("retained_inputs", {})
    if not isinstance(retained, dict) or retained.keys() - inputs.values():
        raise ValueError("Invalid retained ports")
    for raw, port in zip(tool["inputs"], public["inputs"], strict=True):
        semantics = port["semantics"]
        if semantics and semantics.get("binding") == "selector":
            # Core constructs the nested configuration. Expose only the ability
            # to supply one file, never the selector or its configuration path.
            selector = raw.get("runtime_selector")
            field = raw["config_field"]
            maximum = semantics.get("items", {}).get("maximum")
            if (
                isinstance(selector, str)
                and re.fullmatch(r"[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+", selector, re.ASCII)
                and selector.partition(".")[0] == field
                and tool["ownership"].get(field) == "input"
                and sum(p["config_field"] == field for p in tool["inputs"]) == 1
                and type(maximum) is int
                and maximum == 1
            ):
                semantics["scalar_file"] = True
        if port["name"] not in retained:
            continue
        rules = retained[port["name"]]
        if (
            not isinstance(rules, list)
            or not rules
            or any(
                not isinstance(rule, dict)
                or set(rule) != {"tool", "result_path_key"}
                or not all(isinstance(v, str) and 0 < len(v) <= 512 for v in rule.values())
                for rule in rules
            )
        ):
            raise ValueError("Invalid retained sources")
        port["retained_sources"] = rules
    _public(public)
    return public


def _report(target: Target, raw: Payload) -> Payload:
    report = Report.model_validate(raw)
    if report.target != target or (
        report.status == "ready"
        and any(c.requirement.required and c.status != "ready" for c in report.checks)
    ):
        raise ValueError("Inconsistent readiness")
    reason = None
    if report.reason == "undeclared_target":
        reason = "The provider has not declared requirements for this target."
    elif report.status == "unknown":
        reason = "Ask the administrator to verify this target before running."
    elif report.status == "blocked":
        reason = "Resolve the required dependencies before running."
    checks = []
    for check in report.checks:
        item = check.requirement.model_dump(exclude_none=True)
        if "required_without_input" in item:
            if item["required"]:
                raise ValueError("Conflicting dependency conditions")
            _public(item["required_without_input"])
        item.update(status=check.status, observed=check.observed)
        try:
            _public(item)
        except ValueError:
            item.update(
                name="Dependency",
                kind="unknown",
                versions="",
                observed=None,
                remedy="Ask the administrator to check this dependency.",
            )
        checks.append(item)
    return {"target": target, "status": report.status, "reason": reason, "checks": checks}


def _unknown(target: Target, reason: str) -> Payload:
    return {"target": target, "status": "unknown", "reason": reason, "checks": []}


def _stale() -> HTTPException:
    return HTTPException(
        409,
        detail={
            "code": "stale_catalog",
            "message": "The installed tools changed. Refresh and review the tool again.",
        },
    )


def host_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/api/v1/host")
    cache = HostCatalogCache()

    @router.get("/tools")
    def tools(response: Response) -> Payload:
        response.headers["Cache-Control"] = "no-store"
        try:
            env = _active(settings)
            catalog = cache.discover(env)
            if _active(settings) != env:
                raise HostError("environment_changed")
        except (HostError, ValueError, OSError, RuntimeError) as exc:
            cache.invalidate()
            code = exc.code if isinstance(exc, HostError) else "host_unavailable"
            return {
                "catalog_digest": None,
                "environment_digest": None,
                "tools": [],
                "diagnostics": [code],
            }
        diagnostics = [
            d["code"] if re.fullmatch(r"[a-z_0-9]{1,96}", d["code"]) else "provider_failed"
            for d in catalog.diagnostics
        ]
        visible = []
        for tool in catalog.tools:
            try:
                item = _tool(tool)
                if "editor" in item and "editor" not in catalog.capabilities:
                    item.pop("editor")
                    item["blockers"]["setup"].append("missing:editor.v1")
                visible.append(item)
            except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
                diagnostics.append("invalid_public_descriptor")
        return {
            "catalog_digest": catalog.digest,
            "environment_digest": env.digest,
            "tools": visible,
            "diagnostics": diagnostics,
        }

    @router.post("/readiness")
    def readiness(request: ReadinessRequest, response: Response) -> Payload:
        response.headers["Cache-Control"] = "no-store"
        target = request.target
        try:
            env = _active(settings)
            catalog = cache.discover(env)
            tool = catalog.resolve(
                request.tool_id, request.catalog_digest, request.descriptor_fingerprint
            )
            _tool(tool)
        except (HostError, ValueError, OSError, RuntimeError, KeyError, TypeError, AttributeError):
            raise _stale() from None
        if target == "allocated":
            return _unknown(target, "Check readiness on an allocated worker before running.")
        if "readiness" not in catalog.capabilities:
            return _unknown(
                target, "Ask the administrator to install a host with readiness support."
            )
        try:
            with HostSession(env) as session:
                result = session.request("readiness", {"tool": tool["id"], "target": target})
            report = _report(target, result)
        except (HostError, ValueError, OSError, RuntimeError) as exc:
            if isinstance(exc, HostError) and exc.code == "host_timeout":
                report = _unknown(target, "The check timed out. Retry or ask the administrator.")
            else:
                report = _unknown(target, "Could not check this target. Ask the administrator.")
        try:
            if _active(settings) != env:
                raise _stale()
        except (HostError, ValueError, OSError, RuntimeError):
            raise _stale() from None
        return report

    return router
