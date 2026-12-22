import hashlib
import json
import stat
import subprocess
import zipfile
from dataclasses import replace
from pathlib import Path
from typing import BinaryIO

import pytest

from launcher import payload

TAG = "a" * 40
COMMIT = "b" * 40
RELEASE = payload.Release("0.51.0", "New features", COMMIT, "c" * 64, 1)


def responses() -> dict[str, dict[str, object]]:
    return {
        "/releases/latest": dict(
            tag_name="v0.51.0",
            body="New features",
            draft=False,
            prerelease=False,
            published_at="2026-12-21",
            assets=[
                dict(
                    name="neistra-v0.51.0-application.zip",
                    browser_download_url=RELEASE.url,
                    digest="sha256:" + RELEASE.digest,
                    size=1,
                    state="uploaded",
                )
            ],
        ),
        "/git/ref/tags/v0.51.0": {"object": dict(type="tag", sha=TAG)},
        "/git/tags/" + TAG: dict(sha=TAG, tag="v0.51.0", object=dict(type="commit", sha=COMMIT)),
    }


def test_discovery(monkeypatch: pytest.MonkeyPatch) -> None:
    data = responses()
    data["/releases/tags/v0.51.0"] = data["/releases/latest"]
    monkeypatch.setattr(payload, "_metadata", data.__getitem__)
    for version in (None, "0.51.0", "v0.51.0"):
        assert payload.discover(version) == RELEASE
    for invalid in ("0.50.0", "latest", "0.51.1-rc", "0.051.0", "0.51.0/../"):
        with pytest.raises(ValueError):
            payload.discover(invalid)


@pytest.mark.parametrize(
    "change",
    [
        {"draft": True},
        {"prerelease": True},
        {"published_at": None},
        {"assets": []},
        {"tag_name": "v0.51.0-alpha"},
        {"tag_name": "v0.50.0"},
    ],
)
def test_missing_or_unstable(monkeypatch: pytest.MonkeyPatch, change: dict[str, object]) -> None:
    data = responses()
    data["/releases/latest"].update(change)
    monkeypatch.setattr(payload, "_metadata", data.__getitem__)
    with pytest.raises(RuntimeError):
        payload.discover(None)


def test_bad_origin_or_tag(monkeypatch: pytest.MonkeyPatch) -> None:
    data = responses()
    monkeypatch.setattr(payload, "_metadata", data.__getitem__)
    data["/git/tags/" + TAG]["tag"] = "v0.50.0"
    with pytest.raises(RuntimeError):
        payload.discover(None)
    data.update(responses())
    assets = data["/releases/latest"]["assets"]
    assert isinstance(assets, list)
    assets[0]["browser_download_url"] = "https://example.org/wrong.zip"
    with pytest.raises(RuntimeError):
        payload.discover(None)


@pytest.fixture
def artifact(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    blobs = dict.fromkeys(payload._REQUIRED, b"test")
    blobs["pyproject.toml"] = b'[project]\nversion="0.51.0"'
    blobs["apps/web/package.json"] = b'{"version":"0.51.0"}'
    blobs["docs/assets/secret.txt"] = b"private"
    blobs["private.key"] = b"secret"

    def git(command: list[str]) -> bytes:
        op = command[2]
        if op == "show":
            return blobs["pyproject.toml"]
        if op == "ls-tree":
            return b"".join(f"100644 blob {i}\t{path}\0".encode() for i, path in enumerate(blobs))
        if command[3] == "-t":
            return b"commit\n"
        return list(blobs.values())[int(command[4])]

    monkeypatch.setattr(subprocess, "check_output", git)
    path = payload.publish(COMMIT, tmp_path)

    def download(release: payload.Release, output: BinaryIO) -> None:
        output.write(path.read_bytes())

    monkeypatch.setattr(payload, "_download", download)
    return path


def asset_metadata(path: Path) -> payload.Release:
    return replace(
        RELEASE, digest=hashlib.sha256(path.read_bytes()).hexdigest(), size=path.stat().st_size
    )


def test_publish_and_verify(tmp_path: Path, artifact: Path) -> None:
    target = tmp_path / "app"
    release = asset_metadata(artifact)
    payload.extract(release, target)
    assert json.loads((target / "release.json").read_text()) == dict(
        version="0.51.0",
        commit=COMMIT,
        files={
            name: hashlib.sha256((target / name).read_bytes()).hexdigest()
            for name in payload._REQUIRED
        },
    )
    assert (target / "install.sh").read_bytes() == b"test"
    assert not (target / "docs/assets/secret.txt").exists()
    assert not (target / "private.key").exists()
    for wrong in (
        replace(release, digest="0" * 64),
        replace(release, commit="f" * 40),
        replace(release, size=release.size + 1),
    ):
        with pytest.raises(RuntimeError):
            payload.extract(wrong, tmp_path / "wrong")
        assert not (tmp_path / "wrong").exists()
    with pytest.raises(RuntimeError):
        payload.extract(release, target)
    assert (target / "install.sh").read_bytes() == b"test"


@pytest.mark.parametrize(
    "entry",
    [
        "../file",
        "launcher/../../file.py",
        "launcher/CON.py",
        "launcher/C:/name.py",
        "launcher/evil\\name.py",
        "launcher/CLI.py",
        "launcher/link.py",
    ],
)
def test_bad_archive(artifact: Path, entry: str) -> None:
    with zipfile.ZipFile(artifact, "a") as archive:
        member = zipfile.ZipInfo(entry)
        if entry == "launcher/link.py":
            member.external_attr = stat.S_IFLNK << 16
        archive.writestr(member, b"../file")
    target = artifact.parent / "new"
    with pytest.raises(RuntimeError):
        payload.extract(asset_metadata(artifact), target)
    assert not target.exists()
