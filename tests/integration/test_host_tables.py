"""Producer IDs, table values and referenced SDF order are independent of names."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_runs import Run
from neistra_api.host_tables import has_table, result_table
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

FIXTURES = Path(__file__).parents[1] / "fixtures" / "formats"

_HEADER = "model,frame,score,template,record,molecule,outcome,path\n"
_FIRST = "A,measured,0.80000000000000001,t,2,third,succeeded,/private/model-A\n"
_SECOND = "B,,,t,,second,failed,/private/model-B\n"
_LAST = "C,generated,1.9e-4,t,1,first,succeeded,/private/model-C\n"
_TABLE = _HEADER + _FIRST + _SECOND + _LAST


def _case(tmp_path: Path, text: str = _TABLE) -> tuple[Settings, Run]:
    settings = Settings(data_dir=tmp_path, database_url="sqlite://")
    store = LocalArtifactStore(tmp_path / "host-results")
    fields: list[Payload] = [
        {"name": name, "role": role}
        for name, role in [
            ("molecule", "source_id"),
            ("template", "reference_id"),
            ("frame", "coordinate_frame"),
            ("model", "derived_id"),
            ("record", "products:one_based_record"),
            ("outcome", "status"),
        ]
    ]
    fields.append({"name": "score", "role": "energy", "unit": "kcal/mol", "ranking": "ascending"})
    outputs = [
        {
            "name": "table",
            "result_path_key": "metrics",
            "semantics": {"format": "csv", "representation": "table", "columns": fields},
        },
        {
            "name": "products",
            "result_path_key": "structures",
            "semantics": {"format": "sdf", "representation": "structure"},
        },
    ]
    inputs: Payload = {}
    draft: Payload = {}
    sources = []
    for port, records in (("test", ["first", "second", "third"]), ("base", ["t"])):
        inputs[port] = []
        draft[port] = []
        for ordinal, identity in enumerate(records):
            # Equal chemistry and title cannot be used to identify an entry.
            binding = {"entry_id": f"entry-{identity}", "artifact_id": "same"}
            inputs[port].append({"item": {"records": [identity]}, "asset": {"sha256": "f" * 64}})
            draft[port].append(binding)
            sources.append(
                {
                    "input": port,
                    "ordinal": ordinal,
                    **binding,
                    "sha256": "f" * 64,
                    "records": [identity],
                }
            )
    snapshot = {"descriptor": {"outputs": outputs}, "inputs": inputs}
    sdf = (FIXTURES / "molecules.sdf").read_bytes().replace(b"Carbonyl", b"Ethanol")
    rows = [
        {
            "kind": "artifact",
            "name": name,
            "available": True,
            "suffix": suffix,
            "record": asdict(store.put_bytes(data)),
        }
        for name, suffix, data in [("structures", ".sdf", sdf), ("metrics", ".csv", text.encode())]
    ]
    return settings, Run(
        project_id="project",
        environment="a" * 64,
        review="b" * 32,
        status="FAILED",
        complete=True,
        draft={"inputs": draft},
        sources=sources,
        warnings=[],
        snapshot=snapshot,
        fingerprint=_fingerprint(snapshot),
        rows=rows,
    )


def test_typed_partial_result_links_and_precise_values(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    assert not has_table(run, 0)
    assert has_table(run, 1)
    table = result_table(settings, run, 1, limit=2)
    assert table["total"] == 3 and table["offset"] == 0
    assert not table["warnings"]
    assert "/private" not in json.dumps(table)
    assert table["columns"][-1] == {
        "name": "score",
        "role": "energy",
        "unit": "kcal/mol",
        "ranking": "ascending",
    }
    first, failed = table["rows"]
    assert first["ordinal"] == 1
    assert first["values"]["score"] == "0.80000000000000001"
    assert first["frame"] == "measured"
    assert first["source"] == {
        "input": "test",
        "ordinal": 2,
        "id": "third",
        "entry_id": "entry-third",
        "artifact_id": "same",
    }
    assert first["reference"]["entry_id"] == "entry-t"
    assert first["record"] == {"index": 0, "one_based_record": 2}
    assert failed["values"]["score"] == ""
    assert failed["source"]["entry_id"] == "entry-second"
    assert failed["record"] is None and failed["warnings"]
    last = result_table(settings, run, 1, offset=2)["rows"][0]
    assert last["ordinal"] == 3 and last["values"]["score"] == "1.9e-4"
    assert last["source"]["entry_id"] == "entry-first"
    assert last["record"] == {"index": 0, "one_based_record": 1}
    assert last["frame"] == "generated"


@pytest.mark.parametrize("changed", ["third", "unknown", ""])
def test_refuse_missing_and_repeated_ids_across_pages(tmp_path: Path, changed: str) -> None:
    settings, run = _case(tmp_path, _TABLE.replace(",first,", f",{changed},"))
    row = result_table(settings, run, 1, offset=2)["rows"][0]
    assert row["source"] is None and row["record"] is None and row["warnings"]
    if changed == "third":
        assert result_table(settings, run, 1, limit=1)["rows"][0]["source"] is None


@pytest.mark.parametrize("changed", ["", "1", "0", "3", "1.0"])
def test_reject_missing_duplicate_and_noncanonical_positions(tmp_path: Path, changed: str) -> None:
    settings, run = _case(tmp_path, _TABLE.replace(",2,", f",{changed},"))
    table = result_table(settings, run, 1)
    assert table["warnings"]
    assert all(row["record"] is None for row in table["rows"])


def test_identity_must_match_binding_snapshot(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    run.sources[2]["entry_id"] = "different"
    row = result_table(settings, run, 1)["rows"][0]
    assert row["source"] is None and row["warnings"]
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"].pop()
    with pytest.raises(HostError, match="result_snapshot_mismatch"):
        result_table(settings, run, 1)


def test_unknown_schema_download_only(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"] = []
    run.fingerprint = _fingerprint(run.snapshot)
    assert not has_table(run, 1)
    with pytest.raises(HostError, match="unsupported_table"):
        result_table(settings, run, 1)


def test_changed_artifacts_cannot_supply_links(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    for index in (0, 1):
        path = tmp_path / "host-results" / run.rows[index]["record"]["relative_path"]
        path.write_bytes(b"X" + path.read_bytes()[1:])
        if index == 0:
            table = result_table(settings, run, 1)
            assert table["warnings"] and not table["rows"][0]["record"]
        else:
            with pytest.raises(HostError, match="checksum_mismatch"):
                result_table(settings, run, 1)


@pytest.mark.parametrize(
    "text",
    [_TABLE.replace("molecule", "model"), _TABLE.replace("frame", "x"), _TABLE + ",malformed\n"],
)
def test_invalid_csv_contract(tmp_path: Path, text: str) -> None:
    settings, run = _case(tmp_path, text)
    with pytest.raises(HostError):
        result_table(settings, run, 1)


def test_limits_and_nonfinite_scores(tmp_path: Path) -> None:
    settings, run = _case(tmp_path, _TABLE.replace("1.9e-4", "NaN"))
    row = result_table(settings, run, 1)["rows"][-1]
    assert row["record"] is None and row["warnings"]
    with pytest.raises(HostError, match="invalid_table_page"):
        result_table(settings, run, 1, limit=101)
    run.rows[1]["record"]["size"] = 9 * 1024**2
    with pytest.raises(HostError, match="table_preview_limit"):
        result_table(settings, run, 1)


def test_archived_binding_never_reuses_a_lost_entry(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    run.archived = True
    run.snapshot["bindings"] = run.draft.pop("inputs")
    run.snapshot["bindings"]["test"][2] = None
    run.fingerprint = _fingerprint(run.snapshot)
    first, _, last = result_table(settings, run, 1)["rows"]
    assert first["source"] == {
        "id": "third",
        "input": "test",
        "ordinal": 2,
        "entry_id": None,
        "artifact_id": None,
    }
    assert last["source"]["entry_id"] == "entry-first"


def test_no_guess_from_title_or_order_for_summary_tables(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    declaration = run.snapshot["descriptor"]["outputs"][0]["semantics"]
    declaration["columns"] = [c for c in declaration["columns"] if c["name"] in {"model", "score"}]
    run.fingerprint = _fingerprint(run.snapshot)
    table = result_table(settings, run, 1)
    assert table["warnings"]
    assert table["rows"][0]["values"] == {"model": "A", "score": "0.80000000000000001"}
    assert all(row["source"] is None and row["record"] is None for row in table["rows"])


def test_redact_path_and_preserve_exact_ranked_decimal(tmp_path: Path) -> None:
    value = "0.123456789012345678901234567890123456789"
    settings, run = _case(tmp_path, _TABLE.replace("1.9e-4", value).replace("measured", "/private"))
    first, _, last = result_table(settings, run, 1)["rows"]
    assert first["frame"] is None and first["record"] is None and first["warnings"]
    assert last["values"]["score"] == value


def test_conflicting_reference_and_ambiguous_binding_are_not_joinable(tmp_path: Path) -> None:
    settings, run = _case(
        tmp_path, _TABLE.replace("measured,0.80000000000000001,t,", "measured,1,first,")
    )
    run.snapshot["descriptor"]["inputs"] = [{"name": "base", "semantics": {"role": "reference"}}]
    run.snapshot["inputs"]["test"][1]["item"]["records"] = ["first"]
    run.sources[1]["records"] = ["first"]
    run.fingerprint = _fingerprint(run.snapshot)
    table = result_table(settings, run, 1)
    for row in table["rows"]:
        assert not row["source"] and not row["reference"] and not row["record"]
        assert row["warnings"]


def test_long_row_is_rejected_before_unbounded_field_count(tmp_path: Path) -> None:
    settings, run = _case(tmp_path, "," * 70_000)
    with pytest.raises(HostError, match="table_preview_limit"):
        result_table(settings, run, 1)


def test_entry_matches_require_one_successful_relationship_across_pages(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    rows = result_table(settings, run, 1)["rows"]
    assert [row["joinable"] for row in rows] == [True, False, True]
    run.sources[2]["entry_id"] = "entry-first"
    run.draft["inputs"]["test"][2]["entry_id"] = "entry-first"
    assert not result_table(settings, run, 1, limit=1)["rows"][0]["joinable"]
    assert not result_table(settings, run, 1, offset=2)["rows"][0]["joinable"]


@pytest.mark.parametrize("protocol", ["absolute", "relative"])
@pytest.mark.parametrize("case", ["complete", "failed", "incomplete"])
def test_protocol_repeat_evidence(tmp_path: Path, protocol: str, case: str) -> None:
    root = FIXTURES.parent / "host" / "protocols"
    settings, run = _case(tmp_path, (root / f"{protocol}-{case}.csv").read_text())
    port = json.loads((root / "output.json").read_text())
    run.snapshot["descriptor"]["outputs"] = [port]
    run.fingerprint = _fingerprint(run.snapshot)
    run.rows[1]["name"] = port["result_path_key"]
    table = result_table(settings, run, 1)
    units = {c["name"]: c.get("unit") for c in table["columns"]}
    for field in ["estimate", "mbar_error", "repeat_spread"]:
        assert units[field] == "kcal/mol"
    *legs, summary = [row["values"] for row in table["rows"]]
    assert summary["status"] == case and summary["leg"] == "overall"
    assert summary["edge_id"] == ("abfe" if protocol == "absolute" else "A-B")
    assert all(row["convergence"] == "unassessed" for row in [*legs, summary])
    assert [(row["leg"], row["repeat_id"]) for row in legs] == [
        (leg, n)
        for leg in ["complex", "solvent"]
        for n in ["1", "2"]
        if (case, leg, n) != ("incomplete", "solvent", "2")
    ]
    assert legs[0]["mbar_error"] == "0.22"
    if case == "complete":
        assert float(summary["estimate"]) == pytest.approx(-3)
        assert summary["repeat_spread"] == "0.63"
    else:
        assert summary["estimate"] == summary["repeat_spread"] == ""
