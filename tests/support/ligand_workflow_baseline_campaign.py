"""Supervise one fresh, explicitly source-bound loading measurement.

This component never opens SQL or replays a historical scientific analysis.
Existing campaign process ownership and its exact desktop exceptions are reused.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import time
import urllib.request
from dataclasses import asdict
from pathlib import Path
from typing import Any

from tests.support import entry_filter_campaign as custody

WORKSPACE_SHA256 = "5dbe562618f3ade6257fc4c9011443e407b7386935f8a25a246e90a17474e190"
CATALOGUE_SHA256 = "fff4e5aa0066e8bc3db5ebf8b3d31b9acae9649341ba5d83661726249d655a31"
RELEASED_RUNTIME = "9c1dfb1f9ea268d084b74fe5216f93afea72f5b9"
MEASUREMENT_PROTOCOL = "selection-browser-boundary-v2"
CANDIDATE_SCHEMA = "ligand-workflow-candidate-source-v1"
DEADLINES = {"real1STP": 60, "navigation30000": 240, "sdf1000": 900}
INTEGRATED_OBSERVATION_PROTOCOL = "integrated-selection-batched-observation-v3"
INTEGRATED_HARNESS_NAMES = {
    "ligand-workflow": {
        "baseline.spec.ts",
        "cache-probe.ts",
        "types.ts",
        "workload.ts",
        "playwright.config.ts",
    },
    "ligand-workflow-integrated": {
        "adapter.ts", "integrated.spec.ts", "playwright.config.ts",
        "coordinate-observation.ts", "workload-observation.ts",
    },
}


def integrated_harness_sources(root: Path) -> dict[str, Any]:
    """Audit exactly the five unchanged helpers and five integrated source files."""
    before: dict[str, Any] = {}
    for directory, names in INTEGRATED_HARNESS_NAMES.items():
        folder = custody.safe_path(root / "tests/qualification" / directory)
        actual = {path.name: path for path in folder.glob("*.ts")}
        custody.require(set(actual) == names, "Exact integrated harness source family required")
        for name in sorted(names):
            path = custody.safe_path(actual[name])
            custody.require(path.is_file(), "Regular integrated qualification source required")
            before[str(path.relative_to(root))] = custody.fingerprint(path)
    return before


def source_equality(root: Path, receipt: dict[str, Any]) -> None:
    files = receipt["files"]
    custody.require(len(files) == 1339, "Complete released catalogue required")
    custody.require(
        hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest() == CATALOGUE_SHA256,
        "Released catalogue digest differs",
    )
    for name, expected in files.items():
        custody.require(
            custody.fingerprint(custody.safe_path(root / name))["sha256"] == expected,
            f"Frozen released source changed: {name}",
        )


def _closed(value: Any, keys: set[str], label: str) -> dict[str, Any]:
    custody.require(isinstance(value, dict) and set(value) == keys, f"Closed {label} required")
    return dict(value)


def _sha256(value: Any, label: str) -> str:
    custody.require(isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value), label)
    return str(value)


def _source_name(value: Any) -> str:
    custody.require(isinstance(value, str) and bool(value), "Source path must be nonempty")
    name = str(value)
    parts = name.split("/")
    custody.require(
        all(re.fullmatch(r"[A-Za-z0-9_.@+\-]+", part) for part in parts)
        and not any(part in {".", "..", ".git", ".venv", "node_modules"} for part in parts),
        f"Unsafe source path: {name!r}",
    )
    return name


def _source_map(value: Any, label: str) -> dict[str, str]:
    custody.require(isinstance(value, dict), f"{label} must be a source map")
    return {
        _source_name(name): _sha256(digest, f"Invalid {label} digest")
        for name, digest in value.items()
    }


def map_digest(files: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        custody.require(key not in result, f"Duplicate manifest key: {key}")
        result[key] = value
    return result


def _refuse_constant(value: str) -> None:
    raise custody.Refusal(f"Nonfinite manifest constant: {value}")


def load_candidate_manifest(path: Path, pin: str, receipt: dict[str, Any]) -> dict[str, Any]:
    """Validate a complete, pinned snapshot map derived from the released catalogue."""
    _sha256(pin, "Exact candidate manifest SHA256 required")
    with custody.safe_path(path).open("rb") as handle:
        body = handle.read(2 * 1024 * 1024 + 1)
    custody.require(len(body) <= 2 * 1024 * 1024, "Candidate manifest size bound exceeded")
    custody.require(hashlib.sha256(body).hexdigest() == pin, "Candidate manifest pin differs")
    try:
        decoded = json.loads(
            body, object_pairs_hook=_unique_object, parse_constant=_refuse_constant
        )
    except (ValueError, UnicodeError) as exception:
        raise custody.Refusal(f"Invalid candidate manifest JSON: {exception}") from exception
    manifest = _closed(
        decoded,
        {"schema", "predecessor", "candidate", "files", "source_map_sha256"},
        "candidate manifest",
    )
    custody.require(manifest["schema"] == CANDIDATE_SCHEMA, "Candidate manifest schema differs")
    predecessor = _closed(manifest["predecessor"], {"commit", "catalogue_sha256"}, "predecessor")
    custody.require(
        predecessor == {"commit": RELEASED_RUNTIME, "catalogue_sha256": CATALOGUE_SHA256},
        "Candidate predecessor binding differs",
    )
    base = _source_map(receipt.get("files"), "released catalogue")
    custody.require(
        len(base) == 1339 and map_digest(base) == CATALOGUE_SHA256,
        "Complete released catalogue required for candidate derivation",
    )
    custody.require(
        receipt.get("commit") == RELEASED_RUNTIME and receipt.get("tag") == "v0.40.0",
        "Released receipt commit/tag differs",
    )
    candidate = _closed(
        manifest["candidate"], {"base_commit", "working_delta"}, "candidate identity"
    )
    custody.require(
        isinstance(candidate["base_commit"], str)
        and re.fullmatch(r"[a-f0-9]{40}", candidate["base_commit"]),
        "Exact candidate base commit required",
    )
    delta = _closed(
        candidate["working_delta"],
        {"additions", "replacements", "deletions"},
        "candidate working delta",
    )
    additions = _source_map(delta["additions"], "additions")
    deletions = _source_map(delta["deletions"], "deletions")
    custody.require(isinstance(delta["replacements"], dict), "Replacements must be a source map")
    replacements: dict[str, dict[str, Any]] = {}
    for name, change in delta["replacements"].items():
        replacements[_source_name(name)] = _closed(
            change, {"before_sha256", "after_sha256"}, "replacement"
        )
    custody.require(
        bool(additions or deletions or replacements), "Nonempty candidate delta required"
    )
    groups = [set(additions), set(deletions), set(replacements)]
    custody.require(
        not any(groups[i] & groups[j] for i in range(3) for j in range(i)),
        "Candidate delta paths overlap",
    )
    expected = dict(base)
    for name, digest in additions.items():
        custody.require(name not in base, f"Addition already exists: {name}")
        expected[name] = digest
    for name, digest in deletions.items():
        custody.require(base.get(name) == digest, f"Deletion prior identity differs: {name}")
        del expected[name]
    for name, change in replacements.items():
        before = _sha256(change["before_sha256"], "Invalid replacement prior digest")
        after = _sha256(change["after_sha256"], "Invalid replacement final digest")
        custody.require(
            before != after and base.get(name) == before,
            f"Replacement prior identity differs or no-op: {name}",
        )
        expected[name] = after
    supplied = _source_map(manifest["files"], "candidate complete map")
    custody.require(
        supplied == expected, "Candidate complete map does not equal released plus exact delta"
    )
    custody.require(
        _sha256(manifest["source_map_sha256"], "Candidate map digest required")
        == map_digest(expected),
        "Candidate complete-map digest differs",
    )
    custody.require("apps/web/src/workspace.tsx" in expected, "Measured workspace source required")
    return manifest


def candidate_source_equality(root: Path, manifest: dict[str, Any]) -> None:
    """A fresh snapshot contains only its closed source set and own installed dependencies."""
    custody.safe_path(root)
    files = _source_map(manifest["files"], "candidate complete map")
    ignored = {".venv", "node_modules", "apps/web/node_modules"}
    actual: set[str] = set()

    def refuse_walk_error(error: OSError) -> None:
        raise custody.Refusal(f"Candidate source traversal failed: {error}") from error

    for directory, names, leaves in os.walk(root, followlinks=False, onerror=refuse_walk_error):
        parent = Path(directory)
        for name in list(names):
            path = parent / name
            relative = path.relative_to(root).as_posix()
            custody.safe_path(path)
            if relative in ignored:
                names.remove(name)
        for name in leaves:
            path = custody.safe_path(parent / name)
            custody.require(path.is_file(), f"Nonregular candidate source: {path}")
            actual.add(path.relative_to(root).as_posix())
    custody.require(actual == set(files), "Candidate source set has missing or extra files")
    for name, digest in files.items():
        custody.require(
            custody.fingerprint(custody.safe_path(root / name))["sha256"] == digest,
            f"Candidate source changed: {name}",
        )


def ports() -> tuple[int, int, int]:
    sockets: list[socket.socket] = []
    try:
        for _ in range(3):
            channel = socket.socket()
            channel.bind(("127.0.0.1", 0))
            sockets.append(channel)
        values = tuple(int(channel.getsockname()[1]) for channel in sockets)
        return values[0], values[1], values[2]
    finally:
        for channel in sockets:
            channel.close()


def wait_for_services(urls: list[str], process: subprocess.Popen[bytes]) -> None:
    deadline = time.monotonic() + 30
    pending = set(urls)
    while pending:
        custody.require(process.poll() is None, "Owned service supervisor exited before readiness")
        for url in list(pending):
            try:
                with urllib.request.urlopen(url, timeout=1) as response:
                    if response.status == 200:
                        pending.remove(url)
            except OSError:
                pass
        custody.require(
            time.monotonic() < deadline, "Existing30s service readiness deadline expired"
        )
        if pending:
            time.sleep(0.1)


def graceful_supervisor_stop(
    process: subprocess.Popen[bytes],
    owner: custody.ProcessIdentity,
    environment: dict[str, str],
) -> dict[str, Any]:
    """Signal only the proved supervisor; its existing shutdown owns children."""
    record: dict[str, Any] = {"started_utc": custody.now(), "pid": process.pid}
    if process.poll() is not None:
        return {**record, "outcome": "already-exited", "exit_code": process.returncode}
    nonce, data_directory = custody.ownership_parameters(environment)
    actual = custody.process_identity(process.pid)
    custody.require(
        actual is not None
        and (actual.pid, actual.uid, actual.session, actual.start_ticks)
        == (owner.pid, owner.uid, owner.session, owner.start_ticks),
        "Supervisor birth identity changed before graceful stop",
    )
    if actual is None:
        raise custody.Refusal("Supervisor identity unavailable")
    record["identity"] = asdict(actual)
    record["ownership"] = {"nonce": nonce, "data_directory": data_directory}
    custody.require(
        custody.environment_owns_process(actual.pid, nonce, data_directory),
        "Supervisor nonce/store ownership differs",
    )
    descriptor = os.pidfd_open(actual.pid)
    try:
        current = custody.process_identity(actual.pid)
        custody.require(
            current is not None
            and (current.uid, current.session, current.start_ticks, current.command_sha256)
            == (actual.uid, actual.session, actual.start_ticks, actual.command_sha256),
            "Supervisor identity changed before pidfd signal",
        )
        custody.require(
            custody.environment_owns_process(actual.pid, nonce, data_directory),
            "Supervisor nonce/store ownership changed before pidfd signal",
        )
        signal.pidfd_send_signal(descriptor, signal.SIGTERM)
        record["signal_sent"] = int(signal.SIGTERM)
        record["signal_transport"] = "pidfd"
    finally:
        os.close(descriptor)
    wait_started = time.monotonic()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired as exception:
        # The existing supervisor has its own five-second child grace. Budget
        # exhaustion is an explicit transition to the unchanged owned fallback,
        # never a second wait or a waiver of identity refusal/positive closure.
        return {
            **record,
            "outcome": "supervisor-wait-budget-exhausted",
            "exit_code_at_boundary": process.poll(),
            "wait_budget_seconds": 5,
            "timeout": str(exception),
            "finished_utc": custody.now(),
            "remaining_owned_fallback_and_positive_closure_required": True,
            "wait_elapsed_seconds": time.monotonic() - wait_started,
        }
    return {
        **record,
        "outcome": "supervisor-signalled-and-waited",
        "exit_code": process.returncode,
        "finished_utc": custody.now(),
        "wait_budget_seconds": 5,
        "wait_elapsed_seconds": time.monotonic() - wait_started,
    }


def teardown(
    process: subprocess.Popen[bytes] | None,
    owner: custody.ProcessIdentity | custody.LaunchBoundary,
    environment: dict[str, str],
    children: list[custody.ProcessIdentity],
    lineage: list[custody.ProcessIdentity],
    proof: dict[str, Any] | None,
    store: Path,
    selected_ports: tuple[int, int, int],
    actions: list[dict[str, Any]],
) -> dict[str, Any]:
    errors: list[str] = []
    discovered: list[dict[str, Any]] = []
    supervisor: dict[str, Any] | None = None
    closure: dict[str, Any] | None = None
    try:
        # Record sessions before their readable environments can disappear.
        for owned in custody.owned_processes(owner, environment):
            item = owned.identity
            discovered.append(asdict(item))
            if not any((x.pid, x.start_ticks) == (item.pid, item.start_ticks) for x in children):
                children.append(item)
        if process is not None and isinstance(owner, custody.ProcessIdentity):
            supervisor = graceful_supervisor_stop(process, owner, environment)
    except BaseException as exception:
        errors.append(f"graceful cleanup {type(exception).__name__}: {exception}")
    try:
        if custody.owned_processes(owner, environment):
            custody.terminate_owned_processes(owner, environment, children, actions)
        if process is not None:
            process.poll()  # Reap without another supervisor-wait budget.
    except BaseException as exception:
        errors.append(f"fallback cleanup {type(exception).__name__}: {exception}")
    try:
        closure = custody.inspect_closure([store], selected_ports, children, lineage, proof)
        if process is not None:
            process.poll()
            custody.require(
                process.returncode is not None, "Supervisor termination unobserved after closure"
            )
    except BaseException as exception:
        errors.append(f"closure {type(exception).__name__}: {exception}")
    return {
        "errors": errors,
        "supervisor_stop": supervisor,
        "discovered_owned_processes_before_stop": discovered,
        "closure": closure,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--source-receipt", type=Path, required=True)
    parser.add_argument("--unrelated-proof", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--workload", choices=tuple(DEADLINES), required=True)
    parser.add_argument("--project", choices=("chromium", "mobile-chromium"), required=True)
    parser.add_argument("--diagnostic-profile", action="store_true")
    parser.add_argument("--admission-bound", type=int, choices=(1, 4))
    parser.add_argument("--integrated-selection", action="store_true")
    parser.add_argument("--candidate-manifest", type=Path)
    parser.add_argument("--candidate-manifest-sha256")
    args = parser.parse_args()
    custody.require(
        (args.candidate_manifest is None) == (args.candidate_manifest_sha256 is None),
        "Candidate manifest and exact pin must be supplied together",
    )
    custody.require(
        not args.integrated_selection
        or (not args.diagnostic_profile and args.admission_bound is None),
        "Integrated selection cannot combine with CPU or admission diagnostic",
    )
    custody.require(
        not args.integrated_selection or args.candidate_manifest is not None,
        "Integrated selection requires a complete pinned candidate manifest",
    )
    custody.require(
        args.admission_bound is None
        or (not args.diagnostic_profile and args.workload == "sdf1000"),
        "Admission diagnostic is only sdf1000 and cannot combine with CPU diagnostic",
    )
    custody.require(
        not args.diagnostic_profile
        or (args.workload == "navigation30000" and args.project == "chromium"),
        "The separate CPU diagnostic is exactly navigation30000 on chromium",
    )
    root, frozen = custody.safe_path(args.root), custody.safe_path(args.source_root)
    output = custody.safe_path(args.output, exists=False)
    custody.fresh_directory(output)
    receipt = json.loads(custody.safe_path(args.source_receipt).read_bytes())
    candidate_manifest = (
        load_candidate_manifest(args.candidate_manifest, args.candidate_manifest_sha256, receipt)
        if args.candidate_manifest is not None
        else None
    )
    if candidate_manifest is None:
        source_equality(frozen, receipt)
        workspace_sha256 = WORKSPACE_SHA256
    else:
        candidate_source_equality(frozen, candidate_manifest)
        workspace_sha256 = candidate_manifest["files"]["apps/web/src/workspace.tsx"]
    kind = "candidate-source" if candidate_manifest is not None else "released-source"
    manifest_path = args.candidate_manifest or args.source_receipt
    manifest_pin = custody.fingerprint(manifest_path)
    measurement_identity = {
        "kind": kind,
        "protocol": MEASUREMENT_PROTOCOL,
        "source_root": str(frozen),
        "source_manifest": {"path": str(manifest_path), **manifest_pin},
        "source_map_sha256": candidate_manifest["source_map_sha256"]
        if candidate_manifest
        else CATALOGUE_SHA256,
        "source_count": len(candidate_manifest["files"]) if candidate_manifest else 1339,
        "base_commit": candidate_manifest["candidate"]["base_commit"]
        if candidate_manifest
        else RELEASED_RUNTIME,
        "working_delta_sha256": hashlib.sha256(
            json.dumps(candidate_manifest["candidate"]["working_delta"], sort_keys=True).encode()
        ).hexdigest()
        if candidate_manifest
        else None,
        "predecessor": {"commit": RELEASED_RUNTIME, "catalogue_sha256": CATALOGUE_SHA256},
    }
    workspace = frozen / "apps/web/src/workspace.tsx"
    custody.require(
        custody.fingerprint(workspace)["sha256"] == workspace_sha256,
        "Measured QueryClient construction module differs",
    )
    proof_pin = {"path": str(args.unrelated_proof), **custody.fingerprint(args.unrelated_proof)}
    proof = custody.load_unrelated_proof(proof_pin, custody.now())
    lineage = custody.coordinator_lineage()
    store = output / "store"
    custody.require(not store.exists(), "Fresh exclusively owned store required")
    api, worker, web = ports()
    # Never inherit database routing or an experiment from another campaign.
    for name in os.environ:
        custody.require(
            name not in {"DATABASE_URL", "NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL"},
            "Inherited database routing is forbidden",
        )
    environment = {
        name: value
        for name, value in os.environ.items()
        if not name.startswith(("NEISTRA_", "MOLWEAVE_", "PLAYWRIGHT_JSON_"))
        and name not in {"PYTHONPATH", "VIRTUAL_ENV", "UV_PROJECT_ENVIRONMENT", "VITE_API_TARGET"}
    }
    environment.update(
        {
            custody.NONCE_VARIABLE: secrets.token_hex(32),
            custody.DATA_VARIABLE: str(store),
            "NEISTRA_DATA_DIR": str(store),
            "NEISTRA_ENABLE_TEST_ROUTES": "1",
            "NEISTRA_API_PORT": str(api),
            "NEISTRA_WEB_PORT": str(web),
            "NEISTRA_JOB_WORKER_HEALTH_PORT": str(worker),
            "VITE_API_TARGET": f"http://127.0.0.1:{api}",
            "NEISTRA_PERFORMANCE": "0",
            "PYTHONHASHSEED": "0",
            "PYTHONDONTWRITEBYTECODE": "1",
            "TZ": "UTC",
            "OMP_NUM_THREADS": "1",
            "OPENBLAS_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "NUMEXPR_NUM_THREADS": "1",
            "VECLIB_MAXIMUM_THREADS": "1",
            "NEISTRA_BASELINE_BASE_URL": f"http://127.0.0.1:{web}",
            "NEISTRA_BASELINE_SOURCE_ROOT": str(frozen),
            "NEISTRA_BASELINE_WORKSPACE_SHA256": workspace_sha256,
            "NEISTRA_BASELINE_MEASUREMENT_IDENTITY": json.dumps(measurement_identity),
            "NEISTRA_BASELINE_OUTPUT": str(output / "browser-output"),
            "PLAYWRIGHT_JSON_OUTPUT_FILE": str(output / "browser.json"),
        }
    )
    environment["PATH"] = str(frozen / ".venv/bin") + os.pathsep + environment.get("PATH", "")
    if args.admission_bound is not None:
        environment["NEISTRA_ADMISSION_BOUND"] = str(args.admission_bound)
    title = (
        f"{args.workload}: integrated Selection tools cold chain and three warm chains"
        if args.integrated_selection
        else "sdf1000: qualification-only admission cold and three warm repeats"
        if args.admission_bound is not None
        else f"navigation30000: {kind} cold carbon renderer CPU attribution diagnostic"
        if args.diagnostic_profile
        else f"{args.workload}: {kind} cold chain and three warm chains"
    )
    harness = root / "tests/qualification/ligand-workflow"
    selected_harness = (
        root / "tests/qualification/ligand-workflow-integrated"
        if args.integrated_selection
        else root / "tests/qualification/ligand-workflow-admission"
        if args.admission_bound is not None
        else root / "tests/qualification/ligand-workflow-diagnostic"
        if args.diagnostic_profile
        else harness
    )
    if args.integrated_selection:
        custody.require(
            kind == "candidate-source", "Integrated selection requires candidate-source"
        )
        environment["NEISTRA_INTEGRATED_HARNESS_ROOT"] = str(
            custody.safe_path(selected_harness).resolve()
        )
    diagnostic = args.diagnostic_profile or args.admission_bound is not None
    source_directories = [harness, selected_harness] if diagnostic else [harness]
    before = (
        integrated_harness_sources(root)
        if args.integrated_selection
        else {
            str(path.relative_to(root)): custody.fingerprint(path)
            for directory in source_directories
            for path in sorted(directory.glob("*.ts"))
        }
    )
    custody.require(
        len(before)
        == (
            10
            if args.integrated_selection
            else 8
            if args.admission_bound is not None
            else 7
            if args.diagnostic_profile
            else 5
        ),
        "Exact baseline/diagnostic source family required",
    )
    coordinator_sources = {
        "coordinator": custody.safe_path(Path(__file__)),
        "ownership": custody.safe_path(Path(custody.__file__)),
    }
    coordinator_before = {
        name: custody.fingerprint(path) for name, path in coordinator_sources.items()
    }
    custody.save(
        output / "preparation.json",
        {
            "recorded_utc": custody.now(),
            "frozen_source_receipt": custody.fingerprint(args.source_receipt),
            "workload": args.workload,
            "project": args.project,
            "title": title,
            "diagnostic_prefix_only_not_complete_baseline": diagnostic,
            "admission_diagnostic_only_not_native_workflow": args.admission_bound is not None,
            "admission_bound": args.admission_bound,
            "observation_protocol": "qualification-admission-v1"
            if args.admission_bound is not None
            else INTEGRATED_OBSERVATION_PROTOCOL
            if args.integrated_selection
            else MEASUREMENT_PROTOCOL,
            "integrated_selection": args.integrated_selection,
            "source_binding_protocol": MEASUREMENT_PROTOCOL,
            "coordinator_sources": coordinator_before,
            "harness": before,
            "source_count": measurement_identity["source_count"],
            "measurement_identity": measurement_identity,
            "ports": [api, worker, web],
            "data_directory": str(store),
            "unrelated_proof": proof_pin,
            "existing_whole_case_deadline_seconds": DEADLINES[args.workload],
            "limits": (
                "Explicit measured application identity; "
                "no resource/cap/host-setting/exclusion changes. "
                f"Instrumented {kind} observation only."
            ),
        },
    )
    children: list[custody.ProcessIdentity] = []
    actions: list[dict[str, Any]] = []
    process: subprocess.Popen[bytes] | None = None
    owner: custody.ProcessIdentity | custody.LaunchBoundary | None = None
    error: str | None = None
    result: dict[str, Any] | None = None
    closure: dict[str, Any] | None = None
    sources_unchanged = False
    teardown_record: dict[str, Any] | None = None
    with (
        (output / "services.stdout").open("xb") as stdout,
        (output / "services.stderr").open("xb") as stderr,
    ):
        try:
            custody.ownership_parameters(environment)
            owner = custody.LaunchBoundary(
                None,
                os.getuid(),
                None,
                int(time.clock_gettime(time.CLOCK_BOOTTIME) * os.sysconf("SC_CLK_TCK")),
            )
            process = subprocess.Popen(
                ["node", "scripts/dev.mjs"],
                cwd=frozen,
                env=environment,
                stdout=stdout,
                stderr=stderr,
                start_new_session=True,
            )
            identity = custody.process_identity(process.pid)
            custody.require(
                identity is not None and identity.session == process.pid,
                "Owned supervisor identity unavailable",
            )
            if identity is None:
                raise custody.Refusal("Owned supervisor identity unavailable")
            children.append(identity)
            owner = identity
            custody.save(output / "services-running.json", asdict(identity))
            wait_for_services(
                [
                    f"http://127.0.0.1:{api}/api/v1/health",
                    f"http://127.0.0.1:{worker}/health",
                    f"http://127.0.0.1:{web}",
                ],
                process,
            )
            with urllib.request.urlopen(
                f"http://127.0.0.1:{web}/src/workspace.tsx", timeout=15
            ) as response:
                served = response.read()
            (output / "original-served-workspace.js").write_bytes(served)
            environment["NEISTRA_BASELINE_SERVED_WORKSPACE_SHA256"] = hashlib.sha256(
                served
            ).hexdigest()
            custody.fresh_directory(output / "native")
            result = custody.launch(
                [
                    "corepack",
                    "pnpm",
                    "exec",
                    "playwright",
                    "test",
                    "--config",
                    str(selected_harness / "playwright.config.ts"),
                    "--project",
                    args.project,
                    "--grep",
                    r"(?:^| )" + re.escape(title) + "$",
                    "--forbid-only",
                ],
                root,
                environment,
                output / "native",
                DEADLINES[args.workload] + 30,
                children,
            )
            custody.require(
                result["exit_code"] == 0 and result["error"] is None,
                "Native baseline failed; retain this attempt",
            )
        except BaseException as exception:
            error = f"{type(exception).__name__}: {exception}"
        finally:
            if owner is not None:
                teardown_record = teardown(
                    process,
                    owner,
                    environment,
                    children,
                    lineage,
                    proof,
                    store,
                    (api, worker, web),
                    actions,
                )
                closure = teardown_record["closure"]
                if teardown_record["errors"]:
                    error = f"{error or ''}; {'; '.join(teardown_record['errors'])}"
    try:
        if candidate_manifest is None:
            source_equality(frozen, receipt)
        else:
            candidate_source_equality(frozen, candidate_manifest)
        custody.require(
            custody.fingerprint(manifest_path) == manifest_pin,
            "Source manifest changed during campaign",
        )
        sources_unchanged = True
        after = (
            integrated_harness_sources(root)
            if args.integrated_selection
            else {
                str(path.relative_to(root)): custody.fingerprint(path)
                for directory in source_directories
                for path in sorted(directory.glob("*.ts"))
            }
        )
        custody.require(after == before, "Baseline harness changed during campaign")
        custody.require(
            {name: custody.fingerprint(path) for name, path in coordinator_sources.items()}
            == coordinator_before,
            "Coordinator/ownership source changed during campaign",
        )
    except (OSError, custody.Refusal) as exception:
        error = f"{error or ''}; source {type(exception).__name__}: {exception}"
    custody.save(
        output / "terminal.json",
        {
            "finished_utc": custody.now(),
            "error": error,
            "native": result,
            "closure": closure,
            "services_exit_code": process.returncode if process else None,
            "cleanup_actions": actions,
            "teardown": teardown_record,
            "all1339_frozen_sources_unchanged": sources_unchanged
            if candidate_manifest is None
            else None,
            "measured_sources_unchanged": sources_unchanged,
            "measurement_identity": measurement_identity,
            "coordinator_sources": coordinator_before,
            "admission_bound": args.admission_bound,
            "admission_diagnostic_only_not_native_workflow": args.admission_bound is not None,
            "integrated_selection": args.integrated_selection,
            "observation_protocol": INTEGRATED_OBSERVATION_PROTOCOL
            if args.integrated_selection
            else "qualification-admission-v1"
            if args.admission_bound is not None
            else MEASUREMENT_PROTOCOL,
            "source_binding_protocol": MEASUREMENT_PROTOCOL,
            "unrelated_proof_unchanged": custody.fingerprint(args.unrelated_proof)
            == {k: proof_pin[k] for k in ("bytes", "sha256")},
            "raw_store_retained_in_place": True,
            "SQL_or_historical_analysis_replay": False,
        },
    )
    print(
        json.dumps({"output": str(output), "error": error, "exit_code": 0 if error is None else 1})
    )
    return 0 if error is None else 1


def run_cli() -> int:
    previous = signal.getsignal(signal.SIGTERM)

    def interrupted(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt("Baseline coordinator received SIGTERM")

    signal.signal(signal.SIGTERM, interrupted)
    try:
        return main()
    finally:
        signal.signal(signal.SIGTERM, previous)


if __name__ == "__main__":
    raise SystemExit(run_cli())
