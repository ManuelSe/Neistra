from pathlib import Path

import numpy as np
import pytest
from neistra_core.adapters.macromolecular import PdbAdapter
from neistra_core.alignment.protein import Options, align
from neistra_core.components import derive_component_hierarchy
from neistra_core.molecular import (
    Atom,
    Chain,
    Conformer,
    NormalizedStructureV1,
    Residue,
    SourceFacts,
)
from neistra_core.transforms import apply_rigid_transform


def _model(*, mobile: bool) -> NormalizedStructureV1:
    pocket = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (-1, 0, 0)]
    distal = [
        (6, 1, 0),
        (7, 2, 1),
        (8, 3, -1),
        (9, 1, 1),
        (6, 2, 3),
        (8, 1, 4),
        (7, 4, 5),
        (9, 3, 2),
    ]
    # Only the first domain is displaced, and only the reference carries the ligand.
    points = [(x + 3 if mobile else x, y, z) for x, y, z in pocket] + distal
    if not mobile:
        points.extend([(0, 0, 0), (6, 1, 0)])  # Ligand H deliberately neighbours distal protein.
    residues = [
        Residue(id=i, chain_id=1, name="ALA", author_number=i, component_type="polymer")
        for i in range(1, 13)
    ]
    if not mobile:
        residues.append(Residue(id=13, chain_id=1, name="LIG", component_type="ligand"))
    atoms = [
        Atom(
            id=100 + i,
            name="CA" if i <= 12 else "C" if i == 13 else "H",
            element="H" if i == 14 else "C",
            coordinates=xyz,
            residue_id=min(i, 13),
            source_index=i - 1,
        )
        for i, xyz in enumerate(points, 1)
    ]
    return NormalizedStructureV1(
        title="Two domains",
        source=SourceFacts(filename="test.pdb", format="pdb"),
        structure_type="protein" if mobile else "complex",
        chains=[Chain(id=1, name="A")],
        atoms=atoms,
        residues=residues,
        conformers=[Conformer(id=1, name="Original", coordinates=[a.coordinates for a in atoms])],
    )


def test_pocket_boundary_ligand_free_mobile_and_rigid_domain_motion() -> None:
    ref, mob = _model(mobile=False), _model(mobile=True)
    ligand = next(
        c.id for c in derive_component_hierarchy(ref).components if c.category == "ligand"
    )
    full = align(ref, mob, "M", Options())
    local = align(ref, mob, "M", Options(region="pocket", ligand_id=ligand, radius=1))
    assert full.method == local.method == "sequence"
    assert local.retained_region_count == local.region_count == 4 and local.warnings
    assert full.retained_region_count == full.region_count == 12
    assert local.atom_pairs == [(101, 101), (102, 102), (103, 103), (104, 104)]
    expected = np.array(ref.active_coordinates[:4])
    original = np.array(mob.active_coordinates)
    global_xyz = original[:4] @ np.array(full.fit.rotation).T + full.fit.translation
    assert np.linalg.norm(global_xyz - expected) > 1
    moved = apply_rigid_transform(
        mob, [a.id for a in mob.atoms], local.fit.rotation, local.fit.translation
    )
    np.testing.assert_allclose(moved.active_coordinates[:4], expected, atol=1e-10)
    np.testing.assert_allclose(moved.active_coordinates, original - [3, 0, 0], atol=1e-10)
    with pytest.raises(ValueError, match="Increase"):
        align(ref, mob, "M", Options(region="pocket", ligand_id=ligand, radius=0.99))


def test_explicit_order_and_validation() -> None:
    ref, mob = _model(mobile=False), _model(mobile=True)
    pairs = [(3, 3), (1, 1), (4, 4), (2, 2)]
    atoms = [(x + 100, y + 100) for x, y in pairs]
    manual = align(ref, mob, "M", Options(region="manual-residues", pairs={"M": pairs}))
    assert manual.mapping == pairs and manual.atom_pairs == atoms
    assert manual.reference_coverage == manual.mobile_coverage == pytest.approx(1 / 3)
    assert (
        align(ref, mob, "M", Options(region="manual-atoms", pairs={"M": atoms})).atom_pairs == atoms
    )
    selected = align(
        ref, mob, "M", Options(region="atoms", ids=[103, 101, 104, 102], method="identity")
    )
    assert selected.method == "identity" and selected.atom_pairs == atoms
    domain = align(ref, mob, "M", Options(region="residues", ids=[1, 2, 3, 4], anchors="backbone"))
    assert domain.fit.rmsd < 1e-10 and domain.warnings
    with pytest.raises(ValueError, match="only one"):
        align(ref, mob, "M", Options(region="manual-atoms", pairs={"M": [*atoms, atoms[0]]}))
    with pytest.raises(ValueError, match="at least three"):
        align(ref, mob, "M", Options(region="residues", ids=[1, 2]))
    with pytest.raises(ValueError, match="protein atoms"):
        align(ref, mob, "M", Options(region="atoms", ids=[101, 102, 103, 113]))


def test_low_identity_automatic_structural_fallback() -> None:
    path = Path(__file__).parents[1] / "fixtures/complex/1stp.pdb"
    ref = PdbAdapter().parse(path.read_bytes(), path.name).structures[0]
    mob = ref.model_copy(
        update={
            "residues": [
                r.model_copy(update={"name": "ALA" if r.name != "ALA" else "VAL"})
                if r.component_type == "polymer"
                else r
                for r in ref.residues
            ]
        }
    )
    result = align(ref, mob, "M", Options())
    assert result.method == "structure" and "sequence" in result.reason
    assert result.fit.rmsd < 1e-9
    with pytest.raises(ValueError, match="sequence"):
        align(ref, mob, "M", Options(method="sequence"))


def _helix(length: int, name: str) -> NormalizedStructureV1:
    atoms = []
    residues = []
    for k in range(length):
        angle = np.deg2rad(100 * k)
        xyz = (2.3 * np.cos(angle), 2.3 * np.sin(angle), 1.5 * k)
        atoms.append(
            Atom(
                id=k + 1, name="CA", element="C", residue_id=k + 1, coordinates=xyz, source_index=k
            )
        )
        residues.append(
            Residue(id=k + 1, chain_id=1, name=name, author_number=k + 1, component_type="polymer")
        )
    return NormalizedStructureV1(
        title="Helix",
        source=SourceFacts(filename="helix.pdb", format="pdb"),
        structure_type="protein",
        chains=[Chain(id=1, name="A")],
        atoms=atoms,
        residues=residues,
        conformers=[Conformer(id=1, name="Original", coordinates=[a.coordinates for a in atoms])],
    )


def test_helical_register_requires_explicit_pairs() -> None:
    ref, mob = _helix(16, "ALA"), _helix(32, "LEU")
    for options in (Options(), Options(method="structure")):
        with pytest.raises(ValueError, match="Ambiguous structural register"):
            align(ref, mob, "M", options)
    pairs = [(k, k + 4) for k in range(1, 17)]
    result = align(ref, mob, "M", Options(region="manual-residues", pairs={"M": pairs}))
    assert result.mapping == pairs
    assert result.retained_region_count == result.region_count == 16
    assert result.fit.rmsd < 1e-10
    # Four residues advance the mobile by 6 Å and 400 degrees.
    np.testing.assert_allclose(result.fit.translation, [0, 0, -6], atol=1e-10)
    assert result.fit.rotation[1][0] == pytest.approx(-np.sin(np.deg2rad(40)))


def test_retained_region_counts_residues_or_atoms_by_mode() -> None:
    path = Path(__file__).parents[1] / "fixtures/complex/1stp.pdb"
    ref = PdbAdapter().parse(path.read_bytes(), path.name).structures[0]
    first = ref.atoms[0].residue_id
    assert first is not None
    backbone = [
        a.id for a in ref.atoms if a.residue_id == first and a.name in {"N", "CA", "C", "O"}
    ]
    assert len(backbone) == 4
    selected = align(ref, ref, "M", Options(region="atoms", ids=backbone))
    assert selected.retained_region_count == selected.region_count == 4
    region = align(ref, ref, "M", Options(region="residues", ids=[first], anchors="backbone"))
    assert region.retained_region_count == region.region_count == 1
    assert len(region.fit.retained) == 4


@pytest.mark.parametrize(("n", "m"), [(16, 32), (17, 18)])
def test_tied_helical_sequence_register_requires_manual_resolution(n: int, m: int) -> None:
    ref, mob = _helix(n, "ALA"), _helix(m, "ALA")
    for options in (Options(), Options(method="sequence")):
        with pytest.raises(ValueError, match="Ambiguous sequence register"):
            align(ref, mob, "M", options)
    pairs = [(k, k) for k in range(1, n + 1)]
    report = align(ref, mob, "M", Options(region="manual-residues", pairs={"M": pairs}))
    assert report.mapping == pairs
    np.testing.assert_allclose(report.fit.translation, [0, 0, 0], atol=1e-10)


def test_geometry_resolves_tied_terminal_indel() -> None:
    mob = _model(mobile=True)
    # Removing the final observed alanine leaves two tied sequence tracebacks.
    ref = mob.model_copy(
        update={
            "residues": mob.residues[:-1],
            "atoms": mob.atoms[:-1],
            "conformers": [
                Conformer(id=1, name="Observed", coordinates=mob.active_coordinates[:-1])
            ],
        }
    )
    result = align(ref, mob, "M", Options())
    assert result.method == "sequence"
    assert result.mapping == [(k, k) for k in range(1, 12)]
    assert result.fit.rmsd < 1e-10


@pytest.mark.parametrize("offset", [13.0, float("inf")])
def test_active_coordinates_must_be_consistent_and_finite(offset: float) -> None:
    ref = _model(mobile=False)
    active = list(ref.active_coordinates)
    # Ligand coordinates also influence the region, even outside the fit anchors.
    x, y, z = active[-2]
    active[-2] = (x + offset, y, z)
    altered = ref.model_copy(
        update={"conformers": [Conformer(id=1, name="Changed", coordinates=active)]}
    )
    if not np.isfinite(offset):
        atoms = list(altered.atoms)
        atoms[-2] = atoms[-2].model_copy(update={"coordinates": active[-2]})
        altered = altered.model_copy(update={"atoms": atoms})
    with pytest.raises(ValueError, match="active conformer"):
        align(altered, ref, "M", Options(region="pocket"))
    with pytest.raises(ValueError, match="active conformer"):
        align(ref, altered, "M", Options())
