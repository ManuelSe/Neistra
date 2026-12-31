"""One observation of a previously correlated producer job. Never submit from here."""

from __future__ import annotations

import json
import re
from dataclasses import asdict
from datetime import datetime

from neistra_core.artifacts import LocalArtifactStore

from .host_adapter import HostError, HostSession, Payload
from .host_artifacts import HostAsset, TransferError, adopt_host_asset
from .host_catalog import _fingerprint

_TERMINAL = {"COMPLETED", "FAILED", "CANCELLED"}
_PAGE = 100
_MAX_ROWS = 4096
_LOG_SOURCES = 8
_LOG_BYTES = 8192
_PRIVATE = re.compile(r"[/\\]|[0-9a-fA-F]{32}|[\x00-\x08\x0b-\x1f]")
_SECRET = re.compile(r"secret|password|credential|api[._ -]?key|token|authorization|bearer", re.I)


def _excerpt(text: str, *, clipped: bool, incomplete: bool, lines: int) -> list[str]:
    # Never redact fragments independently. The missing part of a line could
    # contain the only path separator or credential label.
    if len(text) > _LOG_BYTES:
        text = text[-_LOG_BYTES:]
        clipped = True
    if clipped:
        text = text.partition("\n")[2]
    if incomplete:
        text = text.rpartition("\n")[0]
    visible = [line for line in text.split("\n") if line]
    result = []
    if incomplete:
        lines -= 1
    if clipped or len(visible) > lines:
        result.append("Log excerpt truncated.")
        lines -= 1
    for line in visible[-lines:]:
        private = _PRIVATE.search(line.rstrip("\r")) or _SECRET.search(line)
        result.append("[private log line]" if private else line.rstrip("\r")[:1024])
    if incomplete:
        result.append("Log excerpt truncated.")
    return result


def _log_page(
    session: HostSession, job: str, index: int, offset: int, limit: int
) -> tuple[str, int, int, bool]:
    reply = session.request("logs", {"job": job, "offset": offset, "limit": limit, "source": index})
    text = reply.get("text")
    count = reply.get("count")
    end = reply.get("next", offset)
    if (
        not isinstance(text, str)
        or len(text) > limit
        or type(count) is not int
        or count <= index
        or type(reply.get("source")) is not int
        or reply["source"] != index
        or type(end) is not int
        or not offset <= end <= offset + limit
        or end >= 2**63
        or ("next" in reply and len(text) > end - offset)
    ):
        raise HostError("invalid_log_page")
    return text, count, end, "next" in reply


def _logs(
    session: HostSession, job: str, previous: list[int], *, terminal: bool
) -> tuple[list[str], list[int]]:
    """Slide a bounded excerpt over each source. Persist byte positions only."""
    logs: list[str] = []
    offsets = previous.copy()
    # Read overlapping data so that an idle file still shows its latest lines.
    # A terminal observation has one last opportunity to catch up with a burst.
    limit = 65536 if terminal else _LOG_BYTES
    for index in range(_LOG_SOURCES):
        prior = previous[index] if index < len(previous) else 0
        offset = max(0, prior - _LOG_BYTES // 2)
        try:
            text, count, end, paged = _log_page(session, job, index, offset, limit)
            if end < prior:
                logs.append("Log source truncated.")
                if offset:
                    offset = 0
                    text, count, end, paged = _log_page(session, job, index, offset, limit)
        except HostError as error:
            if error.code == "invalid_log_page":
                logs.append("Invalid log source.")
            elif error.code != "invalid_log":
                logs.append("Log source unavailable.")
            break
        if index == len(offsets):
            offsets.append(end)
        else:
            offsets[index] = end
        full = end - offset == limit
        logs.extend(
            _excerpt(
                text,
                clipped=bool(offset),
                incomplete=(full or (not terminal and paged))
                and bool(text)
                and not text.endswith("\n"),
                lines=256 // min(count, _LOG_SOURCES),
            )
        )
        if index + 1 == count:
            del offsets[count:]
            break
    else:
        logs.append("Additional log sources omitted.")
    return logs, offsets


def _status(reply: Payload, job: str) -> str:
    status = reply.get("status")
    if (
        reply.get("job") != job
        or not isinstance(status, str)
        or status not in _TERMINAL | {"PENDING", "RUNNING"}
    ):
        raise HostError("invalid_job_status")
    return status


def _stage(value: object) -> str | None:
    if (
        isinstance(value, str)
        and 0 < len(value) <= 128
        and value.isprintable()
        and not (_PRIVATE.search(value) or _SECRET.search(value))
    ):
        return value
    return None


def _observation(row: Payload, job: str) -> Payload:
    """Project only public status fields. Keep registry handles and worker reports private."""
    scheduler = row.get("scheduler_id")
    telemetry = row.get("telemetry")
    heartbeat = row.get("heartbeat")
    if (
        type(row.get("uncertain")) is not bool
        or telemetry not in ("current", "stale", "unavailable")
        or (
            scheduler is not None
            and (not isinstance(scheduler, str) or not re.fullmatch(r"[0-9]{1,24}", scheduler))
        )
    ):
        raise HostError("invalid_job_status")
    try:
        stamp = (
            datetime.fromisoformat(heartbeat)
            if isinstance(heartbeat, str) and len(heartbeat) <= 40 and heartbeat[10:11] == "T"
            else None
        )
    except ValueError:
        stamp = None
    if stamp is None or stamp.tzinfo is None or telemetry == "unavailable":
        heartbeat = None
        telemetry = "unavailable"
    else:
        heartbeat = stamp.isoformat(timespec="milliseconds")
    return {
        "job": _fingerprint(job)[:16],
        "status": _status(row, job),
        "stage": _stage(row.get("stage")),
        "scheduler_id": scheduler,
        "uncertain": row["uncertain"],
        "telemetry": telemetry,
        "heartbeat": heartbeat,
    }


def _family(
    session: HostSession, job: str, *, slurm: bool, stage_ids: set[str]
) -> tuple[str, Payload | None]:
    if "monitor.v1" not in getattr(session, "capabilities", ()):
        if slurm:
            raise HostError("scheduler_monitor_unavailable")
        return _status(session.request("status", {"job": job}), job), None

    children: list[Payload] = []
    seen = {job}
    identity = None
    while True:
        offset = len(children)
        reply = session.request("status", {"job": job, "offset": offset, "limit": _PAGE})
        parent = _observation(reply, job)
        count = reply.get("child_count")
        batch = reply.get("children")
        pin = reply.get("pin")
        if (
            type(count) is not int
            or not 0 <= count <= _MAX_ROWS
            or not isinstance(batch, list)
            or len(batch) != min(_PAGE, count - offset)
            or (slurm and pin not in ("held", "retirable"))
            or (not slurm and pin is not None)
        ):
            raise HostError("invalid_monitor_page")
        # A transition during pagination must be re-observed before releasing either pin.
        observed = (
            reply.get("attempt"),
            parent["status"],
            parent["scheduler_id"],
            parent["uncertain"],
            pin,
            count,
        )
        if identity is not None and identity != observed:
            raise HostError("changed_monitor_page")
        identity = observed
        for child in batch:
            key = child.get("job") if isinstance(child, dict) else None
            if not isinstance(key, str) or not 0 < len(key) <= 512 or key in seen:
                raise HostError("invalid_monitor_page")
            seen.add(key)
            # Only exact IDs from the reviewed graph are public structural fields.
            stage = child.get("pipeline_stage")
            children.append(
                {
                    **_observation(child, key),
                    "pipeline_stage": (
                        stage if isinstance(stage, str) and stage in stage_ids else _stage(stage)
                    ),
                }
            )
        if len(children) == count:
            break

    worker = reply.get("worker")
    cache = worker.get("cache") if isinstance(worker, dict) else None
    parent.update(
        children=children,
        pin=pin,
        cache=cache if cache in ("installed", "reused", "private") else None,
    )
    status: str = parent["status"]
    if status in _TERMINAL and (
        parent["uncertain"]
        or (slurm and (pin != "retirable" or not parent["scheduler_id"]))
        or any(c["uncertain"] or c["status"] not in _TERMINAL for c in children)
    ):
        # A terminal journal state with an error would pause retention and stop polling.
        status = "UNCERTAIN"
        parent.update(status=status, uncertain=True)
    return status, parent


def _results(session: HostSession, job: str, status: str, snapshot: Payload) -> list[Payload]:
    """Verify the complete manifest before downloading any result."""
    digest = _fingerprint(snapshot)
    declared = {
        port["result_path_key"]: port.get("semantics") or {}
        for port in snapshot["descriptor"]["outputs"]
    }
    member_bytes = 0
    counts: dict[str, int] = {}
    identities: set[tuple[str, str]] = set()
    seen: set[tuple[str, str]] = set()
    rows: list[Payload] = []
    total = None
    while total is None or len(rows) < total:
        try:
            page = session.request("results", {"job": job, "offset": len(rows), "limit": _PAGE})
        except HostError as exc:
            if rows and exc.code == "no_committed_result":
                raise HostError("result_manifest_changed") from None
            raise
        if page.get("status") != status or _fingerprint(page.get("snapshot")) != digest:
            raise HostError("result_snapshot_mismatch")
        count = page.get("total")
        batch = page.get("rows")
        if (
            type(count) is not int
            or not 0 <= count <= _MAX_ROWS
            or (total is not None and total != count)
            or not isinstance(batch, list)
            or len(batch) > _PAGE
            or len(rows) + len(batch) > count
            or (not batch and count)
        ):
            raise HostError("invalid_result_page")
        total = count
        for item in batch:
            if not isinstance(item, dict):
                raise HostError("invalid_result_row")
            kind, name = item.get("kind"), item.get("name")
            if (
                kind not in ("metric", "artifact")
                or not isinstance(name, str)
                or not 0 < len(name) <= 256
                or _PRIVATE.search(name)
                or (kind, name) in seen
            ):
                raise HostError("invalid_result_row")
            seen.add((kind, name))
            row: Payload = {"kind": kind, "name": name}
            if kind == "metric":
                value = item.get("value")
                if isinstance(value, str):
                    if len(value) > 1024:
                        raise HostError("oversized_result_metric")
                    if _PRIVATE.search(value):
                        value = "[private value]"
                elif type(value) not in (int, float, bool):
                    raise HostError("invalid_result_metric")
                row["value"] = value
            else:
                member = item.get("member")
                if member is not None:
                    if not isinstance(member, dict) or not isinstance(member.get("port"), str):
                        raise HostError("invalid_result_member")
                    member_bytes += len(json.dumps(member))
                    if member_bytes > 16 * 1024**2:
                        raise HostError("oversized_result_members")
                port = member["port"] if member else name
                if port not in declared or type(item.get("available")) is not bool:
                    raise HostError("invalid_result_artifact")
                if name != port and (
                    name in declared or "grouped-files.v1" not in session.capabilities
                ):
                    raise HostError("invalid_result_member")
                counts[port] = counts.get(port, 0) + 1
                items = declared[port].get("items") or {}
                if not isinstance(items, dict):
                    raise HostError("invalid_result_member")
                maximum = items.get("maximum", 1)
                if maximum is not None and (type(maximum) is not int or counts[port] > maximum):
                    raise HostError("invalid_result_member")
                if member:
                    # Keep non-portable provenance in the journal. The producer's
                    # full lineage is re-read and compared by issuance on reuse.
                    row["member"] = {"port": port, "fingerprint": _fingerprint(member)}
                row["available"] = item["available"]
                if item["available"]:
                    asset = HostAsset.model_validate(item["asset"])
                    producer = asset.producer
                    if member and member.get("sha256", asset.sha256) != asset.sha256:
                        raise HostError("invalid_result_member")
                    if producer and (
                        _fingerprint(producer.member) != _fingerprint(member)
                        or producer.job != job
                        or producer.tool != snapshot["descriptor"]["id"]
                        or producer.result_path_key != name
                        or producer.sha256 != asset.sha256
                        or status != "COMPLETED"
                    ):
                        raise HostError("invalid_result_producer")
                    if member and producer:
                        replica = member.get("replica")
                        if replica is not None and (
                            not isinstance(replica, str) or not 0 < len(replica) <= 256
                        ):
                            raise HostError("invalid_result_member")
                        if replica is not None:
                            if (port, replica) in identities:
                                raise HostError("invalid_result_member")
                            identities.add((port, replica))
                        row["member"].update(
                            replica=_stage(replica),
                            pair_id=_fingerprint(
                                [producer.tool, producer.job, producer.attempt, replica]
                            ),
                        )
                    row["asset"] = asset
            rows.append(row)
    return rows


def poll(
    session: HostSession,
    job: str,
    snapshot: Payload,
    store: LocalArtifactStore,
    *,
    cancel: bool = False,
    slurm: bool = False,
    remaining_bytes: int,
    log_offsets: list[int] | None = None,
) -> Payload:
    """Return producer state separately from retention. Persist before releasing a pin."""
    cancel_error = None
    if cancel:
        try:
            cancellation = session.request("cancel", {"job": job})
        except HostError as exc:
            # A rejected cancellation does not imply that the job stopped.
            cancel_error = exc.code
        else:
            _status(cancellation, job)
    stages = snapshot.get("pipeline", {}).get("graph", {}).get("stages", [])
    status, monitor = _family(session, job, slurm=slurm, stage_ids={s["id"] for s in stages})
    logs, offsets = _logs(session, job, log_offsets or [], terminal=status in _TERMINAL)
    report: Payload = {
        "status": status,
        "monitor": monitor,
        "logs": logs,
        "log_offsets": offsets,
        "rows": [],
        "complete": False,
        "error": cancel_error,
    }
    if "pipeline" in snapshot:
        if monitor is None:
            raise HostError("pipeline_monitor_unavailable")
        report["complete"] = status in _TERMINAL
        return report
    if status not in _TERMINAL:
        return report
    try:
        required = {
            p["result_path_key"] for p in snapshot["descriptor"]["outputs"] if p["required"]
        }
        rows = _results(session, job, status, snapshot)
    except HostError as error:
        report["error"] = error.code
        report["complete"] = (
            status in {"FAILED", "CANCELLED"} and error.code == "no_committed_result"
        )
        return report
    except (KeyError, ValueError, TypeError):
        report["error"] = "invalid_result_manifest"
        return report

    for row in rows:
        asset = row.pop("asset", None)
        if asset is not None:
            try:
                record = adopt_host_asset(store, session, asset, remaining_bytes=remaining_bytes)
            except (TransferError, HostError) as error:
                report["error"] = error.code
                return report
            remaining_bytes -= record.size
            row.update(record=asdict(record), suffix=asset.suffix)
            if asset.producer:
                row["issuance"] = _fingerprint(asset.model_dump())
            required.discard(row.get("member", {}).get("port", row["name"]))
        elif row.get("available") is False:
            report["error"] = "result_artifact_unavailable"
        report["rows"].append(row)
    if required and status == "COMPLETED":
        report["error"] = "missing_required_result"
        return report
    report["complete"] = True
    return report
