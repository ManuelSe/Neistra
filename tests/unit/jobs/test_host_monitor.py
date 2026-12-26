"""Producer status is independent of retention, cancellation intent and retry state."""

import base64
import hashlib
import json
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, HostSession, Method, Payload
from neistra_api.host_monitor import poll
from neistra_core.artifacts import LocalArtifactStore

SNAPSHOT = {
    "descriptor": {
        "outputs": [
            {"result_path_key": "table", "required": True},
            {"result_path_key": "extra", "required": False},
        ]
    },
    "settings": {"flag": False},
}


def asset(name: str, handle: str, data: bytes) -> Payload:
    return {
        "kind": "artifact",
        "name": name,
        "available": True,
        "asset": {
            "suffix": ".csv",
            "size": len(data),
            "handle": handle,
            "sha256": hashlib.sha256(data).hexdigest(),
        },
    }


class Session(HostSession):
    def __init__(self) -> None:
        self.calls: list[Method] = []
        self.status = "COMPLETED"
        self.job = "run"
        self.rows: list[Payload] = [
            {"kind": "metric", "name": "score", "value": 0},
            {"kind": "metric", "name": "note", "value": "/private/file"},
            asset("table", "a" * 32, b"table"),
            asset("extra", "b" * 32, b"extra"),
        ]
        self.final_page: Payload = {}
        self.failure: str | None = None
        self.sources = 2

    def request(self, method: Method, params: Payload) -> Payload:
        self.calls.append(method)
        if method == "download":
            for row in self.rows:
                if row.get("asset", {}).get("handle") == params["handle"]:
                    return {
                        **row["asset"],
                        "offset": 0,
                        "data": base64.b64encode(row["name"].encode()).decode(),
                    }
            raise AssertionError
        assert params["job"] == "run"
        if method == "cancel" and self.failure:
            raise HostError(self.failure)
        if method in {"cancel", "status"}:
            return {"job": self.job, "status": self.status, "recovery": [{"method": "submit"}]}
        if method == "logs":
            assert params["limit"] <= 65536
            index = params["source"]
            text = f"source {index}\n/private/file\n" + "a" * 32
            return {
                "label": "/private",
                "text": text,
                "source": index,
                "count": self.sources,
                "next": len(text),
            }
        assert method == "results"
        if self.failure:
            raise HostError(self.failure)
        offset = params["offset"]
        assert 1 <= params["limit"] <= 100
        return {
            "rows": self.rows[offset : offset + 2],
            "total": len(self.rows),
            "snapshot": SNAPSHOT,
            "status": self.status,
            **(self.final_page if offset else {}),
        }


@pytest.mark.parametrize("status", ["PENDING", "RUNNING"])
def test_active(status: str, tmp_path: Path) -> None:
    session = Session()
    session.status = status
    session.sources = 200
    report = poll(session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), remaining_bytes=0)
    assert report["status"] == status and not report["complete"]
    assert not report["rows"] and report["error"] is None
    assert session.calls == ["status"] + ["logs"] * 8
    assert report["logs"][0] == "source 0"
    assert report["logs"][-1] == "Additional log sources omitted."
    assert "private/file" not in str(report) and "a" * 32 not in str(report)


def test_cancel_race_and_retention(tmp_path: Path) -> None:
    session = Session()
    store = LocalArtifactStore(tmp_path)
    report = poll(session, "run", SNAPSHOT, store, cancel=True, remaining_bytes=10)
    assert report["status"] == "COMPLETED" and report["complete"]
    assert report["error"] is None
    assert session.calls == [
        "cancel",
        "status",
        "logs",
        "logs",
        "results",
        "results",
        "download",
        "download",
    ]
    assert report["rows"][0]["value"] == 0
    assert report["rows"][1]["value"] == "[private value]"
    for row in report["rows"][2:]:
        assert row["available"] and row["suffix"] == ".csv"
        record = row["record"]
        assert store.read_bytes(record["relative_path"]) == row["name"].encode()
        assert record["size"] == 5
    data = json.dumps(report)
    assert not any(key in data for key in ("submit", "/private", "handle", "snapshot", "asset"))


@pytest.mark.parametrize("status", ["CANCELLED", "FAILED", "COMPLETED"])
def test_no_committed_result(status: str, tmp_path: Path) -> None:
    session = Session()
    session.status = status
    session.failure = "no_committed_result"
    report = poll(session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), remaining_bytes=0)
    assert report["status"] == status and report["error"] == session.failure
    assert report["complete"] is (status != "COMPLETED")


@pytest.mark.parametrize(
    "change",
    [
        {"status": "FAILED"},
        {"snapshot": {**SNAPSHOT, "settings": {"flag": 0}}},
        {"total": 5},
        {"rows": []},
        {"rows": [{"kind": "metric", "name": "score", "value": 10}]},
        {"rows": [{"kind": "artifact", "name": "undeclared", "available": False}]},
        {"rows": [{"kind": "artifact", "name": "table", "available": True, "asset": {}}]},
    ],
)
def test_reject_invalid_later_page(change: Payload, tmp_path: Path) -> None:
    session = Session()
    session.final_page = change
    report = poll(session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), remaining_bytes=100)
    assert not report["complete"] and report["error"]
    assert not report["rows"] and "download" not in session.calls


def test_retry_quota_and_partial_adoption(tmp_path: Path) -> None:
    session = Session()
    store = LocalArtifactStore(tmp_path)
    partial = poll(session, "run", SNAPSHOT, store, remaining_bytes=9)
    assert partial["status"] == "COMPLETED" and not partial["complete"]
    assert partial["error"] == "retention_quota_exceeded"
    assert partial["rows"][-1]["name"] == "table"
    assert session.calls.count("download") == 1
    session.calls.clear()
    report = poll(session, "run", SNAPSHOT, store, remaining_bytes=10)
    assert report["complete"] and report["error"] is None
    assert session.calls.count("download") == 1
    assert report["rows"][:3] == partial["rows"]


def test_missing_assets(tmp_path: Path) -> None:
    session = Session()
    store = LocalArtifactStore(tmp_path)
    session.rows[-1] = {"kind": "artifact", "name": "extra", "available": False}
    report = poll(session, "run", SNAPSHOT, store, remaining_bytes=10)
    assert report["complete"] and report["error"] == "result_artifact_unavailable"
    assert report["rows"][-1] == session.rows[-1]
    session.rows.pop(2)
    report = poll(session, "run", SNAPSHOT, store, remaining_bytes=10)
    assert not report["complete"] and report["error"] == "missing_required_result"


def test_wrong_job(tmp_path: Path) -> None:
    session = Session()
    session.job = "another"
    with pytest.raises(HostError, match="invalid_job_status"):
        poll(session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), remaining_bytes=10)
    assert session.calls == ["status"]


def test_rejected_cancellation_keeps_observing(tmp_path: Path) -> None:
    session = Session()
    session.status = "RUNNING"
    session.failure = "cancel_denied"
    report = poll(
        session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), cancel=True, remaining_bytes=0
    )
    assert report["status"] == "RUNNING" and not report["complete"]
    assert report["error"] == "cancel_denied"
    assert session.calls[:2] == ["cancel", "status"]


def test_failure_can_have_useful_committed_rows(tmp_path: Path) -> None:
    session = Session()
    session.status = "FAILED"
    report = poll(session, "run", SNAPSHOT, LocalArtifactStore(tmp_path), remaining_bytes=10)
    assert report["status"] == "FAILED" and report["complete"]
    assert report["rows"][-1]["record"]["size"] == 5
