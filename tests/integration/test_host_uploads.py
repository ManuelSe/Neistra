from __future__ import annotations

import hashlib
from collections.abc import AsyncIterator
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi import FastAPI
from neistra_api.host_uploads import UploadBinding, resolve_upload, upload_router
from neistra_api.project_service import InvalidProjectOperationError
from neistra_api.settings import Settings
from sqlalchemy.orm import Session

from tests.support.api_client import ApiClient

_HEADERS = {"Content-Type": "application/octet-stream"}


def _url(project_id: str) -> str:
    return f"/api/v1/projects/{project_id}/host/uploads"


def _create(client: ApiClient, name: str = "Files") -> str:
    response = client.post("/api/v1/projects", json={"name": name})
    assert response.status_code == 201
    return str(response.json()["id"])


@pytest.fixture
def uploads(client: ApiClient) -> ApiClient:
    app = FastAPI()
    settings = replace(client.app.state.settings, max_upload_request_bytes=32)
    app.state.settings = settings

    async def session_dependency() -> AsyncIterator[Session]:
        with client.app.state.session_factory() as session:
            yield session

    app.include_router(upload_router(settings, session_dependency))
    return ApiClient(app)


def _send(uploads: ApiClient, project: str, data: bytes) -> UploadBinding:
    response = uploads.post(
        _url(project), params={"name": "μ data.csv"}, headers=_HEADERS, content=data
    )
    assert response.status_code == 201, response.text
    binding = UploadBinding.model_validate(response.json())
    assert binding.name == "μ data.csv"
    assert binding.sha256 == hashlib.sha256(data).hexdigest()
    return binding


def test_managed_upload_scope_and_reload(client: ApiClient, uploads: ApiClient) -> None:
    project = _create(client)
    other = _create(client, "Other")
    first = _send(uploads, project, b"id,x\n1,2")
    second = _send(uploads, project, b"id,x\n1,3")
    assert first.upload_id != second.upload_id
    settings: Settings = replace(uploads.app.state.settings)
    restored = UploadBinding.model_validate_json(first.model_dump_json())
    path = resolve_upload(settings, project, restored)
    assert path.read_bytes() == b"id,x\n1,2"
    assert first.name not in str(path)
    assert resolve_upload(settings, project, second).read_bytes() == b"id,x\n1,3"
    assert client.get(f"/api/v1/projects/{project}").json()["revision"] == 0
    with pytest.raises(InvalidProjectOperationError):
        resolve_upload(settings, other, first)
    for change in (
        {"name": "renamed.csv"},
        {"sha256": second.sha256},
        {"upload_id": second.upload_id},
    ):
        with pytest.raises(InvalidProjectOperationError):
            resolve_upload(settings, project, first.model_copy(update=change))
    path.write_bytes(b"id,x\n1,4")
    with pytest.raises(InvalidProjectOperationError):
        resolve_upload(settings, project, first)


@pytest.mark.parametrize(
    "name", ["../file", "a/b", "a\\b", "C:file", "bad\x00name", "..", "a" * 256]
)
def test_managed_upload_rejects_paths(client: ApiClient, uploads: ApiClient, name: str) -> None:
    response = uploads.post(
        _url(_create(client)), params={"name": name}, headers=_HEADERS, content=b"123"
    )
    assert response.status_code == 422
    assert not (uploads.app.state.settings.data_dir / "host-uploads").exists()


def test_managed_upload_limits_and_project(client: ApiClient, uploads: ApiClient) -> None:
    path = _url(_create(client)) + "?name=table.csv"
    assert (
        uploads.post(_url("missing") + "?name=t", headers=_HEADERS, content=b"x").status_code == 404
    )
    assert uploads.post(path, content=b"123").status_code == 415
    assert uploads.post(path, headers=_HEADERS, content=b"").status_code == 422
    assert uploads.post(path, headers=_HEADERS, content=b"x" * 33).status_code == 413

    async def chunks() -> AsyncIterator[bytes]:
        yield b"x" * 32
        yield b"x"

    assert uploads.post(path, headers=_HEADERS, content=chunks()).status_code == 413
    root = uploads.app.state.settings.data_dir / "host-uploads"
    assert not list(root.glob("*/*"))
    assert uploads.post(path, headers=_HEADERS, content=b"x" * 32).status_code == 201


def test_managed_upload_rejects_links(
    client: ApiClient, uploads: ApiClient, tmp_path: Path
) -> None:
    project = _create(client)
    binding = _send(uploads, project, b"123")
    settings = uploads.app.state.settings
    path = resolve_upload(settings, project, binding)
    target = tmp_path / "outside"
    path.rename(target)
    path.symlink_to(target)
    with pytest.raises(InvalidProjectOperationError):
        resolve_upload(settings, project, binding)
    path.unlink()
    path.parent.rmdir()
    path.parent.symlink_to(tmp_path, target_is_directory=True)
    response = uploads.post(_url(project) + "?name=file", headers=_HEADERS, content=b"abc")
    assert response.status_code == 503
    assert str(tmp_path) not in response.text
