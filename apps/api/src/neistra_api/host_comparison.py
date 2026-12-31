"""Project-local result browsing and conservative pairing of reviewed measurements."""

from __future__ import annotations

import math
from pathlib import Path

from .host_adapter import HostError, Payload
from .host_api import _public
from .host_catalog import _fingerprint
from .host_runs import Run, folder, path_for, read
from .host_tables import _finite, _links, has_table, result_table
from .settings import Settings

_PAGE = 100
# Table reads reverify the saved bytes per page. Bound the work of one comparison.
_COMPARISON_ROWS = 500
_MAX_JOURNALS = 10_000
_MAX_JOURNAL_BYTES = 32 * 1024**2


def _page(offset: int, limit: int) -> None:
    if not 0 <= offset <= _MAX_JOURNALS or not 1 <= limit <= _PAGE:
        raise HostError("invalid_result_page")


def _load(path: Path) -> Run:
    if path.lstat().st_size > _MAX_JOURNAL_BYTES:
        raise HostError("result_journal_too_large")
    return read(path)


def _entries(run: Run) -> list[str]:
    if run.fingerprint != _fingerprint(run.snapshot):
        raise HostError("result_snapshot_mismatch")
    if not run.sources:
        return []
    return sorted({link["entry_id"] for link in _links(run).values() if link and link["entry_id"]})


def _item(run: Run) -> Payload:
    tables = [
        {"index": i, "name": row["name"]} for i, row in enumerate(run.rows) if has_table(run, i)
    ]
    return {
        **run.summary(),
        "inputs": _entries(run),
        "tables": tables,
        "files": sum(row.get("available") is True and bool(row.get("record")) for row in run.rows),
    }


def browse_results(
    settings: Settings,
    project_id: str,
    *,
    tool_id: str | None = None,
    entry_id: str | None = None,
    after: float | None = None,
    before: float | None = None,
    offset: int = 0,
    limit: int = 50,
) -> Payload:
    """Filter by exact tool and workspace identity and half-open UTC creation interval."""
    _page(offset, limit)
    if any(t is not None and not math.isfinite(t) for t in (after, before)) or (
        after is not None and before is not None and after >= before
    ):
        raise HostError("invalid_result_interval")
    matches: list[tuple[float, str]] = []
    skipped = 0
    for count, path in enumerate(folder(settings, project_id).glob("*.json"), 1):
        if count > _MAX_JOURNALS:
            raise HostError("result_collection_too_large")
        try:
            run = _load(path)
            if not run.complete or not run.rows:
                continue
            if tool_id is not None and run.draft["tool_id"] != tool_id:
                continue
            if after is not None and run.created < after:
                continue
            if before is not None and run.created >= before:
                continue
            if entry_id is not None and entry_id not in _entries(run):
                continue
            matches.append((run.created, run.id))
        except (OSError, ValueError, HostError, KeyError, TypeError, IndexError):
            skipped += 1
    matches.sort(reverse=True)
    items = []
    for _, key in matches[offset : offset + limit]:
        try:
            items.append(_item(_load(path_for(settings, project_id, key))))
        except (OSError, ValueError, HostError, KeyError, TypeError, IndexError):
            skipped += 1
    warnings = [f"{skipped} result records could not be verified."] if skipped else []
    return {"items": items, "total": len(matches), "offset": offset, "warnings": warnings}


def _method(run: Run) -> Payload:
    if run.archived:
        raise HostError("archived_method_unavailable")
    if not run.complete or run.status != "COMPLETED":
        raise HostError("comparison_requires_completed_runs")
    if "pipeline" in run.snapshot:
        raise HostError("compare_individual_tool_runs")
    descriptor = run.snapshot["descriptor"]
    method = {
        "tool_id": descriptor["id"],
        "distribution": descriptor["provider"]["distribution"],
        "version": descriptor["provider"]["version"],
        "settings": run.snapshot["settings"],
    }
    if not all(
        isinstance(method[k], str) and method[k] for k in ("tool_id", "distribution", "version")
    ) or (method["tool_id"] != run.draft["tool_id"] or not isinstance(method["settings"], dict)):
        raise HostError("missing_method_provenance")
    _public(method)
    return method


def _input_identity(run: Run) -> str:
    # Source order within a port matters. The insertion order of independent
    # ports does not. Exclude transient producer handles from equality.
    evidence: Payload = {}
    for name, bindings in run.snapshot["inputs"].items():
        evidence[name] = [
            {**item, "asset": {k: v for k, v in item.get("asset", {}).items() if k != "handle"}}
            for item in bindings
        ]
    sources = sorted(run.sources, key=lambda source: (source["input"], source["ordinal"]))
    if not sources or len(sources) != sum(map(len, evidence.values())):
        raise HostError("missing_input_provenance")
    return _fingerprint({"sources": sources, "evidence": evidence})


def _measurements(
    settings: Settings, run: Run, index: int
) -> tuple[list[Payload], dict[str, Payload]]:
    table = result_table(settings, run, index, limit=_PAGE)
    product = next((c["name"] for c in table["columns"] if c["role"] == "derived_id"), None)
    columns = [c for c in table["columns"] if c["unit"] or c["ranking"]]
    if not columns or not table["total"]:
        raise HostError("no_declared_measurements")
    if table["total"] > _COMPARISON_ROWS:
        raise HostError("comparison_table_too_large")
    rows: dict[str, Payload] = {}
    for start in range(0, table["total"], _PAGE):
        if start:
            table = result_table(settings, run, index, offset=start, limit=_PAGE)
        if table["warnings"]:
            raise HostError("ambiguous_table_provenance")
        for row in table["rows"]:
            source = row["source"]
            if row["warnings"] or not source or source["id"] in rows:
                raise HostError("ambiguous_or_incomplete_rows")
            values = {c["name"]: row["values"][c["name"]] for c in columns}
            if not all(_finite(value) for value in values.values()):
                raise HostError("invalid_measurement")
            rows[source["id"]] = {
                "source": source,
                "product": row["values"][product] if product else None,
                "reference": row["reference"],
                "frame": row["frame"],
                "measurement": {"ordinal": row["ordinal"], "status": run.status, "values": values},
            }
    return columns, rows


def compare_tables(
    settings: Settings,
    project_id: str,
    left_id: str,
    left_index: int,
    right_id: str,
    right_index: int,
    *,
    offset: int = 0,
    limit: int = 50,
) -> Payload:
    """Pair exact reviewed identities in left-table order without inferring conversions."""
    _page(offset, limit)
    if left_id == right_id:
        raise HostError("choose_distinct_runs")
    try:
        left, right = (_load(path_for(settings, project_id, key)) for key in (left_id, right_id))
        method = _method(left)
        if _fingerprint(method) != _fingerprint(_method(right)):
            raise HostError("incompatible_methods")
        columns, a = _measurements(settings, left, left_index)
        other, b = _measurements(settings, right, right_index)
        if left.rows[left_index]["name"] != right.rows[right_index]["name"]:
            raise HostError("incompatible_tables")
        if {c["name"]: c["unit"] for c in columns} != {c["name"]: c["unit"] for c in other}:
            raise HostError("incompatible_units_or_columns")
        if (
            columns != other
            or left.environment != right.environment
            or left.protocol != right.protocol
            or _fingerprint(left.snapshot["descriptor"])
            != _fingerprint(right.snapshot["descriptor"])
        ):
            raise HostError("incompatible_methods")
        # Producer record IDs may be positional and reused in every run. Require
        # identical full bindings, including auxiliary inputs and snapshot hashes.
        if _input_identity(left) != _input_identity(right) or a.keys() != b.keys():
            raise HostError("incompatible_input_identities")
        rows = []
        for identity, x in a.items():
            y = b[identity]
            if x["source"] != y["source"] or x["reference"] != y["reference"]:
                raise HostError("incompatible_input_identities")
            if x["product"] != y["product"]:
                raise HostError("incompatible_product_identities")
            if x["frame"] != y["frame"]:
                raise HostError("incompatible_coordinate_frames")
            rows.append(
                {
                    "source": x["source"],
                    "product": x["product"],
                    "reference": x["reference"],
                    "frame": x["frame"],
                    "left": x["measurement"],
                    "right": y["measurement"],
                }
            )
    except FileNotFoundError:
        raise HostError("unknown_run") from None
    except (OSError, ValueError, TypeError, KeyError, IndexError):
        raise HostError("missing_comparison_provenance") from None
    warnings = []
    if any(not c["unit"] for c in columns):
        warnings.append("A ranked value has no declared unit. Values are shown as reported.")
    return {
        "total": len(rows),
        "offset": offset,
        "method": method,
        "columns": columns,
        "rows": rows[offset : offset + limit],
        "warnings": warnings,
    }
