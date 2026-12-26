"""A parent can produce multiple structures and other parents may be skipped."""

from dataclasses import asdict
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_incorporation import _selected_records
from neistra_api.host_runs import Run
from neistra_api.host_tables import result_table
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_host_tables import _case


def _derived(tmp_path: Path, text: str, *, retained: bool = False) -> tuple[Settings, Run]:
    settings, run = _case(tmp_path, "parent,record\n" + text)
    outputs = run.snapshot["descriptor"]["outputs"]
    outputs[0]["semantics"]["columns"] = [
        {"name": "parent", "role": "one-based source record"},
        {"name": "record", "role": "products:one_based_record"},
    ]
    outputs[1]["semantics"].update(purpose="primary", coordinate_frame="regenerated")
    records = ["1", "2", "3"]
    digest = "f" * 64
    binding: dict[str, object] = {"name": "seed.csv", "sha256": digest}
    if retained:
        binding.update(run_id="b" * 32, format="csv", index=0)
    else:
        binding.update(upload_id="a" * 32)
    run.snapshot["inputs"] = {"test": [{"item": {"records": records}, "asset": {"sha256": digest}}]}
    run.draft["inputs"] = {"test": [binding]}
    run.sources = [{"input": "test", "ordinal": 0, **binding, "records": records}]
    run.status = "COMPLETED"
    run.fingerprint = _fingerprint(run.snapshot)
    return settings, run


@pytest.mark.parametrize("retained", [True, False])
def test_two_children_of_one_seed_allow_explicit_import_only(
    tmp_path: Path, retained: bool
) -> None:
    settings, run = _derived(tmp_path, "3,2\n3,1\n", retained=retained)
    rows = result_table(settings, run, 1)["rows"]
    assert all(
        row["source"]["id"] == "3" and row["derived"] and not row["joinable"] for row in rows
    )
    assert _selected_records(settings, run, 0, 1, [1]) == (frozenset({1}), [])
    run.draft["inputs"]["test"][0]["sha256"] = "0" * 64
    assert result_table(settings, run, 1)["rows"][0]["source"] is None


@pytest.mark.parametrize("text", ["03,1\n1,2\n", "4,1\n1,2\n", "2,1\n3,1\n", "1,1\n2,3\n"])
def test_unverified_position_disables_selection(tmp_path: Path, text: str) -> None:
    settings, run = _derived(tmp_path, text)
    with pytest.raises(HostError, match="unverified_record_mapping"):
        _selected_records(settings, run, 0, 1, [1])


def test_variant_identity_allows_repeated_parent_only_for_inspection(tmp_path: Path) -> None:
    settings, run = _derived(tmp_path, "")
    # Replace the two-column fixture with a producer table of coordinate-free states.

    store = LocalArtifactStore(tmp_path / "host-results")
    run.rows[1]["record"] = asdict(
        store.put_bytes(b"source,variant,smiles,status\n1,A,CC,ok\n1,B,C,ok\n2,,,failed\n")
    )
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"] = [
        {"name": "source", "role": "source_id"},
        {"name": "variant", "role": "derived_id"},
        {"name": "smiles", "role": "SMILES without coordinates"},
        {"name": "status", "role": "status"},
    ]
    run.fingerprint = _fingerprint(run.snapshot)
    table = result_table(settings, run, 1)
    assert not table["warnings"]
    first, second, failed = table["rows"]
    assert first["source"] == second["source"] and first["source"]["id"] == "1"
    assert not first["warnings"] and not second["warnings"]
    assert failed["source"]["id"] == "2" and failed["warnings"]
    assert all(not row["record"] and not row["joinable"] for row in table["rows"])
