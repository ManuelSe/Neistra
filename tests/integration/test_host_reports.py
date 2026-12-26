from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_reports import numeric_report

from tests.integration.test_host_tables import _case


def test_report_keeps_lexemes_and_excludes_private_fields(tmp_path: Path) -> None:
    settings, run = _case(
        tmp_path,
        '{"energy":-1.2300,"detail":{"temperature":300},"path":"/private","token":123,"empty":null}',
    )
    run.rows[1]["suffix"] = ".json"
    run.snapshot["descriptor"]["outputs"][0]["semantics"] = {
        "role": "energy",
        "format": "json",
        "representation": "artifact",
        "unit": "kcal/mol",
    }
    run.fingerprint = _fingerprint(run.snapshot)
    result = numeric_report(settings, run, 1)
    assert result["unit"] == "kcal/mol" and result["omitted"]
    assert result["values"] == [
        {"field": ["energy"], "value": "-1.2300"},
        {"field": ["detail", "temperature"], "value": "300"},
    ]
    run.snapshot["settings"] = {"v": 1}
    with pytest.raises(HostError):
        numeric_report(settings, run, 1)


@pytest.mark.parametrize("data", ['{"a":1,"a":2}', "not-json", '{"a":"1"}', '{"a":1e500}'])
def test_no_unverified_values(tmp_path: Path, data: str) -> None:
    settings, run = _case(tmp_path, data)
    run.rows[1]["suffix"] = ".json"
    run.snapshot["descriptor"]["outputs"][0]["semantics"] = {
        "role": "report",
        "format": "json",
        "representation": "artifact",
    }
    run.fingerprint = _fingerprint(run.snapshot)
    with pytest.raises(HostError):
        numeric_report(settings, run, 1)
