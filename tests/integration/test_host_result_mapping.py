"""Exercise retained output identity without assuming an installed engine."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_reports import numeric_report
from neistra_api.host_runs import Run
from neistra_api.host_settings import producer_review
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_host_tables import _case

_PDB = (
    b"ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00  0.00           C  \n"
    b"TER       2\n"
    b"HETATM    3  O1  LIG B   1       1.000   2.000   3.000  1.00  0.00           O  \n"
    b"END\n"
)
_SDF = b"""Example
     RDKit          3D

  1  0  0  0  0  0  0  0  0  0999 V2000
    1.0005    2.0000    3.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
M  END
$$$$
"""


def _put(settings: Settings, run: Run, name: str, fmt: str, data: bytes) -> str:
    store = LocalArtifactStore(settings.data_dir / "host-results")
    record = store.put_bytes(data)
    run.rows.append(
        dict(kind="artifact", name=name, suffix="." + fmt, available=True, record=asdict(record))
    )
    run.snapshot["descriptor"]["outputs"].append(
        dict(
            name=name,
            result_path_key=name,
            semantics=dict(
                role="result",
                purpose="primary",
                format=fmt,
                representation="artifact" if fmt == "json" else "structure",
            ),
        )
    )
    run.fingerprint = _fingerprint(run.snapshot)
    return record.sha256


def _setup(tmp_path: Path, sdf: bytes = _SDF) -> tuple[Settings, Run, Payload]:
    settings, run = _case(tmp_path)
    run.rows = []
    run.status = "COMPLETED"
    run.job = "provider-job"
    run.snapshot = {
        "descriptor": {"outputs": []},
        "inputs": {},
        "readiness": {"producer": {"frame": "test"}},
    }
    pdb_digest = _put(settings, run, "complex", "pdb", _PDB)
    ligand_digest = _put(settings, run, "ligand", "sdf", sdf)
    export = dict(
        schema_version=1,
        pdb_coordinate_precision_angstrom=0.001,
        sdf_coordinate_precision_angstrom=0.0001,
        prepared_to_pdb_serial={"0": 1, "1": 3},
        ligand_atom_mapping={"1": 0},
        input_atom_indices=[0, None],
        complex_sha256=pdb_digest,
        ligand_sha256=ligand_digest,
    )
    return settings, run, export


@pytest.mark.parametrize(
    "case",
    ["matched", "duplicate", "element", "precision", "digest", "wrong_serial", "bool", "missing"],
)
def test_tool_results_export_correspondence(tmp_path: Path, case: str) -> None:
    sdf = _SDF
    if case == "element":
        sdf = sdf.replace(b" O ", b" N ")
    if case == "precision":
        sdf = sdf.replace(b"1.0005", b"1.0006")
    settings, run, data = _setup(tmp_path, sdf)
    if case == "duplicate":
        data["input_atom_indices"] = [0, 0]
    if case == "bool":
        data["ligand_atom_mapping"] = {"1": False}
    if case == "digest":
        data["ligand_sha256"] = "f" * 64
    if case == "wrong_serial":
        data["prepared_to_pdb_serial"]["1"] = 2
    if case == "missing":
        run.rows[1]["available"] = False
    original = dict(
        schema_version=1,
        input_atom_indices=[0, None],
        ligand_atom_mapping={"1": 0},
        input_identity=dict(atoms=[dict(index=0, element="C"), dict(index=1, element="H")]),
        prepared_identity=dict(atoms=[dict(index=0, element="C"), dict(index=1, element="O")]),
    )
    _put(settings, run, "atom_mapping", "json", json.dumps(original).encode())
    _put(settings, run, "map", "json", json.dumps(data).encode())
    mapping = numeric_report(settings, run, 3)["mapping"]
    if case == "matched":
        assert mapping["retained"] == mapping["added"] == mapping["missing"] == 1
        assert mapping["pairs"] == [dict(serial=3, element="O", ligand=0, source=None)]
    else:
        assert mapping == {"status": "unconfirmed"}


@pytest.mark.parametrize(
    "case",
    [
        "matched",
        "partial",
        "mixed_run",
        "wrong_index",
        "changed_selection",
        "files",
        "inputs",
        "review",
    ],
)
def test_tool_results_pocket_identity(tmp_path: Path, case: str) -> None:
    settings, run, data = _setup(tmp_path)
    selection: Payload = dict(
        schema_version=2,
        role="pocket_hydrated",
        complex_sha256=data["complex_sha256"],
        ligand_sha256=data["ligand_sha256"],
        structure=dict(source_frame=0, export_atoms={"3": 1, "4": 3}),
        ligand_atom_mapping={"4": 0},
        selection=dict(
            ligand_atom_indices=[4], selected_atom_indices=[3, 4], sphere=dict(radius_angstrom=6.5)
        ),
    )
    manifest = _put(settings, run, "manifest", "json", json.dumps(selection).encode())
    record: Payload = dict(
        version=1,
        status="verified",
        unit="angstrom",
        job=run.job,
        inputs={},
        review={"frame": "test"},
        files=dict(complex=data["complex_sha256"], ligand=data["ligand_sha256"], manifest=manifest),
        selection=selection,
    )
    if case == "partial":
        record["status"] = "partial"
    elif case == "mixed_run":
        record["job"] = "other"
    elif case == "wrong_index":
        selection["ligand_atom_mapping"] = {"3": 0}
    elif case == "changed_selection":
        selection["selection"]["sphere"]["radius_angstrom"] = 9
    elif case == "files":
        record["files"]["ligand"] = "d" * 64
    elif case == "review":
        record["review"] = {"frame": "unrelated"}
    elif case == "inputs":
        record["inputs"] = {"receptor": ["a" * 64]}
    _put(settings, run, "info", "json", json.dumps(record).encode())
    preview = numeric_report(settings, run, 3)
    assert "provider-job" not in str(preview)
    result = preview["mapping"]
    if case == "matched":
        assert result["status"] == "matched" and result["frame"] == 0 and result["radius"] == 6.5
        assert result["pairs"] == [dict(serial=3, element="O", ligand=0, source=4)]
    else:
        assert result == {"status": "partial" if case == "partial" else "unconfirmed"}


def test_tool_results_atom_aliases(tmp_path: Path) -> None:
    settings, run, _ = _setup(tmp_path)
    _put(
        settings,
        run,
        "aliases",
        "json",
        json.dumps(
            {
                "aliases": [
                    dict(
                        input_atom="H",
                        output_atom="H1",
                        residue="A:1",
                        stage="serialization",
                        path="/private/file",
                        token="hidden",
                    )
                ]
            }
        ).encode(),
    )
    result = numeric_report(settings, run, 2)
    assert result["omitted"] and "private" not in str(result) and "hidden" not in str(result)
    assert [row["value"] for row in result["values"]] == ["H", "H1", "A:1", "serialization"]


def test_tool_results_producer_preparation() -> None:
    preparation: Payload = dict(
        engine="OpenMM",
        forcefields=["amber14-all.xml"],
        profile="fixed ff14SB / GAFF2 / TIP3P",
        components={"2": {"role": "cofactor", "charge": -1, "atom_mapping": {"0": 1}}},
        receptor_atoms=47,
        ligand_atoms=5,
        coordinate_unit="angstrom",
        warnings=["Check charge"],
        schedules=[dict(title="Complex", fields=["leg.elec", "leg.vdw"], count_field="replicas")],
        private="/private/hidden",
        handle="b" * 32,
    )
    snapshot = {
        "readiness": {"producer": preparation},
        "workbench": {"review": {"rows": {"copies": 2}}},
    }
    summary, warnings = producer_review(snapshot)
    assert summary["copies"] == 2
    assert summary["Preparation · components · 2 · charge"] == -1
    assert summary["Preparation · components · 2 · atom_mapping · entries"] == 1
    assert summary["Preparation · schedules · 0 · fields · 1"] == "leg.vdw"
    assert summary["Preparation · forcefields · 0"] == "amber14-all.xml"
    assert "hidden" not in str(summary) and "b" * 32 not in str(summary)
    assert warnings[0] == {"message": "Check charge", "blocking": False}
    preparation["engine"] = "/private/file"
    with pytest.raises(HostError, match="nonportable_preparation_review"):
        producer_review(snapshot)
