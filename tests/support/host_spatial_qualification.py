"""Inspect installed spatial method contracts with tiny synthetic structures."""

import argparse
import hashlib
import io
import json
import os
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Literal
from unittest.mock import patch

import numpy as np
from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from neistra_api.host_monitor import poll
from neistra_api.host_review import _upload
from neistra_api.host_settings import public_effective
from neistra_core.artifacts import LocalArtifactStore
from rdkit import Chem

from tests.support.host_classifier_qualification import _submit
from tests.support.host_structure_qualification import _execute, _repair


def _asset(host: HostSession, data: bytes, suffix: str) -> list[str]:
    value = _upload(host, io.BytesIO(data), len(data), suffix, hashlib.sha256(data).hexdigest())
    return [value["handle"]]


def _minimize(
    host: HostSession, env: HostEnvironment, tools: dict[str, Payload], digest: str
) -> None:
    paths = _repair(env.root.parent)
    # Bend the collinear ACE backbone from the repair-only fixture to avoid singular torsions.
    lines = paths["structure"].read_text().splitlines(keepends=True)
    for i, y in enumerate((-0.5, -0.95, -2.05)):
        lines[i] = lines[i][:38] + f"{y:8.3f}" + lines[i][46:]
    paths["structure"].write_text("".join(lines))
    fixed = _execute(
        host,
        env,
        digest,
        tools["md/fix-structure"],
        paths,
        dict(forcefields=["amber14-all.xml"], termini_policy="cap", protonation_policy="assign"),
    )
    mol = Chem.AddHs(
        Chem.MolFromMolFile(str(Path(__file__).parents[1] / "fixtures/editing/ethanol-3d.mol")),
        addCoords=True,
    )
    conf = mol.GetConformer()
    for i, xyz in enumerate(conf.GetPositions()):
        conf.SetAtomPosition(i, np.add(xyz, [0, 0, 5]))
    ligand = (Chem.MolToMolBlock(mol) + "$$$$\n").encode()

    tool = tools["md/minimize"]
    draft = dict(
        tool=tool["id"],
        descriptor=tool["descriptor_fingerprint"],
        inputs=dict(
            protein=_asset(host, fixed["output_pdb"], ".pdb"), ligand=_asset(host, ligand, ".sdf")
        ),
        settings=dict(platform="CPU", cpu_threads=1, max_iterations=10, ligand_net_charge=0),
    )
    review = host.request("review", draft)
    public_effective(review["snapshot"])
    job = _submit(host, review)
    store = LocalArtifactStore(env.root.parent / "host-results")
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        state = poll(host, job, review["snapshot"], store, remaining_bytes=16 * 1024**2)
        if state["status"] not in ["PENDING", "RUNNING"]:
            break
        time.sleep(0.5)
    else:
        host.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert state["status"] == "COMPLETED" and state["complete"] and not state["error"], state
    metrics = {r["name"]: r["value"] for r in state["rows"] if r["kind"] == "metric"}
    print(
        "Bounded CPU result",
        metrics["convergence_status"],
        "quality flags",
        metrics["quality_flag_count"],
        "passed",
        metrics["quality_passed"],
    )
    files = {
        r["name"]: store.read_bytes(r["record"]["relative_path"])
        for r in state["rows"]
        if "record" in r
    }
    mapping = json.loads(files["output_mapping"])
    pdb = files["minimized_complex"]
    sdf = files["minimized_ligand"]
    assert hashlib.sha256(pdb).hexdigest() == mapping["complex_sha256"]
    assert hashlib.sha256(sdf).hexdigest() == mapping["ligand_sha256"]
    assert files["minimized_protein"]
    result = Chem.MolFromMolBlock(sdf.decode(), removeHs=False)
    assert Chem.MolToSmiles(result) == Chem.MolToSmiles(mol)
    lines_by_serial = {
        int(r[6:11]): r for r in pdb.decode().splitlines() if r.startswith(("ATOM  ", "HETATM"))
    }
    assert set(mapping["prepared_to_pdb_serial"].values()) == set(lines_by_serial)
    indices = mapping["ligand_atom_mapping"]
    positions = result.GetConformer().GetPositions()
    assert np.isfinite(positions).all()
    assert sorted(indices.values()) == list(range(mol.GetNumAtoms()))
    for prepared, index in indices.items():
        line = lines_by_serial[mapping["prepared_to_pdb_serial"][prepared]]
        assert line[76:78].strip() == result.GetAtomWithIdx(index).GetSymbol()
        xyz = [float(line[j : j + 8]) for j in (30, 38, 46)]
        # Half a PDB increment plus half an SDF increment in Å.
        np.testing.assert_allclose(xyz, positions[index], rtol=0, atol=0.00056)


def qualify(env: HostEnvironment, execute: bool) -> None:
    catalog = HostCatalogCache().discover(env)
    tools = {t["id"]: t for t in catalog.tools}
    with HostSession(env, timeout=60) as host:
        pdb = _asset(host, _repair(env.root.parent)["structure"].read_bytes(), ".pdb")
        sdf = (
            Path(__file__).parents[1] / "fixtures/editing/ethanol-3d.mol"
        ).read_bytes().rstrip() + b"\n$$$$\n"
        ligand = _asset(host, sdf, ".sdf")
        duplicate = _asset(host, sdf * 2, ".sdf")
        mapping = _asset(host, b'{"indices":[0,0,0]}', ".json")

        def probe(
            tool: Payload,
            inputs: Payload,
            settings: Payload,
            op: Literal["validate", "review"] = "validate",
        ) -> str:
            draft = dict(
                tool=tool["id"],
                descriptor=tool["descriptor_fingerprint"],
                inputs=inputs,
                settings=settings,
            )
            try:
                reply = host.request(op, draft)
            except HostError as error:
                print(op, error.code, error.fields)
                return error.code
            if op == "review":
                public_effective(reply["snapshot"])
            return "accepted"

        for name in ("md/minimize", "md/grand", "md/inducia"):
            tool = tools[name]
            public = _tool(tool)
            print(
                name,
                public["workbench_provider"],
                public["blockers"],
                list(public["schema"].get("properties", {})),
                [p["name"] for p in public["inputs"]],
            )
            assert public["workbench_provider"]["status"] == "ready"
            assert not any(public["blockers"].values())
            fields = set(public["schema"]["properties"])
            assert fields == set(tool["spec"]["editable"])
            assert all(p["semantics"]["role"] == p["name"] for p in public["inputs"])
            ready = host.request("readiness", dict(tool=name, target="local"))
            print(ready["status"], {c["requirement"]["name"]: c["status"] for c in ready["checks"]})
            if name == "md/minimize":
                inputs = dict(protein=pdb, ligand=ligand)
                options = dict(platform="CPU", cpu_threads=1, max_iterations=1, ligand_net_charge=0)
                assert probe(tool, {**inputs, "complex": pdb}, options) == "invalid_binding"
                assert {"ligand_net_charge", "platform", "max_iterations"} <= fields
                outcome = probe(
                    tool,
                    dict(complex=pdb, ligand=ligand, ligand_atom_map=mapping),
                    options,
                    "review",
                )
                if outcome == "accepted":
                    print("Gap: invalid atom mapping passed review. No invalid job submitted.")
                else:
                    assert outcome in {"validation_failed", "invalid_binding", "local_not_ready"}
                assert (
                    probe(tool, {**inputs, "amber_mapping": mapping}, options)
                    == "validation_failed"
                )
                assert probe(tool, {**inputs, "ligand": duplicate}, options) == "validation_failed"
            elif name == "md/grand":
                inputs = dict(complex=pdb, ligand_template=ligand)
                options = dict(ligand_resname="LIG")
                assert {"ligand_resname", "sphere_radius_angstrom"} <= fields
                assert probe(tool, dict(complex=pdb), options) == "invalid_binding"
                assert probe(tool, inputs, {}) == "validation_failed"
            else:
                inputs = dict(receptor=pdb, query_ligand=ligand, template_ligand=ligand)
                options = dict(mode="template")
                assert {"box_center", "box_size", "mode"} <= fields
                assert (
                    probe(tool, dict(receptor=pdb, query_ligand=ligand), options)
                    == "validation_failed"
                )
                assert (
                    probe(tool, {**inputs, "autobox_ligand": ligand}, options)
                    == "validation_failed"
                )
                assert (
                    probe(tool, inputs, {**options, "gnina": {"gnina_executable": "other"}})
                    == "validation_failed"
                )
                assert (
                    probe(
                        tool,
                        dict(receptor=pdb, query_ligand=ligand, autobox_ligand=ligand),
                        dict(mode="auto"),
                    )
                    == "accepted"
                )
            assert probe(tool, inputs, options) == "accepted"
            expected = "accepted" if ready["status"] == "ready" else "local_not_ready"
            assert probe(tool, inputs, options, "review") == expected
            if execute and name == "md/minimize":
                assert ready["status"] == "ready"
                _minimize(host, env, tools, catalog.digest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    parser.add_argument(
        "--amberhome", type=Path, help="Explicit private AmberTools prefix for one bounded CPU job"
    )
    args = parser.parse_args()
    spawn = subprocess.Popen

    def launch(*argv: Any, **kwargs: Any) -> subprocess.Popen[bytes]:
        if args.amberhome:
            amber = args.amberhome.resolve(strict=True)
            assert all(
                os.access(amber / "bin" / name, os.X_OK)
                for name in ("antechamber", "tleap", "parmchk2", "pdb4amber", "sqm")
            )
            child = kwargs["env"]
            child.update(
                AMBERHOME=str(amber),
                PATH=os.pathsep.join((child["PATH"], str(amber / "bin"))),
                PYTHONDONTWRITEBYTECODE="1",
            )
        return spawn(*argv, **kwargs)

    with patch("subprocess.Popen", launch), TemporaryDirectory() as root:
        qualify(
            HostEnvironment(args.python, Path(root) / "host", args.digest, threads=1),
            args.amberhome is not None,
        )
