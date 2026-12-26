from __future__ import annotations

import csv
from hashlib import sha256
from io import StringIO

import pytest
from neistra_api.host_uploads import UploadBinding, resolve_upload

from tests.integration.test_import_export import create_project, upload
from tests.support.api_client import ApiClient


def _host(project: str) -> str:
    return f"/api/v1/projects/{project}/host"


def _upload(client: ApiClient, project: str, data: bytes, name: str = "data.csv") -> UploadBinding:
    response = client.post(
        f"{_host(project)}/uploads",
        params={"name": name},
        headers={"Content-Type": "application/octet-stream"},
        content=data,
    )
    assert response.status_code == 201, response.text
    return UploadBinding.model_validate(response.json())


def test_tool_results_table_export_snapshot(client: ApiClient) -> None:
    project = create_project(client)["id"]
    imported = upload(client, project, 0, ["ethanol.mol", "protein_models_altloc.pdb"]).json()
    entries = imported["project"]["entries"][::-1]
    keys = [item["id"] for item in entries]
    url = f"{_host(project)}/tables/export"
    body = {"expected_revision": 1, "entry_ids": keys}
    response = client.post(url, json=body)
    assert response.status_code == 201, response.text
    binding = UploadBinding.model_validate(response.json())
    path = resolve_upload(client.app.state.settings, project, binding)
    data = path.read_bytes()
    assert sha256(data).hexdigest() == binding.sha256
    rows = list(csv.DictReader(StringIO(data.decode())))
    assert [row["entry_id"] for row in rows] == keys
    assert [row["revision"] for row in rows] == ["1", "1"]
    for entry, row in zip(entries, rows, strict=True):
        assert row["name"] == entry["name"]
        assert row["artifact_id"] == entry["current_artifact_id"]
        assert row["atom_count"] == str(entry["atom_count"])
        assert row["conformer_count"] == str(entry["conformer_count"])
    assert client.get(f"/api/v1/projects/{project}").json()["revision"] == 1
    assert client.post(url, json={**body, "entry_ids": keys * 2}).status_code == 422
    assert client.post(url, json={**body, "entry_ids": ["missing"]}).status_code == 409
    assert upload(client, project, 1, ["ethanol.mol"]).status_code == 201
    assert client.post(url, json=body).status_code == 409
    preview = client.post(
        f"{_host(project)}/tables/preview",
        json={"binding": binding.model_dump(), "numeric_columns": ["atom_count"]},
    )
    assert preview.status_code == 200
    assert preview.json()["total"] == 2
    assert path.read_bytes() == data


def test_tool_results_empty_project_table(client: ApiClient) -> None:
    project = create_project(client)["id"]
    data = (
        '\ufeffkey\tμ\tother\r\n"first\nrow"\t1.0012300\t\r\n'.encode() + b"name\t-1e2\t\r\n" * 20
    )
    binding = _upload(client, project, data, "demo.tsv")
    body = {"binding": binding.model_dump(), "columns": ["key"], "numeric_columns": ["μ"]}
    response = client.post(f"{_host(project)}/tables/preview", json=body)
    assert response.status_code == 200
    preview = response.json()
    assert preview["columns"] == [
        {"name": "key", "numeric": False, "missing": 0},
        {"name": "μ", "numeric": True, "missing": 0},
        {"name": "other", "numeric": False, "missing": 21},
    ]
    assert preview["total"] == 21 and len(preview["rows"]) == 20
    assert preview["rows"][0] == ["first\nrow", "1.0012300", ""]
    assert preview["warnings"]
    other = create_project(client, "Other")["id"]
    assert client.post(f"{_host(other)}/tables/preview", json=body).status_code == 409
    path = resolve_upload(client.app.state.settings, project, binding)
    path.write_bytes(data + b"name\t5\t\n")
    assert client.post(f"{_host(project)}/tables/preview", json=body).status_code == 409


@pytest.mark.parametrize(
    ("data", "code"),
    [
        (b"x,x\n1,2", "table_header"),
        (b"x, \n1,2", "table_header"),
        (b"y\n1", "table_column"),
        (b"x\n", "table_row"),
        (b"x\n1\n1,2", "table_row"),
        (b'x\n"1', "table_format"),
        (b"x\n2\x00", "table_format"),
        (b"x\n\xff", "table_format"),
        (b"x\n" + b"1\n" * 20 + b"bad", "table_numeric"),
        (b"x\nNaN", "table_numeric"),
        (b"x\n1e999", "table_numeric"),
        (b'x\n""', "table_numeric"),
        (b"x\n" + b"1" * 65537, "table_limit"),
        (b"x\n" + b"1\n" * 20001, "table_limit"),
    ],
)
def test_tool_results_table_rejected(client: ApiClient, data: bytes, code: str) -> None:
    project = create_project(client)["id"]
    binding = _upload(client, project, data)
    response = client.post(
        f"{_host(project)}/tables/preview",
        json={"binding": binding.model_dump(), "numeric_columns": ["x"]},
    )
    assert response.status_code == (413 if code == "table_limit" else 422)
    assert response.json()["detail"]["code"] == code


def test_tool_results_preview_bounded_display(client: ApiClient) -> None:
    project = create_project(client)["id"]
    data = b"group,score\n" + b"x" * 300 + b",1.025\n"
    binding = _upload(client, project, data)
    response = client.post(
        f"{_host(project)}/tables/preview", json={"binding": binding.model_dump()}
    )
    assert response.status_code == 200
    assert response.json()["rows"] == [["x" * 256, "1.025"]]
    assert response.json()["warnings"]
    path = resolve_upload(client.app.state.settings, project, binding)
    assert path.read_bytes() == data
    path.unlink()
    path.symlink_to(path.parent / "other.csv")
    path.write_bytes(data)
    assert (
        client.post(
            f"{_host(project)}/tables/preview", json={"binding": binding.model_dump()}
        ).status_code
        == 409
    )
