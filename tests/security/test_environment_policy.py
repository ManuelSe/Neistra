from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

import pytest
from neistra_api.environment_policy import (
    PackageSelection,
    ReleaseCatalog,
    load_catalog,
    load_policy,
    stage_artifact,
)

TOKEN = "c" * 64
PAYLOAD = b"x" * (1024**2 + 3)


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _write(path: Path, data: bytes) -> None:
    path.write_bytes(data)
    path.chmod(0o600)


def _package(name: str, kind: str, **changes: Any) -> dict[str, Any]:
    return {
        "package_id": name,
        "kind": kind,
        "version": "1.0",
        "revision": "a" * 40,
        "filename": name.replace("-", "_") + "-1.0-py3-none-any.whl",
        "artifact_type": "wheel",
        "sha256": _digest(PAYLOAD),
        "size": len(PAYLOAD),
        "python_min": "3.9",
        "python_max": "3.12",
        "qualification": "tested",
        **changes,
    }


@pytest.fixture
def release() -> dict[str, Any]:
    return {
        "schema_version": 1,
        "platform": "linux-64",
        "host_api_min": 1,
        "host_api_max": 2,
        "packages": [
            _package("caddforge-core", "core"),
            _package("sample", "plugin", requires=["helper"]),
            _package("helper", "dependency", requires=["lib"]),
            _package("lib", "dependency", artifact_type="conda", filename="lib-1.0-py_0.conda"),
            _package("optional", "engine", conflicts=["lib"], qualification="unknown"),
        ],
    }


def _pin(directory: Path, release: dict[str, Any], **changes: Any) -> None:
    raw = json.dumps(release).encode()
    policy = {
        "schema_version": 1,
        "mode": "local",
        "permissions": ["manage"],
        "token_sha256": _digest(TOKEN.encode()),
        "catalog_sha256": _digest(raw),
        **changes,
    }
    _write(directory / "policy.json", json.dumps(policy).encode())
    _write(directory / "catalog.json", raw)


def _load(directory: Path) -> ReleaseCatalog:
    return load_catalog(directory, load_policy(directory))


def _selection(catalog: ReleaseCatalog, *keys: str) -> PackageSelection:
    return PackageSelection(catalog_sha256=catalog.catalog_sha256, package_ids=keys)


@pytest.mark.parametrize(
    ("mode", "peer", "secure", "allowed"),
    [
        ("local", "127.0.0.1", False, True),
        ("local", "::1", True, True),
        ("local", "192.168.1.2", True, False),
        ("personal_remote", "192.168.1.2", False, False),
        ("personal_remote", "192.168.1.2", True, True),
        ("personal_remote", None, True, False),
        ("disabled", "127.0.0.1", True, False),
    ],
)
def test_environment_authority(
    tmp_path: Path,
    release: dict[str, Any],
    mode: str,
    peer: str | None,
    secure: bool,
    allowed: bool,
) -> None:
    _pin(tmp_path, release, mode=mode)
    policy = load_policy(tmp_path)
    assert "token_sha256" not in repr(policy) + policy.model_dump_json()
    for token in (None, "lan-access", "0" * 64, "é" * 64):
        with pytest.raises(PermissionError):
            policy.authorize(token=token, peer=peer, secure=secure)
    with pytest.raises(PermissionError):
        policy.authorize(token=TOKEN, peer=peer, secure=secure, action="schedule")
    if allowed:
        policy.authorize(token=TOKEN, peer=peer, secure=secure)
    else:
        with pytest.raises(PermissionError):
            policy.authorize(token=TOKEN, peer=peer, secure=secure)


def test_environment_scheduler_only(tmp_path: Path, release: dict[str, Any]) -> None:
    _pin(tmp_path, release, permissions=["schedule"])
    policy = load_policy(tmp_path)
    policy.authorize(token=TOKEN, peer="::1", secure=False, action="schedule")
    with pytest.raises(PermissionError):
        policy.authorize(token=TOKEN, peer="::1", secure=False)


def test_environment_refresh(tmp_path: Path, release: dict[str, Any]) -> None:
    _pin(tmp_path, release)
    previous = _load(tmp_path)
    selection = _selection(previous, "sample")
    selected = previous.select(selection, platform="linux-64", python="3.10", host_api=1)
    assert [p.package_id for p in selected] == ["caddforge-core", "sample", "helper", "lib"]
    release["packages"].append(_package("new-plugin", "plugin"))
    _write(tmp_path / "catalog.json", json.dumps(release).encode())
    with pytest.raises(ValueError, match="integrity"):
        _load(tmp_path)
    _pin(tmp_path, release)
    current = _load(tmp_path)
    with pytest.raises(ValueError, match="Catalog changed"):
        current.select(selection, platform="linux-64", python="3.10", host_api=1)
    selection = _selection(current, "new-plugin")
    selected = current.select(selection, platform="linux-64", python="3.12", host_api=2)
    assert [p.package_id for p in selected] == ["caddforge-core", "new-plugin"]


@pytest.mark.parametrize(
    ("keys", "platform", "python", "host"),
    [
        (["unknown"], "linux-64", "3.12", 1),
        (["sample", "sample"], "linux-64", "3.12", 1),
        (["helper"], "linux-64", "3.12", 1),
        (["sample", "optional"], "linux-64", "3.12", 1),
        (["sample"], "linux-64", "3.13", 1),
        (["sample"], "linux-64", "3.8", 1),
        (["sample"], "linux-64", "3.12", 3),
        (["sample"], "osx-arm64", "3.12", 1),
    ],
)
def test_environment_incompatible_selection(
    tmp_path: Path, release: dict[str, Any], keys: list[str], platform: str, python: str, host: int
) -> None:
    _pin(tmp_path, release)
    catalog = _load(tmp_path)
    with pytest.raises(ValueError):
        catalog.select(_selection(catalog, *keys), platform=platform, python=python, host_api=host)


@pytest.mark.parametrize(
    "changes",
    [
        {"package_ids": ["../wheel"]},
        {"package_ids": ["--help"]},
        {"package_ids": ["https://host/wheel"]},
        {"package_ids": ["run command"]},
        {"executable": "python"},
        {"url": "file:///tmp"},
        {"path": "/tmp"},
        {"command": ["shell"]},
        {"sha256": "b" * 64},
    ],
)
def test_environment_selection_fields(changes: dict[str, Any]) -> None:
    request = {"catalog_sha256": "a" * 64, "package_ids": ["sample"], **changes}
    with pytest.raises(ValueError):
        PackageSelection.model_validate(request)


@pytest.mark.parametrize(
    "changes",
    [
        {"filename": "../sample-1.0-py3-none-any.whl"},
        {"filename": "other-1.0-py3-none-any.whl"},
        {"filename": "sample-2.0-py3-none-any.whl"},
        {"filename": "sample.exe"},
        {"command": "run"},
        {"url": "https://host/source"},
        {"requires": ["unlocked"]},
        {"python_min": "3.13"},
        {"sha256": ""},
        {"kind": "core"},
        {"revision": "main"},
        {"package_id": "helper", "filename": "helper-1.0-py3-none-any.whl"},
    ],
)
def test_environment_invalid_lock(
    tmp_path: Path, release: dict[str, Any], changes: dict[str, Any]
) -> None:
    release["packages"][1].update(changes)
    _pin(tmp_path, release)
    with pytest.raises(ValueError, match="Invalid Manifest"):
        _load(tmp_path)


@pytest.mark.parametrize("version", [True, 1.0, "1", 2])
def test_environment_schema_version(
    tmp_path: Path, release: dict[str, Any], version: object
) -> None:
    _pin(tmp_path, release, schema_version=version)
    with pytest.raises(ValueError):
        load_policy(tmp_path)
    release["schema_version"] = version
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


def test_environment_invalid_policy(tmp_path: Path, release: dict[str, Any]) -> None:
    with pytest.raises(FileNotFoundError):
        load_policy(tmp_path)
    _pin(tmp_path, release)
    path = tmp_path / "policy.json"
    _write(path, b'{"mode":"disabled",' + path.read_bytes()[1:])
    with pytest.raises(ValueError):
        load_policy(tmp_path)
    _write(path, b" " * 8193)
    with pytest.raises(ValueError, match="size"):
        load_policy(tmp_path)
    if os.name == "posix":
        _pin(tmp_path, release)
        path.chmod(0o666)
        with pytest.raises(PermissionError):
            load_policy(tmp_path)


def test_environment_artifact_staging(tmp_path: Path, release: dict[str, Any]) -> None:
    _pin(tmp_path, release)
    package = _load(tmp_path).packages[0]
    directory = tmp_path / "stage"
    directory.mkdir(mode=0o700)
    source = tmp_path / "artifacts" / package.filename
    source.parent.mkdir(mode=0o700)
    for corrupt in (PAYLOAD[:-1], PAYLOAD + b"x", b"z" * len(PAYLOAD)):
        _write(source, corrupt)
        with pytest.raises(ValueError):
            stage_artifact(tmp_path, package, directory)
        assert not list(directory.iterdir())
    _write(source, PAYLOAD)
    staged = stage_artifact(tmp_path, package, directory)
    with pytest.raises(FileExistsError):
        stage_artifact(tmp_path, package, directory)
    _write(source, b"changed")
    assert staged.read_bytes() == PAYLOAD


@pytest.mark.skipif(os.name != "posix", reason="Requires file link privileges")
def test_environment_redirects(tmp_path: Path, release: dict[str, Any]) -> None:
    _pin(tmp_path, release)
    package = _load(tmp_path).packages[0]
    outside = tmp_path / "other"
    outside.mkdir(mode=0o700)
    _write(outside / package.filename, PAYLOAD)
    artifacts = tmp_path / "artifacts"
    artifacts.symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError):
        stage_artifact(tmp_path, package, tmp_path)
    artifacts.unlink()
    artifacts.mkdir(mode=0o700)
    source = artifacts / package.filename
    source.symlink_to(outside / package.filename)
    with pytest.raises(ValueError):
        stage_artifact(tmp_path, package, tmp_path)
    source.unlink()
    source.hardlink_to(outside / package.filename)
    with pytest.raises(ValueError):
        stage_artifact(tmp_path, package, tmp_path)


def test_distinct_conda_and_wheel_namespaces(tmp_path: Path, release: dict[str, Any]) -> None:
    packages = release["packages"]
    packages.extend(
        [
            _package("tzdata", "dependency"),
            _package(
                "conda-tzdata", "dependency", artifact_type="conda", filename="tzdata-1.0-a.conda"
            ),
        ]
    )
    _pin(tmp_path, release)
    assert len(_load(tmp_path).packages) == 7
    packages.append(
        _package("conda-lib", "dependency", artifact_type="conda", filename="lib-1.0-a.conda")
    )
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


def test_environment_profiles_are_pinned_compatible_presets(
    tmp_path: Path, release: dict[str, Any]
) -> None:
    release["packages"].extend(
        [
            _package("openmm", "engine", python_min="3.10", conflicts=["openfe"]),
            _package("openfe", "engine", python_min="3.11", requires=["helper"]),
        ]
    )
    release["profiles"] = [
        {"id": "mm", "title": "OpenMM", "package_ids": ["openmm"], "tested_python": ["3.12"]},
        {"id": "fe", "title": "OpenFE", "package_ids": ["openfe"]},
    ]
    _pin(tmp_path, release)
    catalog = _load(tmp_path)
    mm, fe = catalog.profiles
    assert mm.tested_python == ("3.12",) and fe.tested_python == ()
    # Evidence does not restrict otherwise compatible targets.
    for profile, expected in [
        (mm, ["caddforge-core", "openmm"]),
        (fe, ["caddforge-core", "helper", "lib", "openfe"]),
    ]:
        selection = _selection(catalog, *profile.package_ids)
        packages = catalog.select(selection, platform="linux-64", python="3.11", host_api=1)
        assert [p.package_id for p in packages] == expected
    with pytest.raises(ValueError, match="Unsupported Python"):
        catalog.select(
            _selection(catalog, "openfe"), platform="linux-64", python="3.10", host_api=1
        )
    with pytest.raises(ValueError, match="Unsupported release platform"):
        catalog.select(
            _selection(catalog, "openmm"), platform="osx-arm64", python="3.12", host_api=1
        )
    with pytest.raises(ValueError, match="Conflicting"):
        catalog.select(
            _selection(catalog, "openmm", "openfe"), platform="linux-64", python="3.12", host_api=1
        )


@pytest.mark.parametrize(
    "patch",
    [
        {"id": "../engine"},
        {"title": "https://host"},
        {"package_ids": ["unknown"]},
        {"package_ids": ["sample"]},
        {"package_ids": ["helper", "optional"]},
        {"package_ids": ["optional", "optional"]},
        {"package_ids": ["optional", "sample"]},
        {"tested_python": ["3.13"]},
        {"tested_python": ["3.12", "3.12"]},
        {"command": "other"},
    ],
)
def test_environment_rejects_untrusted_profiles(
    tmp_path: Path, release: dict[str, Any], patch: dict[str, Any]
) -> None:
    release["profiles"] = [{"id": "a", "title": "Engine", "package_ids": ["optional"], **patch}]
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


@pytest.mark.parametrize("suffix", ["conda", "tar.bz2"])
def test_dotted_conda_dependency_keeps_exact_artifact(
    tmp_path: Path, release: dict[str, Any], suffix: str
) -> None:
    filename = f"atk-1.0-2.38.0-hc5c8e38_5.{suffix}"
    packages = release["packages"]
    packages.append(
        _package(
            "conda-atk-1-0",
            "dependency",
            version="2.38.0",
            artifact_type="conda",
            filename=filename,
        )
    )
    packages.append(_package("engine", "engine", requires=["conda-atk-1-0"]))
    _pin(tmp_path, release)
    catalog = _load(tmp_path)
    selected = catalog.select(
        _selection(catalog, "engine"), platform="linux-64", python="3.12", host_api=1
    )
    assert [p.package_id for p in selected] == ["caddforge-core", "conda-atk-1-0", "engine"]
    assert selected[1].filename == filename
    packages.append(
        _package("atk-1-0", "dependency", artifact_type="conda", filename="atk-1-0-1.0-a.conda")
    )
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


@pytest.mark.parametrize(
    "filename",
    [
        "atk-1..0-1.0-a.conda",
        "atk-1.-0-1.0-a.conda",
        "atk-1_.0-1.0-a.conda",
        ".atk-1-0-1.0-a.conda",
        "atk-1-0.-1.0-a.conda",
        "atk-1.0-2.0-a.conda",
        "atk-1.1-1.0-a.conda",
        "atk_1.0-1.0-py3-none-any.whl",
    ],
)
def test_dotted_artifact_cannot_bypass_lock(
    tmp_path: Path, release: dict[str, Any], filename: str
) -> None:
    kind = "wheel" if filename.endswith(".whl") else "conda"
    release["packages"].append(
        _package("atk-1-0", "dependency", artifact_type=kind, filename=filename)
    )
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


def test_conda_alias_requires_distinct_native_dependency(
    tmp_path: Path, release: dict[str, Any]
) -> None:
    native = "conda-typing_extensions"
    alias = "conda-typing-extensions"
    packages = release["packages"]
    packages.extend(
        [
            _package(
                native,
                "dependency",
                artifact_type="conda",
                filename="typing_extensions-1.0-a.conda",
            ),
            _package(
                alias,
                "dependency",
                artifact_type="conda",
                filename="typing-extensions-1.0-b.conda",
                requires=[native],
            ),
            _package("engine", "engine", requires=[alias]),
        ]
    )
    _pin(tmp_path, release)
    catalog = _load(tmp_path)
    selected = catalog.select(
        _selection(catalog, "engine"), platform="linux-64", python="3.12", host_api=1
    )
    assert [p.package_id for p in selected] == ["caddforge-core", native, alias, "engine"]
    with pytest.raises(ValueError):
        _selection(catalog, native)
    packages.append(
        _package(
            "typing-extensions",
            "dependency",
            artifact_type="conda",
            filename="typing_extensions-1.0-c.conda",
        )
    )
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)


@pytest.mark.parametrize(
    "kind, filename",
    [
        ("engine", "typing_extensions-1.0-a.conda"),
        ("dependency", "typing-extensions-1.0-a.conda"),
        ("dependency", "typing_extensions-1.0-py3-none-any.whl"),
    ],
)
def test_native_name_is_only_for_matching_conda_dependencies(
    tmp_path: Path, release: dict[str, Any], kind: str, filename: str
) -> None:
    artifact = "wheel" if filename.endswith(".whl") else "conda"
    release["packages"].append(
        _package("conda-typing_extensions", kind, artifact_type=artifact, filename=filename)
    )
    _pin(tmp_path, release)
    with pytest.raises(ValueError):
        _load(tmp_path)
