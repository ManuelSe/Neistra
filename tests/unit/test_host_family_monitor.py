"""Producer family status is independent of user cancellation and heartbeat freshness."""

from pathlib import Path
from typing import cast

import pytest
from neistra_api.host_adapter import HostError, HostSession, Payload
from neistra_api.host_monitor import poll
from neistra_core.artifacts import LocalArtifactStore


class Registry:
    def __init__(self, root: Path) -> None:
        self.store = LocalArtifactStore(root)
        self.capabilities = {"monitor.v1"}
        self.parent: Payload = {
            "job": "private-parent",
            "status": "CANCELLED",
            "uncertain": False,
            "pin": "retirable",
            "scheduler_id": "1000",
            "stage": "Preparation",
            "telemetry": "stale",
            "heartbeat": "2026-12-25T10:30:00.123+00:00",
            "terminal_reason": "/private/home",
            "worker": {"cache": "reused", "readiness": "private-data"},
        }
        self.children: list[Payload] = []
        self.next_page: Payload = {}
        self.requests: list[str] = []

    def request(self, method: str, params: Payload) -> Payload:
        assert params["job"] == "private-parent"
        self.requests.append(method)
        if method == "cancel":
            return {"job": params["job"], "status": "CANCELLED"}
        if method == "logs":
            raise HostError("invalid_log")
        if method == "results":
            raise HostError("no_committed_result")
        assert method == "status"
        start = params["offset"]
        return {
            **self.parent,
            "children": self.children[start : start + params["limit"]],
            "child_count": len(self.children),
            **(self.next_page if start else {}),
        }

    def tick(self, *, cancel: bool = False, slurm: bool = True) -> Payload:
        return poll(
            cast(HostSession, self),
            "private-parent",
            {"descriptor": {"outputs": []}},
            self.store,
            remaining_bytes=1024,
            slurm=slurm,
            cancel=cancel,
        )


def test_slurm_waits_for_every_page_and_reconnects(tmp_path: Path) -> None:
    host = Registry(tmp_path)
    host.children = [
        {
            "job": f"private-{i}",
            "status": "CANCELLED",
            "uncertain": False,
            "scheduler_id": str(1001 + i),
            "telemetry": "unavailable",
            "stage": "token=private",
            "pipeline_stage": "extract",
        }
        for i in range(101)
    ]
    host.children[-1]["status"] = "RUNNING"
    interrupted = host.tick(cancel=True)
    assert host.requests == ["cancel", "status", "status", "logs"]
    assert interrupted["status"] == "UNCERTAIN" and not interrupted["complete"]
    monitor = interrupted["monitor"]
    assert monitor["cache"] == "reused"
    assert monitor["stage"] == "Preparation"
    assert monitor["heartbeat"] == host.parent["heartbeat"]
    assert monitor["telemetry"] == "stale"
    assert "private" not in str(monitor)
    last = monitor["children"][-1]
    assert last["scheduler_id"] == "1101" and last["pipeline_stage"] == "extract"
    assert last["status"] == "RUNNING" and last["stage"] is None
    host.children[-1]["status"] = "CANCELLED"
    report = host.tick()
    assert report["monitor"]["children"][-1]["job"] == last["job"]
    assert report["status"] == "CANCELLED" and report["complete"]
    assert host.requests.count("results") == 1


@pytest.mark.parametrize("override", [{"pin": "held"}, {"uncertain": True}, {"scheduler_id": None}])
def test_slurm_terminal_evidence_is_required(tmp_path: Path, override: Payload) -> None:
    host = Registry(tmp_path)
    host.parent.update(override)
    report = host.tick(cancel=True)
    assert not report["complete"] and report["status"] == "UNCERTAIN"
    assert "results" not in host.requests


def test_local_monitor_does_not_require_scheduler_fields(tmp_path: Path) -> None:
    host = Registry(tmp_path)
    host.parent.update(pin=None, scheduler_id=None, worker=None, heartbeat="/private/path")
    host.children.append(
        {"job": "child", "status": "FAILED", "telemetry": "unavailable", "uncertain": True}
    )
    report = host.tick(slurm=False)
    assert not report["complete"]
    assert report["monitor"]["telemetry"] == "unavailable"
    assert report["monitor"]["heartbeat"] is None
    host.children[0]["uncertain"] = False
    assert host.tick(slurm=False)["complete"]


def test_slurm_monitor_capability_required(tmp_path: Path) -> None:
    host = Registry(tmp_path)
    host.capabilities.clear()
    with pytest.raises(HostError, match="scheduler_monitor_unavailable"):
        host.tick()


@pytest.mark.parametrize(
    "override",
    [
        {"children": []},
        {"children": [{"job": "0"}]},
        {"attempt": "changed"},
        {"uncertain": 0},
        {"child_count": True},
        {"pin": None},
        {"scheduler_id": "private"},
        {"job": "foreign"},
        {"status": "RUNNING"},
    ],
)
def test_slurm_rejects_invalid_or_inconsistent_pages(tmp_path: Path, override: Payload) -> None:
    host = Registry(tmp_path)
    host.children = [dict(host.parent, job=str(i)) for i in range(101)]
    host.next_page = override
    with pytest.raises(HostError):
        host.tick()
    assert "results" not in host.requests


def test_pipeline_ids_match_review_without_unmasking_private_status(tmp_path: Path) -> None:
    host = Registry(tmp_path)
    host.parent.update(pin=None, status="RUNNING")
    host.children = [
        {
            "job": f"child-{index}",
            "status": "RUNNING",
            "uncertain": False,
            "telemetry": "unavailable",
            "stage": "secret",
            "pipeline_stage": name,
        }
        for index, name in enumerate(["tokenize", "secret", "secret-value", "token=private"])
    ]
    report = poll(
        cast(HostSession, host),
        "private-parent",
        {"pipeline": {"graph": {"stages": [{"id": "tokenize"}, {"id": "secret"}]}}},
        host.store,
        remaining_bytes=1024,
    )
    rows = report["monitor"]["children"]
    assert [row["pipeline_stage"] for row in rows] == ["tokenize", "secret", None, None]
    assert all(row["stage"] is None for row in rows)
