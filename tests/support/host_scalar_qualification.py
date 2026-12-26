"""Installed QM transport and reference conditions. Tiny basis for protocol testing only."""

import hashlib
import io
import json
import math
from zipfile import ZipFile

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from rdkit import Chem

from tests.support.host_alignment_qualification import upload
from tests.support.host_qualification_run import main, reject, run


def _sdf(smiles: str) -> bytes:
    return (Chem.MolToMolBlock(Chem.AddHs(Chem.MolFromSmiles(smiles))) + "$$$$\n").encode()


def qualify(environment: HostEnvironment, tool: Payload) -> None:
    assert [p["semantics"]["role"] for p in tool["inputs"]] == ["ligand", "solvent"]
    outputs = {p["name"]: p["semantics"] for p in tool["outputs"]}
    assert outputs["results_json"]["unit"] == "kcal/mol"
    assert outputs["cosmo_surfaces_zip"]["format"] == "zip"
    with HostSession(environment, timeout=60) as session:
        report = session.request("readiness", {"tool": tool["id"], "target": "local"})
        engines = {c["requirement"]["name"]: c["status"] for c in report["checks"]}
        print(engines)
        assert report["status"] == "ready" and engines["pyscf"] == "ready"
        inputs = {"ligand": [upload(session, _sdf("C"))], "solvent": [upload(session, _sdf("CCO"))]}
        draft = {"tool": tool["id"], "descriptor": tool["descriptor_fingerprint"], "inputs": inputs}
        for extra in ({}, {"solvent_density_g_ml": 0}):
            reject(session, {**draft, "settings": {"standard_state": "c", **extra}})
        if engines["xtb"] == "missing":
            reject(
                session, {**draft, "settings": {"cosmo_backend": "xtb"}}, ["inputs", "ligand", 0]
            )
        settings = {
            "cosmo_backend": "dft",
            "standard_state": "c",
            "solvent_density_g_ml": 0.789,
            "do_geomopt": False,
            "temperature_K": 298.15,
            "basis": "sto-3g",
            "n_confs": 1,
        }
        x = session.request("review", {**draft, "settings": {"standard_state": "x"}})
        assert x["snapshot"]["settings"]["standard_state"] == "x"
        review = session.request("review", {**draft, "settings": settings})
        for role, handles in inputs.items():
            assert review["snapshot"]["inputs"][role][0]["asset"]["handle"] == handles[0]
        bad = session.request(
            "review", {**draft, "settings": {**settings, "basis": "unavailable-basis"}}
        )
    files = run(environment, review)
    result = json.loads(files["results_json"])
    assert result["reference"] == "pure_component" and result["direction"] == "water_to_organic"
    assert result["solute_mole_fraction"] == 1e-9 and result["deltaE_J_unit"] == "J/mol"
    for key in (
        "cosmo_backend",
        "temperature_K",
        "standard_state",
        "solvent_density_g_ml",
        "basis",
    ):
        assert result[key] == settings[key]
    # Ethanol density 0.789 g/mL at 298.15 K, upstream independent reference in kcal/mol.
    delta = result["delta_g_kcal_mol"]
    assert math.isfinite(delta)
    correction = delta - (result["g_org_kcal_mol"] - result["g_water_kcal_mol"])
    assert math.isclose(correction, 0.694972858, abs_tol=1e-6, rel_tol=0)
    with ZipFile(io.BytesIO(files["cosmo_surfaces_zip"])) as archive:
        assert sorted(archive.namelist()) == ["ligand-1.cosmo", "solvent.cosmo", "water.cosmo"]
        for info in archive.infolist():
            assert 0 < info.file_size <= 16 * 1024**2
            assert (
                hashlib.sha256(archive.read(info)).hexdigest()
                == result["surface_sha256"][info.filename]
            )
    print("transfer kcal/mol", delta, "correction", correction)
    assert not run(environment, bad, failed=True)


if __name__ == "__main__":
    main(qualify, "qm/transfer-free-energy")
