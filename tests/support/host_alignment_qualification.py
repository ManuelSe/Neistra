"""Run against a separately installed producer. No scientific imports in the client."""

import argparse
import base64
import csv
import hashlib
import io
import json
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache


def upload(session: HostSession, data: bytes) -> str:
    digest = hashlib.sha256(data).hexdigest()
    asset = session.request(
        "upload",
        {
            "suffix": ".sdf",
            "data": base64.b64encode(data).decode(),
            "sha256": digest,
        },
    )
    assert asset["sha256"] == digest and asset["size"] == len(data)
    assert isinstance(asset["handle"], str)
    return asset["handle"]


def download(session: HostSession, asset: Payload) -> bytes:
    assert 0 < asset["size"] < 1_000_000
    output = bytearray()
    while len(output) < asset["size"]:
        result = session.request(
            "download",
            {
                "handle": asset["handle"],
                "offset": len(output),
                "limit": 512,
            },
        )
        assert result["offset"] == len(output)
        chunk = base64.b64decode(result["data"], validate=True)
        assert 0 < len(chunk) <= 512
        output.extend(chunk)
    assert len(output) == asset["size"]
    assert hashlib.sha256(output).hexdigest() == asset["sha256"]
    return bytes(output)


def qualify(environment: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(environment)
    tool = next(item for item in catalog.tools if item["id"] == "descriptors/phesa")
    assert not any(tool["blockers"].values())
    original = Path(__file__).parents[1] / "fixtures/editing/ethanol-3d.mol"
    data = original.read_bytes().rstrip() + b"\n$$$$\n"
    with HostSession(environment, timeout=60) as session:
        for target in ("planning", "local"):
            report = session.request("readiness", {"tool": tool["id"], "target": target})
            assert report["status"] == "ready", report
        # Duplicate names and contents must still yield independent ordered bindings.
        reference = upload(session, data)
        candidates = [upload(session, data) for _ in range(3)]
        draft = {
            "tool": tool["id"],
            "descriptor": tool["descriptor_fingerprint"],
            "inputs": {"reference_sdf": [reference], "candidates": candidates},
            "settings": {"max_confs": 5, "write_merged_aligned_candidates_sdf": True},
        }
        review = session.request("review", draft)
        bindings = review["snapshot"]["inputs"]
        assert [item["asset"]["handle"] for item in bindings["candidates"]] == candidates
        request = {
            "review": review["review"],
            "fingerprint": review["fingerprint"],
            "key": uuid4().hex,
        }
        try:
            session.request("submit", {**request, "fingerprint": "stale"})
        except HostError as error:
            assert error.code == "stale_review"
        else:
            raise AssertionError("The producer accepted a stale review")
        job = session.request("submit", request)["job"]
    # Reconnect through an independent process and check idempotent recovery.
    with HostSession(environment, timeout=60) as session:
        assert session.request("submit", request)["job"] == job
        deadline = time.monotonic() + 90
        while True:
            status = session.request("status", {"job": job})["status"]
            if status not in {"PENDING", "RUNNING"}:
                break
            assert time.monotonic() < deadline, status
            time.sleep(0.5)
        assert status == "COMPLETED", status
        result = session.request("results", {"job": job})
        assert result["snapshot"] == review["snapshot"]
        assets = {row["name"]: row["asset"] for row in result["rows"] if row.get("available")}
        manifest = download(session, assets["alignment_manifest_csv"])
        aligned = download(session, assets["merged_aligned_candidates_sdf"])
    rows = list(csv.DictReader(io.StringIO(manifest.decode())))
    assert len(rows) == aligned.splitlines().count(b"$$$$") == 3
    assert [int(row["merged_record_index"]) for row in rows] == [1, 2, 3]
    assert [row["source_id"] for row in rows] == [
        item["item"]["records"][0] for item in bindings["candidates"]
    ]
    for row in rows:
        assert row["reference_id"] == bindings["reference_sdf"][0]["item"]["records"][0]
        assert row["outcome"] == "succeeded" and row["coordinate_frame"] == "input_reference_sdf"
        assert 0 <= float(row["total_similarity"]) <= 1
    print(
        json.dumps(
            {
                "protocol": catalog.protocol,
                "provider": tool["provider"],
                "catalog": catalog.digest,
                "environment": environment.digest,
                "verified_rows": len(rows),
            }
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("lock", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify(
            HostEnvironment(
                args.python, Path(root), hashlib.sha256(args.lock.read_bytes()).hexdigest()
            )
        )
