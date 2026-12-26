"""Installed descriptor evidence using only local, digest-pinned ANI2x weights."""

import argparse
import hashlib
import io
import json
import math
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from unittest.mock import patch

from neistra_api.host_adapter import HostEnvironment, HostSession
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from rdkit import Chem

from tests.support.host_qualification_run import reject, run
from tests.support.host_table_qualification import _asset, _rows

WEIGHTS_SHA256 = "ad5c45c9722d32d07fe19894d931bc1e4c64dacaeb4090129e4363614ba98bf9"
SEEDS = {"1": "CCCCCO", "2": "CCO"}


def _cluster(files: dict[str, bytes]) -> None:
    rows = _rows(files["assignments_csv"])
    assert [(r["source_record"], r["code"], r["smiles"]) for r in rows] == [
        ("1", "001", "CCO"),
        ("3", "001", "CCN"),
    ]
    centers = _rows(files["centroids_csv"])
    assert centers
    for center in centers:
        members = [r for r in rows if r["cluster_id"] == center["cluster_id"]]
        assert len(members) == int(center["size"])
        assert [
            (r["source_record"], r["smiles"]) for r in members if r["is_centroid"] == "True"
        ] == [(center["centroid_source_record"], center["centroid_smiles"])]
    print("Cluster retained source records 1 and 3, omitted invalid record 2")


def _states(files: dict[str, bytes]) -> None:
    rows = _rows(files["protonation_csv"])
    assert all(row["input_id"] == "mol_" + row["input_index"] for row in rows)
    (failed,) = [r for r in rows if r["status"] == "failed"]
    assert failed["input_index"] == "2" and failed["error"] and not failed["variant_id"]
    good = [r for r in rows if r["status"] == "ok"]
    assert len(good) == len(rows) - 1
    assert len({r["variant_id"] for r in good}) == len(good)
    assert files["protonated_smi"].decode().splitlines() == [
        r["protonated_smiles"] + "\t" + r["variant_id"] for r in good
    ]
    for index, seed in (("1", "NCCCN"), ("3", "CCO")):
        variants = [r for r in good if r["input_index"] == index]
        assert len(variants) >= (2 if index == "1" else 1)
        for i, row in enumerate(variants, 1):
            assert row["input_smiles"] == seed and int(row["variant_index"]) == i
            assert int(row["num_variants"]) == len(variants)
            mol = Chem.MolFromSmiles(row["protonated_smiles"])
            assert mol and mol.GetNumConformers() == 0
            assert Chem.GetFormalCharge(mol) == int(row["formal_charge"])
    print("Coordinate-free states", len(good), "and one rejected seed")


def _psa(files: dict[str, bytes]) -> None:
    report = json.loads(files["results_json"])
    assert report["temperature_kelvin"] == 298.15
    assert "zero radius" in report["surface_method"]
    rows = _rows(files["results_csv"])
    assert [(r["source_record"], r["smiles"]) for r in rows] == list(SEEDS.items())
    for row in rows:
        energies = list(map(float, row["top_ani_energies_hartree"].split(";")))
        areas = list(map(float, row["top_psa"].split(";")))
        assert energies == sorted(energies) and 1 <= len(energies) == len(areas) <= 3
        assert all(math.isfinite(a) and a >= 0 for a in areas)
        # k_B expressed in Hartree/K. Check the reported average, not the surface method.
        weights = [math.exp((min(energies) - e) / (3.166811563e-6 * 298.15)) for e in energies]
        expected = sum(w * a for w, a in zip(weights, areas, strict=True)) / sum(weights)
        assert math.isclose(float(row["boltzmann_avg_psa"]), expected, abs_tol=1e-7)
    print("Recomputed PSA averages at 298.15 K", [r["boltzmann_avg_psa"] for r in rows])


def _conformers(files: dict[str, bytes]) -> None:
    rows = _rows(files["ranked_conformers_csv"])
    records = list(
        Chem.ForwardSDMolSupplier(io.BytesIO(files["ranked_conformers_sdf"]), removeHs=False)
    )
    assert sorted(int(r["sdf_record"]) for r in rows) == list(range(1, len(records) + 1))
    assert {r["source_record"] for r in rows} == set(SEEDS)
    for seed, smiles in SEEDS.items():
        group = sorted(
            (r for r in rows if r["source_record"] == seed), key=lambda r: int(r["rank"])
        )
        assert 1 <= len(group) <= 3
        previous = -math.inf
        for rank, row in enumerate(group, 1):
            index = int(row["sdf_record"])
            mol = records[index - 1]
            assert mol and mol.GetConformer().Is3D()
            assert Chem.MolToSmiles(Chem.RemoveHs(mol)) == smiles
            assert mol.GetProp("source_record") == seed
            assert mol.GetProp("sdf_record") == row["sdf_record"]
            assert mol.GetProp("conformer_rank") == row["rank"] == str(rank)
            energy = float(row["ani_energy_hartree"])
            assert math.isfinite(energy) and energy >= previous
            assert abs(energy - float(mol.GetProp("ani_energy_hartree"))) <= 5e-11 + 1e-13
            previous = energy
    assert len(records) > len(SEEDS)
    print("Regenerated ranked SDF records", len(records))


def qualify(environment: HostEnvironment, weights: Path | None) -> None:
    catalog = HostCatalogCache().discover(environment)
    tools = {tool["id"]: tool for tool in catalog.tools}
    print(environment.digest, catalog.protocol)
    cached = environment.root / ".local/share/Torchani/StateDicts/ani2x_state_dict.pt"
    ani = {"device": "cpu", "num_confs": 6, "top_n": 3, "rmsd_cluster_thresh": 0.1}
    examples = b"smiles,name\nCCCCCO,same\nCCO,same\n"
    for name, port, data, settings, verify in (
        (
            "cluster-molecules",
            "molecules",
            b"smiles,code\nCCO,001\nBAD,002\nCCN,001\n",
            {"id_column": "code"},
            _cluster,
        ),
        (
            "dimorphite",
            "smiles_file",
            b"smiles,name\nNCCCN,same\nBAD,same\nCCO,same\n",
            {"ignore_failed_inputs": True},
            _states,
        ),
        ("ani-psa", "smiles_file", examples, {**ani, "temperature": 298.15}, _psa),
        ("ani-conformers", "smiles_file", examples, ani, _conformers),
    ):
        tool = tools["descriptors/" + name]
        print(name, tool["provider"])
        public = _tool(tool)
        assert not any(tool["blockers"].values())
        outputs = {p["result_path_key"]: p["semantics"] for p in tool["outputs"]}
        if name == "dimorphite":
            assert outputs["protonated_smi"]["format"] == "smi"
            assert not outputs["protonated_smi"].get("coordinate_frame")
        if name == "ani-conformers":
            assert outputs["ranked_conformers_sdf"]["coordinate_frame"] == "regenerated"
            assert outputs["ranked_conformers_sdf"]["unit"] == "Å"
            cols = {c["name"]: c for c in outputs["ranked_conformers_csv"]["columns"]}
            assert cols["rank"]["ranking"] == "ascending"
            assert cols["ani_energy_hartree"]["unit"] == "Hartree"
        if name == "ani-psa":
            assert any(c.get("unit") == "Å²" for c in outputs["results_csv"]["columns"])
        with HostSession(environment, timeout=60) as session:
            readiness = session.request("readiness", {"tool": tool["id"], "target": "local"})
            print("Local", readiness["status"], "weights staged", cached.exists())
            assert readiness["status"] == "ready"
            draft = {
                "tool": public["id"],
                "descriptor": public["descriptor_fingerprint"],
                "inputs": {port: [_asset(session, data)]},
                "settings": settings,
            }
            if name == "cluster-molecules":
                reject(
                    session, {**draft, "settings": {"id_column": "unknown"}}, ["inputs", port, 0]
                )
            review = session.request("review", draft)
            evidence = review["snapshot"]["inputs"][port][0]
            assert evidence["asset"]["sha256"] == hashlib.sha256(data).hexdigest()
            prefix = "mol_" if name == "dimorphite" else ""
            assert evidence["item"]["records"] == [
                prefix + str(i) for i in range(1, len(data.splitlines()))
            ]
        if name.startswith("ani-"):
            if name == "ani-psa":
                # Make the temporary cache inaccessible before any download can start.
                # The package can pass readiness despite missing required local weights.
                cached.parent.parent.mkdir(parents=True, exist_ok=True)
                cached.parent.touch(exist_ok=False)
                try:
                    failed = run(environment, review, failed=True)
                    report = json.loads(failed["results_json"])
                    assert not report["molecules"] and "results_csv" not in failed
                    assert {
                        f["source_record"] for f in report["failures"] if "StateDicts" in f["error"]
                    } == set(SEEDS)
                    print("Verified inaccessible weight cache failures for both seeds")
                finally:
                    cached.parent.unlink()
            if weights is None:
                print("No pinned weights supplied. Skipping successful ANI execution.")
                continue
            content = weights.read_bytes()
            if hashlib.sha256(content).hexdigest() != WEIGHTS_SHA256:
                raise ValueError("Unexpected ANI2x weights")
            cached.parent.mkdir(parents=True, exist_ok=True)
            cached.write_bytes(content)
        verify(run(environment, review))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    parser.add_argument("--weights", type=Path)
    args = parser.parse_args()
    spawn = subprocess.Popen

    def offline(*command: Any, **kwargs: Any) -> subprocess.Popen[bytes]:
        kwargs["env"].update(HF_HUB_OFFLINE="1", HTTPS_PROXY="http://127.0.0.1:1")
        return spawn(*command, **kwargs)

    with TemporaryDirectory() as root, patch("subprocess.Popen", offline):
        qualify(HostEnvironment(args.python, Path(root), args.digest), args.weights)
