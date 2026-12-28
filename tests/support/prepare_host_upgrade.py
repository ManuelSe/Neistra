"""Prepare two operator-approved test catalogs in a new, disposable directory."""

from __future__ import annotations

import hashlib
import json
import secrets
import shutil
import sys
from pathlib import Path

from neistra_api.environment_policy import load_catalog, load_policy, stage_artifact

from tests.support.host_upgrade_fixture import build_upgrade_wheels


def prepare(policy_root: Path, upstream: Path, target: Path, *, slow: bool = False) -> None:
    release = load_catalog(policy_root, load_policy(policy_root))
    target.mkdir(mode=0o700)
    artifacts = target / "artifacts"
    artifacts.mkdir(mode=0o700)
    key = secrets.token_hex(32)
    (target / "test.key").write_text(key)
    base = release.model_dump(mode="json", exclude={"catalog_sha256", "packages"})
    packages = []
    for package in release.packages:
        if package.kind in {"dependency", "core"}:
            stage_artifact(policy_root, package, artifacts)
            packages.append(package.model_dump(mode="json"))
    for plugin in build_upgrade_wheels(upstream, artifacts, slow=slow):
        catalog = json.dumps({**base, "packages": [*packages, plugin.model_dump(mode="json")]})
        config = {
            "schema_version": 1,
            "mode": "local",
            "permissions": ["manage"],
            "token_sha256": hashlib.sha256(key.encode()).hexdigest(),
            "catalog_sha256": hashlib.sha256(catalog.encode()).hexdigest(),
        }
        (target / f"catalog-{plugin.version}.json").write_text(catalog)
        (target / f"policy-{plugin.version}.json").write_text(json.dumps(config))
    for name in ("catalog", "policy"):
        shutil.copyfile(target / f"{name}-1.json", target / f"{name}.json")
    load_catalog(target, load_policy(target))


if __name__ == "__main__":
    import os

    os.umask(0o077)
    prepare(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
