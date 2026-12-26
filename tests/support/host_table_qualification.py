"""Installed table-only workflows. Inspect portable series without executing HTML."""

import base64
import csv
import hashlib
import io
import json

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload

from tests.support.host_qualification_run import main, reject, run


def _asset(session: HostSession, data: bytes) -> str:
    digest = hashlib.sha256(data).hexdigest()
    result = session.request(
        "upload", {"suffix": ".csv", "sha256": digest, "data": base64.b64encode(data).decode()}
    )
    assert result["sha256"] == digest and isinstance(result["handle"], str)
    return result["handle"]


def _rows(data: bytes) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(data.decode())))


def qualify(environment: HostEnvironment, tool: Payload) -> None:
    assert [p["name"] for p in tool["inputs"]] == ["table"]
    assert "csv" in tool["inputs"][0]["semantics"]["formats"]
    scatter = tool["id"] == "datascience/csv-scatter"
    settings = (
        {"x_column": "time", "y_column": "signal", "x_scale": "log"}
        if scatter
        else {"column": "time", "bins": 5}
    )
    assert settings.keys() <= tool["schema"]["properties"].keys()
    draft = {"tool": tool["id"], "descriptor": tool["descriptor_fingerprint"], "settings": settings}
    data = b"time,signal\n4,40\n0,7\n2,20\n1,10\n5,50\n3,30\n"
    with HostSession(environment, timeout=60) as session:
        ready = session.request("readiness", {"tool": tool["id"], "target": "local"})
        assert ready["status"] == "ready", ready
        for bad in [
            b"other,signal\n1,5\n",
            b"time,signal\nnotnumeric,2\n",
            b"time,signal\n1,2,3\n",
        ]:
            reject(
                session,
                {**draft, "inputs": {"table": [_asset(session, bad)]}},
                ["inputs", "table", 0],
            )
        handle = _asset(session, data)
        review = session.request("review", {**draft, "inputs": {"table": [handle]}})
        binding = review["snapshot"]["inputs"]["table"][0]
        assert binding["asset"]["sha256"] == hashlib.sha256(data).hexdigest()
        assert binding["item"]["records"] == ["table"]
    files = run(environment, review)
    print({name: len(value) for name, value in files.items()})
    if scatter:
        assert b"Bokeh" in files["plot_html"]
        series = _rows(files["scatter_series_csv"])
        assert [(int(r["source_row"]), float(r["x"]), float(r["y"])) for r in series] == [
            (1, 4, 40),
            (3, 2, 20),
            (4, 1, 10),
            (5, 5, 50),
            (6, 3, 30),
        ]
        assert len(_rows(files["filtered_data_csv"])) == 5
    else:
        assert files["plot_png"].startswith(b"\x89PNG\r\n\x1a\n")
        raw = json.loads(files["report_json"])["raw"]
        assert raw["summary"]["mean"] == 2.5 and raw["tests"]["dagostino_p"] is None
        diagnostic = _rows(files["diagnostics_csv"])
        assert any(r["statistic"] == "dagostino_p" and r["value"] == "" for r in diagnostic)
        quantiles = _rows(files["quantiles_csv"])
        assert [float(r["observed"]) for r in quantiles if r["scale"] == "raw"] == list(range(6))
        bins = _rows(files["histogram_csv"])
        assert [int(r["count"]) for r in bins if r["scale"] == "raw"] == [1, 1, 1, 1, 2]


if __name__ == "__main__":
    main(qualify, "datascience/csv-scatter", "datascience/distribution-diagnostics")
