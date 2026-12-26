"""External result retention must be bounded, verifiable and retryable."""

import asyncio
import base64
import hashlib
import os
from dataclasses import replace
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, HostSession, Method, Payload
from neistra_api.host_artifacts import (
    CHUNK,
    HostAsset,
    TransferError,
    adopt_host_asset,
    adopt_run_file,
    artifact_response,
)
from neistra_core.artifacts import LocalArtifactStore
from pydantic import ValidationError
from starlette.types import Message

pytestmark = pytest.mark.skipif(os.name != "posix", reason="Requires the POSIX host")


class Session(HostSession):
    """Generate a virtual asset without ever materializing the whole result."""

    def __init__(self) -> None:
        digest = hashlib.sha256()
        for _ in range(16):
            digest.update(b"a" * CHUNK)
        digest.update(b"a" * 7)
        self.asset = HostAsset(
            handle="f" * 32, suffix=".sdf.gz", sha256=digest.hexdigest(), size=16 * CHUNK + 7
        )
        self.offsets: list[int] = []
        self.fault = ""

    def request(self, method: Method, params: Payload) -> Payload:
        assert method == "download"
        assert params["handle"] == self.asset.handle
        offset, limit = params["offset"], params["limit"]
        assert limit == min(CHUNK, self.asset.size - offset)
        self.offsets.append(offset)
        if self.fault == "timeout" and offset > 0:
            raise HostError("host_timeout")
        data = (b"b" if self.fault == "corrupt" else b"a") * limit
        response = self.asset.model_dump()
        response.update(offset=offset, data=base64.b64encode(data).decode())
        if self.fault == "truncated":
            response["data"] = ""
        if self.fault in {"handle", "offset", "sha256", "size", "data"}:
            response[self.fault] = "invalid!"
        return response


def test_verified_retry_streaming(tmp_path: Path) -> None:
    store = LocalArtifactStore(tmp_path)
    session = Session()
    asset = session.asset
    with pytest.raises(TransferError, match="quota"):
        adopt_host_asset(store, session, asset, remaining_bytes=asset.size - 1)
    assert not session.offsets
    session.fault = "timeout"
    with pytest.raises(HostError, match="host_timeout"):
        adopt_host_asset(store, session, asset, remaining_bytes=asset.size)
    directory = store.artifact_root / asset.sha256[:2]
    assert not list(directory.iterdir())
    (directory / f".{asset.sha256}.part").write_bytes(b"orphan")
    session.fault = ""
    session.offsets.clear()
    result = adopt_host_asset(store, session, asset, remaining_bytes=asset.size)
    assert session.offsets == list(range(0, asset.size, CHUNK))
    session.offsets.clear()
    assert result == adopt_host_asset(store, session, asset, remaining_bytes=asset.size)
    assert not session.offsets
    assert list(directory.iterdir()) == [tmp_path / result.relative_path]

    response = artifact_response(store, result, "../../name\r\nfile.sdf")
    assert response.headers["content-length"] == str(asset.size)
    assert response.headers["content-disposition"].endswith("name__file.sdf")
    blocks = []
    digest = hashlib.sha256()

    async def receive() -> Message:
        raise AssertionError("Unexpected receive")

    async def send(message: Message) -> None:
        if message.get("body"):
            blocks.append(len(message["body"]))
            digest.update(message["body"])

    asyncio.run(response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, send))
    assert blocks == [CHUNK] * 16 + [7]
    assert digest.hexdigest() == asset.sha256


@pytest.mark.parametrize(
    "fault", ["handle", "offset", "size", "sha256", "truncated", "corrupt", "data"]
)
def test_invalid_transfer_is_never_published(tmp_path: Path, fault: str) -> None:
    store = LocalArtifactStore(tmp_path)
    session = Session()
    session.fault = fault
    with pytest.raises(TransferError):
        adopt_host_asset(store, session, session.asset, remaining_bytes=session.asset.size)
    assert not any(file.is_file() for file in tmp_path.rglob("*"))


def test_run_file_ownership(tmp_path: Path) -> None:
    root = tmp_path / "run"
    root.mkdir()
    store = LocalArtifactStore(tmp_path / "store")
    secret = tmp_path / "secret"
    secret.write_bytes(b"abc")
    (root / "link").symlink_to(secret)
    (root / "parent").symlink_to(tmp_path)
    (root / "hard").hardlink_to(secret)
    os.mkfifo(root / "fifo")
    digest = hashlib.sha256(b"abc").hexdigest()
    for path in (
        "",
        "../secret",
        str(secret),
        "a/../secret",
        "parent/secret",
        "link",
        "hard",
        "C:/secret",
        "a\\secret",
        "fifo",
        ".",
        "//secret",
        "bad\x00name",
    ):
        with pytest.raises(TransferError):
            adopt_run_file(store, root, path, size=3, sha256=digest, remaining_bytes=3)
    assert secret.read_bytes() == b"abc"


def test_mismatch_and_native_store_interop(tmp_path: Path) -> None:
    store = LocalArtifactStore(tmp_path / "store")
    root = tmp_path / "run"
    (root / "folder").mkdir(parents=True)
    file = root / "folder/result.dat"
    file.write_bytes(b"abc")
    digest = hashlib.sha256(b"abc").hexdigest()
    for size, sha256 in [(4, digest), (2, digest), (3, "a" * 64), (3, "../bad")]:
        with pytest.raises(TransferError):
            adopt_run_file(
                store, root, "folder/result.dat", size=size, sha256=sha256, remaining_bytes=4
            )
    record = adopt_run_file(
        store, root, "folder/result.dat", size=3, sha256=digest, remaining_bytes=3
    )
    assert store.put_bytes(b"abc") == record
    file.write_bytes(b"xyz")
    assert store.read_bytes(record.relative_path) == b"abc"
    with pytest.raises(TransferError, match="invalid_manifest"):
        artifact_response(store, replace(record, relative_path="../secret"), "test")
    (store.root / record.relative_path).write_bytes(b"xyz")
    with pytest.raises(TransferError, match="checksum"):
        artifact_response(store, record, "test")
    with pytest.raises(TransferError, match="checksum"):
        adopt_run_file(store, root, "folder/result.dat", size=3, sha256=digest, remaining_bytes=3)


def test_untrusted_store_links(tmp_path: Path) -> None:
    store = LocalArtifactStore(tmp_path / "store")
    session = Session()
    (store.artifact_root / session.asset.sha256[:2]).symlink_to(tmp_path)
    with pytest.raises(TransferError):
        adopt_host_asset(store, session, session.asset, remaining_bytes=session.asset.size)
    assert not session.offsets
    assert not (tmp_path / session.asset.sha256).exists()


def test_invalid_manifest() -> None:
    manifest = Session().asset.model_dump()
    changes: list[Payload] = [
        {"size": True},
        {"suffix": "../secret"},
        {"handle": "invalid"},
        {"path": "a"},
    ]
    for extra in changes:
        with pytest.raises(ValidationError):
            HostAsset.model_validate({**manifest, **extra})


def test_active_staging_is_not_removed(tmp_path: Path) -> None:
    import fcntl

    store = LocalArtifactStore(tmp_path)
    session = Session()
    digest = session.asset.sha256
    directory = store.artifact_root / digest[:2]
    directory.mkdir()
    partial = directory / f".{digest}.part"
    partial.write_bytes(b"busy")
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        with pytest.raises(TransferError, match="transfer_in_progress"):
            adopt_host_asset(store, session, session.asset, remaining_bytes=session.asset.size)
        assert partial.read_bytes() == b"busy"
        assert not session.offsets
    finally:
        os.close(fd)
