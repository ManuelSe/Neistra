"""Exercise optional installed generation, restrictions and ordered analogue identities."""

import argparse
import csv
import hashlib
import io
import json
import time
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from rdkit import Chem

from tests.support.host_classifier_qualification import _deny, _submit
from tests.support.host_qualification_run import _download, reject
from tests.support.host_table_qualification import _asset

SEED = "OCCc1ccccc1"
MODEL = "9e22e755b5d47da3c678bc19073e4f4af12ae061c91a7e5382cea67e30fad97b"
VOCAB = "4e0330ab3a7e17a99296c69b0cde6132d589ed8d7ce644ea86839705bf00d6ea"


def _execute(host: HostSession, review: Payload) -> dict[str, bytes]:
    job = _submit(host, review)
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        state = host.request("status", {"job": job})["status"]
        if state not in ("PENDING", "RUNNING"):
            break
        time.sleep(0.5)
    else:
        host.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert state == "COMPLETED", state
    page = host.request("results", {"job": job})
    assert page["snapshot"] == review["snapshot"] and len(page["rows"]) == page["total"]
    files = {}
    for row in page["rows"]:
        if row.get("available"):
            asset = row["asset"]
            # A successful empty selection legitimately produces an empty SMILES file.
            content = _download(host, asset) if asset["size"] else b""
            assert hashlib.sha256(content).hexdigest() == asset["sha256"]
            files[row["name"]] = content
    return files


def _products(files: dict[str, bytes]) -> None:
    provenance = json.loads(files["provenance"])
    assert provenance["excluded"] == 1
    assert provenance["model"]["checkpoint_sha256"] == MODEL
    assert provenance["model"]["vocabulary_sha256"] == VOCAB
    assert [r["seed_id"] for r in provenance["seeds"]] == ["a", "b"]
    rows = list(csv.DictReader(io.StringIO(files["analogs_table"].decode()), delimiter="\t"))
    counts = Counter(row["seed_id"] for row in rows)
    assert counts == {r["seed_id"]: r["accepted"] for r in provenance["seeds"]}
    assert set(counts) == {"a", "b"}
    # In non-strict mode a complete round can exceed its requested target.
    for seed, count in counts.items():
        ranks = sorted(int(row["rank"]) for row in rows if row["seed_id"] == seed)
        assert ranks == list(range(1, count + 1))
    products = {f"{r['seed_id']}:{r['rank']}": r["generated_smiles"] for r in rows}
    assert len(products) == len(rows)
    records = files["analogs_smi"].decode().splitlines()
    assert len(records) == len(rows)
    assert {key: smiles for smiles, key in (line.split("\t") for line in records)} == products
    seen = set()
    for molecule in Chem.ForwardSDMolSupplier(io.BytesIO(files["analogs_sdf"])):
        assert molecule and not molecule.GetConformer().Is3D()
        name = molecule.GetProp("_Name")
        assert name not in seen
        seen.add(name)
        assert Chem.MolToSmiles(molecule) == Chem.MolToSmiles(Chem.MolFromSmiles(products[name]))
        assert Chem.MolToSmiles(molecule) != "CCO"
    assert seen == set(products)
    print("Verified independent seed:rank records, SMILES and 2D SDF", dict(counts))


def qualify(environment: HostEnvironment, *, missing: bool) -> None:
    catalog = HostCatalogCache().discover(environment)
    tool = next(t for t in catalog.tools if t["id"] == "ml/annalog")
    print(environment.digest, catalog.protocol, tool["provider"])
    public = _tool(tool)
    exclusion = next(p for p in public["inputs"] if p["name"] == "exclude_file")
    assert exclusion["semantics"]["scalar_file"] and "runtime_selector" not in exclusion
    outputs = {p["result_path_key"]: p["semantics"] for p in tool["outputs"]}
    assert outputs["analogs_sdf"]["coordinate_frame"] == "generated 2D"
    assert outputs["analogs_smi"]["format"] == "smi"
    base = {"tool": tool["id"], "descriptor": tool["descriptor_fingerprint"]}
    inline = {**base, "inputs": {"seed": [SEED]}}
    with HostSession(environment, timeout=60) as host:
        for target in ("planning", "local"):
            report = host.request("readiness", {"tool": tool["id"], "target": target})
            if missing:
                assert report["status"] == "blocked"
                assert any(
                    r["requirement"]["name"] == "annalog" and r["status"] == "missing"
                    for r in report["checks"]
                )
            else:
                assert report["status"] == "ready", report
        if missing:
            _deny(host, inline, "planning_not_ready")
            print("Confirmed unavailable optional dependency")
            return
        for option in ("checkpoint_path", "vocab_path", "resources_dir"):
            reject(host, {**inline, "settings": {"generation": {option: "untrusted"}}})
        bad = _asset(host, b"id,smiles\na,CCO\nb,\n")
        reject(host, {**base, "inputs": {"seeds": [bad]}}, ["inputs", "seeds", 0])
        seeds = f"id,smiles\na,{SEED}\nb,{SEED}\n".encode()
        exclude = b"smiles\nCCO\n"
        inputs = {"seeds": [_asset(host, seeds)], "exclude_file": [_asset(host, exclude)]}
        settings = {
            "mode": "close",
            "closeness": {"enforce": False},
            "generation": {"method": "beam", "device": "cpu", "generation_number": 50},
            "targets": {"target_molecules": 2, "max_rounds": 1},
        }
        draft = {**base, "inputs": inputs, "settings": {**settings, "output": {"write_sdf": True}}}
        _deny(
            host,
            {**draft, "inputs": {**inputs, "exclude_file": inputs["exclude_file"] * 2}},
            "invalid_binding",
        )
        review = host.request("review", draft)
        evidence = review["snapshot"]["inputs"]
        assert evidence["seeds"][0]["item"]["records"] == ["a", "b"]
        assert evidence["exclude_file"][0]["item"]["records"] == ["exclude"]
        assert "exclude" not in review["snapshot"]["settings"]
        _products(_execute(host, review))
        for port, original in (("seeds", seeds), ("exclude_file", exclude)):
            assert _download(host, evidence[port][0]["asset"]) == original
        empty = host.request(
            "review", {**inline, "settings": {**settings, "size": {"min_heavy_atoms": 70}}}
        )
        files = _execute(host, empty)
        assert files["analogs_smi"] == b"" and len(files["analogs_table"].splitlines()) == 1
        assert len(files["rejected_table"].splitlines()) > 1
        print("Verified successful empty output and rejection audit")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base_python", type=Path)
    parser.add_argument("base_digest")
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    for python, digest, missing in (
        (args.base_python, args.base_digest, True),
        (args.python, args.digest, False),
    ):
        with TemporaryDirectory() as root:
            qualify(HostEnvironment(python, Path(root), digest, threads=2), missing=missing)
