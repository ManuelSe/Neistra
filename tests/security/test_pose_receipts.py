"""Pose declarations in an archive convey historical evidence only."""

from dataclasses import asdict
from pathlib import Path
from uuid import uuid4

import pytest
from neistra_api.host_adapter import Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_incorporation import is_primary_sdf
from neistra_api.host_receipts import PortableRun, portable_runs, remap_incorporation, restore_runs
from neistra_api.host_runs import path_for, read, save
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from pydantic import ValidationError

from tests.security.test_host_receipts import _saved


def _pose(tmp_path: Path, receptor: str) -> tuple[Settings, PortableRun]:
    settings, run = _saved(tmp_path)
    outputs = run.snapshot["descriptor"]["outputs"]
    outputs[1]["semantics"] = {
        "format": "sdf",
        "representation": "pose",
        "coordinate_frame": "docking_coordinates",
        "unit": "Å",
        "receptor": receptor,
        "reusable": True,
    }
    outputs[0]["semantics"]["columns"] = [
        {"name": name, "role": role}
        for name, role in (
            ("pose_id", "derived_id"),
            ("sdf_record", "one-based pose record"),
            ("receptor_member", "states:zip member"),
            ("receptor_sha256", "receptor state SHA-256"),
            ("pose_port", "SDF result key"),
            ("receptor_policy", "static or flexible"),
        )
    ]
    outputs.append(
        {
            "name": "states",
            "result_path_key": "bundle",
            "semantics": {"format": "zip", "representation": "artifact", "reusable": True},
        }
    )
    record = LocalArtifactStore(tmp_path / "host-results").put_bytes(b"PK\x05\x06" + bytes(18))
    run.rows.append(
        {"name": "bundle", "kind": "artifact", "suffix": ".zip", "record": asdict(record)}
    )
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    (receipt,) = portable_runs(settings, run.project_id)
    return settings, PortableRun.model_validate_json(receipt.model_dump_json())


@pytest.mark.parametrize("policy", ["static", "flexible"])
def test_pose_archive_restores_only_declarations(tmp_path: Path, policy: str) -> None:
    settings, receipt = _pose(tmp_path, policy)
    project = str(uuid4())
    entry_ids = {str(uuid4()): str(uuid4()) for _ in range(2)}
    paths = restore_runs(settings, [receipt], project, entry_ids, {}, {})
    run = read(paths[0])
    assert run.archived and not run.job and not run.review and not is_primary_sdf(run, 0)
    ports = {p["result_path_key"]: p for p in run.snapshot["descriptor"]["outputs"]}
    assert ports["structures"]["semantics"] == {
        "format": "sdf",
        "representation": "pose",
        "coordinate_frame": "docking_coordinates",
        "unit": "Å",
        "receptor": policy,
    }
    assert ports["bundle"] == {
        "name": "states",
        "result_path_key": "bundle",
        "semantics": {"format": "zip", "representation": "artifact"},
    }
    roles = [c["role"] for c in ports["metrics"]["semantics"]["columns"]]
    assert roles == [
        "derived_id",
        "one-based pose record",
        "states:zip member",
        "receptor state SHA-256",
        "SDF result key",
        "static or flexible",
    ]
    assert "reusable" not in receipt.model_dump_json()
    assert portable_runs(settings, project)[0].rows == receipt.rows
    for role, entry_id in zip(("pose", "receptor"), entry_ids, strict=True):
        origin: Payload = {
            "role": role,
            "project_id": receipt.project_id,
            "entry_id": entry_id,
            "run_id": receipt.id,
            "review_fingerprint": receipt.fingerprint,
            "output": "metrics",
            "sha256": run.rows[1]["record"]["sha256"],
            "receptor_sha256": "7" * 64,
        }
        if role == "pose":
            origin.update(
                pose_id="pose_1", source_id="seed_1", pose_port="structures", sdf_record=1
            )
        updated = remap_incorporation({"import": origin}, [receipt], project, entry_ids, {})[
            "import"
        ]
        assert updated == {
            **origin,
            "entry_id": entry_ids[entry_id],
            "project_id": project,
            "review_fingerprint": run.fingerprint,
            "run_id": run.id,
        }
        for mismatch in ({"sha256": "9" * 64}, {"output": "bundle"}, {"receptor_sha256": "bad"}):
            stale = {"import": {**origin, **mismatch}}
            assert remap_incorporation(stale, [receipt], project, entry_ids, {}) == stale


def test_pose_receipt_rejects_conflicting_or_unsafe_evidence(tmp_path: Path) -> None:
    _, receipt = _pose(tmp_path, "static")
    for index, invalid in (
        (0, {"primary_sdf": True}),
        (0, {"receptor": "other"}),
        (0, {"unit": None}),
        (0, {"coordinate_frame": "/private"}),
        (0, {"zip_artifact": True}),
        (0, {"reusable": True}),
        (1, {"receptor": "static"}),
        (3, {"suffix": ".sdf"}),
        (3, {"port": None}),
        (3, {"handle": "1" * 32}),
    ):
        raw = receipt.model_dump()
        raw["rows"][index].update(invalid)
        with pytest.raises(ValidationError):
            PortableRun.model_validate(raw)
    for role in [
        "private/path:zip member",
        "states:other:zip member",
        "states:zip member extra",
        "a" * 32 + ":zip member",
        "states:zip member\n",
        "my states:zip member",
    ]:
        raw = receipt.model_dump()
        raw["rows"][1]["columns"][2]["role"] = role
        with pytest.raises(ValidationError):
            PortableRun.model_validate(raw)
