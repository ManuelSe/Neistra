"""Opt-in worker cache snapshots from original calls, never a cache implementation.

Only the coordinator thread is profiled. Summaries describe already loaded,
precommit state; selected victims are not durable evictions and these samples
cannot establish a process/global peak. Keep profiled resource runs separate
from uninstrumented latency runs. All I/O is deferred to the worker boundary.
"""

from __future__ import annotations

import re
import sys
import threading
from collections.abc import Callable, Sized
from dataclasses import dataclass
from functools import wraps
from types import CodeType, FrameType, FunctionType
from typing import Any, Protocol

Scalar = str | int | bool | None
Snapshot = dict[str, Scalar | list[str]]


class SnapshotSink(Protocol):
    def __call__(self, event: str, **fields: Any) -> None: ...


class CacheObservationRefused(RuntimeError):
    """Configuration refusal before the ordinary worker operation starts."""


@dataclass
class _Call:
    # These references live only on the synchronous call stack, never in output.
    cache: Any
    code: CodeType
    operation: str
    snapshot: Snapshot | None = None


class CacheObservation:
    """Bounded primitive recorder; failures never escape an observed cache call."""

    MAX_RECORDS = 512
    MAX_ITEMS = 8192
    MAX_DEPTH = 16
    MAX_INTEGER = 2**63 - 1
    OPERATIONS = ("publish", "prune", "_pinned_inputs")

    def __init__(self) -> None:
        from neistra_api.ligand_property_cache import LigandPropertyCache
        from neistra_api.models import LigandPropertyContent

        self.cache_type = LigandPropertyCache
        self.content_type = LigandPropertyContent
        self.originals = {name: getattr(LigandPropertyCache, name) for name in self.OPERATIONS}
        self.owner = threading.get_ident()
        self.callback = self._profile  # Stable bound-method identity for ownership checks.
        self.active: list[_Call] = []
        self.records: list[Snapshot] = []
        self.incomplete_reason: str | None = None

    def _incomplete(self, reason: str) -> None:
        if self.incomplete_reason is None:
            self.incomplete_reason = reason

    def preflight(self) -> None:
        """Called outside run_once, before any ordinary transaction or cleanup."""
        if self.incomplete_reason is not None:
            raise CacheObservationRefused(self.incomplete_reason)
        if threading.get_ident() != self.owner or sys.getprofile() is not None:
            self._incomplete("foreign profiler or coordinator thread before worker turn")
            raise CacheObservationRefused(self.incomplete_reason)

    def install(self) -> None:
        for name, original in self.originals.items():
            setattr(self.cache_type, name, self.wrap(name, original))

    def wrap(self, name: str, original: FunctionType) -> Callable[..., Any]:
        if name not in self.originals or original is not self.originals[name]:
            raise ValueError("Only exact original cache methods can be observed")

        @wraps(original)
        def observed(cache: Any, *args: Any, **kwargs: Any) -> Any:
            # Mid-turn ownership failures must preserve the original scientific
            # result/exception and transaction behavior, even with no evidence.
            if threading.get_ident() != self.owner or type(cache) is not self.cache_type:
                self._incomplete("cache call outside exact coordinator/cache scope")
                return original(cache, *args, **kwargs)
            outer = not self.active
            current = sys.getprofile()
            if current is not (None if outer else self.callback):
                self._incomplete("profiler ownership unavailable during worker turn")
                return original(cache, *args, **kwargs)
            if len(self.active) >= self.MAX_DEPTH:
                self._incomplete("cache observation nesting cap exceeded")
                return original(cache, *args, **kwargs)
            call = _Call(cache, original.__code__, name)
            self.active.append(call)
            if outer:
                try:
                    sys.setprofile(self.callback)
                except BaseException:
                    self._incomplete("profile installation failed during worker turn")
            outcome = "returned"
            exception: str | None = None
            try:
                return original(cache, *args, **kwargs)
            except BaseException as error:
                outcome, exception = "raised", type(error).__name__[:128]
                raise
            finally:
                # Do not retain the result, exception, traceback, frame or ORM rows.
                if sys.getprofile() is not self.callback:
                    self._incomplete("profiler replaced during cache call")
                elif outer:
                    try:
                        sys.setprofile(None)
                    except BaseException:
                        self._incomplete("profile restoration failed")
                self.active.pop()
                snapshot = call.snapshot
                if snapshot is None:
                    self._incomplete("original cache return frame was not observed")
                else:
                    snapshot.update(outcome=outcome, exception=exception)
                    missing = snapshot["missing_locals"]
                    snapshot["schema"] = "partial_exception" if outcome == "raised" else "complete"
                    if outcome == "returned" and missing:
                        snapshot["schema"] = "incomplete"
                        self._incomplete("required loaded fields absent on normal cache return")
                    elif outcome == "returned" and name == "prune":
                        try:
                            fits = self._unobserved_prune_fits(snapshot)
                        except BaseException:
                            # Validation is observation too; even its failure
                            # cannot replace the original operation's result.
                            fits = False
                        if not fits:
                            snapshot["schema"] = "incomplete"
                            self._incomplete("unobserved eviction pins on normal cache return")
                    if len(self.records) >= self.MAX_RECORDS:
                        self._incomplete("cache observation record cap exceeded")
                    else:
                        self.records.append(snapshot)

        return observed

    def _integer(self, value: Any) -> int:
        if type(value) is not int or not 0 <= value <= self.MAX_INTEGER:
            raise ValueError("unbounded or invalid loaded count")
        return value

    def _collection(self, value: Any, kind: type[Sized]) -> Any:
        if type(value) is not kind or len(value) > self.MAX_ITEMS:
            raise ValueError("unbounded or invalid loaded collection")
        return value

    def _unobserved_prune_fits(self, snapshot: Snapshot) -> bool:
        if snapshot.get("operation") != "prune" or snapshot.get("pin_lookup") != "not_observed":
            return True
        # None can also survive a raised lookup. Only a normal return with the
        # actual retained/replacement calculation can establish a fitting call.
        try:
            count = self._integer(
                snapshot["planned_remaining_excluding_replacement_and_victims_count"]
            )
            size = self._integer(snapshot["observed_planned_remaining_bytes"])
            retained_size = self._integer(
                snapshot["planned_remaining_excluding_replacement_and_victims_bytes"]
            )
            required = self._integer(snapshot["required_bytes"])
            records_limit = self._integer(snapshot["content_record_limit"])
            bytes_limit = self._integer(snapshot["content_byte_limit"])
            victims = self._integer(snapshot["selected_uncommitted_victims_count"])
            total = self._integer(size + required)
            return (
                count < records_limit
                and total <= bytes_limit
                and victims == 0
                and size == retained_size
            )
        except (KeyError, ValueError):
            return False

    def _rows(self, value: Any) -> tuple[int, int, dict[str, int]]:
        rows = self._collection(value, list)
        sizes: dict[str, int] = {}
        total = 0
        for row in rows:
            if type(row) is not self.content_type:
                raise ValueError("unexpected loaded row type")
            raw = vars(row)  # No descriptors, attribute getters or lazy loading.
            identity, size = raw["input_hash"], self._integer(raw["size"])
            if type(identity) is not str or len(identity) != 64 or identity in sizes:
                raise ValueError("invalid loaded row identity")
            sizes[identity] = size
            total = self._integer(total + size)
        return len(rows), total, sizes

    def _capture(self, operation: str, local: dict[str, Any]) -> Snapshot:
        row: Snapshot = {
            "operation": operation,
            "scope": "worker_process_sample_precommit",
            "missing_locals": [],
        }
        required = {
            "prune": (
                "rows",
                "retained",
                "size",
                "pinned",
                "victims",
                "required_bytes",
                "replacing",
            ),
            "publish": ("data", "count", "excess", "fingerprints"),
            "_pinned_inputs": ("owners", "sources", "ids", "pinned"),
        }[operation]
        missing = [key for key in required if key not in local]
        row["missing_locals"] = missing
        if operation == "prune":
            # These immutable operation bounds are ordinary loaded primitives;
            # inspecting them never evaluates a cache query or attribute getter.
            constants = self.originals["prune"].__globals__
            for name, field in (
                ("MAX_CONTENT_RECORDS", "content_record_limit"),
                ("MAX_CONTENT_BYTES", "content_byte_limit"),
            ):
                value = self._integer(constants[name])
                if value == 0:
                    raise ValueError("invalid cache capacity bound")
                row[field] = value
            loaded: dict[str, int] | None = None
            for key, prefix in (
                ("rows", "loaded_before"),
                ("retained", "planned_remaining_excluding_replacement_and_victims"),
                ("victims", "selected_uncommitted_victims"),
            ):
                if key in local:
                    count, size, sizes = self._rows(local[key])
                    row[f"{prefix}_count"], row[f"{prefix}_bytes"] = count, size
                    if key == "rows":
                        loaded = sizes
            if "size" in local:
                row["observed_planned_remaining_bytes"] = self._integer(local["size"])
            if "required_bytes" in local:
                row["required_bytes"] = self._integer(local["required_bytes"])
            if "replacing" in local:
                replacing = local["replacing"]
                if replacing is not None and (
                    type(replacing) is not str or re.fullmatch(r"[0-9a-f]{64}", replacing) is None
                ):
                    raise ValueError("invalid replacement input identity")
                row["has_replacement"] = replacing is not None
                row["replacement_input_hash"] = replacing
            if "pinned" in local:
                if local["pinned"] is None:
                    row.update(
                        pin_lookup="not_observed",
                        actual_pin_count=None,
                        loaded_pinned_count=None,
                        loaded_pinned_observed_bytes=None,
                    )
                else:
                    pinned = self._collection(local["pinned"], set)
                    if any(type(value) is not str or len(value) != 64 for value in pinned):
                        raise ValueError("invalid loaded pin identity")
                    row["pin_lookup"] = "observed"
                    row["actual_pin_count"] = len(pinned)
                    if loaded is not None:
                        row["loaded_pinned_count"] = sum(key in loaded for key in pinned)
                        row["loaded_pinned_observed_bytes"] = self._integer(
                            sum(loaded.get(key, 0) for key in pinned)
                        )
        elif operation == "publish":
            if "data" in local:
                if type(local["data"]) is not bytes or len(local["data"]) > 128 * 1024:
                    raise ValueError("invalid loaded sealed envelope")
                row["sealed_envelope_bytes"] = len(local["data"])
            if "fingerprints" in local:
                row["sealed_proof_count"] = len(self._collection(local["fingerprints"], list))
            if "count" in local:
                row["observed_proof_count_before_trim"] = self._integer(local["count"])
            if "excess" in local:
                excess = local["excess"]
                if type(excess) is not int or abs(excess) > self.MAX_INTEGER:
                    raise ValueError("invalid loaded proof excess")
                row["observed_proof_excess"] = excess
                if excess > 0 and "oldest" not in local:
                    missing.append("oldest")
                if "oldest" in local:
                    count = len(self._collection(local["oldest"], list))
                    row["selected_uncommitted_proof_victims"] = count
                else:
                    count = 0
                if "count" in local:
                    row["derived_proof_count_after_selected_trim"] = self._integer(
                        local["count"] - count
                    )
        else:
            for key, kind in (("owners", list), ("sources", dict), ("ids", list), ("pinned", set)):
                if key in local:
                    row[f"loaded_{key}_count"] = len(self._collection(local[key], kind))
        return row

    def _profile(self, frame: FrameType, event: str, arg: Any) -> None:
        # Return(None) also occurs on exception unwind. Only the wrapper knows
        # success; never inspect arg, call a sink, or let callback failures out.
        try:
            if event != "return" or threading.get_ident() != self.owner:
                return
            for call in reversed(self.active):
                if frame.f_code is call.code and frame.f_locals.get("self") is call.cache:
                    call.snapshot = self._capture(call.operation, frame.f_locals)
                    return
        except BaseException:
            self._incomplete("loaded cache snapshot could not be captured")

    def finish(self, emit: SnapshotSink, incomplete: Callable[[str], None]) -> None:
        """Drain only after original run_once transaction/session/cleanup exits.

        Neither trace overflow nor write errors may change that original result
        or exception. An incomplete marker makes the external campaign refuse.
        """
        records, self.records = self.records, []
        if self.active:
            self._incomplete("cache calls still active at qualification boundary")
        try:
            for row in records:
                emit("cache_observation", **row)
        except BaseException:
            self._incomplete("cache observation emission failed after worker cleanup")
        if self.incomplete_reason is not None:
            try:
                incomplete(self.incomplete_reason)
            except BaseException:
                # Still sticky in memory if the sidecar cannot be written. Next
                # preflight refuses before any more ordinary work is attempted.
                pass
