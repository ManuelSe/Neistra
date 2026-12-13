"""Independent component identity and geometry controls for CCD matching."""

from __future__ import annotations

import json
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import pytest
from neistra_core.adapters.defaults import create_default_registry
from neistra_core.hydrogen_protection import (
    ordinary_generated,
    protection_annotation,
    protection_facts,
)
from neistra_core.ligands.ccd_catalog import CcdAtom, CcdBond, CcdComponent, load_component
from neistra_core.ligands.ccd_match import CcdMatch, CcdMatchResult, match_ccd_instance
from neistra_core.molecular import (
    Atom,
    Bond,
    Chain,
    Conformer,
    NormalizedStructureV1,
    Residue,
    SourceFacts,
)
from rdkit import Chem
from rdkit.Chem import rdMolDescriptors

FIXTURES = Path(__file__).parents[1] / "fixtures"
_ETHANOL = CcdComponent(
    "ZZ1",
    "analytic",
    (
        CcdAtom("C1", "C", 0, False, "N", "C01"),
        CcdAtom("C2", "C", 0, False, "N", None),
        CcdAtom("O1", "O", 0, False, "N", None),
        *(CcdAtom(f"H{i}", "H", 0, False, "N", None) for i in range(1, 7)),
    ),
    (
        CcdBond("C1", "C2", 1.0, False, "N"),
        CcdBond("C2", "O1", 1.0, False, "N"),
        *(CcdBond("C1", f"H{i}", 1.0, False, "N") for i in range(1, 4)),
        *(CcdBond("C2", f"H{i}", 1.0, False, "N") for i in range(4, 6)),
        CcdBond("O1", "H6", 1.0, False, "N"),
    ),
)


def _instance(
    rows: list[tuple[str, str, tuple[float, float, float]]],
    edges: list[tuple[int, int]],
) -> NormalizedStructureV1:
    atoms = [
        Atom(id=i, name=name, element=element, residue_id=1, source_index=i - 1, coordinates=point)
        for i, (name, element, point) in enumerate(rows, 1)
    ]
    return NormalizedStructureV1(
        title="analytic CCD probe",
        structure_type="complex",
        source=SourceFacts(filename="probe.pdb", format="pdb"),
        chains=[Chain(id=1, name="A")],
        residues=[Residue(id=1, chain_id=1, name="ZZ1", component_type="ligand")],
        atoms=atoms,
        bonds=[
            Bond(id=i, atom_1_id=first, atom_2_id=second)
            for i, (first, second) in enumerate(edges, 1)
        ],
        conformers=[Conformer(id=1, name="pose", coordinates=[atom.coordinates for atom in atoms])],
        annotations=[ordinary_generated(atoms)],
    )


def _ethanol() -> NormalizedStructureV1:
    return _instance(
        [
            ("C1", "C", (0.0, 0.0, 0.0)),
            ("C2", "C", (1.52, 0.0, 0.0)),
            ("O1", "O", (2.82, 0.4, 0.0)),
            ("HO", "H", (3.12, 1.3, 0.0)),
        ],
        [(1, 2), (3, 4)],
    )


def _matched(result: CcdMatchResult) -> CcdMatch:
    assert result.reason is None
    assert result.match is not None
    return result.match


@pytest.mark.parametrize(("payload", "error"), [(b"long", "size"), (b"x", "checksum")])
def test_corrupt_catalog_is_refused_once_across_component_codes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, payload: bytes, error: str,
) -> None:
    from neistra_core.ligands import ccd_catalog

    directory = tmp_path / "reference_data"
    directory.mkdir()
    index = json.dumps({
        "format": "wwpdb-ccd-nonpolymer-v1", "data_bytes": 1,
        "data_sha256": sha256(b"b").hexdigest(), "entries": {},
    }).encode()
    (directory / "ccd-index.json").write_bytes(index)
    (directory / "ccd-data.bin").write_bytes(payload)
    monkeypatch.setattr(ccd_catalog, "files", lambda _: tmp_path)
    monkeypatch.setattr(ccd_catalog, "CATALOG_SHA256", sha256(index).hexdigest())
    ccd_catalog._catalog_index.cache_clear()
    ccd_catalog.load_component.cache_clear()
    try:
        for code in ("BTN", "PN0", "BTN", "AZM"):
            with pytest.raises(ccd_catalog.CcdCatalogError, match=error):
                ccd_catalog.load_component(code)
        assert ccd_catalog._catalog_index.cache_info().misses == 1
        assert ccd_catalog._catalog_index.cache_info().hits == 3
    finally:
        ccd_catalog._catalog_index.cache_clear()
        ccd_catalog.load_component.cache_clear()


def test_partial_hydrogen_inventory_qualifies_reference_without_inventing_observed_sites() -> None:
    structure = _ethanol()
    before = structure.to_bytes()
    match = _matched(match_ccd_instance(structure, _ETHANOL, structure.atoms, structure.bonds))
    assert match.heavy_atom_ids == {"C1": 1, "C2": 2, "O1": 3}
    assert set(match.bonds) == {(1, 2), (2, 3)}
    assert match.observed_hydrogens == {3: (4,)}
    assert match.reference_hydrogen_counts == {1: 3, 2: 2, 3: 1}
    assert not match.hydrogen_complete
    assert rdMolDescriptors.CalcMolFormula(match.reference_molecule) == "C2H6O"
    assert Chem.GetFormalCharge(match.reference_molecule) == 0
    assert structure.to_bytes() == before


def test_missing_edge_geometry_and_authored_removals_withhold_reference() -> None:
    structure = _ethanol()
    result = match_ccd_instance(
        structure,
        _ETHANOL,
        structure.atoms,
        structure.bonds,
        forbidden_pairs={(2, 3)},
    )
    assert result.reason == "ccd_current_bond_removed"

    moved = [atom.coordinates for atom in structure.atoms]
    moved[1] = (20, 0, 0)
    other = Conformer(id=2, name="disagreeing geometry", coordinates=moved)
    multiple = structure.model_copy(update={"conformers": [structure.conformers[0], other]})
    result = match_ccd_instance(multiple, _ETHANOL, multiple.atoms, multiple.bonds)
    assert result.reason == "ccd_missing_edge_geometry_conflict"


def test_explicit_charge_and_bond_conflicts_are_not_replaced() -> None:
    structure = _ethanol()
    charged = structure.model_copy(
        update={
            "atoms": [
                *structure.atoms[:2],
                structure.atoms[2].model_copy(update={"formal_charge": -1}),
                structure.atoms[3],
            ],
        }
    )
    result = match_ccd_instance(charged, _ETHANOL, charged.atoms, charged.bonds)
    assert result.reason == "ccd_atomic_charge_conflict"

    conflicting = structure.model_copy(
        update={
            "bonds": [structure.bonds[0].model_copy(update={"order": 2.0}), structure.bonds[1]],
        }
    )
    result = match_ccd_instance(conflicting, _ETHANOL, conflicting.atoms, conflicting.bonds)
    assert result.reason == "ccd_observed_bond_conflict"


@pytest.mark.parametrize("changes", [{"alternate_location": "A"}, {"occupancy": 0.5}])
def test_alternate_and_partial_sites_remain_unqualified(changes: dict[str, object]) -> None:
    structure = _ethanol()
    structure = structure.model_copy(
        update={
            "atoms": [structure.atoms[0].model_copy(update=changes), *structure.atoms[1:]],
        }
    )
    result = match_ccd_instance(structure, _ETHANOL, structure.atoms, structure.bonds)
    assert result.reason == "ccd_alternate_or_partial_site_unresolved"


def test_precise_mapping_requires_complete_heavy_inventory_and_alias_evidence() -> None:
    structure = _ethanol()
    result = match_ccd_instance(structure, _ETHANOL, structure.atoms[1:], structure.bonds[1:])
    assert result.reason == "ccd_heavy_atom_inventory_incomplete"

    aliased = structure.model_copy(
        update={
            "atoms": [structure.atoms[0].model_copy(update={"name": "C01"}), *structure.atoms[1:]],
        }
    )
    inferred = [aliased.bonds[0].model_copy(update={"inferred": True}), aliased.bonds[1]]
    stale = match_ccd_instance(aliased, _ETHANOL, aliased.atoms, inferred)
    assert stale.reason == "ccd_internal_bond_mapping_unresolved"
    inferred_snapshot = aliased.model_copy(update={"bonds": inferred})
    result = match_ccd_instance(inferred_snapshot, _ETHANOL, inferred_snapshot.atoms, inferred)
    assert result.reason == "ccd_alias_evidence_missing"
    assert _matched(match_ccd_instance(aliased, _ETHANOL, aliased.atoms, aliased.bonds))
    resolved = match_ccd_instance(
        inferred_snapshot, _ETHANOL, inferred_snapshot.atoms, inferred, source_names={1: "C1"}
    )
    assert _matched(resolved).heavy_atom_ids["C1"] == 1


def test_wrong_hydrogen_parent_and_hydrogen_bond_like_edge_are_rejected() -> None:
    structure = _ethanol()
    distant = structure.model_copy(
        update={
            "bonds": [structure.bonds[0], structure.bonds[1].model_copy(update={"atom_1_id": 1})],
        }
    )
    result = match_ccd_instance(distant, _ETHANOL, distant.atoms, distant.bonds)
    assert result.reason == "ccd_observed_hydrogen_geometry_conflict"

    inferred = structure.model_copy(
        update={
            "bonds": [structure.bonds[0], structure.bonds[1].model_copy(update={"inferred": True})],
        }
    )
    result = match_ccd_instance(inferred, _ETHANOL, inferred.atoms, inferred.bonds)
    assert result.reason == "ccd_hydrogen_attachment_unresolved"

    unbound = structure.model_copy(update={"bonds": structure.bonds[:1]})
    result = match_ccd_instance(unbound, _ETHANOL, unbound.atoms, unbound.bonds)
    assert result.reason == "ccd_hydrogen_attachment_unresolved"


def test_isotope_protection_blocks_an_ordinary_reference_assignment() -> None:
    structure = _ethanol()
    facts = protection_facts(structure)
    facts[4] = facts[4].model_copy(update={"isotope": 2})
    annotation = protection_annotation(facts.values(), "import")
    labeled = structure.model_copy(update={"annotations": [annotation]})
    result = match_ccd_instance(labeled, _ETHANOL, labeled.atoms, labeled.bonds)
    assert result.reason == "ccd_atomic_identity_not_qualified"


def test_aromatic_observations_match_a_kekule_reference() -> None:
    carbon_names = [f"C{i}" for i in range(1, 7)]
    hydrogen_names = [f"H{i}" for i in range(1, 7)]
    ring = [(i + 1, (i + 1) % 6 + 1) for i in range(6)]
    template = CcdComponent(
        "ZZ4",
        "analytic",
        (
            *(CcdAtom(name, "C", 0, True, "N", None) for name in carbon_names),
            *(CcdAtom(name, "H", 0, False, "N", None) for name in hydrogen_names),
        ),
        (
            *(CcdBond(f"C{a}", f"C{b}", 2 if a % 2 == 0 else 1, True, "N") for a, b in ring),
            *(CcdBond(f"C{i}", f"H{i}", 1, False, "N") for i in range(1, 7)),
        ),
    )
    points = [
        (1.39, 0, 0),
        (0.695, 1.20, 0),
        (-0.695, 1.20, 0),
        (-1.39, 0, 0),
        (-0.695, -1.20, 0),
        (0.695, -1.20, 0),
    ]
    structure = _instance(list(zip(carbon_names, ["C"] * 6, points, strict=True)), ring)
    observed = [
        bond.model_copy(update={"order": 1.5, "aromatic": True}) for bond in structure.bonds
    ]
    structure = structure.model_copy(update={"bonds": observed})
    match = _matched(match_ccd_instance(structure, template, structure.atoms, observed))
    assert rdMolDescriptors.CalcMolFormula(match.reference_molecule) == "C6H6"
    assert rdMolDescriptors.CalcNumAromaticRings(match.reference_molecule) == 1

    conflicting = [observed[0].model_copy(update={"aromatic": False}), *observed[1:]]
    structure = structure.model_copy(update={"bonds": conflicting})
    result = match_ccd_instance(structure, template, structure.atoms, conflicting)
    assert result.reason == "ccd_observed_bond_conflict"


def test_tetrahedral_configuration_is_proved_by_current_pose_and_supplied_hydrogen() -> None:
    # With Br > Cl > F > H and H away, the declared arrangement has S handedness.
    points = [(0, 0, 0), (-1.1, -1.1, 1.1), (-1, 1, -1), (0.8, -0.8, -0.8), (0.62, 0.62, 0.62)]
    names = ["C1", "BR", "CL", "F", "H1"]
    symbols = ["C", "Br", "Cl", "F", "H"]
    template = CcdComponent(
        "ZZ2",
        "analytic",
        tuple(
            CcdAtom(name, symbol, 0, False, "S" if name == "C1" else "N", None)
            for name, symbol in zip(names, symbols, strict=True)
        ),
        tuple(CcdBond("C1", name, 1.0, False, "N") for name in names[1:]),
    )
    edges = [(1, 2), (1, 3), (1, 4), (1, 5)]
    structure = _instance(list(zip(names, symbols, points, strict=True)), edges)
    match = _matched(match_ccd_instance(structure, template, structure.atoms, structure.bonds))
    assert match.hydrogen_complete
    assert match.reference_molecule.GetAtomWithIdx(0).GetProp("_CIPCode") == "S"

    mirrored = [(-x, y, z) for x, y, z in points]
    structure = _instance(list(zip(names, symbols, mirrored, strict=True)), edges)
    result = match_ccd_instance(structure, template, structure.atoms, structure.bonds)
    assert result.reason == "ccd_observed_stereo_conflict"

    displaced_hydrogen = [*points[:-1], (-0.62, -0.62, -0.62)]
    structure = _instance(list(zip(names, symbols, displaced_hydrogen, strict=True)), edges)
    result = match_ccd_instance(structure, template, structure.atoms, structure.bonds)
    assert result.reason == "ccd_observed_stereo_conflict"


def test_double_bond_configuration_uses_mapped_heavy_coordinates() -> None:
    # The terminal carbons in E-but-2-ene lie on opposite sides of C2=C3.
    names = ["C1", "C2", "C3", "C4"]
    hydrogen_counts = [3, 1, 1, 3]
    hydrogens = [f"H{i}_{j}" for i, count in enumerate(hydrogen_counts, 1) for j in range(count)]
    template = CcdComponent(
        "ZZ3",
        "analytic",
        tuple(CcdAtom(name, "C", 0, False, "N", None) for name in names)
        + tuple(CcdAtom(name, "H", 0, False, "N", None) for name in hydrogens),
        (
            CcdBond("C1", "C2", 1.0, False, "N"),
            CcdBond("C2", "C3", 2.0, False, "E"),
            CcdBond("C3", "C4", 1.0, False, "N"),
            *(CcdBond(f"C{hydrogen[1]}", hydrogen, 1.0, False, "N") for hydrogen in hydrogens),
        ),
    )
    points = [(-2, 1, 0), (-0.67, 0, 0), (0.67, 0, 0), (2, -1, 0)]
    edges = [(1, 2), (2, 3), (3, 4)]
    structure = _instance(list(zip(names, ["C"] * 4, points, strict=True)), edges)
    match = _matched(match_ccd_instance(structure, template, structure.atoms, structure.bonds))
    assert match.reference_molecule.GetBondBetweenAtoms(1, 2).GetProp("_CIPCode") == "E"
    assert Chem.MolToSmiles(match.reference_molecule) == "C/C=C/C"

    reversed_intent = replace(
        template,
        bonds=(template.bonds[0], replace(template.bonds[1], stereo="Z"), *template.bonds[2:]),
    )
    result = match_ccd_instance(structure, reversed_intent, structure.atoms, structure.bonds)
    assert result.reason == "ccd_observed_stereo_conflict"

    twisted = _instance(list(zip(names, ["C"] * 4, [*points[:-1], (2, 0, 1)], strict=True)), edges)
    result = match_ccd_instance(twisted, template, twisted.atoms, twisted.bonds)
    assert result.reason == "ccd_observed_stereo_conflict"


@pytest.mark.parametrize(
    "filename, code, formula, heavy_count, total_hydrogens",
    [
        ("hydrogens/3tda-prepared.pdb", "PN0", "C18H21N3O5S2", 28, 21),
        ("complex/1stp.pdb", "BTN", "C10H16N2O3S", 16, 0),
    ],
)
def test_deposited_component_mapping_is_not_pn0_specific(
    filename: str,
    code: str,
    formula: str,
    heavy_count: int,
    total_hydrogens: int,
) -> None:
    path = FIXTURES / filename
    original = path.read_bytes()
    parsed = create_default_registry().for_filename(path.name).parse(original, path.name)
    structure = parsed.structures[0]
    before = structure.to_bytes()
    residue = next(residue for residue in structure.residues if residue.name == code)
    atoms = [atom for atom in structure.atoms if atom.residue_id == residue.id]
    ids = {atom.id for atom in atoms}
    bonds = [edge for edge in structure.bonds if edge.atom_1_id in ids and edge.atom_2_id in ids]
    component = load_component(code)
    assert component is not None
    match = _matched(match_ccd_instance(structure, component, atoms, bonds))
    assert len(match.heavy_atom_ids) == heavy_count
    assert sum(map(len, match.observed_hydrogens.values())) == total_hydrogens
    assert rdMolDescriptors.CalcMolFormula(match.reference_molecule) == formula
    assert structure.to_bytes() == before
    assert path.read_bytes() == original
