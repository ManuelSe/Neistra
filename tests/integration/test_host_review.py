"""Host review preserves ordered identities across a producer round trip."""

from __future__ import annotations

import base64
import hashlib
import json
from collections.abc import Callable
from pathlib import Path
from typing import Self
from uuid import uuid4

import pytest
from neistra_api import host_review
from neistra_api.host_adapter import HostEnvironment, HostError, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalog, _fingerprint
from neistra_api.host_review import DraftRequest, review_draft
from neistra_api.models import Project
from neistra_api.project_service import RevisionConflictError
from pydantic import ValidationError
from sqlalchemy import update

from tests.integration.test_coordinate_commands import _selection_payload
from tests.integration.test_import_export import FIXTURES, create_project, upload
from tests.support.api_client import ApiClient
from tests.unit.jobs.test_environment_host_api import _descriptor


class Producer:
    def __init__(self, root: Path):
        self.env = HostEnvironment(root / "python", root, "a" * 64)
        self.tool = _descriptor()
        self.tool["inputs"] = [
            {
                "name": name,
                "config_field": name,
                "kind": "file",
                "required": False,
                "semantics": {
                    "role": role,
                    "binding": binding,
                    "formats": [fmt],
                    "items": {"minimum": 1, "maximum": None if binding == "files" else 1},
                },
            }
            for name, role, binding, fmt in (
                ("records", "candidate", "files", "sdf"),
                ("text", "reference", "value", "smiles"),
                ("points", "table", "file", "csv"),
            )
        ]
        self.assets: dict[str, Payload] = {}
        self.upload_requests = 0
        self.buffer = bytearray()
        self.hook: Callable[[Payload], None] | None = None
        self.catalog = HostCatalog(self.env.digest, (1, 0), frozenset(), (self.tool,), (), "c" * 64)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *args: object) -> None:
        pass

    def request(self, method: str, params: Payload) -> Payload:
        if method == "upload":
            self.upload_requests += 1
            assert params["offset"] == len(self.buffer)
            if self.buffer:
                assert params["upload"] == "a" * 32
            self.buffer.extend(base64.b64decode(params["data"], validate=True))
            if "sha256" not in params:
                return {"upload": "a" * 32, "offset": len(self.buffer)}
            assert params["sha256"] == hashlib.sha256(self.buffer).hexdigest()
            key = uuid4().hex
            asset = {
                "handle": key,
                "size": len(self.buffer),
                "suffix": params["suffix"],
                "sha256": params["sha256"],
            }
            self.assets[key] = asset
            self.buffer.clear()
            return asset
        assert method == "review"
        evidence: dict[str, list[Payload]] = {}
        for key, items in params["inputs"].items():
            evidence[key] = []
            for i, token in enumerate(items):
                source = {"value": token} if key == "text" else {"asset": self.assets[token]}
                fmt = (
                    "smiles" if key == "text" else self.assets[token]["suffix"].lstrip(".").lower()
                )
                item: Payload = {"format": fmt, "records": [f"{key}:{i}"]}
                if fmt in ("pdb", "xtc", "dcd"):
                    item["pair_id"] = "atoms-12"
                evidence[key].append({**source, "item": item})
        snapshot = {
            "inputs": evidence,
            "descriptor": self.tool,
            "settings": params["settings"],
            "compute": "local",
        }
        if self.hook:
            self.hook(snapshot)
        return {"review": "e" * 32, "snapshot": snapshot, "fingerprint": _fingerprint(snapshot)}


@pytest.fixture
def producer(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Producer:
    host = Producer(tmp_path)
    monkeypatch.setattr(host_review, "HostSession", lambda _: host)
    monkeypatch.setattr(host_review, "_catalog", lambda _: host.catalog)
    return host


def _draft(inputs: Payload, revision: int = 0, settings: Payload | None = None) -> DraftRequest:
    return DraftRequest.model_validate(
        {
            "tool_id": "test/tool",
            "expected_revision": revision,
            "catalog_digest": "c" * 64,
            "descriptor_fingerprint": "f" * 64,
            "inputs": inputs,
            "settings": settings or {},
        }
    )


def _review(client: ApiClient, producer: Producer, project: str, draft: DraftRequest) -> Payload:
    with client.app.state.session_factory() as session:
        return review_draft(session, client.app.state.settings, project, draft, producer.env)


def test_snapshot_order_and_changed_evidence(client: ApiClient, producer: Producer) -> None:
    project = upload(
        client, create_project(client)["id"], 0, ["molecules.sdf", "water.xyz"]
    ).json()["project"]
    bindings = [
        {"entry_id": entry["id"], "artifact_id": entry["current_artifact_id"]}
        for entry in reversed(project["entries"])
    ]
    draft = _draft({"records": bindings, "text": ["C/C=C\\C"]}, project["revision"])
    result = _review(client, producer, project["id"], draft)
    sources = result["sources"]
    json.dumps(result)
    assert [s["entry_id"] for s in sources[:-1]] == [item["entry_id"] for item in bindings]
    assert [s["records"] for s in sources[:-1]] == [[f"records:{i}"] for i in range(3)]
    assert all(
        s["atom_ids"] and s["artifact_sha256"] and s["original_sha256"] for s in sources[:-1]
    )
    assert sources[-1]["role"] == "reference"
    assert any(w["blocking"] and w["input"] == "records" for w in result["warnings"])
    producer.hook = lambda snapshot: snapshot["inputs"]["records"].reverse()
    with pytest.raises(HostError, match="changed_input_binding"):
        _review(client, producer, project["id"], draft)


def test_file_only_chunked_review(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]
    data = b"id,x\n" + b"1,2\n" * 262144
    response = client.post(
        f"/api/v1/projects/{project}/host/uploads?name=data.csv",
        headers={"Content-Type": "application/octet-stream"},
        content=data,
    )
    assert response.status_code == 201
    binding = response.json()
    reviewed = _review(client, producer, project, _draft({"points": [binding]}))
    assert reviewed["sources"] == [
        {
            **binding,
            "role": "table",
            "ordinal": 0,
            "input": "points",
            "records": ["points:0"],
            "format": "csv",
        }
    ]
    assert next(iter(producer.assets.values()))["suffix"] == ".csv"


def test_review_rechecks_project_revision(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]

    def edit(_: Payload) -> None:
        with client.app.state.session_factory() as session:
            session.execute(update(Project).where(Project.id == project).values(revision=1))
            session.commit()

    producer.hook = edit
    with pytest.raises(RevisionConflictError):
        _review(client, producer, project, _draft({"text": ["CC"]}))


def test_review_rejects_unmanaged_and_stale_bindings(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]
    for settings in ({"host": "x"}, {"options": [{"path": "/tmp/path"}]}, {"options": {"a/b": 1}}):
        with pytest.raises(HostError, match="unmanaged_setting"):
            _review(client, producer, project, _draft({}, settings=settings))
    for inputs in ({"points": ["a" * 32]}, {"unknown": ["value"]}):
        with pytest.raises(HostError, match=r"invalid_binding|unknown_input"):
            _review(client, producer, project, _draft(inputs))
    with pytest.raises(HostError, match="invalid_inline_value"):
        _review(client, producer, project, _draft({"text": ["/tmp/private"]}))
    with pytest.raises(ValidationError):
        _draft({"records": [{"path": "/tmp/private"}]})
    with pytest.raises(HostError, match="stale_catalog"):
        _review(
            client, producer, project, _draft({}).model_copy(update={"catalog_digest": "0" * 64})
        )
    assert not producer.assets


def _table_upload(client: ApiClient, project: str) -> Payload:
    response = client.post(
        f"/api/v1/projects/{project}/host/uploads?name=data.csv",
        headers={"Content-Type": "application/octet-stream"},
        content=b"id,x\n1,2\n",
    )
    assert response.status_code == 201
    binding: Payload = response.json()
    return binding


def test_scalar_selector_review(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]
    binding = _table_upload(client, project)
    port = producer.tool["inputs"][2]
    producer.tool["ownership"]["source"] = "input"
    port.update(config_field="source", runtime_selector="source.table.path")
    semantics = port["semantics"]
    semantics.update(binding="selector", items={"minimum": 1, "maximum": 1})
    public = _tool(producer.tool)
    assert public["inputs"][2]["semantics"]["scalar_file"] is True
    assert "source.table.path" not in json.dumps(public)
    assert "runtime_selector" not in json.dumps(public)
    draft = _draft({"points": [binding]})
    reviewed = _review(client, producer, project, draft)
    assert reviewed["sources"][0]["sha256"] == binding["sha256"]
    assert reviewed["snapshot"]["settings"] == {}
    assert _review(client, producer, project, _draft({}))["sources"] == []
    with pytest.raises(HostError, match="unmanaged_setting"):
        _review(client, producer, project, _draft({}, settings={"source": {"path": "other"}}))
    for values in ([binding, binding], ["other.csv"]):
        with pytest.raises(HostError, match="invalid_binding"):
            _review(client, producer, project, _draft({"points": values}))

    # A provider cannot assert the public capability itself.
    semantics["scalar_file"] = True
    for selector in (None, "source", "other.path", "source[].path", "source.table[].path"):
        port["runtime_selector"] = selector
        with pytest.raises(HostError, match="invalid_binding"):
            _review(client, producer, project, draft)
    port["runtime_selector"] = "source.path"
    semantics["items"]["maximum"] = 2
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project, draft)
    semantics["items"]["maximum"] = 1
    producer.tool["inputs"][0]["config_field"] = "source"
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project, draft)


def test_counts_before_staging(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]
    binding = _table_upload(client, project)
    _, text, points = producer.tool["inputs"]
    for count in (0, 2, 100):
        with pytest.raises(HostError, match="invalid_binding"):
            _review(client, producer, project, _draft({"points": [binding] * count}))
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project, _draft({"points": [binding], "text": ["C", "N"]}))
    points["semantics"].update(binding="files", items={"minimum": 2, "maximum": 3})
    for count in (1, 4):
        with pytest.raises(HostError, match="invalid_binding"):
            _review(client, producer, project, _draft({"points": [binding] * count}))
    text["required"] = True
    with pytest.raises(HostError, match="missing_input"):
        _review(client, producer, project, _draft({"points": [binding, binding]}))
    assert producer.upload_requests == 0
    result = _review(client, producer, project, _draft({"points": [binding] * 3, "text": ["C"]}))
    assert len(result["sources"]) == 4
    assert producer.upload_requests == 3


def test_choices_before_staging(client: ApiClient, producer: Producer) -> None:
    project = create_project(client)["id"]
    binding = _table_upload(client, project)
    records, text, points = producer.tool["inputs"]
    for port in (records, text):
        port["required"] = True
        port["semantics"].update(alternative_group="source", group_rule="exactly_one")
    with pytest.raises(HostError, match="invalid_input_choice"):
        _review(client, producer, project, _draft({"points": [binding]}))
    text["semantics"]["group_rule"] = "at_most_one"
    with pytest.raises(HostError, match="invalid_descriptor"):
        _review(client, producer, project, _draft({"points": [binding], "text": ["C"]}))
    for port in (records, text, points):
        port["semantics"].update(alternative_group="source", group_rule="at_most_one")
    with pytest.raises(HostError, match="invalid_input_choice"):
        _review(client, producer, project, _draft({"points": [binding], "text": ["C"]}))
    assert producer.upload_requests == 0
    assert _review(client, producer, project, _draft({}))["sources"] == []
    for port in (records, text, points):
        port["semantics"]["group_rule"] = "exactly_one"
    result = _review(client, producer, project, _draft({"points": [binding]}))
    assert len(result["sources"]) == 1
    assert producer.upload_requests == 1


@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_pair_requires_distinct_files_and_producer_evidence(
    client: ApiClient, producer: Producer, extension: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = create_project(client)["id"]
    producer.tool["inputs"] = [
        {
            "name": name,
            "config_field": name,
            "kind": "file",
            "required": True,
            "semantics": {
                "binding": "file",
                "items": {"minimum": 1, "maximum": 1},
                "records_per_item": {"minimum": 1, "maximum": 1},
                "role": role,
                "formats": formats,
                "paired_group": "segment",
                "constraints": ["Check atom order."],
            },
        }
        for name, role, formats in (
            ("reference", "topology", ["pdb"]),
            ("motion", "trajectory", ["xtc", "dcd"]),
        )
    ]

    def managed(suffix: str, data: bytes) -> Payload:
        response = client.post(
            f"/api/v1/projects/{project}/host/uploads?name=sample.{suffix}",
            headers={"Content-Type": "application/octet-stream"},
            content=data,
        )
        assert response.status_code == 201
        result: Payload = response.json()
        return result

    reference = managed("pdb", b"model")
    motion = managed(extension, b"frames")
    draft = _draft({"motion": [motion], "reference": [reference]})
    prior = {
        "run_id": "a" * 32,
        "index": 0,
        "name": "model",
        "format": "pdb",
        "sha256": reference["sha256"],
    }
    frames = {
        **prior,
        "index": 1,
        "name": "frames",
        "format": extension,
        "sha256": motion["sha256"],
    }
    prior_draft = _draft({"motion": [frames], "reference": [prior]})
    for invalid in (
        {"motion": [frames], "reference": [reference]},
        {"motion": [{**frames, "run_id": "b" * 32}], "reference": [prior]},
        {"motion": [{**frames, "index": 0}], "reference": [prior]},
        {"motion": [motion]},
        {"motion": [reference], "reference": [motion]},
        {"motion": [managed(extension, b"model")], "reference": [reference]},
        {"motion": [motion, motion], "reference": [reference]},
    ):
        with pytest.raises(HostError, match=r"invalid_binding|missing_input"):
            _review(client, producer, project, _draft(invalid))
    port = producer.tool["inputs"][1]
    port["required"] = False
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project, draft)
    port["required"] = True
    port["semantics"]["paired_group"] = "other"
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project, draft)
    assert producer.upload_requests == 0
    port["semantics"]["paired_group"] = "segment"
    result = _review(client, producer, project, draft)
    assert {s["role"]: s["format"] for s in result["sources"]} == {
        "topology": "pdb",
        "trajectory": extension,
    }
    assert "Atom order is unverified" in result["warnings"][0]["message"]
    assert not result["warnings"][0]["blocking"]
    monkeypatch.setattr(
        host_review, "result_bytes", lambda _settings, _project, item: item.name.encode()
    )
    prior_review = _review(client, producer, project, prior_draft)
    assert {s["role"]: s["index"] for s in prior_review["sources"]} == {
        "topology": 0,
        "trajectory": 1,
    }
    producer.hook = lambda snapshot: snapshot["inputs"]["motion"][0]["item"].update(
        pair_id="atoms-10"
    )
    with pytest.raises(HostError, match="invalid_review"):
        _review(client, producer, project, draft)
    producer.hook = lambda snapshot: snapshot["inputs"]["reference"][0]["item"].update(pair_id=None)
    with pytest.raises(HostError, match="invalid_review"):
        _review(client, producer, project, draft)


def test_pose_export_identity_is_private_and_independent_of_display_name(
    client: ApiClient, producer: Producer
) -> None:
    project = upload(
        client, create_project(client)["id"], 0, ["ethanol.mol", "ethanol.mol"]
    ).json()["project"]
    producer.tool["inputs"][0]["semantics"]["role"] = "ligand"
    producer.tool["outputs"] = [
        dict(
            name="poses",
            kind="file",
            result_path_key="poses",
            required=False,
            semantics={"representation": "pose", "format": "sdf"},
        )
    ]
    bindings = [
        dict(entry_id=e["id"], artifact_id=e["current_artifact_id"]) for e in project["entries"]
    ]
    draft = _draft({"records": bindings}, project["revision"])
    with pytest.raises(HostError, match="changed_input_binding"):
        _review(client, producer, project["id"], draft)

    def review(snapshot: Payload) -> None:
        for item, binding in zip(snapshot["inputs"]["records"], bindings, strict=True):
            item["item"]["records"] = [
                "entry-" + hashlib.sha256(binding["entry_id"].encode()).hexdigest()[:24]
            ]

    producer.hook = review
    result = _review(client, producer, project["id"], draft)
    assert len({s["records"][0] for s in result["sources"]}) == 2
    assert [s["entry_id"] for s in result["sources"]] == [b["entry_id"] for b in bindings]
    assert client.get("/api/v1/projects/" + project["id"]).json()["entries"] == project["entries"]


@pytest.mark.parametrize("formats", [["pdb"], ["pdb", "pdbqt"]])
def test_workspace_pdb_requires_unchanged_original(
    client: ApiClient, producer: Producer, formats: list[str]
) -> None:
    project_id = create_project(client)["id"]
    name = "protein_editing.pdb"
    project = upload(client, project_id, 0, [name]).json()["project"]
    port = producer.tool["inputs"][2]
    port["semantics"].update(
        role="receptor", formats=formats, records_per_item={"minimum": 1, "maximum": 1}
    )

    def selected(state: Payload) -> DraftRequest:
        entry = state["entries"][0]
        return _draft(
            {"points": [{"entry_id": entry["id"], "artifact_id": entry["current_artifact_id"]}]},
            state["revision"],
        )

    result = _review(client, producer, project_id, selected(project))
    source = result["sources"][0]
    assert source["atom_ids"] == project["entries"][0]["atom_ids"]
    assert source["name"] == name
    assert source["format"] == "pdb"
    expected = hashlib.sha256((FIXTURES / name).read_bytes()).hexdigest()
    assert source["sha256"] == source["original_sha256"] == expected
    assert next(iter(producer.assets.values()))["suffix"] == ".pdb"
    assert [w["code"] for w in result["warnings"]] == [
        w["code"] for w in project["entries"][0]["warnings"]
    ]
    moved = client.post(
        f"/api/v1/projects/{project_id}/selection-transform",
        json=_selection_payload(project["revision"], [(source["entry_id"], 1)]),
    )
    assert moved.status_code == 200, moved.text
    with pytest.raises(HostError, match="workspace_pdb_unavailable"):
        _review(client, producer, project_id, selected(moved.json()))
    for unsupported in ("protein_models_altloc.pdb", "water.xyz"):
        other = upload(client, create_project(client)["id"], 0, [unsupported]).json()["project"]
        with pytest.raises(HostError, match="workspace_pdb_unavailable"):
            _review(client, producer, other["id"], selected(other))
    port["semantics"]["formats"] = ["pdbqt"]
    with pytest.raises(HostError, match="invalid_binding"):
        _review(client, producer, project_id, selected(moved.json()))
    assert producer.upload_requests == 1
