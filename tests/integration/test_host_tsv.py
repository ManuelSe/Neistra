"""Portable tabular product evidence retains identity without granting coordinate import."""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_incorporation import is_primary_sdf
from neistra_api.host_receipts import PortableRun, portable_runs, restore_runs
from neistra_api.host_reuse import reusable
from neistra_api.host_runs import Run, path_for, read, save
from neistra_api.host_tables import has_table, result_table
from neistra_api.settings import Settings

from tests.integration.test_host_tables import _case

_PRODUCTS = (
    "\ufeffparent\tposition\tproduct\tprofile\r\n"
    '001\t2\tCC\t"a,b"\r\n001\t1\tCN\t"one\ttwo"\r\n002\t1\tO\tdefault\r\n'
)


def _generated(tmp_path: Path, text: str = _PRODUCTS) -> tuple[Settings, Run]:
    settings, run = _case(tmp_path, text)
    run.project_id = str(uuid4())
    run.status = "COMPLETED"
    run.rows[1]["suffix"] = ".tsv"
    descriptor = run.snapshot["descriptor"]
    descriptor["inputs"] = [{"name": "starting", "semantics": {"role": "seed"}}]
    table, structure = descriptor["outputs"]
    structure["semantics"].update(purpose="primary", coordinate_frame="generated 2D")
    table["semantics"].update(
        format="tsv",
        columns=[
            {"name": "parent", "role": "source_id"},
            {"name": "position", "role": "one-based rank within seed", "ranking": "ascending"},
            {"name": "product", "role": "product SMILES"},
            {"name": "profile", "role": "generation profile"},
        ],
    )
    records = ["001", "002"]
    binding = {"upload_id": "e" * 32, "name": "start.tsv", "sha256": "5" * 64}
    run.draft.update(tool_id="test/tool", expected_revision=0, inputs={"starting": [binding]})
    run.sources = [
        {"input": "starting", "ordinal": 0, "role": "seed", "records": records, **binding}
    ]
    run.snapshot["inputs"] = {
        "starting": [{"asset": {"sha256": binding["sha256"]}, "item": {"records": records}}]
    }
    run.fingerprint = _fingerprint(run.snapshot)
    return settings, run


def test_generated_table_round_trip_is_read_only(tmp_path: Path) -> None:
    settings, run = _generated(tmp_path)
    save(path_for(settings, run.project_id, run.id), run)
    (receipt,) = portable_runs(settings, run.project_id)
    paths = restore_runs(
        settings,
        [PortableRun.model_validate_json(receipt.model_dump_json())],
        str(uuid4()),
        {},
        {},
        {},
    )
    for current in (run, read(paths[0])):
        outputs = {
            port["name"]: port["semantics"] for port in current.snapshot["descriptor"]["outputs"]
        }
        assert outputs["products"]["coordinate_frame"] == "generated 2D"
        assert outputs["table"]["format"] == "tsv"
        assert not is_primary_sdf(current, 0)
        assert reusable(current, 0) is None
        assert has_table(current, 1)
        table = result_table(settings, current, 1, rank_by="position")
        assert not table["warnings"]
        assert [row["ordinal"] for row in table["rows"]] == [2, 3, 1]
        assert [row["source"]["id"] for row in table["rows"]] == ["001", "002", "001"]
        assert table["rows"][0]["values"]["profile"] == "one\ttwo"
        assert table["rows"][2]["values"]["profile"] == "a,b"
        assert all(
            not (row["record"] or row["derived"] or row["joinable"]) for row in table["rows"]
        )


def test_rejected_candidates_and_redacted_values_keep_only_exact_seed_evidence(
    tmp_path: Path,
) -> None:
    settings, run = _generated(
        tmp_path,
        "parent\treason\traw\n001\tinvalid\t/private/path\n001\tduplicate\tCN\n003\tunknown\tCO\n",
    )
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"] = [
        {"name": "parent", "role": "source_id"},
        {"name": "reason", "role": "rejection reason"},
        {"name": "raw", "role": "raw candidate"},
    ]
    run.fingerprint = _fingerprint(run.snapshot)
    first, second, third = result_table(settings, run, 1)["rows"]
    assert first["values"]["raw"] == "" and first["warnings"]
    assert first["source"]["id"] == second["source"]["id"] == "001"
    assert not second["joinable"]
    assert not third["source"] and third["warnings"]


@pytest.mark.parametrize("case", ["duplicate", "wrong_role", "missing_role", "wrong_digest"])
def test_ambiguous_seed_links_are_unavailable(tmp_path: Path, case: str) -> None:
    settings, run = _generated(tmp_path)
    if case == "duplicate":
        run.sources[0]["records"].append("001")
    elif case == "wrong_role":
        run.snapshot["descriptor"]["inputs"][0]["semantics"]["role"] = "other"
    elif case == "missing_role":
        run.sources[0].pop("role")
    else:
        run.draft["inputs"]["starting"][0]["sha256"] = "7" * 64
    run.fingerprint = _fingerprint(run.snapshot)
    row = result_table(settings, run, 1, limit=1)["rows"][0]
    assert row["source"] is None and row["warnings"]
    save(path_for(settings, run.project_id, run.id), run)
    (receipt,) = portable_runs(settings, run.project_id)
    (restored,) = restore_runs(settings, [receipt], str(uuid4()), {}, {}, {})
    assert not result_table(settings, read(restored), 1, limit=1)["rows"][0]["source"]


@pytest.mark.parametrize("case", ["suffix", "format", "delimiter", "late"])
def test_no_format_sniffing_or_partial_bad_tsv(tmp_path: Path, case: str) -> None:
    text = _PRODUCTS.replace("\t", ",") if case == "delimiter" else _PRODUCTS
    settings, run = _generated(tmp_path, text + ("ragged\n" if case == "late" else ""))
    if case == "suffix":
        run.rows[1]["suffix"] = ".csv"
    elif case == "format":
        run.snapshot["descriptor"]["outputs"][0]["semantics"]["format"] = "csv"
    run.fingerprint = _fingerprint(run.snapshot)
    if case in ("suffix", "format"):
        assert not has_table(run, 1)
        save(path_for(settings, run.project_id, run.id), run)
        assert portable_runs(settings, run.project_id)[0].model_dump()["rows"][1]["columns"] == []
    with pytest.raises(HostError):
        result_table(settings, run, 1, limit=1)
