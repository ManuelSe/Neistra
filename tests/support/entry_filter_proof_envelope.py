"""Retain and join one three-variant proof experiment after actual tool completion.

This narrow consumer never opens the live or retained raw databases. Its SQL uses
fresh separate analysis copies only, after closed-process custody is verified.
Caller-pinned launch/terminal authority remains an external prerequisite, not a
self-certified result. Final committed size is measured; intermediate growth,
cache saturation and application readiness are outside this component.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import importlib
import json
import math
import os
import re
import shutil
import sqlite3
import stat
import sys
from dataclasses import dataclass
from datetime import datetime
from itertools import chain
from pathlib import Path
from types import ModuleType
from typing import Any

from tests.support import entry_filter_campaign as campaign

Json = dict[str, Any]
HEX = re.compile(r"^[0-9a-f]{64}$")
MAX_FILES = 16_384
MAX_BYTES = 256 * 1024 * 1024
MAX_METADATA_BYTES = 8 * 1024 * 1024
ANNOTATION = "NEISTRA_QUALIFICATION_PADDING"
AUTHORITY_SCHEMA = "entry-filter-proof-envelope-authority-v1"
ATTACHMENT_SCHEMA = "entry-filter-campaign-tool-attachment-v1"
NATIVE_SCHEMA = "entry-filter-proof-envelope-native-v1"


def require(condition: object, message: str) -> None:
    campaign.require(condition, message)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def no_duplicates(pairs: list[tuple[str, Any]]) -> Json:
    result: Json = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def exception_record(exception: BaseException) -> Json:
    result: Json = {"type": type(exception).__name__, "message": str(exception)}
    if isinstance(exception, BaseExceptionGroup):
        result["causes"] = [exception_record(child) for child in exception.exceptions]
    return result


def decode(data: bytes | str) -> Any:
    return json.loads(data, object_pairs_hook=no_duplicates)


def read_json(path: Path) -> Any:
    source = campaign.safe_path(path)
    require(source.is_file() and source.stat().st_size <= MAX_METADATA_BYTES,
            "Metadata is missing or oversized")
    return decode(source.read_bytes())


def pinned(reference: Json) -> tuple[Path, bytes]:
    require(set(reference) == {"path", "sha256"}, "Require exact path/hash reference")
    require(isinstance(reference["sha256"], str) and HEX.fullmatch(reference["sha256"]),
            "Invalid reference hash")
    path = campaign.safe_path(reference["path"])
    require(path.is_file() and path.stat().st_size <= MAX_METADATA_BYTES,
            "Pinned reference is missing or oversized")
    body = path.read_bytes()
    require(sha(body) == reference["sha256"], f"Pinned body differs: {path}")
    return path, body


def disjoint(left: Path, right: Path) -> bool:
    return not (left.is_relative_to(right) or right.is_relative_to(left))


def validate_terminal(authority: Json, attachment: Json, terminal: Json) -> None:
    require(attachment.get("schema") == ATTACHMENT_SCHEMA, "Unknown launch attachment")
    for field in ("candidate", "root", "run_root", "campaign_dir", "store"):
        require(attachment.get(field) == authority[field], f"Launch {field} differs")
    session = attachment["tool_session_id"]
    require(type(session) is int and session > 0, "Actual tool session is required")
    expected = attachment["terminal_call"]
    require(expected["tool"] == "tools.write_stdin", "Wrong terminal tool")
    require(type(expected["arguments"]["session_id"]) is int
            and expected["arguments"]["session_id"] == session, "Launch session differs")
    require(expected["arguments"].get("chars", "") == "", "Terminal call wrote input")
    require(terminal.get("tool") == expected["tool"]
            and terminal.get("arguments") == expected["arguments"]
            and type(terminal["arguments"]["session_id"]) is int, "Terminal call differs")
    result = terminal["result"]
    require(isinstance(result, dict) and type(result.get("exit_code")) is int
            and result["exit_code"] == 0 and "session_id" not in result,
            "Actual integer outer exit0 without continuing session is required")
    require(datetime.fromisoformat(attachment["observed_utc"])
            < datetime.fromisoformat(terminal["observed_utc"]),
            "Live launch attachment must precede terminal observation")
    process = attachment["process"]
    require(process["state"] in {"R", "S", "D", "T", "t", "I", "W", "P"},
            "Launch attachment did not observe a live coordinator")
    for field in ("pid", "uid", "session", "start_ticks"):
        require(type(process[field]) is int and process[field] >= 0,
                f"Invalid observed process {field}")
    require(process["pid"] > 0 and HEX.fullmatch(process["command_sha256"]),
            "Observed launch identity is incomplete")
    command = attachment["command"]
    argv = command["argv"]
    require(command["cwd"] == authority["root"] and len(argv) == 10,
            "Actual coordinator command/cwd differs")
    require(argv[1:6] == ["-B", "-m", "tests.support.entry_filter_campaign",
                            "--root", authority["root"]]
            and argv[6] == "--recipe" and argv[8:] == ["--candidate", authority["candidate"]],
            "Actual coordinator command does not match the candidate")
    require(sha(b"\0".join(part.encode() for part in argv) + b"\0")
            == process["command_sha256"], "Observed command hash differs")


def validate_paths(root: Path, run: Path, selected: Path, store: Path, output: Path) -> None:
    for path in (root, run, selected, store):
        campaign.safe_path(path)
        require(path.is_dir(), "Input directory is missing")
    campaign.safe_path(output, exists=False)
    require(not output.exists() and output.parent.is_dir(), "Require never-used output")
    require(run.is_relative_to(root / ".issue-11-evidence")
            and selected.parent == run and store == selected / "store",
            "Run/campaign/store ownership differs")
    # Runtime custody is deliberately outside the checkout. This prevents both
    # self-capture and any mutation of original source/store/evidence ancestors.
    for source in (root, run, selected, store):
        require(disjoint(source, output), "Output overlaps original source or evidence")


def validate_authority(path: Path, expected_sha256: str, root: Path,
                       run: Path, selected: Path, store: Path) -> tuple[Json, Json]:
    require(HEX.fullmatch(expected_sha256), "Expected caller authority hash is required")
    authority_path = campaign.safe_path(path)
    require(authority_path.is_file() and authority_path.stat().st_size <= MAX_METADATA_BYTES,
            "Authority metadata is missing or oversized")
    body = authority_path.read_bytes()
    require(sha(body) == expected_sha256, "Caller authority hash differs")
    authority = decode(body)
    require(isinstance(authority, dict) and authority.get("schema") == AUTHORITY_SCHEMA,
            "Unknown proof-envelope authority")
    require(re.fullmatch(r"[0-9a-f]{40}", authority["candidate"]),
            "Exact candidate commit is required")
    for field, value in (("root", root), ("run_root", run),
                         ("campaign_dir", selected), ("store", store)):
        require(authority[field] == str(value), f"Caller {field} differs")
    _, attachment_body = pinned(authority["launch_attachment"])
    _, terminal_body = pinned(authority["terminal"])
    attachment = decode(attachment_body)
    validate_terminal(authority, attachment, decode(terminal_body))
    execution_path, execution_body = pinned(authority["execution"])
    require(execution_path == run / "execution.json", "Wrong run execution record")
    execution = decode(execution_body)
    require(execution["schema"] == "entry-filter-fresh-campaign-result-v1"
            and execution["candidate"] == authority["candidate"]
            and execution["complete"] is True and execution["pass"] is True
            and execution["source_unchanged"] is True, "Incomplete coordinator campaign")
    require(datetime.fromisoformat(execution["started_utc"])
            <= datetime.fromisoformat(attachment["observed_utc"])
            < datetime.fromisoformat(execution["finished_utc"]),
            "Attachment was not observed during the actual campaign")
    lineage = read_json(run / "coordinator-lineage.json")
    require(lineage, "Original coordinator lineage is absent")
    for field in ("pid", "uid", "session", "start_ticks", "command_sha256"):
        require(lineage[0][field] == attachment["process"][field],
                "Live attachment does not match the original coordinator lineage")
    original_recipe = campaign.safe_path(attachment["command"]["argv"][7])
    require(campaign.fingerprint(original_recipe) == execution["recipe"]
            and read_json(original_recipe) == read_json(run / "recipe.json"),
            "Actual launch recipe identity differs")
    source_path, source_body = pinned(authority["source_catalogue"])
    require(source_path == run / "source-before.json", "Wrong source catalogue")
    sources = decode(source_body)
    require(isinstance(sources, dict) and sources == read_json(run / "source-after.json")
            and sources == campaign.source_inventory(root), "Source catalogue drifted")
    require(read_json(run / "guidance-hashes-before.json")
            == read_json(run / "guidance-hashes-after.json") == campaign.guidance_hashes(root),
            "Guidance hashes drifted")
    result = read_json(selected / "campaign.json")
    require(result["pass"] is True and result["positive_closed"] is True
            and result["raw_retained"] is True, "Selected campaign did not close normally")
    require(sum(row == result for row in execution["campaigns"]) == 1,
            "Selected campaign is not uniquely retained in the run")
    require(result["campaign"]["id"] == selected.name
            and result["campaign"]["file"] == "proof-envelope.spec.ts",
            "Wrong selected native family")
    native_path, native_body = pinned(authority["native_evidence"])
    require(native_path.is_relative_to(selected / "native/output"),
            "Native evidence belongs to another campaign")
    native = decode(native_body)
    require(native.get("schema") == NATIVE_SCHEMA and native["nativeWorkflow"] == "PASS"
            and native["finalCommittedJoin"] == "PENDING" and not native["failures"],
            "Incomplete native public-producer evidence")
    require(native["run"]["dataDirectory"] == str(store)
            and native["run"]["runner"] == result["campaign"]["project"]
            and native["run"]["exactTitle"] == result["campaign"]["title_path"][-1],
            "Native run binding differs")
    return authority, sources


def file_identity(path: Path) -> Json:
    campaign.safe_path(path)
    before = path.stat()
    require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1,
            "Only unaliased regular files may enter custody")
    value = campaign.fingerprint(path)
    after = path.stat()
    identity = (before.st_dev, before.st_ino, before.st_mode, before.st_size,
                before.st_mtime_ns, before.st_nlink)
    require(identity == (after.st_dev, after.st_ino, after.st_mode, after.st_size,
                         after.st_mtime_ns, after.st_nlink), "File changed while reading")
    return {**value, "device": before.st_dev, "inode": before.st_ino,
            "mode": before.st_mode, "mtime_ns": before.st_mtime_ns, "links": before.st_nlink}


def regular_tree(directory: Path) -> list[Path]:
    campaign.safe_path(directory)
    require(directory.is_dir(), "Required retained tree is absent")
    files: list[Path] = []
    for index, path in enumerate(directory.rglob("*")):
        require(index < 2 * MAX_FILES, "Unexpected filesystem entry count")
        campaign.safe_path(path)
        require(path.is_dir() or path.is_file(), "Unexpected filesystem object")
        if path.is_file():
            files.append(path)
            require(len(files) <= MAX_FILES, "Unexpected file count")
    return sorted(files)


def selected_files(run: Path, selected: Path, store: Path) -> dict[str, Path]:
    result = {f"store/{path.relative_to(store)}": path
              for path in campaign.database_files(store)}
    for relative in ("artifacts/sha256", "cache/ligand-properties-v1/artifacts/sha256"):
        for path in regular_tree(store / relative):
            artifact_relative = path.relative_to(store / relative)
            require(len(artifact_relative.parts) == 2
                    and re.fullmatch(r"[0-9a-f]{2}", artifact_relative.parts[0])
                    and HEX.fullmatch(artifact_relative.parts[1])
                    and artifact_relative.parts[1].startswith(artifact_relative.parts[0]),
                    "Unexpected immutable artifact path")
            require(campaign.fingerprint(path)["sha256"] == artifact_relative.name,
                    "Immutable artifact bytes differ from their address")
            result[f"store/{path.relative_to(store)}"] = path
    for path in regular_tree(store / "qualification"):
        result[f"store/{path.relative_to(store)}"] = path
    for name in ("source-before.json", "source-after.json", "source-before.zip", "recipe.json",
                 "execution.json", "guidance-hashes-before.json", "guidance-hashes-after.json",
                 "coordinator-lineage.json"):
        result[f"run/{name}"] = campaign.safe_path(run / name)
    for name in ("campaign.json", "controlled-environment.json", "raw-copy.json",
                 "closure-before-copy.json", "closure-after-copy.json", "preflight.json"):
        result[f"campaign/{name}"] = campaign.safe_path(selected / name)
    for phase in ("inventory", "native"):
        for path in regular_tree(selected / phase):
            result[f"campaign/{phase}/{path.relative_to(selected / phase)}"] = path
    require(0 < len(result) <= MAX_FILES, "Unexpected retained file count")
    return dict(sorted(result.items()))


def selected_directories(selected: Path, store: Path) -> dict[str, Path]:
    result: dict[str, Path] = {}
    trees = {
        "store/artifacts/sha256": store / "artifacts/sha256",
        "store/cache/ligand-properties-v1/artifacts/sha256":
            store / "cache/ligand-properties-v1/artifacts/sha256",
        "store/qualification": store / "qualification",
        "campaign/inventory": selected / "inventory",
        "campaign/native": selected / "native",
    }
    for prefix, root in trees.items():
        for index, path in enumerate(chain([root], root.rglob("*"))):
            require(index < 2 * MAX_FILES, "Unexpected directory entry count")
            campaign.safe_path(path)
            if path.is_dir():
                suffix = path.relative_to(root)
                name = prefix if suffix == Path(".") else prefix + "/" + str(suffix)
                result[name] = path
                require(len(result) <= MAX_FILES, "Unexpected retained directory count")
    return dict(sorted(result.items()))


def directory_identities(paths: dict[str, Path]) -> Json:
    result: Json = {}
    for name, path in paths.items():
        campaign.safe_path(path)
        value = path.stat()
        require(stat.S_ISDIR(value.st_mode), "Expected directory disappeared")
        result[name] = {"device": value.st_dev, "inode": value.st_ino,
                        "mode": value.st_mode, "mtime_ns": value.st_mtime_ns,
                        "links": value.st_nlink}
    return result


def retained_directories(root: Path) -> dict[str, Path]:
    result: dict[str, Path] = {}
    for index, path in enumerate(chain([root], root.rglob("*"))):
        require(index < 2 * MAX_FILES, "Unexpected retained directory entry count")
        campaign.safe_path(path)
        if path.is_dir():
            result[str(path.relative_to(root))] = path
            require(len(result) <= MAX_FILES, "Unexpected retained directory count")
    return result


@dataclass(frozen=True)
class Custody:
    root: Path
    run: Path
    selected: Path
    store: Path
    output: Path
    retained: Path
    originals: dict[str, Path]
    original_inventory: Json
    copied_inventory: Json
    original_directories: Json
    copied_directories: Json
    authority: Json
    authority_path: Path
    sources: Json


def authority_files(authority: Json, path: Path) -> dict[str, Path]:
    result = {"authority/authority.json": campaign.safe_path(path)}
    for name in ("launch_attachment", "terminal", "native_evidence"):
        result[f"authority/{name}.json"] = pinned(authority[name])[0]
    attachment = read_json(result["authority/launch_attachment.json"])
    result["authority/original-launch-recipe.json"] = campaign.safe_path(
        attachment["command"]["argv"][7])
    return result


def inspect_owned_closure(root: Path, run: Path, selected: Path, store: Path,
                          authority: Json) -> Json:
    recipe = read_json(run / "recipe.json")
    unrelated = campaign.load_unrelated_proof(recipe.get("unrelated_process_proof"),
                                               read_json(run / "execution.json")["started_utc"])
    children = [campaign.ProcessIdentity(**row)
                for row in read_json(selected / "campaign.json")["children"]]
    # The live postclosure consumer has its own explicitly observed lineage; the
    # original coordinator must be terminal, never exempted as though still alive.
    require(authority["candidate"], "Missing candidate authority")
    return campaign.inspect_closure([run, selected, store], tuple(recipe["ports"].values()),
                                    children, campaign.coordinator_lineage(), unrelated)


def inventory(paths: dict[str, Path]) -> Json:
    result = {name: file_identity(path) for name, path in paths.items()}
    require(sum(value["bytes"] for value in result.values()) <= MAX_BYTES,
            "This small experiment exceeded its retention budget")
    return result


def copy_file(source: Path, target: Path, identity: Json) -> Json:
    campaign.safe_path(target, exists=False)
    target.parent.mkdir(parents=True, exist_ok=True)
    campaign.safe_path(target, exists=False)
    with source.open("rb") as original, target.open("xb") as copied:
        shutil.copyfileobj(original, copied, 1024 * 1024)
        copied.flush()
        os.fsync(copied.fileno())
    shutil.copystat(source, target)
    actual = file_identity(target)
    require((actual["device"], actual["inode"]) != (identity["device"], identity["inode"]),
            "Raw custody must be an actual independent copy")
    require((actual["bytes"], actual["sha256"]) == (identity["bytes"], identity["sha256"]),
            "Retained bytes differ")
    return actual


def verify_custody(custody: Custody) -> None:
    require(custody.retained == custody.output / "retained"
            and disjoint(custody.retained, custody.store)
            and disjoint(custody.output, custody.root), "Custody overlaps original data")
    require({**selected_files(custody.run, custody.selected, custody.store),
             **authority_files(custody.authority, custody.authority_path)} == custody.originals,
            "Original inventory changed")
    require(inventory(custody.originals) == custody.original_inventory,
            "Original file identities changed")
    require(directory_identities(selected_directories(custody.selected, custody.store))
            == custody.original_directories, "Original directory inventory changed")
    actual = {name: custody.retained / name for name in custody.copied_inventory}
    require(regular_tree(custody.retained) == sorted(actual.values()),
            "Retained inventory changed")
    require(inventory(actual) == custody.copied_inventory, "Retained file identities changed")
    require(directory_identities(retained_directories(custody.retained))
            == custody.copied_directories, "Retained directory inventory changed")
    require(campaign.source_inventory(custody.root) == custody.sources,
            "Scientific/campaign source drifted")


def retain(root: Path, run: Path, selected: Path, store: Path, output: Path,
           authority: Json, sources: Json, authority_path: Path) -> Custody:
    before = inspect_owned_closure(root, run, selected, store, authority)
    originals = {**selected_files(run, selected, store),
                 **authority_files(authority, authority_path)}
    original_inventory = inventory(originals)
    directories = selected_directories(selected, store)
    original_directories = directory_identities(directories)
    output.mkdir()
    campaign.save(output / "closure-before-copy.json", before)
    retained = output / "retained"
    retained.mkdir()
    for name in directories:
        (retained / name).mkdir(parents=True, exist_ok=True)
    copied_inventory = {name: copy_file(path, retained / name, original_inventory[name])
                        for name, path in originals.items()}
    for name, path in reversed(list(directories.items())):
        shutil.copystat(path, retained / name)
    copied_directories = directory_identities(retained_directories(retained))
    custody = Custody(root, run, selected, store, output, retained, originals,
                      original_inventory, copied_inventory, original_directories,
                      copied_directories, authority, authority_path, sources)
    verify_custody(custody)
    after = inspect_owned_closure(root, run, selected, store, authority)
    campaign.save(output / "closure-after-copy.json", after)
    campaign.save(output / "custody.json", {
        "schema": "entry-filter-proof-envelope-custody-v1",
        "originals": {name: {"path": str(originals[name]), **value}
                      for name, value in original_inventory.items()},
        "copies": copied_inventory, "raw_sql_performed": False,
        "original_directories": original_directories,
        "copied_directories": copied_directories,
        "sidecar_presence": [{"database": name,
                              "wal": name + "-wal" in originals,
                              "shm": name + "-shm" in originals}
                             for name in originals
                             if name.endswith((".db", ".sqlite", ".sqlite3"))],
    })
    return custody


def analysis_database(custody: Custody) -> Path:
    verify_custody(custody)
    analysis = custody.output / "analysis"
    require(not analysis.exists() and disjoint(analysis, custody.retained)
            and disjoint(analysis, custody.store), "Analysis path overlaps or already exists")
    primary = "store/neistra.db"
    require(primary in custody.copied_inventory, "Expected primary database is absent")
    analysis.mkdir()
    copied: Json = {}
    for name in (primary, primary + "-wal", primary + "-shm"):
        if name in custody.copied_inventory:
            copied[name] = copy_file(custody.retained / name,
                                     analysis / Path(name).name,
                                     custody.copied_inventory[name])
    campaign.save(analysis / "copy-provenance.json", {
        "source": str(custody.retained), "files": copied,
        "sql_allowed_only_under": str(analysis),
    })
    verify_custody(custody)
    return analysis / "neistra.db"


def scientific_equal(actual: Json, expected: Json, definitions: list[Json]) -> None:
    require(type(actual["schema_version"]) is int and actual["schema_version"] == 1,
            "Scientific schema identity requires integer1")
    require(actual["contains_formally_charged_atoms"] is None
            or type(actual["contains_formally_charged_atoms"]) is bool,
            "Atomic charge presence requires explicit boolean or unknown")
    fields = ("schema_version", "input_hash", "implementation_version", "library_version",
              "policy_version", "model_status", "model_reason", "provenance",
              "contains_formally_charged_atoms", "coverage")
    require(all(actual[field] == expected[field] for field in fields),
            "Scientific report identity/coverage differs")
    require(actual["model_status"] == "qualified", "Unsupported molecular model")
    require([value["descriptor_id"] for value in actual["values"]]
            == [value["descriptor_id"] for value in expected["values"]],
            "Descriptor order differs")
    by_id = {definition["id"]: definition for definition in definitions}
    for value, other in zip(actual["values"], expected["values"], strict=True):
        require(value["status"] == other["status"] and value["reason"] == other["reason"],
                "Descriptor outcome differs")
        if value["status"] != "ready":
            require(value["value"] is None and other["value"] is None, "Missing is not zero")
            continue
        left, right = value["value"], other["value"]
        require(type(left) in {int, float} and type(right) in {int, float}
                and math.isfinite(left) and math.isfinite(right), "Nonfinite descriptor value")
        if by_id[value["descriptor_id"]]["value_type"] == "integer":
            require(type(left) is int and type(right) is int and left == right,
                    "Integer descriptor differs")
        else:
            require(abs(left - right) <= 1e-10, "Float descriptor exceeds abs1e-10/rel0")


def expected_envelope(payload: Json, fingerprints: set[str], report: Json,
                      definitions: list[Json]) -> None:
    require(set(payload) == {"schema_version", "report", "semantic_fingerprints"}
            and type(payload["schema_version"]) is int and payload["schema_version"] == 1,
            "Malformed sealed envelope")
    actual = payload["semantic_fingerprints"]
    require(isinstance(actual, list) and len(actual) == 3 and len(set(actual)) == 3
            and set(actual) == fingerprints, "Sealed proof associations are not exactly three")
    scientific_equal(payload["report"], report, definitions)


def retained_native_path(custody: Custody, original: str) -> Path:
    source = campaign.safe_path(original)
    require(source.is_relative_to(custody.selected / "native"), "Foreign native byte locator")
    name = "campaign/native/" + str(source.relative_to(custody.selected / "native"))
    require(name in custody.copied_inventory, "Native body omitted from custody")
    return custody.retained / name


def validate_trace(custody: Custody) -> tuple[list[Json], Json]:
    trace = custody.retained / "store/qualification/worker-turns.jsonl"
    body = trace.read_bytes()
    require(0 < len(body) <= 128 * 1024 * 1024 and body.endswith(b"\n"),
            "Full trace bytes are incomplete")
    require(not list(trace.parent.glob("*.incomplete.json")), "Worker trace is incomplete")
    lines = body.splitlines()
    records = [decode(line) for line in lines]
    header = records[0]
    require(header["event"] == "header" and header["format_version"] == 1
            and header["data_dir"] == str(custody.store)
            and header["database"] == str(custody.store / "neistra.db"), "Wrong trace binding")
    caps = {"bytes": 128 * 1024 * 1024, "records": 200_000,
            "turns": 100_000, "record_bytes": 256 * 1024}
    require(header["caps"] == caps, "Trace limits differ")
    for index, row in enumerate(records):
        require(row["record"] == index + 1 and len(lines[index]) + 1 <= caps["record_bytes"]
                and row["event"] != "turn_error", "Trace numbering/record/error differs")
        require(type(row["epoch_us"]) is int and int(row["monotonic_ns"]) >= 0,
                "Trace clock is invalid")
        require(row["turn"] is None or (type(row["turn"]) is int
                and 0 < row["turn"] <= caps["turns"]), "Trace turn is invalid")
    require(len(records) <= caps["records"], "Trace record cap exceeded")
    source_name = header["sources"]
    require(isinstance(source_name, str) and Path(source_name).name == source_name,
            "Trace source-map path escapes custody")
    sources = read_json(trace.parent / source_name)
    encoded = json.dumps(sources, sort_keys=True, separators=(",", ":")).encode()
    require(len(sources) == header["source_count"] and sha(encoded) == header["source_digest"],
            "Trace source catalogue differs")
    require(all(custody.sources.get(name) == digest for name, digest in sources.items()),
            "Worker sources differ from full campaign catalogue")
    return records, {"bytes": len(body), "sha256": sha(body), "records": len(records),
                     "source_digest": header["source_digest"]}


def read_artifact(connection: sqlite3.Connection, custody: Custody, evidence: Json) -> bytes:
    rows = connection.execute("SELECT * FROM artifacts WHERE id=?", (evidence["id"],)).fetchall()
    require(len(rows) == 1, "Missing or duplicate artifact row")
    row = dict(rows[0])
    require(isinstance(row["sha256"], str) and HEX.fullmatch(row["sha256"]),
            "Artifact digest is not a content address")
    require(row["sha256"] == evidence["sha256"] and row["size"] == evidence["bytes"],
            "Artifact row differs from native bytes")
    expected = f"artifacts/sha256/{row['sha256'][:2]}/{row['sha256']}"
    require(row["relative_path"] == expected, "Artifact path differs from its address")
    body = (custody.retained / "store" / expected).read_bytes()
    require(len(body) == row["size"] and sha(body) == row["sha256"], "Artifact bytes differ")
    require(retained_native_path(custody, evidence["retainedPath"]).read_bytes() == body,
            "Downloaded and committed artifact bodies differ")
    return body


def public_responses(custody: Custody, native: Json) -> list[tuple[Json, Json]]:
    responses: list[tuple[Json, Json]] = []
    require(native["allocationAttempts"]
            and all(row["acknowledged"] is True and row["error"] is None
                    for row in native["allocationAttempts"]), "Allocation is unconfirmed")
    require(len(native["allocationAttempts"]) == 3 and len(native["consumers"]) == 3,
            "Experiment requires exactly three issued consumers")
    for record in native["traffic"]:
        require(record.get("error") is None and type(record.get("status")) is int
                and 200 <= record["status"] < 300, "Public request failed")
        body = retained_native_path(custody, record["responsePath"]).read_bytes()
        require(len(body) == record["responseBytes"] and sha(body) == record["responseSha256"],
                "Retained public response bytes differ")
        parsed = decode(body)
        require(isinstance(parsed, dict), "Public response is not an object")
        responses.append((record, parsed))
    return responses


def public_source_proof(native: Json, variant: Json, owner: Json,
                        responses: list[tuple[Json, Json]]) -> None:
    path = f"/api/v1/projects/{native['projectId']}/ligand-properties"
    source = variant["source"]
    coverage = variant["report"]["coverage"]
    allocation = [(record, body) for record, body in responses
                  if record["method"] == "POST" and record["path"] == path + "/consumers"
                  and body.get("consumer_id") == owner["id"]]
    require(len(allocation) == 1 and type(allocation[0][1]["sequence"]) is int
            and allocation[0][1]["sequence"] == 0,
            "Public allocation does not establish the issued owner")
    demands = [(record, body) for record, body in responses
               if record["method"] == "PUT"
               and record["path"] == path + "/consumers/" + owner["id"]]
    require(demands, "Actual public demand is absent")
    for record, body in demands:
        request = record["request"]
        require(type(request["sequence"]) is int
                and request == {"sequence": 1, "entries": [source], "descriptor_ids": coverage,
                            "scope": "project_filter", "active_entry_id": None},
                "Demand source/body or sequence differs")
        require(body["consumer_id"] == owner["id"] and type(body["sequence"]) is int
                and body["sequence"] == 1 and body["project_id"] == native["projectId"],
                "Demand acknowledgement differs")
    releases = [(record, body) for record, body in responses
                if record["method"] == "DELETE"
                and record["path"] == path + "/consumers/" + owner["id"] + "?sequence=2"]
    require(len(releases) == 1 and releases[0][1]
            == {"consumer_id": owner["id"], "sequence": 2, "released": True}
            and type(releases[0][1]["sequence"]) is int,
            "Exact higher public DELETE acknowledgement is missing")
    reads = [body for record, body in responses
             if record["phase"] == "qualified-" + variant["label"]
             and record["method"] == "POST" and record["path"] == path + "/read"]
    require(any(body["project_id"] == native["projectId"]
                and any(row["source"] == source and row["status"] == "ready"
                        and row["report"] == variant["report"] for row in body["entries"])
                for body in reads), "Retained actual READ did not return this exact report")


def frozen_variant(custody: Custody, native: Json, variant: Json, original: bytes) -> None:
    frozen = native["frozen"]
    directory = custody.root / "tests/fixtures/ligand-properties-performance/editable"
    require(frozen["filename"] == "paired-chromium-10.sdf"
            and frozen["id"] == "paired-chromium-10", "Wrong frozen fixture")
    base = (directory / frozen["filename"]).read_bytes()
    require(len(base) == frozen["bytes"] and sha(base) == frozen["sha256"],
            "Frozen fixture differs")
    require(sha((directory / "manifest.json").read_bytes()) == frozen["manifestSha256"],
            "Frozen manifest differs")
    boundary = base.rfind(b"$$$$")
    require(boundary > 0 and base[boundary + 4:].strip() == b""
            and b"$$$$" not in base[:boundary] and ANNOTATION.encode() not in base,
            "Frozen single-record delimiter differs")
    require(variant["annotation"] == "proof-variant-" + variant["label"],
            "Unexpected nonstructural annotation")
    expected = (base[:boundary] + f"\n>  <{ANNOTATION}>\n".encode()
                + variant["annotation"].encode() + b"\n\n$$$$\n")
    require(original == expected, "Original differs beyond the one short SD annotation")
    end = base.find(b"\nM  END\n")
    require(end >= 0 and variant["ctabSha256"] == sha(base[:end + len(b"\nM  END\n")]),
            "Frozen CTAB differs")


def loaded_from(module: ModuleType, expected: Path) -> None:
    filename = module.__file__
    require(isinstance(filename, str), "Loaded module has no source location")
    if not isinstance(filename, str):
        raise campaign.Refusal("Loaded module has no source location")
    require(Path(filename).resolve() == expected, "Module loaded from another checkout")


@dataclass(frozen=True)
class CurrentEntryAuthority:
    project_id: str
    source: Json
    original_artifact_id: str
    designation: Json
    source_key: str


def committed_source_identity(entry: Json, project_id: str, variant: Json,
                              service: ModuleType) -> CurrentEntryAuthority:
    """Use the actual committed row as authority, never a historical capture alone."""
    require(isinstance(project_id, str) and project_id
            and entry["project_id"] == project_id
            and entry["id"] == variant["source"]["entry_id"],
            "Committed entry/project identity changed")
    require(entry["current_artifact_id"] == variant["current"]["id"]
            == variant["source"]["source_artifact_id"],
            "Committed current artifact changed")
    original = entry["original_artifact_id"]
    require(isinstance(original, str) and original
            and original == variant["original"]["id"],
            "Committed original artifact changed")
    raw = decode(entry["ligand_designation"])
    require(isinstance(raw, dict) and type(raw.get("schema_version")) is int
            and raw["schema_version"] == 1 and raw.get("status") == "resolved",
            "Committed designation is not resolved")
    require(raw.get("source_artifact_id") == entry["current_artifact_id"]
            and raw.get("instance_id") == variant["source"]["instance_id"],
            "Committed designation source or instance changed")
    members = raw.get("atom_ids")
    require(isinstance(members, list) and members
            and all(type(member) is int and member > 0 for member in members),
            "Committed designation requires exact positive integer membership")
    require(members == sorted(set(members)) and members == variant["source"]["atom_ids"],
            "Committed designation membership changed")
    designation = service.LigandDesignationV1.model_validate(raw)
    current_source = service.LigandPropertySource.model_validate({
        "entry_id": entry["id"], "source_artifact_id": entry["current_artifact_id"],
        "instance_id": designation.instance_id, "atom_ids": members,
    })
    native_source = service.LigandPropertySource.model_validate(variant["source"])
    current = current_source.model_dump(mode="json")
    require(current == native_source.model_dump(mode="json"),
            "Committed source differs from qualified native source")
    # Reuse the production pure identity helper. No service or database owner is
    # constructed, and original identity comes from the current committed entry.
    key = service.source_key(current_source, original)
    require(isinstance(key, str) and HEX.fullmatch(key), "Invalid current source key")
    return CurrentEntryAuthority(project_id, current, original,
                                 designation.model_dump(mode="json"), key)


def committed_binding(binding: Json, current: CurrentEntryAuthority, input_hash: str) -> None:
    require(binding["entry_id"] == current.source["entry_id"]
            and binding["input_hash"] == input_hash
            and decode(binding["source"]) == current.source
            and binding["source_key"] == current.source_key,
            "Committed binding does not match the recomputed current source authority")


def join(custody: Custody, native: Json) -> Json:
    # Copy first. This is the only sqlite3.connect call in the module, and its
    # argument is derived internally from the fresh analysis directory.
    database = analysis_database(custody)
    records, trace = validate_trace(custody)
    variants = native["variants"]
    require(len(variants) == 3 and [row["label"] for row in variants] == ["A", "B", "C"],
            "Require exactly the three ordered variants")
    require(native["annotationField"] == ANNOTATION, "Wrong annotation field")
    for role in ("original", "current"):
        require(len({row[role]["id"] for row in variants}) == 3
                and len({row[role]["sha256"] for row in variants}) == 3
                and len({row[role]["bytes"] for row in variants}) == 1,
                "Variant artifact identities/sizes are not distinct and equal-length")
    require(len({row["report"]["input_hash"] for row in variants}) == 1,
            "Variants did not qualify one scientific input")
    for package in ("packages/neistra_core/src", "apps/api/src"):
        sys.path.insert(0, str(custody.root / package))
    identity_module = importlib.import_module("neistra_api.ligand_property_identity")
    loaded_from(identity_module,
                custody.root / "apps/api/src/neistra_api/ligand_property_identity.py")
    raw_fingerprint = identity_module.raw_source_fingerprint
    report_module = importlib.import_module("neistra_core.ligand_properties.models")
    cache_module = importlib.import_module("neistra_api.ligand_property_cache")
    registry_module = importlib.import_module("neistra_core.ligand_properties.registry")
    service_module = importlib.import_module("neistra_api.ligand_property_service")
    source_module = importlib.import_module("neistra_api.ligand_property_schemas")
    designation_module = importlib.import_module("neistra_core.ligands.models")
    loaded_from(report_module, custody.root
                / "packages/neistra_core/src/neistra_core/ligand_properties/models.py")
    loaded_from(cache_module, custody.root / "apps/api/src/neistra_api/ligand_property_cache.py")
    loaded_from(registry_module, custody.root
                / "packages/neistra_core/src/neistra_core/ligand_properties/registry.py")
    loaded_from(service_module,
                custody.root / "apps/api/src/neistra_api/ligand_property_service.py")
    loaded_from(source_module,
                custody.root / "apps/api/src/neistra_api/ligand_property_schemas.py")
    loaded_from(designation_module,
                custody.root / "packages/neistra_core/src/neistra_core/ligands/models.py")
    require(service_module.LigandPropertySource is source_module.LigandPropertySource
            and service_module.LigandDesignationV1 is designation_module.LigandDesignationV1,
            "Current source/designation validators were rebound")
    require((native["registry"]["implementation_version"], native["registry"]["policy_version"],
             native["registry"]["library_version"])
            == (registry_module.IMPLEMENTATION_VERSION, registry_module.POLICY_VERSION,
                registry_module.LIBRARY_VERSION), "Registry method/library identities differ")
    fingerprints: set[str] = set()
    selected_captures: list[Json] = []
    input_hash = variants[0]["report"]["input_hash"]
    definitions = native["registry"]["definitions"]
    require(len(definitions) == 14, "Descriptor registry differs")
    responses = public_responses(custody, native)
    connection = sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    original_error: BaseException | None = None
    try:
        connection.execute("PRAGMA query_only=ON")
        entries = connection.execute("SELECT * FROM structure_entries WHERE project_id=?",
                                     (native["projectId"],)).fetchall()
        require({row["id"] for row in entries} == {row["source"]["entry_id"] for row in variants},
                "The experiment project has extra or missing entries")
        variants_by_entry = {variant["source"]["entry_id"]: variant for variant in variants}
        current_by_entry = {
            row["id"]: committed_source_identity(dict(row), native["projectId"],
                                                  variants_by_entry[row["id"]], service_module)
            for row in entries
        }
        executions = connection.execute(
            "SELECT * FROM ligand_property_executions WHERE project_id=?",
            (native["projectId"],),
        ).fetchall()
        require(len(executions) == 3, "First-source reread produced an extra capture/execution")
        derived_jobs = connection.execute(
            "SELECT id FROM jobs WHERE project_id=? AND purpose='ligand_properties'",
            (native["projectId"],),
        ).fetchall()
        require(len(derived_jobs) == 3, "Unexpected extra private producer job")
        captures_by_entry: dict[str, tuple[Json, Json, Json]] = {}
        for execution_row in executions:
            execution = dict(execution_row)
            require(execution["reaped"] == 1, "Private execution is not reaped")
            require(execution["group_confirmed"] == 1
                    and type(execution["child_pid"]) is int and execution["child_pid"] > 0
                    and execution["child_start_token"], "Private process ownership is missing")
            captures = decode(execution["captures"])
            require(len(captures) == 1, "Sequential experiment requires one capture per execution")
            capture = captures[0]
            jobs = connection.execute("SELECT * FROM jobs WHERE id=?",
                                      (execution["job_id"],)).fetchall()
            require(len(jobs) == 1, "Private job missing")
            job = dict(jobs[0])
            require(job["purpose"] == "ligand_properties" and job["job_type"] == "ligand.properties"
                    and job["status"] == "completed" and not job["cancellation_requested"]
                    and job["error"] is None and job["completed_at"] is not None,
                    "Private producer did not complete normally")
            require(decode(job["parameters"]) == {"execution_id": execution["id"]},
                    "Private job/execution ownership differs")
            entry_id = capture["source"]["entry_id"]
            require(entry_id not in captures_by_entry, "Duplicate producer capture")
            captures_by_entry[entry_id] = capture, job, execution
        comparable: Json | None = None
        for variant in variants:
            committed = current_by_entry[variant["source"]["entry_id"]]
            original = read_artifact(connection, custody, variant["original"])
            current = read_artifact(connection, custody, variant["current"])
            frozen_variant(custody, native, variant, original)
            structure = decode(current)
            require(structure == variant["normalized"], "Native normalized body differs")
            normalized = decode(current)
            properties = normalized["metadata"]["properties"]
            require(properties.get(ANNOTATION) == variant["annotation"],
                    "The actual imported annotation is missing")
            del properties[ANNOTATION]
            if comparable is None:
                comparable = normalized
            else:
                require(comparable == normalized, "Molecular facts changed beyond annotation")
            capture, job, execution = captures_by_entry[variant["source"]["entry_id"]]
            require(capture["source"] == committed.source, "Private current source capture differs")
            for field, public in (("normalized", variant["current"]),
                                  ("original", variant["original"])):
                snapshot = capture[field]
                require(snapshot["id"] == public["id"] and snapshot["sha256"] == public["sha256"]
                        and snapshot["size"] == public["bytes"], "Private artifact capture differs")
            fingerprint = raw_fingerprint(structure, variant["source"]["atom_ids"],
                                          capture["original"])
            require(fingerprint == capture["semantic_fingerprint"]
                    and fingerprint not in fingerprints, "Raw proof is not distinct/qualified")
            fingerprints.add(fingerprint)
            checked_report = cache_module.validate_report(
                report_module.DescriptorReport.model_validate(variant["report"]))
            require(checked_report.input_hash == input_hash
                    and set(checked_report.coverage) == {row["id"] for row in definitions}
                    and all(row.status == "ready" for row in checked_report.values),
                    "Actual producer report is incomplete or invalid")
            require(capture["descriptor_ids"] == variant["report"]["coverage"],
                    "Actual private/public descriptor coverage differs")
            scientific_equal(variant["report"], variants[0]["report"], definitions)
            timings = decode(job["result_values"])
            require(set(timings) == {"stage_timings"} and len(timings["stage_timings"]) == 1,
                    "Actual retained private result shape differs")
            timing = timings["stage_timings"][0]
            require(set(timing) == {"semantic_fingerprint", "raw_proof_seconds",
                                   "prepare_seconds", "calculate_seconds", "capture_bytes"},
                    "Private result timing fields differ")
            envelope = {"structure": structure,
                        "original_base64": base64.b64encode(original).decode(),
                        "atom_ids": capture["source"]["atom_ids"],
                        "descriptor_ids": capture["descriptor_ids"],
                        "semantic_fingerprint": fingerprint,
                        "original_identity": capture["original"],
                        "expected_input_hash": capture["expected_input_hash"]}
            encoded = json.dumps(envelope, separators=(",", ":")).encode()
            require(timing["semantic_fingerprint"] == fingerprint
                    and timing["capture_bytes"] == len(encoded),
                    "Private result timing/capture differs")
            for field in ("raw_proof_seconds", "prepare_seconds", "calculate_seconds"):
                require(type(timing[field]) in {int, float} and math.isfinite(timing[field])
                        and timing[field] >= 0, "Invalid private stage timing")
            bindings = connection.execute(
                "SELECT * FROM ligand_property_bindings WHERE entry_id=?",
                (variant["source"]["entry_id"],),
            ).fetchall()
            require(len(bindings) == 1, "Current committed binding is missing or duplicated")
            committed_binding(dict(bindings[0]), committed, input_hash)
            targets = capture["targets"]
            require(len(targets) == 1 and targets[0]["source"] == committed.source
                    and targets[0]["project_id"] == committed.project_id
                    and targets[0]["source_key"] == committed.source_key,
                    "Captured publication target differs from committed binding")
            owners = [row for row in native["consumers"]
                      if row["requestedEntries"] == [variant["source"]["entry_id"]]]
            require(len(owners) == 1 and owners[0]["released"] is True,
                    "Actual source consumer retirement is unproved")
            owner = owners[0]
            public_source_proof(native, variant, owner, responses)
            acknowledgement = owner["releaseAcknowledgement"]
            require(acknowledgement == {"consumer_id": owner["id"],
                    "sequence": owner["sequence"] + 1, "released": True}, "Release ACK differs")
            require(len(targets[0]["consumers"]) == 1
                    and targets[0]["consumers"][0]["id"] == owner["id"],
                    "Private capture belongs to another consumer")
            successful_turns = {row["turn"] for row in records
                                if row["event"] == "turn_end" and row.get("worked") is True}
            bound = [row for row in records if row["event"] == "bind_return"
                     and row.get("input_hash") == input_hash and row["turn"] in successful_turns
                     and row.get("target", {}).get("source_key") == bindings[0]["source_key"]]
            require(bound, "Successful worker turn does not bind the captured current source")
            selected_captures.append({"entry_id": variant["source"]["entry_id"],
                                      "fingerprint": fingerprint, "execution_id": execution["id"],
                                      "committed_source": committed.source,
                                      "committed_original_artifact_id":
                                          committed.original_artifact_id,
                                      "committed_designation": committed.designation,
                                      "recomputed_source_key": committed.source_key,
                                      "job_id": job["id"],
                                      "created_at": variant["report"]["created_at"],
                                      "stage_timings": timing,
                                      "binding_records": [row["record"] for row in bound]})
        proofs = connection.execute("SELECT * FROM ligand_property_proofs").fetchall()
        require(len(proofs) == 3 and {row["fingerprint"] for row in proofs} == fingerprints
                and all(row["input_hash"] == input_hash for row in proofs),
                "Committed proof index is not the exact three-source set")
        contents = connection.execute("SELECT * FROM ligand_property_content").fetchall()
        require(len(contents) == 1 and contents[0]["input_hash"] == input_hash,
                "Expected one scientific content row")
        content = dict(contents[0])
        require(isinstance(content["sha256"], str) and HEX.fullmatch(content["sha256"]),
                "Sealed content digest is not a content address")
        relative = f"artifacts/sha256/{content['sha256'][:2]}/{content['sha256']}"
        require(content["relative_path"] == relative, "Invalid sealed-content locator")
        sealed = (custody.retained / "store/cache/ligand-properties-v1" / relative).read_bytes()
        require(0 < len(sealed) <= 128 * 1024 and len(sealed) == content["size"]
                and sha(sealed) == content["sha256"], "Committed envelope size/hash differs")
        sealed_payload = decode(sealed)
        cache_module.validate_report(
            report_module.DescriptorReport.model_validate(sealed_payload["report"]))
        expected_envelope(sealed_payload, fingerprints, variants[0]["report"], definitions)
        require(decode(content["coverage"]) == sealed_payload["report"]["coverage"],
                "Committed coverage differs")
        scientific_equal(native["firstSourceReread"]["report"], variants[0]["report"], definitions)
        require(native["firstSourceReread"]["source"] == variants[0]["source"],
                "First-source reread was retargeted")
        require(any(record["phase"] == "reread-first"
                    and any(row["source"] == variants[0]["source"] and row["status"] == "ready"
                            and row["report"] == native["firstSourceReread"]["report"]
                            for row in body.get("entries", []))
                    for record, body in responses), "Actual first-source reread body is absent")
        return {"schema": "entry-filter-proof-envelope-committed-join-v1", "pass": True,
                "input_hash": input_hash, "fingerprints": sorted(fingerprints),
                "completed_private_producers": selected_captures, "trace": trace,
                "sealed_envelope": {"relative_path": relative, "bytes": len(sealed),
                                    "sha256": sha(sealed), "associations": 3},
                "private_result_shape": (
                    "Persisted stage_timings joined to actual qualified public READ reports; "
                    "private full report bodies are not persisted in jobs."),
                "first_source_reread": "Exactly three executions/captures/proofs remain",
                "intermediate_growth": "NOT_ESTABLISHED by final envelope; timestamps retained",
                "limits": ("No proof ceiling, locator eviction, saturation, pressure, "
                           "latency or admission-policy qualification")}
    except BaseException as exception:
        original_error = exception
        raise
    finally:
        cleanup_errors: list[BaseException] = []
        try:
            connection.close()
        except BaseException as exception:
            cleanup_errors.append(exception)
        try:
            verify_custody(custody)
        except BaseException as exception:
            cleanup_errors.append(exception)
        if cleanup_errors:
            all_errors = list(cleanup_errors)
            if original_error is not None:
                all_errors.insert(0, original_error)
            raise BaseExceptionGroup("Join and custody verification failures",
                                     all_errors)


def run(root: Path, run_root: Path, selected: Path, store: Path, output: Path,
        authority_path: Path, authority_sha256: str) -> int:
    validate_paths(root, run_root, selected, store, output)
    authority, sources = validate_authority(authority_path, authority_sha256,
                                             root, run_root, selected, store)
    try:
        custody = retain(root, run_root, selected, store, output,
                          authority, sources, authority_path)
    except BaseException as exception:
        if output.is_dir():
            try:
                campaign.safe_path(output)
                campaign.save(output / "retention-failure.json", {
                    "error": exception_record(exception), "sql_performed": False,
                    "partial_retention_preserved": True,
                })
            except BaseException as receipt_error:
                exception.add_note(f"Retention failure receipt also failed: {receipt_error}")
        raise
    result: Json = {"pass": False, "authority_sha256": authority_sha256,
                    "candidate": authority["candidate"], "raw_sql_performed": False}
    failures: list[BaseException] = []
    try:
        native = read_json(custody.retained / "authority/native_evidence.json")
        result["committed_join"] = join(custody, native)
        # Revalidate caller authority and closure after SQL on the separate copies.
        validate_authority(authority_path, authority_sha256, root, run_root, selected, store)
        inspect_owned_closure(root, run_root, selected, store, authority)
        verify_custody(custody)
        result["pass"] = True
    except BaseException as exception:
        failures.append(exception)
    finally:
        try:
            verify_custody(custody)
            inspect_owned_closure(root, run_root, selected, store, authority)
        except BaseException as exception:
            failures.append(exception)
    if failures:
        result["pass"] = False
    result["errors"] = [exception_record(exception) for exception in failures]
    result["finished_utc"] = campaign.now()
    campaign.save(output / "result.json", result)
    return 0 if result["pass"] else 2


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("root", "run-root", "campaign-dir", "store", "output", "authority"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--authority-sha256", required=True)
    args = parser.parse_args()
    try:
        code = run(args.root, args.run_root, args.campaign_dir, args.store,
                   args.output, args.authority, args.authority_sha256)
    except (OSError, ValueError, KeyError, campaign.Refusal) as exception:
        print(f"Proof-envelope qualification refused: {exception}", file=sys.stderr)
        code = 2
    raise SystemExit(code)


if __name__ == "__main__":
    main()
