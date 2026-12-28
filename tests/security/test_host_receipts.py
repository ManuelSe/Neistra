"""Receipts preserve historical evidence without restoring a producer capability."""

from __future__ import annotations

from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest
from neistra_api import host_receipts
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_incorporation import is_primary_sdf
from neistra_api.host_receipts import (
    PortableRun,
    has_portable_runs,
    portable_runs,
    remap_incorporation,
    restore_runs,
    result_files,
)
from neistra_api.host_runs import Run, folder, path_for, read, save
from neistra_api.host_tables import result_table
from neistra_api.settings import Settings
from pydantic import ValidationError

from tests.integration.test_host_tables import _case


def _saved(tmp_path: Path) -> tuple[Settings, Run]:
    settings, run = _case(tmp_path)
    run.project_id = str(uuid4())
    run.status = "COMPLETED"
    run.snapshot["descriptor"]["outputs"][1]["semantics"]["purpose"] = "primary"
    run.snapshot["settings"] = {"token": "sensitive", "python": "/private/python"}
    run.draft.update(tool_id="example/structure", expected_revision=12, password="sensitive")
    run.logs = ["sensitive"]
    run.job = "sensitive"
    run.warnings = [{"message": "sensitive"}]
    roles = {"test": "candidate", "base": "reference"}
    run.snapshot["descriptor"]["inputs"] = [
        {"name": name, "semantics": {"role": role}} for name, role in roles.items()
    ]
    for item in run.sources:
        item.update(role=roles[item["input"]], entry_id=str(uuid4()), artifact_sha256="a" * 64)
        run.draft["inputs"][item["input"]][item["ordinal"]]["entry_id"] = item["entry_id"]
        run.snapshot["inputs"][item["input"]][item["ordinal"]]["asset"]["handle"] = "b" * 32
    run.rows.extend(
        [
            {"kind": "metric", "name": "score", "value": 1.23},
            {"kind": "metric", "name": "note", "value": "sensitive"},
        ]
    )
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    return settings, run


def test_portable_receipt_restores_only_terminal_verified_evidence(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    assert has_portable_runs(settings, run.project_id)
    for status in (
        "RUNNING",
        "QUEUED",
        "UNCERTAIN",
        "REVIEWED",
        "DISPATCHING",
        "REJECTED",
        "PENDING",
        "FAILED",
    ):
        other = run.model_copy(update={"id": uuid4().hex, "status": status, "complete": False})
        save(path_for(settings, run.project_id, other.id), other)
    (receipt,) = portable_runs(settings, run.project_id)
    raw = receipt.model_dump_json()
    for private in ("sensitive", "/private", "handle", "relative_path", "b" * 32, "draft", "job"):
        assert private not in raw
    restored = PortableRun.model_validate_json(raw)
    assert len(result_files([restored])) == 2
    project = str(uuid4())
    entries = {s["entry_id"]: str(uuid4()) for s in run.sources}
    artifact = str(uuid4())
    artifacts = {entry_id + ":" + "a" * 64: artifact for entry_id in entries}
    old_group = str(uuid5(NAMESPACE_URL, f"neistra:project:{run.project_id}:run:{run.id}"))
    groups = {old_group: str(uuid4())}
    paths = restore_runs(settings, [restored], project, entries, groups, artifacts)
    copy = read(paths[0])
    assert copy.id != run.id and copy.project_id == project
    assert copy.archived and copy.complete and not copy.review and not copy.job
    assert not paths[0].with_suffix(".pending").exists()
    assert not copy.draft["inputs"] and not copy.snapshot["settings"]
    assert "sensitive" not in copy.model_dump_json() and "handle" not in copy.model_dump_json()
    assert copy.rows[-1]["value"] == 1.23
    assert is_primary_sdf(copy, 0)
    preview = result_table(settings, copy, 1)
    assert preview["columns"][-1]["unit"] == "kcal/mol"
    assert preview["rows"][0]["source"]["entry_id"] == entries[run.sources[2]["entry_id"]]
    assert preview["rows"][0]["source"]["artifact_id"] == artifact
    assert preview["rows"][0]["record"] == {"index": 0, "one_based_record": 2}
    assert groups[old_group] == str(
        uuid5(NAMESPACE_URL, f"neistra:project:{project}:run:{copy.id}")
    )
    old = {
        "import": {
            "project_id": run.project_id,
            "run_id": run.id,
            "entry_id": run.sources[0]["entry_id"],
            "review_fingerprint": run.fingerprint,
            "output": "structures",
            "sha256": run.rows[0]["record"]["sha256"],
        }
    }
    remapped = remap_incorporation(old, [restored], project, entries, artifacts)["import"]
    assert remapped["run_id"] == copy.id and remapped["project_id"] == project
    assert remapped["review_fingerprint"] == copy.fingerprint
    assert remapped["entry_id"] == entries[old["import"]["entry_id"]]
    assert old["import"]["run_id"] == run.id
    assert result_files(portable_runs(settings, project)) == result_files([receipt])
    with pytest.raises(HostError):
        restore_runs(settings, [receipt], project, entries, groups, artifacts)
    assert paths[0].exists()


@pytest.mark.parametrize(
    "extra",
    [
        {"draft": {"settings": {"token": "unsafe"}}},
        {"status": "RUNNING"},
        {"job": "unsafe"},
        {"tool_id": "../tool"},
        {"review": "a" * 32},
        {"logs": ["private"]},
        {"rows": [{"kind": "metric", "name": "value", "value": "/private/path"}]},
    ],
)
def test_reject_unsafe_receipts(tmp_path: Path, extra: Payload) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    with pytest.raises(ValidationError):
        PortableRun.model_validate({**receipt.model_dump(), **extra})


def test_reject_conflicts_and_nested_capabilities(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    with pytest.raises(ValueError, match="identities"):
        result_files([receipt, receipt])
    for field, value in (
        ("handle", "a" * 32),
        ("suffix", "../sdf"),
        ("relative_path", "/secret"),
        ("size", True),
    ):
        data = receipt.model_dump()
        data["rows"][0][field] = value
        with pytest.raises(ValidationError):
            PortableRun.model_validate(data)
    data = receipt.model_dump()
    data["id"] = uuid4().hex
    data["rows"][0]["size"] += 1
    with pytest.raises(ValueError, match="sizes"):
        result_files([receipt, PortableRun.model_validate(data)])


def test_missing_binding_and_bad_fingerprint(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    receipts = portable_runs(settings, run.project_id)
    entries = {source["entry_id"]: str(uuid4()) for source in run.sources}
    # The old digest might still be present on a different project entry.
    unrelated = {"a" * 64: str(uuid4()), str(uuid4()) + ":" + "a" * 64: str(uuid4())}
    paths = restore_runs(settings, receipts, str(uuid4()), entries, {}, unrelated)
    restored = read(paths[0])
    assert all("entry_id" not in item for item in restored.sources)
    assert result_table(settings, restored, 1)["rows"][0]["source"]["entry_id"] is None
    run.snapshot["descriptor"]["outputs"][0]["name"] = "changed"
    save(path_for(settings, run.project_id, run.id), run)
    with pytest.raises(ValueError, match="snapshot"):
        portable_runs(settings, run.project_id)


def test_failed_batch_cleans_only_its_receipts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    other = receipt.model_copy(update={"id": uuid4().hex})
    project = str(uuid4())
    calls = 0

    def fail(path: Path, item: Run) -> None:
        nonlocal calls
        save(path, item)
        calls += 1
        if calls == 2:
            raise OSError("interrupted")

    monkeypatch.setattr(host_receipts, "save", fail)
    with pytest.raises(OSError):
        restore_runs(settings, [receipt, other], project, {}, {}, {})
    assert not list(folder(settings, project).glob("*"))
    assert has_portable_runs(settings, run.project_id)


def test_mixed_inline_reference_has_no_replayable_value(tmp_path: Path) -> None:
    import hashlib

    settings, run = _saved(tmp_path)
    secret = "inline-private-reference"
    run.snapshot["inputs"]["base"] = [{"item": {"records": ["t"]}, "value": secret}]
    run.draft["inputs"]["base"] = [secret]
    run.sources[-1] = {
        "input": "base",
        "ordinal": 0,
        "role": "reference",
        "records": ["t"],
        "sha256": hashlib.sha256(secret.encode()).hexdigest(),
    }
    run.fingerprint = _fingerprint(run.snapshot)
    path = path_for(settings, run.project_id, run.id)
    save(path, run)
    (receipt,) = portable_runs(settings, run.project_id)
    assert secret not in receipt.model_dump_json()
    assert len(receipt.sources) == len(run.sources)
    run.draft["inputs"]["base"] = ["different"]
    save(path, run)
    assert not portable_runs(settings, run.project_id)[0].sources


def test_result_manifest_preserves_descriptive_roles_and_regenerated_frame(tmp_path: Path) -> None:
    from neistra_api.trajectory_archive import ResultManifest

    settings, run = _saved(tmp_path)
    table, structures = run.snapshot["descriptor"]["outputs"]
    columns = table["semantics"]["columns"]
    roles = [
        "one-based source record",
        "rank within seed",
        "Legacy Boltzmann PSA (unclassified atoms may have zero radius)",
        "cluster membership (-1 indicates noise)",
    ]
    for field, role in zip(columns[:4], roles, strict=True):
        field["role"] = role
    columns[1]["ranking"] = "ascending"
    columns[2]["unit"] = "Å²"
    columns[-1]["role"] = "ANI energy"
    structures["semantics"].update(coordinate_frame="regenerated", unit="Å", reusable=True)
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    manifest = ResultManifest(
        schema_version=8,
        project_sha256="f" * 64,
        entries={},
        runs=portable_runs(settings, run.project_id),
    )
    encoded = manifest.model_dump_json()
    assert "reusable" not in encoded
    project = str(uuid4())
    restored = ResultManifest.model_validate_json(encoded)
    (path,) = restore_runs(settings, restored.runs, project, {}, {}, {})
    copy = read(path)
    assert copy.archived and not copy.review and not copy.job
    primary = copy.snapshot["descriptor"]["outputs"][0]["semantics"]
    assert primary == {
        "format": "sdf",
        "representation": "structure",
        "purpose": "primary",
        "coordinate_frame": "regenerated",
        "unit": "Å",
    }
    preview = result_table(settings, copy, 1)
    assert [column["role"] for column in preview["columns"][:4]] == roles
    assert preview["columns"][1]["ranking"] == "ascending"
    assert preview["columns"][2]["unit"] == "Å²"
    assert preview["columns"][-1]["role"] == "ANI energy"
    assert not any(row["joinable"] for row in preview["rows"])
    assert portable_runs(settings, project)[0].rows == restored.runs[0].rows


@pytest.mark.parametrize(
    "role",
    [
        "source /private/path",
        "source ../folder",
        "source C:\\folder",
        "a\nrecord",
        "rank\twithin seed",
        "record " + "a" * 32,
        "unsafe " + "x" * 250,
        " leading",
        "trailing ",
        "data port:one_based_record",
        "source <script>",
        "source; command",
        "flag --option",
        "source\u202erecord",
    ],
)
def test_unsafe_column_roles_withhold_declaration(tmp_path: Path, role: str) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    data = receipt.model_dump()
    data["rows"][1]["columns"][0]["role"] = role
    with pytest.raises(ValidationError):
        PortableRun.model_validate(data)
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"][0]["role"] = role
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    (safe,) = portable_runs(settings, run.project_id)
    assert safe.model_dump()["rows"][1]["columns"] == []


def test_structure_metadata_cannot_be_attached_to_other_files_or_hide_handles(
    tmp_path: Path,
) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    assert "coordinate_frame" not in receipt.model_dump()["rows"][0]
    for index, key, value in [
        (1, "coordinate_frame", "regenerated"),
        (1, "unit", "Å"),
        (0, "coordinate_frame", "/private/data"),
        (0, "unit", "data/file"),
        (0, "coordinate_frame", "a" * 32),
        (0, "unit", "a" * 32),
    ]:
        data = receipt.model_dump()
        data["rows"][index][key] = value
        with pytest.raises(ValidationError):
            PortableRun.model_validate(data)


def test_safe_metric_labels_and_nonportable_metadata_do_not_lose_files(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    run.rows = run.rows[:2]
    run.rows.append({"kind": "metric", "name": "Average energy", "value": -1.25})
    run.rows[1]["name"] = "archived-file-0"
    run.rows[0]["name"] = "Primary output"
    path = path_for(settings, run.project_id, run.id)
    save(path, run)
    (receipt,) = portable_runs(settings, run.project_id)
    assert not receipt.metadata_omitted
    assert receipt.rows[0].name == "Primary output"
    assert receipt.rows[2].name == "Average energy"
    run.rows[0]["name"] = "private /path"
    run.rows.append({"kind": "metric", "name": "metric /secret", "value": 42})
    save(path, run)
    (receipt,) = portable_runs(settings, run.project_id)
    assert receipt.metadata_omitted and len(result_files([receipt])) == 2
    assert "/secret" not in receipt.model_dump_json() and "/path" not in receipt.model_dump_json()
    new_id = str(uuid4())
    (restored,) = restore_runs(settings, [receipt], new_id, {}, {}, {})
    archived = read(restored)
    assert archived.rows[0]["name"] == "archived-file-1"
    assert archived.rows[0]["record"] == run.rows[0]["record"]
    assert not is_primary_sdf(archived, 0)
    assert archived.rows[2] == {"kind": "metric", "name": "Average energy", "value": -1.25}
    assert archived.warnings[0]["code"] == "archive_metadata_omitted"
    assert portable_runs(settings, new_id)[0].metadata_omitted
    forged = receipt.model_dump()
    forged["rows"][2]["name"] = "/secret"
    with pytest.raises(ValidationError):
        PortableRun.model_validate(forged)


def test_candidate_cannot_become_a_reference_after_restore(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    # Both IDs on the first row now resolve uniquely to different candidates.
    run.snapshot["inputs"]["base"][0]["item"]["records"] = ["first"]
    run.sources[-1]["records"] = ["first"]
    run.snapshot["inputs"]["test"][0]["item"]["records"] = ["t"]
    run.sources[0]["records"] = ["t"]
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    receipts = portable_runs(settings, run.project_id)
    entries = {s["entry_id"]: str(uuid4()) for s in run.sources}
    artifacts = {entry_id + ":" + "a" * 64: str(uuid4()) for entry_id in entries}
    (path,) = restore_runs(settings, receipts, str(uuid4()), entries, {}, artifacts)
    restored = read(path)
    assert restored.snapshot["descriptor"]["inputs"] == run.snapshot["descriptor"]["inputs"]
    for candidate in (run, restored):
        first = result_table(settings, candidate, 1)["rows"][0]
        assert "Reference identity conflicts with the input role." in first["warnings"]
        assert not first["joinable"] and not first["reference"] and not first["record"]


@pytest.mark.parametrize("case", ["missing", "duplicate", "conflict", "no_reference"])
def test_unverified_roles_disable_all_links(tmp_path: Path, case: str) -> None:
    settings, run = _saved(tmp_path)
    (receipt,) = portable_runs(settings, run.project_id)
    ports = run.snapshot["descriptor"]["inputs"]
    if case == "missing":
        ports.pop()
    elif case == "duplicate":
        ports.append(ports[0])
    elif case == "conflict":
        run.sources[1]["role"] = "reference"
    else:
        ports[1]["semantics"]["role"] = "candidate"
        run.sources[-1]["role"] = "candidate"
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    (safe,) = portable_runs(settings, run.project_id)
    assert safe.sources == [] and safe.metadata_omitted
    assert result_files([safe]) == result_files([receipt])
    forged = receipt.model_dump()
    if case == "no_reference":
        forged["sources"][-1]["role"] = "candidate"
    else:
        forged["sources"][0]["role"] = "reference"
    with pytest.raises(ValidationError):
        PortableRun.model_validate(forged)


def test_stopped_retention_warning_survives_reexport(tmp_path: Path) -> None:
    settings, run = _saved(tmp_path)
    run.rows = run.rows[:1]
    run.error = "retention_stopped"
    save(path_for(settings, run.project_id, run.id), run)
    for _ in range(2):
        (receipt,) = portable_runs(settings, run.project_id)
        assert receipt.retention_stopped and not receipt.metadata_omitted
        assert len(result_files([receipt])) == 1
        (path,) = restore_runs(settings, [receipt], str(uuid4()), {}, {}, {})
        run = read(path)
        (warning,) = run.warnings
        assert warning["code"] == "retention_stopped"
        assert "only retained files" in warning["message"]
        assert run.archived and run.complete and not run.job and not run.review
