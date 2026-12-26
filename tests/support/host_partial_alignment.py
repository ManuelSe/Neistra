"""Live partial-result and identity probe. Run as tests.support.host_partial_alignment."""

import argparse
import csv
import hashlib
import io
import json
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from unittest.mock import patch
from uuid import uuid4

import numpy as np
from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache
from rdkit import Chem
from rdkit.Chem import rdDistGeom

from tests.support.host_alignment_qualification import download, upload


def _no_java(environment: HostEnvironment, tool: str) -> None:
    # Hide executables only in this disposable child's search path.
    spawn = subprocess.Popen

    def isolated(*args: Any, **kwargs: Any) -> subprocess.Popen[bytes]:
        kwargs["env"]["PATH"] = str(environment.root)
        return spawn(*args, **kwargs)

    with patch("subprocess.Popen", isolated), HostSession(environment, timeout=60) as session:
        report = session.request("readiness", {"tool": tool, "target": "local"})
        java = next(c for c in report["checks"] if c["requirement"]["name"] == "java")
        assert report["status"] == "blocked" and java["status"] == "missing", report
        assert java["requirement"]["remedy"]


def _terminal(session: HostSession, job: str) -> str:
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        status = session.request("status", {"job": job})["status"]
        if isinstance(status, str) and status in {"FAILED", "COMPLETED", "CANCELLED"}:
            return status
        time.sleep(0.5)
    raise TimeoutError(job)


def _read(data: bytes) -> Any:
    molecule = Chem.MolFromMolBlock(data.decode())
    assert molecule is not None
    return molecule


def _run(environment: HostEnvironment, tool: Payload, inputs: list[bytes]) -> dict[str, bytes]:
    with HostSession(environment, timeout=60) as session:
        report = session.request("readiness", {"tool": tool["id"], "target": "local"})
        assert report["status"] == "ready", report
        handles = [upload(session, data) for data in inputs]
        review = session.request(
            "review",
            {
                "tool": tool["id"],
                "descriptor": tool["descriptor_fingerprint"],
                "inputs": {"reference_sdf": handles[:1], "candidates": handles[1:]},
                "settings": {"max_confs": 5, "write_merged_aligned_candidates_sdf": True},
            },
        )
        binding = review["snapshot"]["inputs"]
        items = binding["reference_sdf"] + binding["candidates"]
        assert [i["asset"]["handle"] for i in items] == handles
        assert [i["asset"]["sha256"] for i in items] == [
            hashlib.sha256(data).hexdigest() for data in inputs
        ]
        request = {
            "review": review["review"],
            "fingerprint": review["fingerprint"],
            "key": uuid4().hex,
        }
        job = session.request("submit", request)["job"]
    with HostSession(environment, timeout=60) as session:
        assert session.request("submit", request)["job"] == job
        assert _terminal(session, job) == "FAILED"
        result = session.request("results", {"job": job})
        assert result["snapshot"] == review["snapshot"]
        files = {
            row["name"]: download(session, row["asset"])
            for row in result["rows"]
            if row.get("available")
        }
        other = session.request("submit", {**request, "key": uuid4().hex})["job"]
        assert other != job
        session.request("cancel", {"job": other})
        assert _terminal(session, other) == "CANCELLED"
    rows = list(csv.DictReader(io.StringIO(files["alignment_manifest_csv"].decode())))
    assert [row["source_id"] for row in rows] == [i["item"]["records"][0] for i in items[1:]]
    assert all(row["reference_id"] == items[0]["item"]["records"][0] for row in rows)
    assert [row["outcome"] for row in rows] == ["succeeded", "failed", "succeeded"]
    assert rows[1]["error"] and not rows[1]["total_similarity"]
    assert [row["merged_record_index"] for row in rows] == ["1", "", "2"]
    scores = list(csv.DictReader(io.StringIO(files["scores_csv"].decode())))
    assert len(scores) == len({s["candidate_id"] for s in scores}) == 2
    blocks = files["merged_aligned_candidates_sdf"].split(b"$$$$\n")
    assert len(blocks) == 3 and not blocks[-1]
    for row in rows[::2]:
        score = next(s for s in scores if s["candidate_id"] == row["candidate_id"])
        assert score["total_similarity"] == row["total_similarity"]
        assert 0 <= float(row["total_similarity"]) <= 1
        assert row["coordinate_frame"] == "input_reference_sdf"
        block = blocks[int(row["merged_record_index"]) - 1] + b"$$$$\n"
        assert hashlib.sha256(block).hexdigest() == row["candidate_sha256"]
    return files


def qualify_partial(environment: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(environment)
    tool = next(t for t in catalog.tools if t["id"] == "descriptors/phesa")
    _no_java(environment, tool["id"])
    path = Path(__file__).parents[1] / "fixtures/editing/ethanol-3d.mol"
    original = path.read_bytes()
    ethanol = original.rstrip() + b"\n$$$$\n"
    reference = _read(ethanol)
    conformer = reference.GetConformer()
    for index, xyz in enumerate(conformer.GetPositions()):
        conformer.SetAtomPosition(index, xyz + np.array([4.0, 0.0, 0.0]))
    edited = (Chem.MolToMolBlock(reference) + "$$$$\n").encode()
    # A syntactically valid empty molecule fails at conversion, after admission.
    empty = (
        b"Prepared ethanol\n     RDKit          3D\n\n"
        b"  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n"
    )
    alanine = Chem.AddHs(Chem.MolFromSmiles("[NH3+][C@@H](C)C(=O)[O-]"))
    assert rdDistGeom.EmbedMolecule(alanine, randomSeed=99) == 0
    alanine = Chem.RemoveHs(alanine)
    alanine.SetProp("_Name", reference.GetProp("_Name"))
    charged = (Chem.MolToMolBlock(alanine) + "$$$$\n").encode()
    files = _run(environment, tool, [edited, ethanol, empty, charged])
    assert path.read_bytes() == original
    restored = _read(files["aligned_reference_sdf"])
    match = restored.GetSubstructMatches(reference, uniquify=False)
    assert len(match) == 1
    np.testing.assert_allclose(
        restored.GetConformer().GetPositions()[list(match[0])],
        conformer.GetPositions(),
        rtol=0,
        atol=0.00005 + 1e-12,
    )
    blocks = files["merged_aligned_candidates_sdf"].split(b"$$$$\n")
    expected = [Chem.MolToSmiles(_read(data)) for data in (ethanol, charged)]
    observed = [Chem.MolToSmiles(_read(data)) for data in blocks[:-1]]
    print(
        json.dumps(
            {
                "environment": environment.digest,
                "provider": tool["provider"],
                "protocol": catalog.protocol,
                "expected": expected,
                "observed": observed,
            }
        )
    )
    assert observed == expected, "Molecular graph, charge or stereochemistry changed"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify_partial(HostEnvironment(args.python, Path(root), args.digest))
