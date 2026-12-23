"""Disjoint display groups without rewriting molecular identities."""

from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import numpy as np
from neistra_core.trajectory.reader import RecordedFrame, TrajectoryReader
from neistra_core.trajectory.topology import TrajectoryTopology, read_topology
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform

from tests.support.trajectory_topology import write_topologies


def test_trajectory_groups_both_formats(tmp_path: Path) -> None:
    for path in write_topologies(tmp_path):
        structure = read_topology(path).structure(np.zeros((15, 3), dtype=np.float32))
        assert structure.metadata["trajectory_groups"] == {
            "protein": [],
            "nucleic": [],
            "lipid": [],
            "water": [2, 3],
            "ligand": [1],
            "ion": [],
        }


def _mixture(tmp_path: Path) -> TrajectoryTopology:
    # POPC head, ester linkages, 18 and 16 carbon chains in shuffled order.
    popc = (
        "N C11 C12 C13 C14 C15 P O11 O12 O13 O14 C1 C2 C3 O21 O22 O31 O32 "
        + " ".join(f"C2{i}" for i in range(1, 19))
        + " "
        + " ".join(f"C3{i}" for i in range(1, 17))
    )
    residues = [
        ("POP", popc),
        ("POP", popc.replace("C316", "C315")),
        ("POP", popc + " H1"),
        ("POP", "C"),
        ("PC", "C"),
        ("CHL", "C"),
        ("DA", "P"),
        ("DG3", "C1' O4' C3' C5'"),
        ("U5", "C1* O4* C3* C5*"),
        ("DA5", "C"),
        ("HIE", "N CA C O"),
        ("HIE", "C"),
        ("ALA", "CA"),
        ("WAT", "O H1 H2"),
        ("NA", "Na"),
    ]
    lines: list[str] = []
    for rid, (label, names) in enumerate(residues, 1):
        for name in names.split():
            element = "Na" if name == "Na" else name[0]
            lines.append(
                f"HETATM{len(lines) + 1:5d} {name:>4} {label:>3} A{rid:4d}    "
                f"{0:8.3f}{0:8.3f}{0:8.3f}{1:6.2f}{0:6.2f}          {element:>2}"
            )
    pdb = tmp_path / "mixture.pdb"
    pdb.write_text("\n".join(lines) + "\nEND\n")
    return read_topology(pdb)


def test_groups_require_matching_names_and_elements(tmp_path: Path) -> None:
    topology = _mixture(tmp_path)
    xyz = np.zeros((topology.atom_count, 3), dtype=np.float32)
    structure = topology.structure(xyz)
    assert structure.metadata["trajectory_groups"] == {
        "protein": [11, 13],
        "nucleic": [7, 8, 9],
        "lipid": [1, 3],
        "water": [14],
        "ion": [15],
        "ligand": [2, 4, 5, 6, 10, 12],
    }
    assert structure.residues == list(topology.residues)
    assert structure.residues[0].component_type == "ligand"
    renamed = replace(
        topology,
        residues=(topology.residues[0].model_copy(update={"name": "POPC"}), *topology.residues[1:]),
    )
    assert renamed.structure(xyz).metadata["trajectory_groups"]["lipid"] == [1, 3]
    wrong = replace(renamed, sites=(replace(renamed.sites[0], element="C"), *renamed.sites[1:]))
    assert wrong.structure(xyz).metadata["trajectory_groups"]["lipid"] == [3]


def test_centering_excludes_identified_lipids_and_terminal_nucleotides(tmp_path: Path) -> None:
    topology = _mixture(tmp_path)
    # Ligands at x=2, HIE at x=4, one ALA atom at x=9. All other groups at x=40.
    xyz = np.zeros((topology.atom_count, 3), dtype=np.float32)
    centers = dict.fromkeys([2, 4, 5, 6, 10, 12], 2)
    centers.update({11: 4, 13: 9})
    xyz[:, 0] = [centers.get(site.residue_id, 40) for site in topology.sites]

    def read(i: int) -> RecordedFrame:
        return RecordedFrame(i, xyz, None, 0.0, 0, ())

    reader = SimpleNamespace(topology=topology, read=read, index=SimpleNamespace(offsets=[0]))
    display = DisplayTransform(cast(TrajectoryReader, reader))
    ligand, _ = display.sample(0, DisplaySettings(center="ligand"), lambda: None)
    protein, _ = display.sample(0, DisplaySettings(center="protein"), lambda: None)
    np.testing.assert_array_equal(ligand.xyz[:, 0], xyz[:, 0] - 2)
    np.testing.assert_array_equal(protein.xyz[:, 0], xyz[:, 0] - 5)
