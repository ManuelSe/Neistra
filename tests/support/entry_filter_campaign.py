"""Run one explicitly enumerated fresh-store family, retaining failed attempts.

This is a qualification component, not the complete application release gate.
It never opens SQLite or removes original stores. Linux process inspection and
exactly pinned exceptions are required before any raw database copy is permitted.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
import zipfile
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

FAMILY = Path("tests/qualification/entry-filters")
CONFIG = FAMILY / "playwright.config.ts"
POLICY_VARIABLE = "NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY"
BASELINE_VARIABLE = "NEISTRA_ENTRY_FILTER_BROWSER_BASELINE"
STAGING_VARIABLE = "NEISTRA_ENTRY_FILTER_WORKER_STAGING"
STAGING_MODE = "first-bulk-turn-v1"
CONTROLLED_TITLE = (
    "qualifies actual active App priority and ordinary fairness across a controlled "
    "first bulk turn of distinct 1000-entry filter work"
)
NONCE_VARIABLE = "NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE"
DATA_VARIABLE = "NEISTRA_E2E_DATA_DIR"
POLICY_FIELDS = {"maxEntries", "maxAtoms", "pollMs", "releaseRetryMs", "disposeTimeoutMs"}
PORT_NAMES = ("NEISTRA_E2E_API_PORT", "NEISTRA_E2E_WORKER_PORT", "NEISTRA_E2E_WEB_PORT")
DATABASE_SUFFIXES = (".db", ".sqlite", ".sqlite3")
ROOT_SOURCES = {
    "pyproject.toml",
    "uv.lock",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "playwright.config.ts",
    "tsconfig.json",
    "AGENTS.md",
}
SOURCE_PREFIXES = ("apps/", "packages/", "tests/", "scripts/", "patches/")
GUIDANCE_HASH_ONLY = (
    "docs/PRODUCT_SPEC.md",
    "docs/PLAN.md",
    "docs/PROGRESS.md",
    "docs/DECISIONS.md",
    "docs/RELEASE_NOTES.md",
    "docs/plans/issue-11-ligand-information.md",
    "docs/plans/issue-162-live-property-entry-filters.md",
)
Json = dict[str, Any]


class Refusal(Exception):
    """Evidence is insufficient; do not reinterpret it as a passing campaign."""


def require(condition: object, message: str) -> None:
    if not condition:
        raise Refusal(message)


def now() -> str:
    return datetime.now(UTC).isoformat()


def fingerprint(path: Path) -> Json:
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as handle:
        while block := handle.read(1024 * 1024):
            size += len(block)
            digest.update(block)
    return {"bytes": size, "sha256": digest.hexdigest()}


def save(path: Path, value: object) -> None:
    """Never overwrite an earlier receipt, including one from a failed attempt."""
    with path.open("x", encoding="utf-8") as handle:
        json.dump(value, handle, indent=2, sort_keys=True)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())


def safe_path(value: str | Path, *, exists: bool = True) -> Path:
    path = Path(value)
    require(path.is_absolute() and ".." not in path.parts, f"Noncanonical path: {path}")
    for component in (path, *path.parents):
        require(not component.is_symlink(), f"Symlink path: {component}")
    require(path == path.resolve(), f"Noncanonical path: {path}")
    if exists:
        require(path.exists(), f"Missing path: {path}")
    return path


def fresh_directory(path: Path) -> None:
    safe_path(path, exists=False)
    require(not path.exists(), f"Never-used directory required: {path}")
    path.mkdir()


def git(root: Path, *arguments: str) -> bytes:
    return subprocess.check_output(["git", "--no-optional-locks", *arguments], cwd=root)


def source_inventory(root: Path) -> dict[str, str]:
    names = git(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
    result: dict[str, str] = {}
    for raw in names.split(b"\0"):
        if not raw:
            continue
        name = raw.decode("utf-8")
        selected = name in ROOT_SOURCES or name.startswith(SOURCE_PREFIXES)
        # Historical guidance bodies must remain in place, never be duplicated
        # into new evidence. Their identity is recorded separately as hashes.
        selected = selected or (name.startswith("docs/assets/") and name.endswith(".py.txt"))
        if not selected:
            continue
        path = safe_path(root / name)
        require(path.is_relative_to(root) and path.is_file(), f"Invalid selected source: {name}")
        result[name] = str(fingerprint(path)["sha256"])
    require(str(CONFIG) in result and __file_relative(root) in result, "Campaign source omitted")
    return dict(sorted(result.items()))


def guidance_hashes(root: Path) -> dict[str, str]:
    return {
        name: str(fingerprint(safe_path(root / name))["sha256"])
        for name in GUIDANCE_HASH_ONLY
        if (root / name).exists()
    }


def __file_relative(root: Path) -> str:
    return str(safe_path(Path(__file__).absolute()).relative_to(root))


def source_capsule(root: Path, output: Path, sources: dict[str, str]) -> None:
    with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED) as archive:
        for name, expected in sources.items():
            with safe_path(root / name).open("rb") as original, archive.open(name, "w") as copied:
                digest = hashlib.sha256()
                while block := original.read(1024 * 1024):
                    copied.write(block)
                    digest.update(block)
            require(digest.hexdigest() == expected, f"Source changed during capture: {name}")


@dataclass(frozen=True)
class ProcessMetadata:
    pid: int
    uid: int
    ppid: int
    session: int
    start_ticks: int
    state: str


@dataclass(frozen=True)
class ProcessIdentity:
    pid: int
    uid: int
    ppid: int
    session: int
    start_ticks: int
    command_sha256: str
    state: str


def process_metadata(pid: int) -> ProcessMetadata | None:
    """Read session ownership without requiring access to a process's command."""
    process = Path(f"/proc/{pid}")
    try:
        fields = (process / "stat").read_text().rsplit(")", 1)[1].split()
        return ProcessMetadata(
            pid, process.stat().st_uid, int(fields[1]), int(fields[3]), int(fields[19]), fields[0]
        )
    except FileNotFoundError:
        return None


def process_identity(pid: int) -> ProcessIdentity | None:
    metadata = process_metadata(pid)
    if metadata is None:
        return None
    try:
        command = Path(f"/proc/{pid}/cmdline").read_bytes()
    except FileNotFoundError:
        return None
    return ProcessIdentity(
        metadata.pid,
        metadata.uid,
        metadata.ppid,
        metadata.session,
        metadata.start_ticks,
        hashlib.sha256(command).hexdigest(),
        metadata.state,
    )


def coordinator_lineage() -> list[ProcessIdentity]:
    """Explicit live coordinator/ancestor identities, never a general process exemption."""
    result: list[ProcessIdentity] = []
    pid = os.getpid()
    while pid > 1:
        item = process_identity(pid)
        if item is None:
            raise Refusal("Could not capture coordinator lineage")
        result.append(item)
        pid = item.ppid
    return result


def load_unrelated_proof(record: Json | None, started: str) -> Json | None:
    if record is None:
        return None
    path = safe_path(record["path"])
    require(fingerprint(path)["sha256"] == record["sha256"], "Unrelated-process proof hash differs")
    proof = json.loads(path.read_bytes())
    if not isinstance(proof, dict):
        raise Refusal("Unrelated-process proof must be an object")
    require(
        proof["boot_id"] == Path("/proc/sys/kernel/random/boot_id").read_text().strip(),
        "Unrelated-process boot identity differs",
    )
    btime = int(
        next(
            line.split()[1]
            for line in Path("/proc/stat").read_text().splitlines()
            if line.startswith("btime ")
        )
    )
    require(
        proof["btime"] == btime and proof["clock_ticks"] == os.sysconf("SC_CLK_TCK"),
        "Unrelated-process clock identity differs",
    )
    require(
        datetime.fromisoformat(proof["program_start_upper_bound_utc"])
        <= datetime.fromisoformat(started),
        "Unrelated-process proof does not predate this campaign",
    )
    rows = proof["processes"]
    require(len({row["pid"] for row in rows}) == len(rows), "Duplicate unrelated-process identity")
    for row in rows:
        require(
            btime + row["start_ticks"] / proof["clock_ticks"]
            < datetime.fromisoformat(proof["program_start_upper_bound_utc"]).timestamp(),
            "Unrelated process does not predate the program",
        )
    return proof


def matching_exception(item: ProcessIdentity, command: bytes, proof: Json | None) -> bool:
    if proof is None:
        return False
    pin = next((row for row in proof["processes"] if row["pid"] == item.pid), None)
    if pin is None:
        return False
    observed = {
        "pid": item.pid,
        "uid": item.uid,
        "ppid": item.ppid,
        "session": item.session,
        "start_ticks": item.start_ticks,
        "cmdline_sha256": item.command_sha256,
        "cmdline_display": command.decode().replace("\0", " "),
        "cgroup": Path(f"/proc/{item.pid}/cgroup").read_text(),
    }
    require(observed == pin, f"Pinned unrelated process drifted: {item.pid}")
    return True


def inspect_closure(
    markers: list[Path],
    ports: tuple[int, ...],
    children: list[ProcessIdentity],
    lineage: list[ProcessIdentity],
    unrelated: Json | None,
) -> Json:
    """Fail closed on unknown unreadable owned-user processes or open campaign ports."""
    sessions = {child.session for child in children}
    lineage_pins = {item.pid: item for item in lineage}
    needles = [str(path).encode() for path in markers]
    live: list[int] = []
    denied: list[int] = []
    exemptions: list[Json] = []
    coordinator: list[Json] = []
    for process in Path("/proc").iterdir():
        if not process.name.isdigit():
            continue
        try:
            metadata = process_metadata(int(process.name))
            if metadata is None or metadata.state in {"Z", "X", "x"}:
                continue
            # A launched descendant remains relevant after a UID change, even
            # when its command/environment can no longer be read. Never signal
            # it without separate ownership proof; its live session blocks copy.
            if metadata.session in sessions:
                live.append(metadata.pid)
                continue
            if metadata.uid != os.getuid():
                continue
            item = process_identity(metadata.pid)
            if item is None:
                continue
            require(
                (item.uid, item.session, item.start_ticks)
                == (metadata.uid, metadata.session, metadata.start_ticks),
                f"Process changed during ownership inspection: {metadata.pid}",
            )
            if item.pid in lineage_pins:
                pin = lineage_pins[item.pid]
                require(
                    item.start_ticks == pin.start_ticks
                    and item.command_sha256 == pin.command_sha256,
                    f"Coordinator identity drifted: {item.pid}",
                )
                coordinator.append(asdict(item))
                continue
            command = (process / "cmdline").read_bytes()
            if any(needle in command for needle in needles):
                live.append(item.pid)
                continue
            exception = matching_exception(item, command, unrelated)
            try:
                environment = (process / "environ").read_bytes()
                if any(needle in environment for needle in needles):
                    live.append(item.pid)
                    continue
                descriptors = []
                for path in (process / "fd").iterdir():
                    try:
                        descriptors.append(os.readlink(path).encode())
                    except FileNotFoundError:
                        # Closing an unrelated FD must not skip an otherwise
                        # live process or its already-inspected environment.
                        continue
            except PermissionError:
                require(exception, f"Unknown process denies environment/FD inspection: {item.pid}")
                exemptions.append(asdict(item))
                continue
            if any(needle in descriptor for needle in needles for descriptor in descriptors):
                live.append(item.pid)
        except FileNotFoundError:
            continue
        except OSError:
            # Unreadable session metadata cannot prove a process unrelated.
            if process.exists():
                denied.append(int(process.name))
    require(not denied, f"Cannot positively inspect processes: {denied}")
    require(not live, f"Active campaign owners: {live}")
    for port in ports:
        with socket.socket() as connection:
            connection.settimeout(0.3)
            require(
                connection.connect_ex(("127.0.0.1", port)) != 0, f"Campaign port is open: {port}"
            )
    return {
        "recorded_utc": now(),
        "positive_closed": True,
        "live_owned_pids": [],
        "ports_closed": list(ports),
        "observed_child_sessions": sorted(sessions),
        "explicit_live_coordinator_lineage": coordinator,
        "pinned_denied_inspection_exceptions": exemptions,
        "exception_limitation": unrelated.get("limitation") if unrelated else None,
    }


@dataclass(frozen=True)
class ProcessOwnership:
    identity: ProcessIdentity
    kind: str
    nonce: str
    data_directory: str


@dataclass(frozen=True)
class LaunchBoundary:
    pid: int | None
    uid: int
    session: int | None
    start_ticks: int
    basis: str = "pre-Popen CLOCK_BOOTTIME lower bound; not an observed child identity"


def ownership_parameters(environment: dict[str, str]) -> tuple[str, str]:
    nonce = environment.get(NONCE_VARIABLE, "")
    require(re.fullmatch(r"[0-9a-f]{64}", nonce), "A fresh campaign nonce is required")
    data_directory = str(safe_path(environment[DATA_VARIABLE], exists=False))
    return nonce, data_directory


def environment_matches(contents: bytes, nonce: str, data_directory: str) -> bool:
    """Exact unique environment fields, never mentions or substring matches."""
    expected = {
        NONCE_VARIABLE.encode(): nonce.encode(),
        DATA_VARIABLE.encode(): data_directory.encode(),
    }
    observed: dict[bytes, bytes] = {}
    for entry in contents.split(b"\0"):
        key, separator, value = entry.partition(b"=")
        if separator and key in expected:
            if key in observed:
                return False
            observed[key] = value
    return observed == expected


def environment_owns_process(pid: int, nonce: str, data_directory: str) -> bool:
    return environment_matches(Path(f"/proc/{pid}/environ").read_bytes(), nonce, data_directory)


def owned_processes(
    child: ProcessIdentity | LaunchBoundary, environment: dict[str, str]
) -> list[ProcessOwnership]:
    """Prove session members and nonce-bound servers in detached sessions."""
    nonce, data_directory = ownership_parameters(environment)
    members: list[ProcessOwnership] = []
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            metadata = process_metadata(int(path.name))
            if metadata is None or metadata.state in {"Z", "X", "x"}:
                continue
            same_session = isinstance(child, ProcessIdentity) and metadata.session == child.session
            eligible = metadata.uid == child.uid and metadata.start_ticks >= child.start_ticks
            if same_session:
                require(eligible, "Session member cannot be proved owned")
            elif not eligible:
                continue
            elif not environment_owns_process(metadata.pid, nonce, data_directory):
                continue
            item = process_identity(metadata.pid)
            if item is None:
                continue
            require(
                (item.uid, item.session, item.start_ticks)
                == (metadata.uid, metadata.session, metadata.start_ticks),
                f"Process changed during cleanup inspection: {metadata.pid}",
            )
            kind = "launch-session" if same_session else "exact-campaign-environment"
            members.append(ProcessOwnership(item, kind, nonce, data_directory))
        except FileNotFoundError:
            continue
        except PermissionError:
            # No ownership proof means no signal. The independent closure scan
            # must still reject unproved live/denied owners before any raw copy.
            continue
    return members


def terminate_owned_processes(
    child: ProcessIdentity | LaunchBoundary,
    environment: dict[str, str],
    children: list[ProcessIdentity],
    actions: list[Json],
    grace_seconds: float = 10,
    kill_seconds: float = 3,
) -> list[Json]:
    """Bounded pidfd cleanup of proved session members and detached servers."""
    require(
        hasattr(os, "pidfd_open") and hasattr(signal, "pidfd_send_signal"),
        "Identity-stable process termination is unavailable",
    )
    deadline = time.monotonic() + grace_seconds
    for sig in (signal.SIGTERM, signal.SIGKILL):
        for proof in owned_processes(child, environment):
            item = proof.identity
            if not any(
                (known.pid, known.start_ticks) == (item.pid, item.start_ticks) for known in children
            ):
                # Preserve detached session IDs for the later closure scan,
                # including UID-changed descendants whose command is denied.
                children.append(item)
            action = {
                "ownership": asdict(proof),
                "signal": int(sig),
                "recorded_utc": now(),
                "outcome": "not-sent",
            }
            actions.append(action)
            try:
                descriptor = os.pidfd_open(item.pid)
                try:
                    current = process_identity(item.pid)
                    require(
                        current is not None
                        and (
                            current.uid,
                            current.session,
                            current.start_ticks,
                            current.command_sha256,
                        )
                        == (item.uid, item.session, item.start_ticks, item.command_sha256),
                        "Process identity changed before termination",
                    )
                    if proof.kind == "exact-campaign-environment":
                        require(
                            environment_owns_process(item.pid, proof.nonce, proof.data_directory),
                            "Detached process ownership changed before termination",
                        )
                    signal.pidfd_send_signal(descriptor, sig)
                finally:
                    os.close(descriptor)
                action["outcome"] = "signal-sent"
            except ProcessLookupError:
                action["outcome"] = "already-exited"
            except (OSError, Refusal) as exception:
                action["outcome"] = "refused"
                action["error"] = f"{type(exception).__name__}: {exception}"
                raise
        if sig == signal.SIGTERM:
            while time.monotonic() < deadline:
                if not owned_processes(child, environment):
                    break
                time.sleep(0.1)
    deadline = time.monotonic() + kill_seconds
    while time.monotonic() < deadline and owned_processes(child, environment):
        time.sleep(0.1)
    return actions


def exact_grep(title_path: list[str]) -> str:
    require(
        title_path and all(isinstance(part, str) and part for part in title_path),
        "Empty title path",
    )
    # Playwright matches project/file/describe/test, so a leaf-only ^title$ cannot match.
    return r"(?:^| )" + re.escape(" ".join(title_path)) + "$"


def report_identity(report: Json, campaign: Json, output: Path, *, executed: bool) -> Json:
    require(not report.get("errors"), "Playwright report contains errors")
    config = report["config"]
    require(config["workers"] == 1 and config.get("shard") is None, "Parallel or sharded campaign")
    require(config["forbidOnly"] is True, "Exclusive-test declarations must be forbidden")
    records: list[Json] = []

    def visit(suite: Json, parents: list[str], top: bool = False) -> None:
        titles = parents if top else [*parents, suite["title"]]
        for spec in suite.get("specs", []):
            for test in spec["tests"]:
                records.append(
                    {
                        "file": spec["file"],
                        "title_path": [*titles, spec["title"]],
                        "project": test["projectName"],
                        "id": spec["id"],
                        "test": test,
                        "tags": spec.get("tags", []),
                    }
                )
        for child in suite.get("suites", []):
            visit(child, titles)

    for suite in report["suites"]:
        visit(suite, [], True)
    require(len(records) == 1, f"Expected one discovered/executed identity, got {len(records)}")
    item = records[0]
    require(
        item["file"] == campaign["file"]
        and item["title_path"] == campaign["title_path"]
        and item["project"] == campaign["project"],
        "Selected test identity differs",
    )
    require(not item["tags"], "Unexpected tagged identity changes exact grep authority")
    selected = [p for p in config["projects"] if p["name"] == campaign["project"]]
    require(len(selected) == 1, "Selected project missing or duplicated")
    project = selected[0]
    require(
        project["retries"] == 0 and project["repeatEach"] == 1, "Warm retry/repetition is forbidden"
    )
    require(Path(project["outputDir"]) == output, "Output directory is not isolated")
    test = item.pop("test")
    require(test["expectedStatus"] == "passed", "Authored skip/expected failure is forbidden")
    if executed:
        results = test["results"]
        require(test["status"] == "expected" and len(results) == 1, "Unexpected result or retry")
        result = results[0]
        require(
            result["status"] == "passed" and result["retry"] == 0 and not result.get("errors"),
            "Case did not pass exactly once",
        )
        stats = report["stats"]
        require(
            stats["expected"] == 1
            and all(stats[key] == 0 for key in ("skipped", "unexpected", "flaky")),
            "Incomplete or nonpassing execution totals",
        )
    else:
        require(test["results"] == [], "Discovery unexpectedly executed the test")
    return item


def validate_browser_baseline(value: Any) -> None:
    """Allow explicit baseline metadata, never an arbitrary environment overlay.

    These fields identify the caller's prerequisite receipt. Their syntax does
    not establish remote publication; the workload also verifies local receipt
    bytes, source ancestry and the explicitly selected control implementation.
    """
    require(
        isinstance(value, dict) and set(value) == {"implementation", "released161"},
        "Baseline requires only explicit implementation and released161 metadata",
    )
    require(
        isinstance(value["implementation"], str)
        and value["implementation"] in {"legacy161", "entry-filters162"},
        "Unknown baseline control implementation",
    )
    released = value["released161"]
    fields = {"tag", "runtimeCommit", "verificationReceiptPath", "verificationReceiptSha256"}
    require(
        isinstance(released, dict) and set(released) == fields,
        "Baseline requires exact released161 receipt fields",
    )
    require(released["tag"] == "v0.39.0", "Baseline prerequisite tag differs")
    for name, length in (("runtimeCommit", 40), ("verificationReceiptSha256", 64)):
        require(
            isinstance(released[name], str)
            and re.fullmatch(r"[0-9a-f]{" + str(length) + "}", released[name]),
            f"Invalid baseline {name}",
        )
    receipt = released["verificationReceiptPath"]
    require(
        isinstance(receipt, str)
        and Path(receipt).is_absolute()
        and ".." not in Path(receipt).parts
        and "\0" not in receipt,
        "Baseline receipt requires an explicit absolute path without traversal",
    )
    require(len(json.dumps(value).encode()) <= 8192, "Baseline metadata is oversized")


def campaign_location(campaign: Json) -> tuple[Path, Path]:
    """Resolve a closed suite choice without caller-controlled configs or paths."""
    if "suite" not in campaign:
        return CONFIG, FAMILY / campaign["file"]
    require(
        isinstance(campaign["suite"], str)
        and campaign["suite"] == "integrated-entry-filters-e2e-v1",
        "Unknown integrated filter suite",
    )
    allowed = {
        "id",
        "file",
        "title_path",
        "project",
        "experimental_policy",
        "cache_profile",
        "timeout_seconds",
        "worker_trace",
        "browser_baseline",
        "suite",
    }
    require(set(campaign) <= allowed, "Integrated suite refuses extra configuration fields")
    require(
        isinstance(campaign["file"], str)
        and campaign["file"] in {"entry-filters.spec.ts", "entry-filters-zoom.spec.ts"},
        "Integrated suite requires an allowed filter workflow file",
    )
    require(
        isinstance(campaign["project"], str)
        and campaign["project"] in {"chromium", "mobile-chromium"},
        "Unknown integrated browser project",
    )
    require(
        campaign["file"] != "entry-filters-zoom.spec.ts" or campaign["project"] == "chromium",
        "Actual browser zoom requires the desktop runner",
    )
    return FAMILY / "integrated.playwright.config.ts", Path("tests/e2e") / campaign["file"]


def campaign_command(campaign: Json) -> list[str]:
    config, file = campaign_location(campaign)
    return [
        "corepack",
        "pnpm",
        "exec",
        "playwright",
        "test",
        "--config",
        str(config),
        str(file),
        "--project",
        campaign["project"],
        "--grep",
        exact_grep(campaign["title_path"]),
        "--workers",
        "1",
        "--retries",
        "0",
        "--repeat-each",
        "1",
        "--forbid-only",
        "--reporter",
        "json",
    ]


def validate_campaigns(recipe: Json) -> list[Json]:
    require(recipe.get("schema") == "entry-filter-fresh-campaigns-v1", "Unknown recipe schema")
    ports = recipe["ports"]
    require(set(ports) == set(PORT_NAMES), "Require all three explicit port names")
    require(
        all(type(value) is int and 1 <= value <= 65535 for value in ports.values())
        and len(set(ports.values())) == 3,
        "Invalid/distinct campaign ports",
    )
    campaigns = recipe["campaigns"]
    if not isinstance(campaigns, list) or not campaigns:
        raise Refusal("No explicit campaigns")
    if any("suite" in campaign for campaign in campaigns):
        require(
            set(recipe)
            <= {"schema", "ports", "campaigns", "output_root", "unrelated_process_proof"},
            "Integrated suite refuses recipe configuration overlays",
        )
    ids: set[str] = set()
    for campaign in campaigns:
        campaign_location(campaign)
        identifier = campaign["id"]
        require(
            isinstance(identifier, str) and re.fullmatch(r"[a-z0-9][a-z0-9-]*", identifier),
            "Unsafe campaign ID",
        )
        require(identifier not in ids, "Duplicate campaign ID")
        ids.add(identifier)
        file = Path(campaign["file"])
        require(
            not file.is_absolute() and ".." not in file.parts and file.suffixes == [".spec", ".ts"],
            "Require a relative family spec file",
        )
        require(campaign["project"] in {"chromium", "mobile-chromium"}, "Unknown browser project")
        exact_grep(campaign["title_path"])
        # Explicitly planned cold replicates and policy/profile comparisons may
        # select the same test identity, each in its own never-used ID/store.
        policy = campaign["experimental_policy"]
        require(
            set(policy) == POLICY_FIELDS
            and all(type(value) is int and value > 0 for value in policy.values()),
            "Explicit positive experimental policy required",
        )
        require(type(campaign["cache_profile"]) is bool, "Explicit cache-profile choice required")
        if "worker_trace" in campaign:
            require(type(campaign["worker_trace"]) is bool, "Worker trace choice must be boolean")
        require(
            not campaign["cache_profile"] or campaign.get("worker_trace", True),
            "Cache profiling requires the ordinary traced-worker entry point",
        )
        require(
            type(campaign["timeout_seconds"]) is int and campaign["timeout_seconds"] > 0,
            "Explicit positive coordinator timeout required",
        )
        if "worker_staging" in campaign:
            require(
                campaign["worker_staging"] == STAGING_MODE, "Unknown worker staging recipe enum"
            )
            require(
                campaign.get("worker_trace") is True
                and campaign["cache_profile"] is False
                and campaign["file"] == "active-fairness.spec.ts"
                and campaign["title_path"] == [CONTROLLED_TITLE]
                and policy["maxEntries"] == 32
                and policy["maxAtoms"] == 16384
                and policy["pollMs"] == 250,
                "Staging requires the exact controlled traced selector/policy",
            )
        if campaign["file"] == "active-fairness.spec.ts" and campaign["title_path"] == [
            CONTROLLED_TITLE
        ]:
            require(
                campaign.get("worker_staging") == STAGING_MODE,
                "Controlled traced selector requires explicit staging mode",
            )
        if "browser_baseline" in campaign:
            validate_browser_baseline(campaign["browser_baseline"])
    return campaigns


def campaign_environment(
    root: Path, campaign_root: Path, campaign: Json, ports: Json
) -> dict[str, str]:
    environment = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("NEISTRA_", "MOLWEAVE_", "PLAYWRIGHT_JSON_"))
        and key not in {"DATABASE_URL", "PYTHONPATH", "VIRTUAL_ENV", "UV_PROJECT_ENVIRONMENT"}
    }
    environment.update({key: str(value) for key, value in ports.items()})
    environment.update(
        {
            "NEISTRA_E2E_DATA_DIR": str(campaign_root / "store"),
            "NEISTRA_PERFORMANCE": "0",
            NONCE_VARIABLE: secrets.token_hex(32),
            POLICY_VARIABLE: json.dumps(campaign["experimental_policy"], sort_keys=True),
            "PYTHONHASHSEED": "0",
            "PYTHONDONTWRITEBYTECODE": "1",
            "TZ": "UTC",
            "OMP_NUM_THREADS": "1",
            "OPENBLAS_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "NUMEXPR_NUM_THREADS": "1",
            "VECLIB_MAXIMUM_THREADS": "1",
        }
    )
    environment["PATH"] = str(root / ".venv/bin") + os.pathsep + environment.get("PATH", "")
    if campaign.get("worker_trace", True):
        environment["NEISTRA_PROPERTY_WORKER_TRACE"] = str(
            campaign_root / "store/qualification/worker-turns.jsonl"
        )
    if "worker_staging" in campaign:
        require(
            campaign["worker_staging"] == STAGING_MODE
            and campaign.get("worker_trace") is True
            and campaign["cache_profile"] is False,
            "Untraced or unknown staging activation refused",
        )
        environment[STAGING_VARIABLE] = STAGING_MODE
        environment["NEISTRA_ENTRY_FILTER_CANDIDATE"] = (
            git(root, "rev-parse", "HEAD").decode().strip()
        )
    if campaign["cache_profile"]:
        environment["NEISTRA_ENTRY_FILTER_CACHE_TRACE"] = "1"
    if "browser_baseline" in campaign:
        validate_browser_baseline(campaign["browser_baseline"])
        environment[BASELINE_VARIABLE] = json.dumps(campaign["browser_baseline"], sort_keys=True)
    return environment


def publish_stage_actor_receipt(directory: Path, value: Json) -> None:
    """Publish the live actor receipt completely before the test can read it."""
    directory = safe_path(directory)
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        held = os.fstat(descriptor)
        require(held.st_uid == os.getuid(), "Stage receipt directory UID differs")
        body = (json.dumps(value, sort_keys=True, allow_nan=False) + "\n").encode()
        require(len(body) <= 1024 * 1024, "Stage actor receipt byte limit")
        temporary = ".publish-stage-actor-receipt.json"
        fd = os.open(
            temporary,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
            0o600,
            dir_fd=descriptor,
        )
        try:
            with os.fdopen(fd, "wb", closefd=False) as handle:
                handle.write(body)
                handle.flush()
                os.fsync(fd)
            current = directory.stat()
            require(
                (current.st_dev, current.st_ino, current.st_uid)
                == (held.st_dev, held.st_ino, held.st_uid),
                "Stage receipt directory replaced",
            )
            os.link(
                temporary,
                "stage-actor-receipt.json",
                src_dir_fd=descriptor,
                dst_dir_fd=descriptor,
                follow_symlinks=False,
            )
            os.unlink(temporary, dir_fd=descriptor)
            os.fsync(descriptor)
        finally:
            os.close(fd)
    finally:
        os.close(descriptor)


def capture_stage_actor(
    root: Path,
    environment: dict[str, str],
    directory: Path,
    children: list[ProcessIdentity],
) -> Json | None:
    """Independently observe the live kernel birth; never signal a JSON PID.

    Called only in the controlled native launch polling branch. The inventory
    and natural timing branches never import staging or inspect control files.
    """
    from tests.support.entry_filter_staging import (
        HeldDirectory,
        actor,
        validate_record,
        validate_ref,
    )

    store = safe_path(Path(environment[DATA_VARIABLE]), exists=False)
    try:
        held = HeldDirectory(store)
    except FileNotFoundError:
        return None
    try:
        entered = held.read("entered.json", time.monotonic() + 0.02, missing=True)
        if entered is None:
            return None
        manifest = held.read("cohort-manifest.json", time.monotonic() + 0.02)
        if manifest is None:
            raise Refusal("Staged actor manifest missing")
        row, entered_ref = entered
        validate_record(
            row,
            "entered",
            environment[NONCE_VARIABLE],
            environment["NEISTRA_ENTRY_FILTER_CANDIDATE"],
            manifest[1]["sha256"],
        )
        claimed = row["actor"]
        identity = process_identity(claimed["pid"])
        if identity is None or identity.state in {"Z", "X", "x"}:
            raise Refusal("Stage worker is no longer live")
        observed = actor(identity.pid)
        require(
            observed == claimed, "Staged actor differs from independently observed kernel birth"
        )
        require(
            environment_owns_process(identity.pid, environment[NONCE_VARIABLE], str(store)),
            "Staged actor lacks exact campaign nonce/store environment",
        )
        require(identity.uid == os.getuid(), "Stage worker UID differs")
        trace = safe_path(store / "qualification/worker-turns.jsonl")
        descriptor = os.open(trace, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            prefix = os.pread(descriptor, 256 * 1024 + 1, 0)
            first = prefix.split(b"\n", 1)[0]
            require(
                len(first) < 256 * 1024 and b"\n" in prefix, "Stage trace header missing/oversized"
            )
            header = json.loads(first)
            require(
                header["event"] == "header"
                and header["worker_pid"] == identity.pid
                and header["data_dir"] == str(store),
                "Trace worker/kernel/store join differs",
            )
        finally:
            os.close(descriptor)
        # Recheck birth and exact environment after producer/header reads.
        require(
            actor(identity.pid) == observed
            and (
                lambda current: (
                    current is not None
                    and all(
                        getattr(current, key) == getattr(identity, key)
                        for key in (
                            "pid",
                            "uid",
                            "ppid",
                            "session",
                            "start_ticks",
                            "command_sha256",
                        )
                    )
                )
            )(process_identity(identity.pid))
            and environment_owns_process(identity.pid, environment[NONCE_VARIABLE], str(store)),
            "Stage worker changed during capture",
        )
        if not any(
            (item.pid, item.start_ticks) == (identity.pid, identity.start_ticks)
            for item in children
        ):
            children.append(identity)
        running = directory / "running.json"
        running_ref = {"filename": "running.json", **fingerprint(running)}
        validate_ref(running_ref, "running.json")
        result = {
            "schema": "entry-filter-staging-actor-receipt-v1",
            "candidate": environment["NEISTRA_ENTRY_FILTER_CANDIDATE"],
            "campaign_nonce": environment[NONCE_VARIABLE],
            "actor": observed,
            "entered": entered_ref,
            "process": asdict(identity),
            "trace_worker_pid": header["worker_pid"],
            "store": str(store),
            "phase_running": running_ref,
            "observed_utc": now(),
        }
        publish_stage_actor_receipt(directory, result)
        return result
    finally:
        held.close()


def launch(
    argv: list[str],
    root: Path,
    environment: dict[str, str],
    directory: Path,
    timeout: int,
    children: list[ProcessIdentity],
) -> Json:
    started = now()
    record: Json = {
        "argv": argv,
        "cwd": str(root),
        "started_utc": started,
        "isolated_session_requested": True,
    }
    process: subprocess.Popen[bytes] | None = None
    boundary: LaunchBoundary | None = None
    interrupted = False
    error: str | None = None
    actions: list[Json] = []
    with (
        (directory / "stdout.log").open("xb") as stdout,
        (directory / "stderr.log").open("xb") as stderr,
    ):
        try:
            ownership_parameters(environment)
            floor = int(time.clock_gettime(time.CLOCK_BOOTTIME) * os.sysconf("SC_CLK_TCK"))
            boundary = LaunchBoundary(None, os.getuid(), None, floor)
            record["process_start_boundary"] = asdict(boundary)
            process = subprocess.Popen(
                argv,
                cwd=root,
                env=environment,
                stdout=stdout,
                stderr=stderr,
                start_new_session=True,
            )
            boundary = LaunchBoundary(process.pid, os.getuid(), process.pid, floor)
            record["process_start_boundary"] = asdict(boundary)
            identity = process_identity(process.pid)
            if identity is None or identity.session != process.pid:
                raise Refusal("Missing isolated child identity")
            children.append(identity)
            record["process"] = asdict(identity)
            require(
                identity.uid == boundary.uid and identity.start_ticks >= floor,
                "Observed child does not match launch UID/start boundary",
            )
            save(directory / "running.json", record)
            if environment.get(STAGING_VARIABLE) == STAGING_MODE and directory.name == "native":
                deadline = time.monotonic() + timeout
                stage_actor = None
                while True:
                    if stage_actor is None:
                        stage_actor = capture_stage_actor(root, environment, directory, children)
                        if stage_actor is not None:
                            record["stage_actor_receipt"] = {
                                "filename": "stage-actor-receipt.json",
                                **fingerprint(directory / "stage-actor-receipt.json"),
                            }
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise subprocess.TimeoutExpired(argv, timeout)
                    try:
                        code = process.wait(timeout=min(0.02, remaining))
                        break
                    except subprocess.TimeoutExpired:
                        continue
            else:
                code = process.wait(timeout=timeout)
        except BaseException as exception:
            interrupted = isinstance(exception, (KeyboardInterrupt, SystemExit))
            error = f"{type(exception).__name__}: {exception}"
            code = None
        finally:
            if boundary is not None:
                child = next(
                    (
                        item
                        for item in children
                        if process is not None
                        and item.pid == process.pid
                        and item.uid == boundary.uid
                        and item.start_ticks >= boundary.start_ticks
                    ),
                    boundary,
                )
                if child is not None:
                    try:
                        # A terminal wrapper does not prove its server/session
                        # descendants are gone, on either success or failure.
                        if error is not None or code != 0 or owned_processes(child, environment):
                            terminate_owned_processes(child, environment, children, actions)
                            if process is not None:
                                process.wait(timeout=3)
                    except (OSError, Refusal, subprocess.TimeoutExpired) as exception:
                        error = f"{error or ''}; cleanup {type(exception).__name__}: {exception}"
                elif process is not None and process.poll() is None:
                    error = f"{error or ''}; no proved child identity for termination"
    record.update(
        {
            "finished_utc": now(),
            "exit_code": code,
            "error": error,
            "interrupted": interrupted,
            "termination_actions": actions,
            "known_campaign_processes": [asdict(child) for child in children],
            "logs": {name: fingerprint(directory / name) for name in ("stdout.log", "stderr.log")},
        }
    )
    save(directory / "execution.json", record)
    return record


def database_files(store: Path) -> list[Path]:
    result: list[Path] = []
    if not store.exists():
        return result
    for path in store.rglob("*"):
        safe_path(path)
        if not path.is_file():
            continue
        if path.name.endswith(DATABASE_SUFFIXES) or any(
            path.name.endswith(suffix + sidecar)
            for suffix in DATABASE_SUFFIXES
            for sidecar in ("-wal", "-shm")
        ):
            result.append(path)
    return sorted(result)


def retain_raw(store: Path, destination: Path) -> Json:
    fresh_directory(destination)
    originals = database_files(store)
    rows: list[Json] = []
    for original in originals:
        before = original.stat()
        target = destination / original.relative_to(store)
        target.parent.mkdir(parents=True, exist_ok=True)
        with original.open("rb") as source, target.open("xb") as copied:
            shutil.copyfileobj(source, copied, 1024 * 1024)
            copied.flush()
            os.fsync(copied.fileno())
        shutil.copystat(original, target)
        actual = fingerprint(original)
        require(actual == fingerprint(target), f"Raw copy differs: {original}")
        after = original.stat()
        require(
            (before.st_ino, before.st_size, before.st_mtime_ns)
            == (after.st_ino, after.st_size, after.st_mtime_ns),
            f"Original mutated during raw copy: {original}",
        )
        rows.append({"original": str(original), "copy": str(target), **actual})
    require(database_files(store) == originals, "Raw database inventory changed during copy")
    primaries = [p for p in originals if p.name.endswith(DATABASE_SUFFIXES)]
    absences = [
        {
            "database": str(path),
            "wal_present": Path(str(path) + "-wal") in originals,
            "shm_present": Path(str(path) + "-shm") in originals,
        }
        for path in primaries
    ]
    return {
        "recorded_utc": now(),
        "primary_diagnostic_sql_before_copy": False,
        "files": rows,
        "database_sidecar_presence": absences,
        "no_database_files_present": not originals,
        "all_originals_preserved": True,
    }


def run_campaign(
    root: Path,
    output: Path,
    campaign: Json,
    ports: Json,
    lineage: list[ProcessIdentity],
    unrelated: Json | None,
) -> Json:
    directory = output / campaign["id"]
    fresh_directory(directory)
    children: list[ProcessIdentity] = []
    port_tuple = tuple(int(ports[name]) for name in PORT_NAMES)
    markers = [output]
    receipt: Json = {"campaign": campaign, "started_utc": now(), "pass": False}
    error: str | None = None
    try:
        preflight = inspect_closure(markers, port_tuple, children, lineage, unrelated)
        save(directory / "preflight.json", preflight)
        store = directory / "store"
        require(not store.exists(), "Cold store already exists")
        environment = campaign_environment(root, directory, campaign, ports)
        controlled = {
            key: value
            for key, value in environment.items()
            if key.startswith(("NEISTRA_", "MOLWEAVE_"))
            or key
            in {
                "TZ",
                "PYTHONHASHSEED",
                "OMP_NUM_THREADS",
                "OPENBLAS_NUM_THREADS",
                "MKL_NUM_THREADS",
                "NUMEXPR_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS",
            }
        }
        save(directory / "controlled-environment.json", controlled)
        base = campaign_command(campaign)
        discovered: Json | None = None
        for phase, extra in (("inventory", ["--list"]), ("native", [])):
            phase_root = directory / phase
            fresh_directory(phase_root)
            result_path = phase_root / "results.json"
            native_output = phase_root / "output"
            phase_env = {**environment, "PLAYWRIGHT_JSON_OUTPUT_FILE": str(result_path)}
            require(not store.exists(), "Discovery created or warmed the cold store")
            execution = launch(
                [*base, "--output", str(native_output), *extra],
                root,
                phase_env,
                phase_root,
                campaign["timeout_seconds"],
                children,
            )
            require(
                execution["exit_code"] == 0 and execution["error"] is None,
                f"{phase} process failed",
            )
            report = json.loads(safe_path(result_path).read_bytes())
            identity = report_identity(report, campaign, native_output, executed=phase == "native")
            if phase == "inventory":
                require(not store.exists(), "Discovery created a store")
                discovered = identity
                closure = inspect_closure(markers, port_tuple, children, lineage, unrelated)
                save(phase_root / "closure.json", closure)
            else:
                require(identity == discovered, "Execution identity differs from discovery")
                receipt["identity"] = identity
        receipt["native_pass"] = True
    except BaseException as exception:
        error = f"{type(exception).__name__}: {exception}"
    finally:
        receipt["error"] = error
        receipt["children"] = [asdict(child) for child in children]
        try:
            closure = inspect_closure(markers, port_tuple, children, lineage, unrelated)
            save(directory / "closure-before-copy.json", closure)
            raw = retain_raw(directory / "store", directory / "closed-raw")
            save(directory / "raw-copy.json", raw)
            after = inspect_closure(markers, port_tuple, children, lineage, unrelated)
            save(directory / "closure-after-copy.json", after)
            receipt["positive_closed"] = True
            receipt["raw_retained"] = True
            receipt["pass"] = bool(receipt.get("native_pass") and raw["files"] and error is None)
        except BaseException as exception:
            receipt["closure_or_retention_error"] = f"{type(exception).__name__}: {exception}"
            receipt["pass"] = False
        receipt["finished_utc"] = now()
        save(directory / "campaign.json", receipt)
    return receipt


def run(root: Path, recipe_path: Path, candidate: str) -> int:
    root = safe_path(root)
    recipe_path = safe_path(recipe_path)
    require(re.fullmatch(r"[0-9a-f]{40}", candidate), "Exact candidate commit required")
    require(git(root, "rev-parse", "HEAD").decode().strip() == candidate, "Candidate HEAD differs")
    recipe = json.loads(recipe_path.read_bytes())
    campaigns = validate_campaigns(recipe)
    output = safe_path(recipe["output_root"], exists=False)
    require(
        output.is_relative_to(root / ".issue-11-evidence"),
        "Output must be owned ignored issue evidence",
    )
    require(output.parent.is_dir(), "Output parent must already exist")
    require(
        subprocess.run(["git", "check-ignore", "-q", str(output)], cwd=root, check=False).returncode
        == 0,
        "Output directory must be ignored",
    )
    fresh_directory(output)
    started = now()
    manifest: Json = {
        "schema": "entry-filter-fresh-campaign-result-v1",
        "candidate": candidate,
        "started_utc": started,
        "complete": False,
        "pass": False,
        "scope": "Explicit fresh-store family component; not the complete release gate",
        "recipe": fingerprint(recipe_path),
        "campaigns": [],
    }
    save(output / "recipe.json", recipe)
    lineage = coordinator_lineage()
    save(output / "coordinator-lineage.json", [asdict(item) for item in lineage])
    try:
        unrelated = load_unrelated_proof(recipe.get("unrelated_process_proof"), started)
        if unrelated is not None:
            save(output / "unrelated-process-proof.json", unrelated)
        before = source_inventory(root)
        guidance_before = guidance_hashes(root)
        save(output / "source-before.json", before)
        save(output / "guidance-hashes-before.json", guidance_before)
        source_capsule(root, output / "source-before.zip", before)
        for campaign in campaigns:
            result = run_campaign(root, output, campaign, recipe["ports"], lineage, unrelated)
            manifest["campaigns"].append(result)
            if not result["pass"]:
                break
        manifest["complete"] = len(manifest["campaigns"]) == len(campaigns)
    except BaseException as exception:
        manifest["error"] = f"{type(exception).__name__}: {exception}"
    finally:
        try:
            after = source_inventory(root)
            guidance_after = guidance_hashes(root)
            save(output / "source-after.json", after)
            save(output / "guidance-hashes-after.json", guidance_after)
            manifest["source_unchanged"] = after == locals().get(
                "before"
            ) and guidance_after == locals().get("guidance_before")
        except BaseException as exception:
            manifest["source_capture_error"] = f"{type(exception).__name__}: {exception}"
            manifest["source_unchanged"] = False
        manifest["finished_utc"] = now()
        manifest["pass"] = bool(
            manifest["complete"]
            and manifest["source_unchanged"]
            and not manifest.get("error")
            and all(row["pass"] for row in manifest["campaigns"])
        )
        save(output / "execution.json", manifest)
    return 0 if manifest["pass"] else 2


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--recipe", required=True, type=Path)
    parser.add_argument("--candidate", required=True)
    arguments = parser.parse_args()
    previous = signal.getsignal(signal.SIGTERM)

    def interrupted(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt("Campaign coordinator received SIGTERM")

    signal.signal(signal.SIGTERM, interrupted)
    try:
        code = run(arguments.root, arguments.recipe, arguments.candidate)
    except (OSError, Refusal, ValueError, KeyError) as exception:
        print(f"Campaign refused: {exception}", file=sys.stderr)
        code = 2
    finally:
        signal.signal(signal.SIGTERM, previous)
    raise SystemExit(code)


if __name__ == "__main__":
    main()
