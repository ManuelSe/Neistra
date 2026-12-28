"""Run the disposable offline plugin upgrade check. See host_upgrade_ci.md."""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

from neistra_api.environment_policy import PackageSelection, load_catalog, load_policy
from neistra_api.host_runtime import runtime_root

from tests.support.host_upgrade_fixture import REVISION
from tests.support.prepare_host_upgrade import prepare

ROOT = Path(__file__).resolve().parents[2]
WHEELS = {
    "1": "a261349e70f848daaa4405b74ec6df3b8583556d99f795eaa526b3783ff1b4e4",
    "2": "9bf5a768b2ad09116a5b0181477ebd53fbea7c7f62f0ab716f00220d181296a1",
}


def bootstrap(catalog: Path, source: Path, target: Path) -> None:
    prepare(catalog, source, target, slow=True)
    for version in ("2", "1"):  # Leave the original catalog active.
        for name in ("catalog", "policy"):
            shutil.copyfile(target / f"{name}-{version}.json", target / f"{name}.json")
        release = load_catalog(target, load_policy(target))
        packages = release.select(
            PackageSelection(
                catalog_sha256=release.catalog_sha256, package_ids=("example-producer",)
            ),
            platform="linux-64",
            python="3.12",
            host_api=1,
        )
        (core,) = (package for package in packages if package.kind == "core")
        (plugin,) = (package for package in packages if package.kind == "plugin")
        if core.revision != REVISION or plugin.sha256 != WHEELS[version]:
            raise ValueError("Unexpected Core revision or upgrade fixture.")
        print(f"v{version} catalog={release.catalog_sha256} packages={len(packages)}")


def browser_environment(policy: Path, store: Path, micromamba: Path) -> dict[str, str]:
    keys = ("HOME", "PATH", "LANG", "COREPACK_HOME", "XDG_CACHE_HOME", "PLAYWRIGHT_BROWSERS_PATH")
    env = {name: os.environ[name] for name in keys if name in os.environ}
    env.update(
        CI="1",
        COREPACK_ENABLE_NETWORK="0",
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1",
        PLAYWRIGHT_JSON_OUTPUT_FILE=str(policy.parent / "result.json"),
        NEISTRA_E2E_DATA_DIR=str(store),
        NEISTRA_MICROMAMBA=str(micromamba),
        NEISTRA_UPGRADE_TEST=str(policy),
        NEISTRA_UPGRADE_ACTIVE="1",
        NEISTRA_ENVIRONMENT_POLICY=str(policy),
    )
    with ExitStack() as sockets:
        for role in ("API", "WEB", "WORKER"):
            sock = sockets.enter_context(socket.socket())
            sock.bind(("127.0.0.1", 0))
            env[f"NEISTRA_E2E_{role}_PORT"] = str(sock.getsockname()[1])
    return env


def evidence(policy: Path, store: Path) -> None:
    stats = json.loads((policy.parent / "result.json").read_bytes())["stats"]
    if stats["expected"] != 1 or any(stats[key] for key in ("skipped", "flaky", "unexpected")):
        raise ValueError("Expected one passing Chromium upgrade test.")
    (pid,) = (policy / "api.pid").read_text().splitlines()
    registry = json.loads(
        (runtime_root(store) / "scientific-environments/registry.json").read_bytes()
    )
    digests = {
        package["version"]: entry["digest"]
        for entry in registry["versions"]
        for package in entry["packages"]
        if package["package_id"] == "example-producer"
    }
    if len(set(digests.values())) != 2 or registry["active"] != digests["1"]:
        raise ValueError("Expected two distinct installations and rollback to v1.")
    runs = (json.loads(path.read_bytes()) for path in store.glob("host-runs/*/*.json"))
    completed = [run for run in runs if run["complete"] and run["status"] == "COMPLETED"]
    if sorted(run["environment"] for run in completed) != sorted(digests.values()):
        raise ValueError("Expected one completed run from each installation.")
    protocols = {".".join(map(str, run["protocol"])) for run in completed}
    (protocol,) = protocols
    print(f"PASS api_pid={int(pid)} protocol={protocol} v1={digests['1']} v2={digests['2']}")


def failure_location(report: Path) -> str:
    """Only print line numbers from test frames. Reports can contain operator keys."""
    try:
        raw = report.read_text(encoding="utf-8")
    except (OSError, UnicodeError):
        return "no browser report"
    frames = re.findall(r"host-upgrade[.]spec[.]ts:([0-9]{1,5}):[0-9]{1,5}\b", raw)
    return "spec lines " + ", ".join(dict.fromkeys(frames)) if frames else "no spec frame"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--core-source", type=Path, required=True)
    parser.add_argument("--micromamba", type=Path, required=True)
    parser.add_argument("--check-only", action="store_true")
    args = parser.parse_args()
    if (sys.platform, platform.machine(), sys.version_info[:2]) != ("linux", "x86_64", (3, 12)):
        parser.error("Expected Linux x86-64 with Python 3.12.")
    binary = args.micromamba.resolve(strict=True)
    if not binary.is_file() or not os.access(binary, os.X_OK):
        parser.error("Supply an executable micromamba.")
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    print(f"checkout={commit} core={REVISION}", flush=True)
    with TemporaryDirectory(prefix="neistra-upgrade-", dir="/tmp") as temp:
        root = Path(temp)
        policy, store = root / "policy", root / "data"
        bootstrap(args.catalog, args.core_source, policy)
        env = browser_environment(policy, store, binary)
        if args.check_only:
            print("Bootstrap verified. Browser and installation skipped.")
            return
        # The operator key may occur in browser diagnostics. Never publish raw reports.
        result = subprocess.run(
            [
                "corepack",
                "pnpm",
                "exec",
                "playwright",
                "test",
                "tests/installed/host-upgrade.spec.ts",
                "--config=playwright.host-upgrade.config.ts",
                "--project=chromium",
                "--workers=1",
                "--reporter=json",
                f"--output={root / 'results'}",
            ],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode:
            location = failure_location(root / "result.json")
            raise SystemExit(
                f"Chromium upgrade check failed (exit {result.returncode}, {location})."
            )
        evidence(policy, store)


if __name__ == "__main__":
    os.umask(0o077)
    main()
