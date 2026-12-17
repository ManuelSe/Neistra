"""Qualification-only outer first-bulk-turn gate. No SQL or alternate scheduler.

Import this module only for the explicit traced controlled campaign. The ordinary
worker, tracing format, original turn, transactions, children and counters remain
owned by their existing implementation. JSON actors never authorize signals.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import stat
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

MODE = "first-bulk-turn-v1"
MODE_ENV = "NEISTRA_ENTRY_FILTER_WORKER_STAGING"
CANDIDATE_ENV = "NEISTRA_ENTRY_FILTER_CANDIDATE"
NONCE_ENV = "NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE"
SCHEMA = "entry-filter-first-bulk-turn-record-v1"
COMMON = {
    "schema",
    "phase",
    "campaign_nonce",
    "candidate",
    "cohort_manifest_sha256",
    "actor",
    "body",
}
ACTOR = {"pid", "ppid", "session", "uid", "start_ticks", "boot_id", "command_sha256"}
BODY = {
    "arm": {
        "cohort_project_id",
        "cohort_count",
        "manifest",
        "descriptor_ids",
        "selector",
        "policy",
        "active_project_id",
        "initial_active_source",
        "expected_edit",
        "node_started_ms",
        "node_deadline_ms",
    },
    "entered": {
        "arm",
        "worker_source_pins",
        "producer_prefix",
        "turn_byte_range",
        "anchor_live_record",
        "anchor_bind_record",
        "turn_end_record",
        "completed_bindings",
        "owner_generation_coverage",
        "scheduler_before",
        "scheduler_after",
        "delegated_calls",
        "context_closed",
    },
    "trigger": {
        "arm",
        "entered",
        "first_pending_ack",
        "accepted_wave",
        "prospective_unbound_members",
        "anchor",
        "owner_generation_coverage",
        "positive_unsettled",
        "node_recorded_ms",
        "node_deadline_ms",
    },
    "release": {
        "trigger",
        "ordinary_ack",
        "model_edit_request",
        "model_edit_response",
        "new_active_source",
        "active_put_request",
        "active_put_ack",
        "node_recorded_ms",
    },
    "terminal": {
        "entered",
        "trigger",
        "release",
        "abort",
        "outcome",
        "scheduler_at_park",
        "scheduler_at_exit",
        "producer_bytes_at_park",
        "producer_bytes_at_exit",
        "failure",
    },
    "abort": {"arm", "entered", "trigger", "reason", "preceding_records", "node_recorded_ms"},
}
LIMIT = 1024 * 1024
MANIFEST_LIMIT = 2 * LIMIT
Json = dict[str, Any]


class StagingRefusal(RuntimeError):
    pass


def need(condition: object, reason: str) -> None:
    if not condition:
        raise StagingRefusal(reason)


def closed(value: Any, keys: set[str], label: str) -> Json:
    need(type(value) is dict and set(value) == keys, f"{label}: closed object required")
    return cast(Json, value)


def finite(value: Any) -> bool:
    return type(value) in {int, float} and math.isfinite(value) and value >= 0


def integer(value: Any) -> bool:
    return type(value) is int and 0 <= value <= 2**53 - 1


def digest(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def encode(value: Any) -> bytes:
    return (
        json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n"
    ).encode()


def parse(value: bytes) -> Any:
    def pairs(items: list[tuple[str, Any]]) -> Json:
        result: Json = {}
        for key, item in items:
            need(key not in result, "Duplicate JSON field")
            result[key] = item
        return result

    return json.loads(
        value, object_pairs_hook=pairs, parse_constant=lambda _: need(False, "Nonfinite JSON")
    )


def actor(pid: int | None = None) -> Json:
    pid = os.getpid() if pid is None else pid
    process = Path(f"/proc/{pid}")
    before = process.stat()
    fields = (process / "stat").read_text().rsplit(")", 1)[1].split()
    command = (process / "cmdline").read_bytes()
    after = process.stat()
    need(
        (before.st_ino, before.st_uid) == (after.st_ino, after.st_uid),
        "Actor changed during observation",
    )
    return {
        "pid": pid,
        "ppid": int(fields[1]),
        "session": int(fields[3]),
        "uid": before.st_uid,
        "start_ticks": int(fields[19]),
        "boot_id": Path("/proc/sys/kernel/random/boot_id").read_text().strip(),
        "command_sha256": digest(command),
    }


def validate_actor(value: Any) -> Json:
    row = closed(value, ACTOR, "actor")
    need(all(integer(row[key]) for key in ACTOR - {"boot_id", "command_sha256"}), "Actor integers")
    need(type(row["boot_id"]) is str and len(row["boot_id"]) == 36, "Actor boot identity")
    need(
        type(row["command_sha256"]) is str
        and len(row["command_sha256"]) == 64
        and all(c in "0123456789abcdef" for c in row["command_sha256"]),
        "Actor command hash",
    )
    return row


def file_ref(name: str, value: bytes) -> Json:
    return {"filename": name, "bytes": len(value), "sha256": digest(value)}


def validate_ref(value: Any, name: str) -> Json:
    row = closed(value, {"filename", "bytes", "sha256"}, "file reference")
    need(row["filename"] == name and integer(row["bytes"]), "Fixed reference namespace/size")
    need(
        type(row["sha256"]) is str
        and len(row["sha256"]) == 64
        and all(c in "0123456789abcdef" for c in row["sha256"]),
        "Reference hash",
    )
    return row


class HeldDirectory:
    """No-follow directory FD with immutable, single-link stable file reads."""

    def __init__(self, store: Path, *, create: bool = False) -> None:
        need(
            store.is_absolute() and store == store.resolve() and ".." not in store.parts,
            "Canonical store required",
        )
        self.path = store / "qualification/staged-fairness"
        for parent in [self.path, *self.path.parents]:
            need(not parent.is_symlink(), "Symlink in staging directory ancestry")
        if create:
            self.path.mkdir(parents=True, exist_ok=False, mode=0o700)
        self.fd = os.open(self.path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        self.identity = os.fstat(self.fd)
        need(
            self.identity.st_uid == os.getuid() and stat.S_ISDIR(self.identity.st_mode),
            "Owned staging directory required",
        )
        self.observed: dict[str, tuple[int, int, int, int, int, str]] = {}

    def close(self) -> None:
        os.close(self.fd)

    def check(self) -> None:
        self.known_files()
        value = os.stat(self.path, follow_symlinks=False)
        need(
            (value.st_dev, value.st_ino, value.st_uid)
            == (self.identity.st_dev, self.identity.st_ino, os.getuid())
            and stat.S_ISDIR(value.st_mode),
            "Held staging directory replaced",
        )

    def known_files(self) -> None:
        allowed = {"cohort-manifest.json", *(f"{phase}.json" for phase in BODY)}
        need(
            all(
                name in allowed or name in {f".publish-{value}" for value in allowed}
                for name in os.listdir(self.fd)
            ),
            "Unknown file in fixed staging namespace",
        )
        for name, observed in self.observed.items():
            current = os.stat(name, dir_fd=self.fd, follow_symlinks=False)
            need(
                stat.S_ISREG(current.st_mode)
                and current.st_uid == os.getuid()
                and current.st_nlink == 1
                and (
                    current.st_dev,
                    current.st_ino,
                    current.st_size,
                    current.st_mtime_ns,
                    current.st_ctime_ns,
                )
                == observed[:5],
                "Previously observed control replaced or mutated",
            )

    @staticmethod
    def filename(name: str) -> None:
        need(
            name == "cohort-manifest.json" or name in {f"{phase}.json" for phase in BODY},
            "Unknown control filename",
        )

    def read(self, name: str, deadline: float, *, missing: bool = False) -> tuple[Any, Json] | None:
        self.filename(name)
        while True:
            self.check()
            try:
                descriptor = os.open(
                    name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=self.fd
                )
            except FileNotFoundError:
                if missing:
                    return None
                raise
            try:
                before = os.fstat(descriptor)
                need(
                    stat.S_ISREG(before.st_mode) and before.st_uid == os.getuid(),
                    "Owned regular control required",
                )
                limit = MANIFEST_LIMIT if name == "cohort-manifest.json" else LIMIT
                need(0 < before.st_size <= limit, "Control byte limit")
                if before.st_nlink != 1:
                    # Only the exact publisher's fixed temporary alias is a
                    # retryable publication state. Every other alias refuses.
                    temporary = f".publish-{name}"
                    need(before.st_nlink == 2, "Unknown control alias")
                    aliases = []
                    publication_completed = False
                    for entry in os.listdir(self.fd):
                        try:
                            linked = os.stat(entry, dir_fd=self.fd, follow_symlinks=False)
                        except FileNotFoundError:
                            # Only this exact publisher temporary may vanish.
                            # Prove the fixed artifact is still the same owned
                            # single-link inode before restarting its read.
                            if entry != temporary:
                                raise
                            current = os.stat(name, dir_fd=self.fd, follow_symlinks=False)
                            need(
                                stat.S_ISREG(current.st_mode)
                                and current.st_uid == os.getuid()
                                and (
                                    current.st_dev,
                                    current.st_ino,
                                    current.st_size,
                                    current.st_nlink,
                                )
                                == (before.st_dev, before.st_ino, before.st_size, 1),
                                "Fixed artifact changed during publisher unlink",
                            )
                            publication_completed = True
                            break
                        if (linked.st_dev, linked.st_ino) == (before.st_dev, before.st_ino):
                            aliases.append(entry)
                    if publication_completed:
                        need(
                            time.monotonic() < deadline,
                            "Publication completion exceeded original I/O deadline",
                        )
                        continue
                    need(set(aliases) == {name, temporary}, "Unknown control alias")
                    need(
                        time.monotonic() < deadline,
                        "Publication transient exceeded original deadline",
                    )
                    time.sleep(min(0.005, max(0, deadline - time.monotonic())))
                    continue
                value = os.pread(descriptor, limit + 1, 0)
                after = os.fstat(descriptor)
                current = os.stat(name, dir_fd=self.fd, follow_symlinks=False)
                identity = (
                    before.st_dev,
                    before.st_ino,
                    before.st_size,
                    before.st_mtime_ns,
                    before.st_ctime_ns,
                )
                need(
                    identity
                    == (
                        after.st_dev,
                        after.st_ino,
                        after.st_size,
                        after.st_mtime_ns,
                        after.st_ctime_ns,
                    )
                    == (
                        current.st_dev,
                        current.st_ino,
                        current.st_size,
                        current.st_mtime_ns,
                        current.st_ctime_ns,
                    ),
                    "Control mutated during read",
                )
                need(
                    len(value) == before.st_size and after.st_nlink == current.st_nlink == 1,
                    "Stable single-link control required",
                )
                observed = (
                    before.st_dev,
                    before.st_ino,
                    before.st_size,
                    before.st_mtime_ns,
                    before.st_ctime_ns,
                    digest(value),
                )
                need(
                    name not in self.observed or self.observed[name] == observed,
                    "Previously observed control mutated",
                )
                self.observed[name] = observed
                self.check()
                return parse(value), file_ref(name, value)
            finally:
                os.close(descriptor)

    def publish(self, name: str, value: Any) -> Json:
        self.filename(name)
        self.check()
        body = encode(value)
        need(
            0 < len(body) <= (MANIFEST_LIMIT if name == "cohort-manifest.json" else LIMIT),
            "Publication byte limit",
        )
        temporary = f".publish-{name}"
        descriptor = os.open(
            temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=self.fd
        )
        try:
            with os.fdopen(descriptor, "wb", closefd=False) as handle:
                handle.write(body)
                handle.flush()
                os.fsync(descriptor)
            self.check()
            os.link(temporary, name, src_dir_fd=self.fd, dst_dir_fd=self.fd, follow_symlinks=False)
            os.unlink(temporary, dir_fd=self.fd)
            os.fsync(self.fd)
            published = os.stat(name, dir_fd=self.fd, follow_symlinks=False)
            need(published.st_nlink == 1, "Published artifact has an unknown alias")
            self.observed[name] = (
                published.st_dev,
                published.st_ino,
                published.st_size,
                published.st_mtime_ns,
                published.st_ctime_ns,
                digest(body),
            )
        finally:
            os.close(descriptor)
        return file_ref(name, body)


def validate_record(value: Any, phase: str, nonce: str, candidate: str, manifest_hash: str) -> Json:
    row = closed(value, COMMON, phase)
    need(row["schema"] == SCHEMA and row["phase"] == phase, "Record phase/schema")
    need(
        row["campaign_nonce"] == nonce
        and row["candidate"] == candidate
        and row["cohort_manifest_sha256"] == manifest_hash,
        "Campaign/source/manifest binding",
    )
    validate_actor(row["actor"])
    closed(row["body"], BODY[phase], f"{phase} body")
    return row


def source_stamp(value: Json) -> Json:
    closed(value, {"entry_id", "source_artifact_id", "instance_id", "atom_ids"}, "source")
    need(
        all(
            type(value[key]) is str and value[key]
            for key in {"entry_id", "source_artifact_id", "instance_id"}
        ),
        "Source identifiers",
    )
    atoms = value["atom_ids"]
    need(
        type(atoms) is list
        and atoms
        and all(integer(item) for item in atoms)
        and len(set(atoms)) == len(atoms),
        "Exact source atom membership",
    )
    return {key: value[key] for key in ("entry_id", "source_artifact_id", "instance_id")} | {
        "atom_count": len(atoms),
        "membership_sha256": digest(json.dumps(atoms, separators=(",", ":")).encode()),
    }


def stamp_key(value: Json) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def scheduler(worker: Any) -> Json:
    value = {
        "property_streak": vars(worker).get("_property_streak"),
        "active_property_streak": vars(worker).get("_active_property_streak"),
    }
    need(all(integer(item) for item in value.values()), "Existing scheduler counters unavailable")
    return value


def raw_json(value: Any) -> Any:
    import base64

    row = closed(value, {"base64", "bytes", "sha256"}, "raw body")
    need(type(row["base64"]) is str and integer(row["bytes"]), "Raw body types")
    try:
        body = base64.b64decode(row["base64"], validate=True)
    except (ValueError, TypeError) as error:
        raise StagingRefusal("Invalid raw body base64") from error
    need(
        base64.b64encode(body).decode() == row["base64"]
        and len(body) == row["bytes"]
        and digest(body) == row["sha256"],
        "Raw body hash/length/base64",
    )
    return parse(body) if body else None


def validate_control(value: Any, *, status: int = 200) -> tuple[Json, Any, Any]:
    row = closed(
        value,
        {
            "id",
            "method",
            "url",
            "requestAtNodeMs",
            "requestBody",
            "status",
            "responseBody",
            "completedAtNodeMs",
            "error",
        },
        "control",
    )
    need(
        integer(row["id"]) and row["id"] > 0 and row["error"] is None and row["status"] == status,
        "Successful complete control",
    )
    need(
        type(row["method"]) is str
        and type(row["url"]) is str
        and finite(row["requestAtNodeMs"])
        and finite(row["completedAtNodeMs"])
        and row["requestAtNodeMs"] <= row["completedAtNodeMs"],
        "Control method/clock",
    )
    return row, raw_json(row["requestBody"]), raw_json(row["responseBody"])


def require_live_expiry(aggregate: Json) -> None:
    need(type(aggregate.get("expires_at")) is str, "Actual lease expiry required")
    try:
        expiry = datetime.fromisoformat(aggregate["expires_at"].replace("Z", "+00:00"))
    except ValueError as error:
        raise StagingRefusal("Malformed actual lease expiry") from error
    need(expiry.tzinfo is not None and expiry > datetime.now(UTC), "Lease expired while parked")


def validate_wave(trigger: Json, arm: Json, entered: Json) -> None:
    from urllib.parse import urlsplit

    _, demand, ack = validate_control(trigger["first_pending_ack"])
    owner = entered["owner_generation_coverage"]
    closed(owner, {"project_id", "consumer_id", "generation", "descriptor_ids"}, "wave authority")
    need(owner["project_id"] == arm["cohort_project_id"], "Wave project")
    need(
        urlsplit(trigger["first_pending_ack"]["url"]).path
        == (
            f"/api/v1/projects/{owner['project_id']}/ligand-properties/consumers/"
            f"{owner['consumer_id']}"
        )
        and trigger["first_pending_ack"]["method"] == "PUT",
        "Exact wave endpoint",
    )
    closed(
        demand, {"scope", "sequence", "active_entry_id", "entries", "descriptor_ids"}, "wave demand"
    )
    need(
        integer(demand["sequence"])
        and demand["sequence"] > 0
        and demand["scope"] == "project_filter"
        and demand["active_entry_id"] is None
        and len(demand["entries"]) == 32,
        "First full inactive wave",
    )
    need(
        demand["entries"] == trigger["accepted_wave"]
        and sorted(demand["descriptor_ids"])
        == sorted(owner["descriptor_ids"])
        == sorted(arm["descriptor_ids"]),
        "Wave members/coverage",
    )
    need(
        ack["project_id"] == owner["project_id"]
        and ack["consumer_id"] == owner["consumer_id"]
        and ack["sequence"] == demand["sequence"]
        and [row["source"] for row in ack["entries"]] == demand["entries"]
        and any(row["status"] == "pending" for row in ack["entries"]),
        "Exact full first pending ACK",
    )
    require_live_expiry(ack)
    need(
        trigger["owner_generation_coverage"] == owner
        and trigger["anchor"] == entered["anchor_live_record"],
        "Trigger producer authority/anchor",
    )
    need(
        integer(trigger["positive_unsettled"]) and trigger["positive_unsettled"] > 0,
        "Prospective unsettled observation",
    )
    bound = {stamp_key(row["target"]["source"]) for row in entered["completed_bindings"]}
    members = [source_stamp(value) for value in demand["entries"]]
    need(
        len({stamp_key(value) for value in members}) == 32
        and bound <= {stamp_key(value) for value in members},
        "Unique accepted wave includes all first bindings",
    )
    expected = [
        value
        for value, stamp in zip(demand["entries"], members, strict=True)
        if stamp_key(stamp) not in bound
    ]
    need(
        expected == trigger["prospective_unbound_members"] and len(expected) == 24,
        "Exact prospective 24 unbound members",
    )


def validate_dto(model: Any, value: Any) -> Any:
    """Use real application DTO validation, also refusing nested unknown keys."""
    from pydantic import BaseModel

    result = model.model_validate_json(json.dumps(value), strict=True)

    def walk(raw: Any, parsed: Any) -> None:
        if isinstance(parsed, BaseModel):
            need(
                type(raw) is dict and set(raw) <= set(type(parsed).model_fields),
                "Unknown application DTO field",
            )
            for key, item in raw.items():
                walk(item, getattr(parsed, key))
        elif isinstance(parsed, list):
            need(type(raw) is list and len(raw) == len(parsed), "Application DTO list shape")
            for item, converted in zip(raw, parsed, strict=True):
                walk(item, converted)
        elif isinstance(parsed, dict):
            need(type(raw) is dict, "Application DTO mapping shape")
            for key, item in raw.items():
                if key in parsed:
                    walk(item, parsed[key])

    walk(value, result)
    return result


def validate_active_history(rows: Any, arm: Json, changed: Json, until: float) -> Json:
    """Protocol lifecycle only; no productive-order reconstruction or SQL."""
    from urllib.parse import parse_qsl, urlsplit

    from neistra_api.ligand_property_schemas import (
        LigandPropertyAggregateRead,
        LigandPropertyConsumerUpdate,
    )

    need(type(rows) is list and rows, "Complete actual App owner history")
    base = f"/api/v1/projects/{arm['active_project_id']}/ligand-properties/consumers"
    owner: str | None = None
    sequence, released = 0, False
    previous: Any = None
    last: Json | None = None
    for index, control in enumerate(rows):
        row, request, response = validate_control(control)
        need(
            row["id"] == index + 1 and row["completedAtNodeMs"] <= until,
            "Complete ordered actual App controls",
        )
        url = urlsplit(row["url"])
        if row["method"] == "POST":
            need(
                url.path == base
                and not url.query
                and request is None
                and (owner is None or released),
                "One actual unreleased App allocation",
            )
            validate_dto(LigandPropertyAggregateRead, response)
            need(
                response["project_id"] == arm["active_project_id"]
                and response["consumer_id"]
                and response["sequence"] == 0
                and response["entries"] == [],
                "Actual App allocation ACK",
            )
            owner, sequence, released, previous = response["consumer_id"], 0, False, None
            continue
        need(owner and url.path == f"{base}/{owner}", "Actual App endpoint/issued owner")
        if row["method"] == "DELETE":
            query = parse_qsl(url.query)
            need(
                len(query) == 1 and query[0][0] == "sequence" and request is None,
                "Exact active retirement request",
            )
            try:
                next_sequence = int(query[0][1])
            except ValueError as error:
                raise StagingRefusal("Malformed active retirement sequence") from error
            need(
                str(next_sequence) == query[0][1]
                and integer(next_sequence)
                and (next_sequence > sequence or (released and next_sequence == sequence)),
                "Active retirement advances actual issued sequence",
            )
            need(
                response == {"consumer_id": owner, "sequence": next_sequence, "released": True},
                "Exact successful active retirement ACK",
            )
            sequence, released, previous = next_sequence, True, None
            continue
        need(row["method"] == "PUT" and not url.query, "Closed actual App owner method")
        validate_dto(LigandPropertyConsumerUpdate, request)
        validate_dto(LigandPropertyAggregateRead, response)
        need(
            request["sequence"] >= sequence and (not released or request["sequence"] > sequence),
            "App reacquisition advances retirement",
        )
        if request["sequence"] == sequence:
            need(request == previous, "Actual equal-sequence App renewal is unchanged")
        need(
            request["active_entry_id"] == arm["initial_active_source"]["entry_id"]
            and request["entries"] in ([arm["initial_active_source"]], [changed]),
            "Only exact initial/changed actual App sources",
        )
        need(
            response["project_id"] == arm["active_project_id"]
            and response["consumer_id"] == owner
            and response["sequence"] == request["sequence"]
            and [entry["source"] for entry in response["entries"]] == request["entries"],
            "Full actual App ACK owner/sequence/source",
        )
        sequence, released, previous, last = request["sequence"], False, request, row
    need(
        last is not None and not released and previous["entries"] == [changed],
        "Current changed-source actual App owner remains acquired at release",
    )
    return cast(Json, last)


def validate_release(body: Json, trigger: Json, arm: Json, entered: Json) -> None:
    from urllib.parse import urlsplit

    from neistra_api.schemas import JobCreate, JobRead, ModelEditCreate, ModelEditRead

    validate_wave(trigger, arm, entered)
    for value in [trigger["node_recorded_ms"], body["node_recorded_ms"]]:
        need(
            finite(value) and arm["node_started_ms"] <= value < arm["node_deadline_ms"],
            "Original Node deadline",
        )
    need(
        trigger["node_recorded_ms"] <= body["node_recorded_ms"], "Release after prospective trigger"
    )
    ordinary, submitted, job = validate_control(body["ordinary_ack"], status=201)
    need(
        ordinary["method"] == "POST"
        and urlsplit(ordinary["url"]).path == f"/api/v1/projects/{arm['active_project_id']}/jobs"
        and submitted["job_type"] == "molweave.demo.structure_statistics"
        and job["project_id"] == arm["active_project_id"],
        "Actual independent ordinary job ACK",
    )
    validate_dto(JobCreate, submitted)
    validate_dto(JobRead, job)
    edit_row, edit, response = validate_control(body["model_edit_response"])
    need(body["model_edit_request"] == edit_row, "Literal edit request/response identity")
    validate_dto(ModelEditCreate, edit)
    parsed = validate_dto(ModelEditRead, response)
    need(
        edit_row["method"] == "POST"
        and urlsplit(edit_row["url"]).path
        == (
            f"/api/v1/projects/{arm['active_project_id']}/entries/"
            f"{arm['initial_active_source']['entry_id']}/model-edits"
        ),
        "Actual edit endpoint",
    )
    need(
        edit["action"] == arm["expected_edit"]
        and edit["expected_artifact_id"] == arm["initial_active_source"]["source_artifact_id"],
        "Expected original-source trusted edit",
    )
    need(
        parsed.applied and response["project"]["id"] == arm["active_project_id"],
        "Applied model-edit project",
    )
    changed = body["new_active_source"]
    source_stamp(changed)
    next_entry = next(
        (entry for entry in response["project"]["entries"] if entry["id"] == changed["entry_id"]),
        None,
    )
    need(
        next_entry is not None
        and changed["entry_id"] == arm["initial_active_source"]["entry_id"]
        and changed["source_artifact_id"] == next_entry["current_artifact_id"]
        and changed["source_artifact_id"] != arm["initial_active_source"]["source_artifact_id"],
        "Genuine new canonical source",
    )
    envelope = closed(
        body["active_put_ack"],
        {"record", "app_history", "bulk_history"},
        "release ACK history envelope",
    )
    active, demand, ack = validate_control(envelope["record"])
    need(
        body["active_put_request"] == active and active["method"] == "PUT",
        "Literal active PUT identity",
    )
    need(
        ack["project_id"] == arm["active_project_id"]
        and ack["consumer_id"]
        and urlsplit(active["url"]).path
        == (
            f"/api/v1/projects/{arm['active_project_id']}/ligand-properties/consumers/"
            f"{ack['consumer_id']}"
        ),
        "Active project/owner endpoint",
    )
    need(
        demand["active_entry_id"] == changed["entry_id"]
        and demand["entries"] == [changed]
        and integer(demand["sequence"])
        and demand["sequence"] > 0
        and ack["sequence"] == demand["sequence"]
        and [row["source"] for row in ack["entries"]] == [changed],
        "Exact new-source full active demand ACK; old renewal refused",
    )
    need(
        sorted(demand["descriptor_ids"]) == sorted(arm["descriptor_ids"]),
        "Actual active effective descriptor coverage",
    )
    require_live_expiry(ack)
    need(
        trigger["node_recorded_ms"]
        <= ordinary["requestAtNodeMs"]
        <= ordinary["completedAtNodeMs"]
        <= edit_row["requestAtNodeMs"]
        <= active["requestAtNodeMs"]
        and edit_row["completedAtNodeMs"] <= body["node_recorded_ms"]
        and active["completedAtNodeMs"] <= body["node_recorded_ms"],
        "Both full real replies precede release; observer body completions have no cross-order",
    )
    first = trigger["first_pending_ack"]
    bulk = envelope["bulk_history"]
    need(
        type(bulk) is list
        and type(envelope["app_history"]) is list
        and active in envelope["app_history"],
        "Complete release histories",
    )
    selected = []
    for index, control in enumerate(bulk):
        row, _request, reply = validate_control(control)
        need(
            row["id"] == index + 1 and row["completedAtNodeMs"] <= body["node_recorded_ms"],
            "Complete ordered bulk history",
        )
        if row["requestAtNodeMs"] >= first["requestAtNodeMs"]:
            need(
                row["method"] == "PUT"
                and row["url"] == first["url"]
                and row["requestBody"] == first["requestBody"],
                "Parked wave replaced or revoked",
            )
            require_live_expiry(reply)
            selected.append(control)
    need(first in selected, "First accepted wave missing at release")
    last_active = validate_active_history(
        envelope["app_history"], arm, changed, body["node_recorded_ms"]
    )
    need(
        last_active["url"] == active["url"] and last_active["requestBody"] == active["requestBody"],
        "Selected new-source ACK agrees with current App acquisition",
    )
    for index, control in enumerate(envelope["app_history"]):
        row, _, _ = validate_control(control)
        need(
            row["id"] == index + 1 and row["completedAtNodeMs"] <= body["node_recorded_ms"],
            "Complete ordered active history",
        )


class FirstBulkTurnGate:
    def __init__(self, recorder: Any, store: Path) -> None:
        need(
            os.environ.get(MODE_ENV) == MODE
            and os.environ.get("NEISTRA_PROPERTY_WORKER_TRACE") == str(recorder.path),
            "Controlled mode requires ordinary trace; untraced activation refused",
        )
        need(
            os.environ.get("NEISTRA_ENTRY_FILTER_CACHE_TRACE") is None,
            "Staging refuses cache profiling",
        )
        self.recorder = recorder
        self.store = store
        self.nonce = os.environ[NONCE_ENV]
        self.candidate = os.environ[CANDIDATE_ENV]
        need(
            len(self.nonce) == 64 and len(self.candidate) == 40,
            "Prospectively frozen campaign identity",
        )
        self.directory: HeldDirectory | None = None
        self.arm: Json | None = None
        self.arm_ref: Json | None = None
        self.manifest_ref: Json | None = None
        self.members: set[str] = set()
        self.decided = False
        self.terminal_attempted = False

    def load_arm(self) -> None:
        if self.directory is None:
            try:
                self.directory = HeldDirectory(self.store)
            except FileNotFoundError:
                return
        # This short worker-domain I/O bound retries only an already-visible
        # exact hard-link publication transient. It is not an experimental
        # observation budget; the original Node deadline and park watchdog stay.
        publication_deadline = time.monotonic() + 0.1
        value = self.directory.read("arm.json", publication_deadline, missing=True)
        if value is None:
            return
        manifest, manifest_ref = self.directory.read("cohort-manifest.json", publication_deadline)  # type: ignore[misc]
        closed(
            manifest,
            {
                "schema",
                "candidate",
                "campaign_nonce",
                "project_id",
                "entries",
                "descriptor_ids",
                "atom_count_each",
            },
            "cohort manifest",
        )
        need(
            manifest["schema"] == "entry-filter-staging-cohort-v1"
            and manifest["candidate"] == self.candidate
            and manifest["campaign_nonce"] == self.nonce
            and manifest["atom_count_each"] == 21,
            "Exact immutable cohort manifest",
        )
        row, self.arm_ref = value
        self.arm = validate_record(row, "arm", self.nonce, self.candidate, manifest_ref["sha256"])[
            "body"
        ]
        self.manifest_ref = manifest_ref
        arm = self.arm
        need(
            arm["manifest"] == manifest_ref
            and arm["cohort_project_id"] == manifest["project_id"]
            and arm["cohort_count"] == len(manifest["entries"]) == 1000,
            "Exact cohort project/count",
        )
        need(
            len(arm["descriptor_ids"]) == len(set(arm["descriptor_ids"])) == 14
            and arm["descriptor_ids"] == manifest["descriptor_ids"],
            "Exact 14-descriptor inventory",
        )
        closed(
            arm["policy"],
            {"maxEntries", "maxAtoms", "pollMs", "releaseRetryMs", "disposeTimeoutMs"},
            "policy",
        )
        need(
            arm["selector"] == "first-productive-cohort-turn"
            and arm["policy"]["maxEntries"] == 32
            and arm["policy"]["maxAtoms"] == 16384
            and arm["policy"]["pollMs"] == 250
            and all(integer(value) and value > 0 for value in arm["policy"].values()),
            "Fixed qualification selector/policy",
        )
        need(
            arm["active_project_id"] != arm["cohort_project_id"]
            and arm["expected_edit"]["operation"] == "atom.element"
            and arm["expected_edit"]["element"] == "N",
            "Independent actual active edit",
        )
        source_stamp(arm["initial_active_source"])
        need(
            finite(arm["node_started_ms"])
            and arm["node_deadline_ms"] == arm["node_started_ms"] + 30000,
            "One original 30-second Node budget",
        )
        stamps = [source_stamp(value) for value in manifest["entries"]]
        need(all(value["atom_count"] == 21 for value in stamps), "Supported21-atom cohort")
        self.members = {stamp_key(value) for value in stamps}
        need(len(self.members) == 1000, "Distinct exact cohort sources")

    def record(self, phase: str, body: Json) -> Json:
        if self.manifest_ref is None:
            raise StagingRefusal("Manifest unavailable")
        return {
            "schema": SCHEMA,
            "phase": phase,
            "campaign_nonce": self.nonce,
            "candidate": self.candidate,
            "cohort_manifest_sha256": self.manifest_ref["sha256"],
            "actor": actor(),
            "body": body,
        }

    def inspect_turn(self, worker: Any, start: int, end: int, before: Json) -> None:
        if self.decided or self.arm is None:
            return
        need(
            self.recorder.context is None and not self.recorder.materializing,
            "Stage must follow original traced cleanup",
        )
        descriptor = os.open(self.recorder.path, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            data = os.pread(descriptor, end - start, start)
            need(
                len(data) == end - start and data.endswith(b"\n"),
                "Literal complete current-turn byte range",
            )
            rows = [parse(line) for line in data.splitlines()]
            relevant = [
                row
                for row in rows
                if row.get("target", {}).get("project_id") == self.arm["cohort_project_id"]
                and row["event"] in {"target_live", "bind_return"}
            ]
            productive = [row for row in relevant if row["event"] == "bind_return"]
            if not productive:
                # Any cohort materialization that purports to work without an
                # actual eight-bind job is the first attempt, not a later fallback.
                materialized = any(
                    row["event"] == "materialize_return"
                    and any(
                        target["project_id"] == self.arm["cohort_project_id"]
                        for target in row.get("admitted", [])
                    )
                    for row in rows
                )
                if not materialized:
                    return
            self.decided = True
            need(
                len(productive) == 8
                and rows[0]["event"] == "turn_begin"
                and rows[-1]["event"] == "turn_end"
                and rows[-1]["worked"] is True
                and rows[-1]["materialize"]["kind"] == "Job",
                "First productive cohort turn must complete an eight-binding Job",
            )
            need(len({row["turn"] for row in rows}) == 1, "Single original delegated turn")
            ends = rows[-1]
            owner = None
            lives = []
            for binding in productive:
                target = binding["target"]
                need(
                    target["active"] is False
                    and stamp_key(target["source"]) in self.members
                    and len(target["consumers"]) == 1,
                    "Inactive exact cohort target and single owner",
                )
                current = {
                    "project_id": target["project_id"],
                    "consumer_id": target["consumers"][0]["id"],
                    "generation": target["consumers"][0]["generation"],
                    "descriptor_ids": target["consumers"][0]["descriptor_ids"],
                }
                need(current == owner or owner is None, "One owner/generation/effective coverage")
                owner = current
                need(
                    sorted(current["descriptor_ids"]) == sorted(self.arm["descriptor_ids"]),
                    "Producer effective descriptor coverage",
                )
                live = next(
                    (
                        row
                        for row in rows
                        if row["record"] < binding["record"]
                        and row["event"] == "target_live"
                        and row["live"] is True
                        and row["target"] == target
                    ),
                    None,
                )
                if live is None:
                    raise StagingRefusal("Genuine earlier live source observation")
                lives.append(live)
            need(
                len({stamp_key(row["target"]["source"]) for row in productive}) == 8,
                "Eight distinct successful first bindings",
            )
            after = scheduler(worker)
            need(
                ends["streak_before"] == before["property_streak"]
                and ends["active_streak_before"] == before["active_property_streak"]
                and ends["streak_after"] == after["property_streak"]
                and ends["active_streak_after"] == after["active_property_streak"],
                "Unchanged traced scheduler snapshots",
            )
            # Hash only the literal fixed producer prefix; future append growth
            # does not invalidate it. No whole-trace parse or source inventory redo.
            prefix = os.pread(descriptor, end, 0)
            need(len(prefix) == end, "Complete parked producer prefix")
        finally:
            os.close(descriptor)
        self.park(
            worker,
            {
                "arm": self.arm_ref,
                "worker_source_pins": {
                    "filename": self.recorder.path.with_suffix(".sources.json").name,
                    **self.source_pin(),
                },
                "producer_prefix": file_ref("worker-turns.jsonl", prefix),
                "turn_byte_range": {"start": start, "end": end},
                "anchor_live_record": min(lives, key=lambda row: row["record"]),
                "anchor_bind_record": min(productive, key=lambda row: row["record"]),
                "turn_end_record": ends,
                "completed_bindings": productive,
                "owner_generation_coverage": owner,
                "scheduler_before": before,
                "scheduler_after": after,
                "delegated_calls": 1,
                "context_closed": True,
            },
        )

    def source_pin(self) -> Json:
        # This is one bounded literal inventory read at the selected park, never
        # recomputation/preparation of production sources or a per-turn operation.
        value = self.recorder.path.with_suffix(".sources.json").read_bytes()
        need(len(value) <= MANIFEST_LIMIT, "Producer source inventory byte limit")
        return {"bytes": len(value), "sha256": digest(value)}

    def park(self, worker: Any, entered: Json) -> None:
        if self.directory is None or self.arm is None or self.manifest_ref is None:
            raise StagingRefusal("Armed held directory")
        directory = self.directory
        entered_ref = directory.publish("entered.json", self.record("entered", entered))
        deadline = time.monotonic() + 30
        trigger_ref = release_ref = abort_ref = None
        outcome, failure = "REFUSED", None
        original_error: BaseException | None = None
        try:
            while True:
                need(time.monotonic() < deadline, "Independent worker park watchdog expired")
                need(
                    self.recorder.context is None
                    and scheduler(worker) == entered["scheduler_after"]
                    and self.recorder.bytes == entered["producer_prefix"]["bytes"],
                    "Counters/context/producer mutated while parked",
                )
                aborted = directory.read("abort.json", deadline, missing=True)
                if aborted:
                    record, abort_ref = aborted
                    validate_record(
                        record, "abort", self.nonce, self.candidate, self.manifest_ref["sha256"]
                    )
                    raise StagingRefusal(
                        "Parent cancelled controlled contention: " + str(record["body"]["reason"])
                    )
                triggered = directory.read("trigger.json", deadline, missing=True)
                released = directory.read("release.json", deadline, missing=True)
                if released:
                    if triggered is None:
                        raise StagingRefusal("Release without trigger")
                    trigger_record, trigger_ref = triggered
                    release_record, release_ref = released
                    trigger = validate_record(
                        trigger_record,
                        "trigger",
                        self.nonce,
                        self.candidate,
                        self.manifest_ref["sha256"],
                    )["body"]
                    release = validate_record(
                        release_record,
                        "release",
                        self.nonce,
                        self.candidate,
                        self.manifest_ref["sha256"],
                    )["body"]
                    need(
                        trigger["arm"] == self.arm_ref
                        and trigger["entered"] == entered_ref
                        and release["trigger"] == trigger_ref,
                        "Immutable phase causality",
                    )
                    validate_release(release, trigger, self.arm, entered)
                    outcome = "RELEASED"
                    break
                time.sleep(min(0.005, max(0, deadline - time.monotonic())))
        except BaseException as error:
            failure = f"{type(error).__name__}: {error}"
            original_error = error
        self.terminal_attempted = True
        try:
            directory.publish(
                "terminal.json",
                self.record(
                    "terminal",
                    {
                        "entered": entered_ref,
                        "trigger": trigger_ref,
                        "release": release_ref,
                        "abort": abort_ref,
                        "outcome": outcome,
                        "scheduler_at_park": entered["scheduler_after"],
                        "scheduler_at_exit": scheduler(worker),
                        "producer_bytes_at_park": entered["producer_prefix"]["bytes"],
                        "producer_bytes_at_exit": self.recorder.bytes,
                        "failure": failure,
                    },
                ),
            )
        except BaseException as retention_error:
            if original_error is not None:
                raise BaseExceptionGroup(
                    "Original stage refusal and terminal retention failure",
                    [original_error, retention_error],
                ) from None
            raise
        if original_error is not None:
            raise original_error

    def install(self) -> None:
        from neistra_api.job_worker import JobWorker

        delegated = JobWorker.run_once
        gate = self

        def run_once(worker: Any) -> Any:
            if not gate.decided and gate.arm is None:
                gate.load_arm()
            start, before = gate.recorder.bytes, scheduler(worker)
            result = delegated(worker)  # Exactly one call to the installed tracer.
            if not gate.decided and gate.arm is None:
                gate.load_arm()  # Arm may have appeared while this original turn ran.
            try:
                gate.inspect_turn(worker, start, gate.recorder.bytes, before)
            except BaseException as error:
                if (
                    gate.directory is not None
                    and gate.manifest_ref is not None
                    and not gate.terminal_attempted
                ):
                    # Honest early refusal: no entered/trigger/release is invented.
                    gate.terminal_attempted = True
                    try:
                        gate.directory.publish(
                            "terminal.json",
                            gate.record(
                                "terminal",
                                {
                                    "entered": None,
                                    "trigger": None,
                                    "release": None,
                                    "abort": None,
                                    "outcome": "REFUSED",
                                    "scheduler_at_park": None,
                                    "scheduler_at_exit": scheduler(worker),
                                    "producer_bytes_at_park": None,
                                    "producer_bytes_at_exit": gate.recorder.bytes,
                                    "failure": f"{type(error).__name__}: {error}",
                                },
                            ),
                        )
                        gate.terminal_attempted = True
                    except BaseException as retention_error:
                        raise BaseExceptionGroup(
                            "Original stage refusal and terminal retention failure",
                            [error, retention_error],
                        ) from None
                raise
            return result

        setattr(JobWorker, run_once.__name__, run_once)
