"""Particle identities and independent edge/coordinate oracles for trajectory import."""

from dataclasses import replace
from importlib.resources import files
from pathlib import Path

import numpy as np
import pytest
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.trajectory.connectivity import (
    ConnectivityOptions,
    ConnectivityReference,
    recover,
    sample_indices,
)
from neistra_core.trajectory.periodic import Periodic
from neistra_core.trajectory.topology import TrajectoryTopology, read_topology
from numpy.typing import NDArray

from tests.support.trajectory_topology import write_topologies


def _pdb(
    tmp_path: Path,
    residues: list[tuple[int, str, str]],
    edges: tuple[tuple[int, int], ...] = (),
    terminate: bool = False,
) -> TrajectoryTopology:
    records = []
    i = 0
    for rid, label, names in residues:
        for name in names.split():
            i += 1
            element = name[:2] if name.startswith(("Cl", "Zn")) else name.lstrip("123")[0]
            records.append(
                f"HETATM{i:5d} {name:>4} {label:>3} A{rid:4d}    "
                f"{0:8.3f}{0:8.3f}{0:8.3f}{1:6.2f}{0:6.2f}          {element:>2}"
            )
        if terminate:
            records.append("TER")
    path = tmp_path / "simulation.pdb"
    records.extend(f"CONECT{a:5d}{b:5d}" for a, b in edges)
    path.write_text("\n".join(records) + "\nEND\n")
    return read_topology(path)


def _run(
    top: TrajectoryTopology,
    positions: NDArray[np.float32],
    options: ConnectivityOptions = ConnectivityOptions(),
) -> TrajectoryTopology:
    return recover(top, [(0, positions, None), (4, positions, None)], options)


def _line(*x: float) -> NDArray[np.float32]:
    xyz = np.zeros((len(x), 3), dtype=np.float32)
    xyz[:, 0] = x
    return xyz


def test_wrapped_peptide_and_preserved_slots(tmp_path: Path) -> None:
    top = _pdb(
        tmp_path,
        [(42, "GLY", "N CA C O"), (43, "GLY", "N CA C OC1 OC2")],
        ((3, 4),),
    )
    xyz = np.array(
        [
            [6.0, 0, 0],
            [7.46, 0, 0],
            [8.98, 0, 0],
            [8.98, 1.23, 0],
            [10.31, 0, 0],
            [11.77, 0, 0],
            [13.29, 0, 0],
            [13.29, 1.24, 0],
            [13.29, -1.24, 0],
        ],
        dtype=np.float32,
    )
    wrapped = xyz.copy()
    wrapped[4:, 0] -= 10
    box = np.diag([10.0, 12.0, 14.0])
    graph = recover(top, [(0, xyz, box), (8, wrapped, box)], ConnectivityOptions())
    assert not graph.unresolved
    assert set(graph.edges) == {(1, 2), (2, 3), (3, 4), (3, 5), (5, 6), (6, 7), (7, 8), (7, 9)}
    assert top.edges == graph.edges[:1] == ((3, 4),)
    assert top.sites == graph.sites and top.connectivity is None
    assert graph.sites[-1].name == "OC2"
    assert all("Only explicit" not in warning for warning in graph.warnings)
    whole, _ = Periodic(graph).apply(wrapped.astype(np.float64), box, "whole")
    np.testing.assert_allclose(whole, xyz, atol=1e-6, rtol=0)
    structure = graph.structure(wrapped)
    assert [bond.inferred for bond in structure.bonds] == [False] + [True] * 7
    assert all(b.order is None and not b.aromatic for b in structure.bonds)
    restored = NormalizedStructureV1.from_bytes(structure.to_bytes())
    assert restored.metadata["trajectory_connectivity"] == graph.connectivity
    assert graph.connectivity and graph.connectivity["samples"] == [0, 8]
    assert graph.connectivity["sources"] == ["template"] * 7


def test_chain_breaks_and_invalid_templates(tmp_path: Path) -> None:
    xyz = _line(0, 1.46, 2.98, 4.21, 4.31, 5.77, 7.29, 8.52)
    for number, ter, separation in [(2, True, 0), (3, False, 0), (2, False, 2)]:
        top = _pdb(tmp_path, [(1, "GLY", "N CA C O"), (number, "GLY", "N CA C O")], terminate=ter)
        shifted = xyz.copy()
        shifted[4:, 0] += separation
        result = _run(top, shifted)
        assert result.unresolved is not ter
        assert (3, 5) not in result.edges
        assert len(result.edges) == 6
    for names in ("N CA C O O1", "N CA C H1", "N CA C Zn"):
        top = _pdb(tmp_path, [(1, "GLY", names)])
        result = _run(top, xyz[: top.atom_count])
        assert result.unresolved and not result.edges


def test_terminus_cap_and_water_aliases(tmp_path: Path) -> None:
    top = _pdb(
        tmp_path,
        [(1, "GLY", "N CA C O"), (2, "NME", "N CH3 1HH3 2HH3 3HH3"), (3, "SOL", "OW HW1 HW2")],
    )
    xyz = _line(0, 1.46, 2.98, 4.21, 4.31, 5.77, 6.86, 5.77, 5.77, 9, 9.96, 9)
    xyz[7:9, 1] = [1.09, -1.09]
    xyz[-1, 1] = 0.96
    result = _run(top, xyz)
    assert not result.unresolved
    assert set(result.edges) == {
        (1, 2),
        (2, 3),
        (3, 4),
        (3, 5),
        (5, 6),
        (6, 7),
        (6, 8),
        (6, 9),
        (10, 11),
        (10, 12),
    }


@pytest.mark.parametrize("label", ["DA", "A"])
def test_nucleic_link_and_sugar_identity(tmp_path: Path, label: str) -> None:
    # Use independent packaged coordinates and manually identify the O3'-P link.
    lines = files("pdbfixer").joinpath(f"templates/{label}.pdb").read_text().splitlines()
    atoms = [line for line in lines if line.startswith("ATOM")]
    names = [line[12:16].strip() for line in atoms]
    coords = np.array([line[30:54].split() for line in atoms], dtype=np.float32)
    names_str = " ".join(names).replace("'", "*").replace("OP1", "O1P")
    top = _pdb(tmp_path, [(1, label, names_str), (2, label, names_str)])
    shift = coords[names.index("O3'")] - coords[names.index("P")]
    shift[0] -= 1.61
    graph = _run(top, np.vstack((coords, coords + shift)))
    assert not graph.unresolved
    n = len(names)
    assert [(a, b) for a, b in graph.edges if a <= n < b] == [(names.index("O3'") + 1, n + 1)]
    assert (names.index("C1'") + 1, names.index("N9") + 1) in graph.edges
    assert (names.index("O4'") + 1, names.index("C1'") + 1) in graph.edges


def test_organic_distance_samples_and_periodic_ligand(tmp_path: Path) -> None:
    top = _pdb(tmp_path, [(1, "LIG", "C1 C2 O1")])
    xyz = _line(8, 9.52, 10.95)
    graph = recover(top, [(0, xyz, None), (4, xyz % 10, np.eye(3) * 10)], ConnectivityOptions())
    assert graph.edges == ((1, 2), (2, 3))
    assert graph.connectivity and graph.connectivity["sources"] == ["geometry", "geometry"]
    assert any("provisional" in message for message in graph.warnings)
    ligand = _pdb(tmp_path, [(1, "LIG", "C1 Cl1")])
    assert _run(ligand, _line(0, 1.77)).edges == ((1, 2),)
    assert recover(ligand, [(0, _line(0, 1.77), None)], ConnectivityOptions()).unresolved


@pytest.mark.parametrize(
    ("names", "x"),
    [
        ("C1 C2", [0, 0.5]),  # clash
        ("C1 C2", [0, 1.83]),  # uncertainty band
        ("C1 C2", [0, 4.0]),  # disconnected
        ("C1 H C2", [0, 1.1, 2.2]),  # competing hydrogen parents
        ("C1 Zn", [0, 1.92]),
        ("C1 C1", [0, 1.5]),
    ],
)
def test_no_geometry_guess_on_ambiguity(tmp_path: Path, names: str, x: list[float]) -> None:
    top = _pdb(tmp_path, [(1, "LIG", names)])
    result = _run(top, _line(*x))
    assert result.unresolved and not result.edges


def test_bad_contact_in_one_sample_rejects_residue(tmp_path: Path) -> None:
    top = _pdb(tmp_path, [(1, "LIG", "C1 C2 O1")], ((1, 2),))
    stable = _line(0, 1.52, 2.96)
    for bad in (_line(0, 1.52, 3.9), _line(0, 1.52, 1.56)):
        graph = recover(
            top, [(0, stable, None), (10, bad, None), (20, stable, None)], ConnectivityOptions()
        )
        assert graph.unresolved and graph.edges == ((1, 2),)
    conflict = replace(top, edges=((1, 3),))
    assert _run(conflict, stable).edges == ((1, 3),)
    alternate = replace(top, sites=(replace(top.sites[0], alternate="A"), *top.sites[1:]))
    assert _run(alternate, stable).unresolved
    external = _pdb(tmp_path, [(1, "LIG", "C1 C2"), (2, "LIG", "O1 C3")], ((2, 3),))
    assert _run(external, _line(0, 1.52, 2.95, 4.38)).edges == ((2, 3),)


def test_component_exact_inventory_and_hydrogens(tmp_path: Path) -> None:
    top = _pdb(tmp_path, [(1, "EOH", "C2 C1 O HO")])
    coords = _line(0, 1.52, 2.95, 3.91)
    result = _run(top, coords)
    assert set(result.edges) == {(1, 2), (2, 3), (3, 4)}
    assert result.connectivity and result.connectivity["sources"] == ["component"] * 3
    for names in ("C1 C2", "C1 C2 O H9", "C1 C2 O O"):
        top = _pdb(tmp_path, [(1, "EOH", names)])
        result = _run(top, coords[: top.atom_count])
        assert result.unresolved and not result.edges


_SDF = """alcohol
  example

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.5200    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.9500    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
M  END
$$$$
"""

_MOL2 = """@<TRIPOS>MOLECULE
alcohol
 3 2 1 0 0
SMALL
NO_CHARGES

@<TRIPOS>ATOM
 1 C1 0.0000 0.0000 0.0000 C.3 1 LIG
 2 C2 1.5200 0.0000 0.0000 C.3 1 LIG
 3 O1 2.9500 0.0000 0.0000 O.3 1 LIG
@<TRIPOS>BOND
 1 1 2 1
 2 2 3 1
"""


@pytest.mark.parametrize(("kind", "text"), [("smiles", "CCO"), ("sdf", _SDF), ("mol2", _MOL2)])
def test_mapped_reference_preserves_source_order(tmp_path: Path, kind: str, text: str) -> None:
    top = _pdb(tmp_path, [(1, "LIG", "O1 C1 C2")])
    options = ConnectivityOptions.model_validate(
        {"references": [{"format": kind, "text": text, "atom_ids": [2, 3, 1]}]}
    )
    xyz = _line(2.95, 0, 1.52)
    result = recover(top, [(0, xyz, None)], options)
    assert result.edges == ((1, 3), (2, 3))
    assert result.connectivity and result.connectivity["sources"] == ["reference"] * 2
    assert ConnectivityOptions.model_validate(result.connectivity["options"]) == options
    assert all(b.order is None and b.inferred for b in result.structure(xyz).bonds)


@pytest.mark.parametrize(
    ("text", "ids"),
    [
        ("CCO", (1, 2, 3)),  # element mismatch
        ("CCO", (3, 2, 1)),  # wrong geometry
        ("CCO", (2, 3, 4)),  # outside topology
        ("CC", (2, 3)),  # incomplete
        ("CC.O", (2, 3, 1)),  # multiple fragments
        ("bad input", (2, 3, 1)),
        ("CCO\nCCO", (2, 3, 1)),
    ],
)
def test_reference_cannot_override_invalid_mapping(
    tmp_path: Path, text: str, ids: tuple[int, ...]
) -> None:
    top = _pdb(tmp_path, [(1, "LIG", "O1 C1 C2")])
    options = ConnectivityOptions(
        references=(ConnectivityReference(format="smiles", text=text, atom_ids=ids),)
    )
    with pytest.raises(ValueError):
        _run(top, _line(2.95, 0, 1.52), options)


def test_mapped_dative_is_not_a_covalent_edge(tmp_path: Path) -> None:
    top = _pdb(tmp_path, [(1, "LIG", "N1 P2")])
    reference = ConnectivityReference(format="smiles", text="N->P", atom_ids=(1, 2))
    with pytest.raises(ValueError, match="connected ligand"):
        _run(top, _line(0, 1.65), ConnectivityOptions(references=(reference,)))


def test_reference_conflicts_and_bounds(tmp_path: Path) -> None:
    ref = ConnectivityReference(format="smiles", text="CCO", atom_ids=(1, 2, 3))
    xyz = _line(0, 1.52, 2.95)
    for top in [
        _pdb(tmp_path, [(1, "LIG", "C1 C2 O")], ((1, 3),)),
        _pdb(tmp_path, [(1, "EOH", "C1 C2 O")]),  # CCD hydroxyl attached to C1
        _pdb(tmp_path, [(1, "LIG", "C1 C2"), (2, "LIG", "O")]),
    ]:
        with pytest.raises(ValueError):
            _run(top, xyz, ConnectivityOptions(references=(ref,)))
    with pytest.raises(ValueError):
        ConnectivityReference(format="smiles", text="CC", atom_ids=(1, 1))
    with pytest.raises(ValueError):
        ConnectivityOptions(infer=False, references=(ref,))
    with pytest.raises(ValueError):
        ConnectivityOptions(
            references=(ConnectivityReference(format="sdf", text="a" * 32769, atom_ids=(1, 2)),) * 2
        )
    for kind, block in [("sdf", _SDF), ("mol2", _MOL2)]:
        multiple = ConnectivityReference.model_validate(
            {"format": kind, "text": block * 2, "atom_ids": [1, 2, 3]}
        )
        with pytest.raises(ValueError):
            _run(
                _pdb(tmp_path, [(1, "LIG", "C1 C2 O1")]),
                xyz,
                ConnectivityOptions(references=(multiple,)),
            )


def test_explicit_preservation_and_opt_out(tmp_path: Path) -> None:
    pdb, amber = write_topologies(tmp_path)
    for path in (pdb, amber):
        top = read_topology(path)
        assert recover(top, [], ConnectivityOptions(infer=False)) is top
        if path == amber:
            assert recover(top, [], ConnectivityOptions()) is top
        result = _run(top, np.zeros((15, 3), np.float32))
        assert result.edges == top.edges and not result.unresolved
        assert all(not b.inferred for b in result.structure(np.zeros((15, 3), np.float32)).bonds)


def test_link_annotations_require_matching_explicit_pairs(tmp_path: Path) -> None:
    _pdb(tmp_path, [(1, "CYS", "SG"), (2, "CYS", "SG")], ((1, 2),))
    path = tmp_path / "simulation.pdb"
    original = path.read_text()
    for line in (
        "SSBOND   1 CYS A    1    CYS A    2",
        "LINK         SG  CYS A   1                 SG  CYS A   2",
    ):
        path.write_text(line + "\n" + original)
        assert not read_topology(path).annotation_gaps
        path.write_text(line + "\n" + original.split("CONECT")[0])
        raw = read_topology(path)
        assert raw.annotation_gaps == (1, 2)
        assert raw.unresolved
        assert raw.structure(_line(0, 2.05)).metadata["trajectory_annotation_gaps"] == 2
        assert any("Supply matching CONECT" in warning for warning in raw.warnings)
        result = _run(raw, _line(0, 2.05))
        assert result.unresolved and not result.edges


def test_sample_bounds_validation_and_cancellation(tmp_path: Path) -> None:
    assert sample_indices((51,)) == (0, 25, 50)
    assert sample_indices((1, 2, 5)) == (0, 1, 2, 3, 5, 7)
    sampled = sample_indices((100,) * 1024)
    assert len(sampled) == 24 and sampled[0] == 0 and sampled[-1] == 102399
    with pytest.raises(ValueError):
        sample_indices((10, 0))
    top = _pdb(tmp_path, [(1, "LIG", "C1 C2")])
    xyz = _line(0, 1.52)
    with pytest.raises(ValueError):
        recover(top, [(0, xyz, None)] * 2, ConnectivityOptions())
    with pytest.raises(ValueError):
        recover(top, [(0, xyz, np.zeros((3, 3)))], ConnectivityOptions())
    with pytest.raises(ValueError):
        recover(top, [(0, xyz[:1], None)], ConnectivityOptions())
    with pytest.raises(ValueError):
        recover(top, [(0, xyz * np.nan, None)], ConnectivityOptions())
    tied = np.diag([3.04, 10, 10])
    assert recover(top, [(0, xyz, tied), (1, xyz, tied)], ConnectivityOptions()).unresolved
    visited = 0

    def stop() -> None:
        nonlocal visited
        visited += 1
        if visited == 3:
            raise RuntimeError("cancelled")

    with pytest.raises(RuntimeError, match="cancelled"):
        recover(top, [(0, xyz, None), (1, xyz, None)], ConnectivityOptions(), stop)
    assert top.connectivity is None and not top.edges


def test_supplied_reduced_polymer_and_formal_charge_conflict(tmp_path: Path) -> None:
    reduced = _pdb(tmp_path, [(1, "GLY", "CA"), (2, "GLY", "CA")], ((1, 2),))
    graph = _run(reduced, _line(0, 3.8))
    assert graph.edges == reduced.edges and not graph.unresolved
    water = _pdb(tmp_path, [(1, "HOH", "O H1 H2")])
    charged = replace(water, sites=(replace(water.sites[0], charge=-1), *water.sites[1:]))
    recovered = _run(charged, _line(0, 0.96, -0.96))
    assert recovered.unresolved and not recovered.edges


@pytest.mark.parametrize("infer", [False, True])
@pytest.mark.parametrize("bridge", [False, True])
def test_cystine_requires_explicit_crosslink_between_complete_chains(
    tmp_path: Path, infer: bool, bridge: bool
) -> None:
    residues = [(1, "CYX", "N CA C O CB SG"), (2, "CYX", "N CA C O CB SG")]
    internal = ((1, 2), (2, 3), (3, 4), (2, 5), (5, 6))
    pairs = internal + tuple((a + 6, b + 6) for a, b in internal)
    if bridge:
        pairs += ((6, 12),)
    top = _pdb(tmp_path, residues, pairs, terminate=True)
    xyz = _line(0, 1.45, 2.97, 4.2, 3, 4.8, 11.63, 10.18, 8.66, 7.43, 8.63, 6.83)
    result = _run(top, xyz, ConnectivityOptions(infer=infer))
    assert len(result.chains) == 2 and result.edges == tuple(sorted(pairs))
    assert result.unresolved is not bridge
    assert result.structure(xyz).metadata.get("trajectory_annotation_gaps", 0) == (
        0 if bridge else 2
    )
    if bridge:
        assert len(Periodic(result).sizes) == 1
    else:
        assert any("CYX" in message for message in result.warnings)
        with pytest.raises(ValueError, match="Unresolved"):
            Periodic(result)


@pytest.mark.parametrize("label", ["CYX", "NCYX", "CCYX"])
def test_amber_cystine_annotation_applies_to_terminal_variants(tmp_path: Path, label: str) -> None:
    _, amber = write_topologies(tmp_path)
    amber.write_text(amber.read_text().replace("ETH WAT WAT ", f"{label:4}WAT WAT "))
    top = read_topology(amber)
    assert top.annotation_gaps == (1,)
    assert top.unresolved and any("CYX" in warning for warning in top.warnings)


@pytest.mark.parametrize("bridge", [False, True])
def test_cystine_templates_never_infer_disulfide_partners(tmp_path: Path, bridge: bool) -> None:
    top = _pdb(
        tmp_path,
        [(1, "CYX", "N CA C O CB SG"), (2, "CYX", "N CA C O CB SG")],
        ((6, 12),) if bridge else (),
        terminate=True,
    )
    xyz = _line(0, 1.45, 2.97, 4.2, 3, 4.8, 11.63, 10.18, 8.66, 7.43, 8.63, 6.83)
    result = _run(top, xyz)
    assert result.unresolved is not bridge
    assert ((6, 12) in result.edges) == bridge
    assert result.connectivity and result.connectivity["counts"]["template"] == 10
