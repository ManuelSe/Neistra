"""Discover installed public tools without importing providers into the API."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from copy import deepcopy
from dataclasses import dataclass
from threading import Lock

from neistra_api.host_adapter import (
    PROTOCOL,
    HostEnvironment,
    HostError,
    HostSession,
    Payload,
    check_protocol,
)


def _fingerprint(value: object) -> str:
    try:
        data = json.dumps(value, allow_nan=False, sort_keys=True, separators=(",", ":"))
    except (ValueError, RecursionError):
        raise HostError("invalid_catalog") from None
    return hashlib.sha256(data.encode()).hexdigest()


@dataclass(frozen=True)
class HostCatalog:
    """Server-side snapshot. Project only reviewed display fields to the browser."""

    environment_digest: str
    protocol: tuple[int, int]
    capabilities: frozenset[str]
    tools: tuple[Payload, ...]
    diagnostics: tuple[Payload, ...]
    digest: str

    def resolve(self, tool_id: str, catalog_digest: str, descriptor_fingerprint: str) -> Payload:
        if self.digest != catalog_digest:
            raise HostError("stale_catalog")
        for tool in self.tools:
            if tool["id"] == tool_id:
                if tool["descriptor_fingerprint"] != descriptor_fingerprint:
                    raise HostError("stale_descriptor")
                return tool
        raise HostError("unknown_or_quarantined_tool")


def _strings(value: object) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _validate(tool: Payload) -> None:
    check_protocol(tool.get("protocol"))
    origin = tool.get("provider")
    if not isinstance(origin, dict) or any(
        not isinstance(origin.get(key), str) or not origin[key].strip()
        for key in ("entry_point", "distribution", "version")
    ):
        raise HostError("missing_provider_identity")
    if "workbench" in tool and (
        not isinstance(tool["workbench"], dict) or tool["workbench"].get("tool_id") != tool["id"]
    ):
        raise HostError("workbench_identity_mismatch")
    blockers = tool.get("blockers")
    if (
        type(tool["spec"].get("contract")) is not int
        or tool["spec"]["contract"] != 1
        or tool["spec"].get("operation") not in ("batch", "session")
        or not isinstance(blockers, dict)
        or not all(_strings(blockers.get(step)) for step in ("setup", "execution", "results"))
        or not _strings(tool.get("issues"))
        or not all(isinstance(tool.get(k), dict) for k in ("schema", "ownership", "defaults"))
        or not all(
            isinstance(tool.get(k), list) and all(isinstance(port, dict) for port in tool[k])
            for k in ("inputs", "outputs")
        )
    ):
        raise HostError("invalid_descriptor")
    descriptor = {k: v for k, v in tool.items() if k not in ("descriptor_fingerprint", "blockers")}
    contract = {
        k: v
        for k, v in descriptor.items()
        if k not in ("id", "provider", "defaults", "contract_fingerprint", "issues")
    }
    if _fingerprint(descriptor) != tool.get("descriptor_fingerprint") or _fingerprint(
        contract
    ) != tool.get("contract_fingerprint"):
        raise HostError("invalid_fingerprint")


def _catalog(session: HostSession) -> HostCatalog:
    result = session.request("catalog", {})
    check_protocol(result.get("protocol"))
    raw = result.get("tools")
    diagnostics = result.get("diagnostics")
    if (
        not isinstance(raw, list)
        or not isinstance(diagnostics, list)
        or not all(
            isinstance(item, dict) and isinstance(item.get("code"), str) for item in diagnostics
        )
    ):
        raise HostError("invalid_catalog")
    counts = Counter(
        item["id"] for item in raw if isinstance(item, dict) and isinstance(item.get("id"), str)
    )
    quarantined = {
        d["tool_id"]
        for d in diagnostics
        if d["code"] == "duplicate_id" and isinstance(d.get("tool_id"), str)
    }
    tools = []
    for tool in raw:
        key = tool.get("id") if isinstance(tool, dict) else None
        if (
            not isinstance(key, str)
            or key.count("/") != 1
            or not all(part.strip() for part in key.split("/"))
        ):
            diagnostics.append({"code": "invalid_tool_id"})
            continue
        spec = tool.get("spec")
        if counts[key] > 1 or key in quarantined:
            code = "duplicate_id"
        elif not isinstance(spec, dict):
            issues = tool.get("issues")
            code = issues[0] if _strings(issues) and issues else "missing_contract"
        elif spec.get("visibility") == "internal" or spec.get("operation") == "coordinator":
            continue
        elif spec.get("visibility") != "public":
            code = "invalid_visibility"
        else:
            try:
                _validate(tool)
            except HostError as exc:
                code = exc.code
            else:
                tools.append(tool)
                continue
        diagnostics.append({"code": code, "tool_id": key, "provider": tool.get("provider")})
    environment_digest = session.environment.digest
    digest = _fingerprint(
        [environment_digest, PROTOCOL, sorted(session.capabilities), tools, diagnostics]
    )
    return HostCatalog(
        environment_digest, PROTOCOL, session.capabilities, tuple(tools), tuple(diagnostics), digest
    )


class HostCatalogCache:
    """One active installation per API. Discard old discovery data before a refresh."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._environment: HostEnvironment | None = None
        self._snapshot: HostCatalog | None = None

    def invalidate(self) -> None:
        with self._lock:
            self._snapshot = None

    def discover(self, environment: HostEnvironment, *, refresh: bool = False) -> HostCatalog:
        with self._lock:
            if (
                refresh
                or self._environment != environment
                or self._snapshot is None
                or self._snapshot.protocol != PROTOCOL
            ):
                self._snapshot = None
                with HostSession(environment) as session:
                    self._snapshot = _catalog(session)
                self._environment = environment
            # Callers may project nested descriptors without modifying future reads.
            return deepcopy(self._snapshot)
