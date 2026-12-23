"""Exercise a disposable installed server with reproducible files in its link root."""

import argparse
import hashlib
import json
import random
import struct
from pathlib import Path
from time import perf_counter
from typing import Any

import httpx
import numpy as np

from tests.support.trajectory_benchmark import generate, positions, summary
from tests.support.trajectory_topology import write_topologies


def generate_small(root: Path) -> None:
    root.mkdir(exist_ok=True)
    write_topologies(root)
    generate(root / "small", 15, 48)
    for ext in ("xtc", "dcd"):
        (root / "small" / ("frames." + ext)).rename(root / ("frames." + ext))


def qualify(client: httpx.Client, topology: str, segment: str) -> dict[str, Any]:
    large = segment == "large.dcd"
    pair = topology + " + " + segment
    project = client.post("/api/v1/projects", json={"name": pair}).raise_for_status().json()
    base = "/api/v1/projects/" + project["id"]
    drafts = base + "/trajectories/drafts"
    draft = client.post(drafts, json={"expected_revision": 0}).raise_for_status().json()
    assert draft["link_available"]
    endpoint = drafts + "/" + draft["id"]
    evidence: dict[str, Any] = {"pair": pair}

    def post(route: str, key: str, **fields: Any) -> dict[str, Any]:
        before = perf_counter()
        response = client.post(endpoint + route, json=fields or None)
        evidence[key + "_ms"] = (perf_counter() - before) * 1000
        if not response.is_success:
            raise RuntimeError(response.text[:1024])
        return dict(response.json())

    post("/link/topology", "topology", relative=topology)
    post("/link/segment", "segment_hash", relative=segment)
    preview = post("/validate", "validation_including_index")["preview"]
    count = preview["frame_count"]
    assert count == (832_000 if large else 48)
    assert preview["atom_count"] == (10_001 if large else 15)
    saved = post("/commit", "publish")
    entry = saved["entries"][0]
    assert entry["trajectory"] == preview and entry["locked"]
    evidence["sources"] = [
        {k: source[k] for k in ("name", "size", "sha256")}
        for source in (preview["topology"], preview["segments"][0])
    ]
    path = base + "/trajectories/" + entry["id"]
    ids = {"topology": preview["topology"]["id"], "segment": preview["binding"]}
    indices = [0, count - 1, *random.Random(242).sample(range(1, count - 1), 24)]
    if large:
        from tests.support.trajectory_large import positions as large_positions

        indices.append(36_000)  # Beyond a 4 GiB byte offset.
    hashes: dict[int, str] = {}
    for label, samples in [("random", indices), ("repeat", indices[::-1])]:
        times = []
        for index in samples:
            start = perf_counter()
            packet = client.get(path + f"/frames/{index}", params=ids).raise_for_status().content
            times.append((perf_counter() - start) * 1000)
            offset = 4 + struct.unpack_from("<I", packet)[0]
            header = json.loads(packet[4:offset])
            assert header["index"] == index and header["segment"] == ids["segment"]
            if not hashes:
                evidence.update(first_read_ms=times[0], index_status=header["access"])
            if large:
                expected = large_positions(index)
            else:
                expected = positions(15, index) * 10
            value = np.frombuffer(packet, dtype="<f4", offset=offset).reshape(-1, 3)
            np.testing.assert_allclose(
                value, expected, atol=0.0051 if segment.endswith("xtc") else 0.00003, rtol=0
            )
            digest = hashlib.sha256(packet[offset:]).hexdigest()
            assert hashes.setdefault(index, digest) == digest
        evidence[label] = {**summary(times), "ms": times}
    evidence["order"] = indices
    sample = indices[2]
    result = (
        client.post(
            path + "/snapshots",
            json={**ids, "index": sample, "expected_revision": saved["revision"]},
        )
        .raise_for_status()
        .json()
    )
    copy = next(item for item in result["entries"] if not item.get("trajectory"))
    assert not copy["locked"]
    original = client.get(base + "/entries/" + copy["id"] + "/original").raise_for_status().json()
    facts = original["metadata"]["trajectory_snapshot"]
    assert facts["basis"] == "recorded" and facts["frame"] == sample + 1
    xyz = np.asarray([a["coordinates"] for a in original["atoms"]], dtype="<f4")
    assert hashlib.sha256(xyz.tobytes()).hexdigest() == hashes[sample]
    evidence["snapshot"] = {"frame": sample + 1, "xyz_sha256": hashes[sample]}
    return evidence


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("generate", "small", "large"))
    parser.add_argument("path", type=Path)
    parser.add_argument("--url", default="http://127.0.0.1:18742")
    args = parser.parse_args()
    if args.operation == "generate":
        generate_small(args.path)
        return
    pairs = [("pair." + a, "frames." + b) for a in ("pdb", "prmtop") for b in ("xtc", "dcd")]
    if args.operation == "large":
        pairs = [("large.pdb", "large.dcd")]
    with httpx.Client(base_url=args.url, timeout=1800, trust_env=False) as client:
        results = [qualify(client, *pair) for pair in pairs]
    args.path.write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main()
