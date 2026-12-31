"""Typed result views use the verified table and remain usable without the producer."""

from dataclasses import asdict
from pathlib import Path
from uuid import uuid4

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_receipts import portable_runs, restore_runs
from neistra_api.host_runs import Run, path_for, read, save
from neistra_api.host_tables import result_table
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.security.test_host_receipts import _saved

_HEADER = "protocol,leg,repeat_id,kind,label,x_axis,x,y_axis,y,value,unit,lower,upper"
_SERIES = "example,complex,765,series,Forward,Fraction,1.0,Free energy,,-3.0,kcal/mol,-3.2,-2.8"
_MATRIX = "example,complex,765,matrices,Overlap,column_state,{},row_state,{},{},dimensionless,,"


def _table(tmp_path: Path, rows: list[str]) -> tuple[Settings, Run]:
    settings, run = _saved(tmp_path)
    columns = [{"name": key, "role": key.replace("_", " ")} for key in _HEADER.split(",")]
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"] = columns
    run.fingerprint = _fingerprint(run.snapshot)
    store = LocalArtifactStore(settings.data_dir / "host-results")
    run.rows[1]["record"] = asdict(store.put_bytes("\n".join([_HEADER, *rows]).encode()))
    save(path_for(settings, run.project_id, run.id), run)
    return settings, run


def test_tool_results_diagnostics_across_pages_and_restores(tmp_path: Path) -> None:
    rows = [_MATRIX.format(i % 8, i // 8, "" if i == 8 else i) for i in range(64)]
    rows.insert(6, _SERIES)
    rows.extend(
        [
            _SERIES.replace("765", "other"),
            _SERIES.replace("kcal/mol", "kJ/mol"),
            _SERIES.replace("complex", "solvent"),
            _SERIES.replace("Free energy", "Other axis"),
            _SERIES.replace("example", "another"),
            "example,solvent,2,matrices,unavailable,,,,,,,,",
        ]
    )
    settings, run = _table(tmp_path, rows)
    for i in range(3):
        if i:
            project = str(uuid4())
            (path,) = restore_runs(
                settings, portable_runs(settings, run.project_id), project, {}, {}, {}
            )
            run = read(path)
        page = result_table(settings, run, 1)
        assert page["diagnostics"] and len(page["rows"]) == 50
        assert page["rows"][6]["values"]["unit"] == "kcal/mol"
        assert not page["rows"][6]["warnings"]
        matrix = result_table(settings, run, 1, diagnostic=0)
        assert len(matrix["groups"]) == 8
        cells = {(p["y"], p["x"]): p["value"] for p in matrix["points"]}
        assert len(cells) == 64 and cells["7", "7"] == "63"
        assert cells["0", "1"] == "1" and cells["1", "0"] == "" and cells["0", "0"] == "0"
        series = result_table(settings, run, 1, diagnostic=1)
        assert series["groups"][1]["repeat_id"] == "765"
        assert series["points"] == [
            dict(ordinal=7, x="1.0", y="", value="-3.0", lower="-3.2", upper="-2.8")
        ]
        assert result_table(settings, run, 1, diagnostic=7)["issue"]


def test_tool_results_diagnostics_limits_and_private_values(tmp_path: Path) -> None:
    settings, run = _table(tmp_path, [_SERIES.replace("kcal/mol", "/private/value")])
    assert not result_table(settings, run, 1)["rows"][0]["values"]["unit"]
    with pytest.raises(HostError, match="invalid_diagnostic_label"):
        result_table(settings, run, 1, diagnostic=0)
    settings, run = _table(tmp_path, [_SERIES] * 4097)
    view = result_table(settings, run, 1, diagnostic=0)
    assert not view["points"] and "limit" in view["issue"]
    assert result_table(settings, run, 1)["total"] == 4097
    with pytest.raises(HostError, match="invalid_diagnostic_selection"):
        result_table(settings, run, 1, diagnostic=1)
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"][0]["role"] = "other"
    run.fingerprint = _fingerprint(run.snapshot)
    with pytest.raises(HostError, match="invalid_diagnostic_selection"):
        result_table(settings, run, 1, diagnostic=0)


def test_tool_results_grouped_table_declaration(tmp_path: Path) -> None:
    settings, run = _table(tmp_path, [_SERIES])
    run.rows[1].update(name="metrics.0", member={"port": "metrics"})
    assert result_table(settings, run, 1, diagnostic=0)["points"][0]["value"] == "-3.0"
    run.rows[1]["member"]["port"] = "absent"
    with pytest.raises(HostError, match="unsupported_table"):
        result_table(settings, run, 1)


def test_tool_results_native_decimal_repeat_identity(tmp_path: Path) -> None:
    repeat = "181572891734805865839047132047717053526"
    settings, run = _table(tmp_path, [_SERIES.replace("765", repeat)])
    assert result_table(settings, run, 1)["rows"][0]["values"]["repeat_id"] == repeat
    assert result_table(settings, run, 1, diagnostic=0)["groups"][0]["repeat_id"] == repeat
    columns = run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"]
    columns[2]["role"] = "native repeat ID"
    run.fingerprint = _fingerprint(run.snapshot)
    assert result_table(settings, run, 1)["rows"][0]["values"]["repeat_id"] == repeat
    columns[2]["role"] = "unrelated"
    run.fingerprint = _fingerprint(run.snapshot)
    assert not result_table(settings, run, 1)["rows"][0]["values"]["repeat_id"]
    for unsafe in ("8" * 32, "a" * 32, "9" * 39, repeat + "suffix"):
        settings, run = _table(tmp_path, [_SERIES.replace("765", unsafe)])
        assert not result_table(settings, run, 1)["rows"][0]["values"]["repeat_id"]
        with pytest.raises(HostError, match="invalid_diagnostic_label"):
            result_table(settings, run, 1, diagnostic=0)
