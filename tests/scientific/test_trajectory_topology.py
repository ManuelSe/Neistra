from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory.topology import read_topology
from openmm.app import AmberPrmtopFile

from tests.support.trajectory_topology import write_topologies


def test_simulation_slots_match_openmm_and_immutable_source(tmp_path: Path) -> None:
    pdb, amber = write_topologies(tmp_path)
    ref = AmberPrmtopFile(str(amber)).topology
    atoms = list(ref.atoms())
    edges = {tuple(sorted((a.index + 1, b.index + 1))) for a, b in ref.bonds()}
    for path in (pdb, amber):
        before = path.read_bytes()
        topology = read_topology(path)
        assert path.read_bytes() == before
        assert topology.atom_count == 15
        assert set(topology.edges) == edges
        xyz = np.arange(45, dtype=np.float32).reshape(15, 3)
        structure = topology.structure(xyz)
        xyz.fill(0)
        assert structure.active_coordinates[-1] == (42, 43, 44)
        assert structure.atoms[-1].coordinates == (42, 43, 44)
        assert [a.element for a in structure.atoms] == [a.element.symbol for a in atoms]
        assert [a.residue_id for a in structure.atoms] == [a.residue.index + 1 for a in atoms]
        assert [r.name for r in structure.residues] == ["ETH", "WAT", "WAT"]
        assert [r.component_type for r in structure.residues] == ["ligand", "water", "water"]
        assert [a.name for a in structure.atoms][9:] == ["O", "H1", "H2"] * 2
        assert all(b.order is None and not b.inferred for b in structure.bonds)
        assert any("order" in w.message for w in structure.warnings)
        for bad in (xyz[:-1], xyz.T, xyz.astype(float), np.full_like(xyz, np.nan)):
            with pytest.raises(ValueError, match="finite"):
                topology.structure(bad)


def test_pdb_preserves_alternates_and_file_order(tmp_path: Path) -> None:
    pdb, _ = write_topologies(tmp_path)
    line = pdb.read_text().splitlines()[0]
    first = line[:6] + "    9" + line[11:16] + "B" + line[17:]
    second = line[:16] + "A" + line[17:]
    pdb.write_text(f"{first}\n{second}\n")
    top = read_topology(pdb)
    assert [(s.name, s.alternate) for s in top.sites] == [("C1", "B"), ("C1", "A")]
    assert top.edges == ()
    assert any("Alternate" in w for w in top.warnings)
    assert any("Periodic" in w for w in top.warnings)


def test_openmm_large_pdb_residue_numbers(tmp_path: Path) -> None:
    pdb, _ = write_topologies(tmp_path)
    line = pdb.read_text().splitlines()[0]
    pdb.write_text("REMARK   1 CREATED WITH OPENMM 8.4\n" + line[:22] + "A00A" + line[26:] + "\n")
    assert read_topology(pdb).residues[0].author_number == 10010


@pytest.mark.parametrize(
    ("suffix", "error"),
    [
        ("CONECT    1  999", "missing"),
        ("MODEL        2", "single-model"),
        ("A" * 4097, "limit"),
        ("CONECT    1    1", "identical"),
    ],
)
def test_pdb_rejects_ambiguous_records(tmp_path: Path, suffix: str, error: str) -> None:
    pdb, _ = write_topologies(tmp_path)
    pdb.write_text(pdb.read_text() + suffix + "\n")
    with pytest.raises(ValueError, match=error):
        read_topology(pdb)


@pytest.mark.parametrize(
    ("old", "new", "message"),
    [
        ("       6       6       8", "       0       6       8", "virtual site"),
        ("       1      10      13", "       1      10      10", "boundaries"),
        ("       0       3       1", "       1       3       1", "bond pointers"),
        ("%FLAG ATOMIC_NUMBER", "%FLAG OTHER", "ATOMIC_NUMBER"),
        ("C1  C2  O1", "C1      O1", "Empty"),
    ],
)
def test_prmtop_rejects_unmapped_particles(
    tmp_path: Path, old: str, new: str, message: str
) -> None:
    _, amber = write_topologies(tmp_path)
    text = amber.read_text()
    assert old in text
    amber.write_text(text.replace(old, new))
    with pytest.raises(ValueError, match=message):
        read_topology(amber)


def test_water_distance_constraint_is_not_a_covalent_bond(tmp_path: Path) -> None:
    _, amber = write_topologies(tmp_path)
    text = amber.read_text().replace("      15       3      10", "      15       3      11", 1)
    amber.write_text(
        text.replace(
            "%FLAG BONDS_WITHOUT_HYDROGEN", "      30      33       1\n%FLAG BONDS_WITHOUT_HYDROGEN"
        )
    )
    topology = read_topology(amber)
    assert topology.water_constraints == ((11, 12),)
    assert (11, 12) not in topology.edges
    assert any("constraint" in w for w in topology.warnings)
