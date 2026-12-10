from __future__ import annotations

from typing import Any

import pytest
from neistra_core.adapters.ligand import MolAdapter, XyzAdapter
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.editing import InvalidLigandEditError, RdkitLigandEditor
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.molecular import Atom, Conformer, NormalizedStructureV1
from rdkit import Chem
from rdkit.Chem import AllChem

all_chem: Any = AllChem


def ligand(smiles: str, *, explicit_hydrogens: bool = False) -> NormalizedStructureV1:
    mol = Chem.MolFromSmiles(smiles)
    assert mol is not None
    if explicit_hydrogens:
        mol = Chem.AddHs(mol)
    assert all_chem.EmbedMolecule(mol, randomSeed=0xC0FFEE) == 0
    return mol_to_normalized(
        mol,
        filename="fixture.smi",
        format_name="smiles",
        title=smiles,
    )


def test_atom_and_bond_crud_preserves_ids_and_accepts_gaps() -> None:
    editor = RdkitLigandEditor()
    original = ligand("CC")

    added_atom = editor.add_atom(
        original,
        atom_id=3,
        element="O",
        formal_charge=0,
        coordinates=(3.0, 0.0, 0.0),
    )
    assert added_atom.created_atom_ids == (3,)
    assert [atom.id for atom in added_atom.structure.atoms] == [1, 2, 3]
    assert {atom.residue_id for atom in added_atom.structure.atoms} == {
        original.residues[0].id
    }

    added_bond = editor.add_bond(
        added_atom.structure,
        bond_id=2,
        atom_1_id=2,
        atom_2_id=3,
        order=1.0,
    )
    assert added_bond.created_bond_ids == (2,)
    assert [(bond.id, bond.atom_1_id, bond.atom_2_id) for bond in added_bond.structure.bonds] == [
        (1, 1, 2),
        (2, 2, 3),
    ]

    changed = editor.change_bond_order(added_bond.structure, 2, 2.0)
    assert next(bond for bond in changed.structure.bonds if bond.id == 2).order == 2.0
    charged = editor.change_formal_charge(added_atom.structure, 3, -1)
    assert next(atom for atom in charged.structure.atoms if atom.id == 3).formal_charge == -1
    element = editor.change_element(changed.structure, 3, "N")
    assert next(atom for atom in element.structure.atoms if atom.id == 3).element == "N"

    deleted_bond = editor.delete_bond(element.structure, 2)
    assert deleted_bond.deleted_bond_ids == (2,)
    deleted_atom = editor.delete_atoms(deleted_bond.structure, [2])
    assert deleted_atom.deleted_atom_ids == (2,)
    assert [atom.id for atom in deleted_atom.structure.atoms] == [1, 3]
    assert [len(item.coordinates) for item in deleted_atom.structure.conformers] == [2]


def test_invalid_valence_never_returns_a_structure() -> None:
    editor = RdkitLigandEditor()
    methane = ligand("C")
    current = methane
    next_atom = 2
    next_bond = 1
    for _ in range(4):
        current = editor.add_atom(
            current,
            atom_id=next_atom,
            element="F",
            coordinates=(float(next_atom), 0.0, 0.0),
        ).structure
        current = editor.add_bond(
            current,
            bond_id=next_bond,
            atom_1_id=1,
            atom_2_id=next_atom,
            order=1.0,
        ).structure
        next_atom += 1
        next_bond += 1

    extra = editor.add_atom(
        current,
        atom_id=next_atom,
        element="F",
        coordinates=(float(next_atom), 0.0, 0.0),
    ).structure
    with pytest.raises(InvalidLigandEditError, match="Invalid valence"):
        editor.add_bond(
            extra,
            bond_id=next_bond,
            atom_1_id=1,
            atom_2_id=next_atom,
            order=1.0,
        )


def test_hydrogen_add_remove_retains_heavy_atom_ids_and_records_inference() -> None:
    editor = RdkitLigandEditor()
    ethanol = ligand("CCO")
    result = editor.add_hydrogens(
        ethanol,
        next_atom_id=4,
        next_bond_id=3,
    )

    assert result.created_atom_ids == tuple(range(4, 10))
    assert [atom.id for atom in result.structure.atoms[:3]] == [1, 2, 3]
    assert {atom.residue_id for atom in result.structure.atoms} == {
        ethanol.residues[0].id
    }
    assert result.structure.inferences[-1].code == "hydrogens_added"
    removed = editor.remove_hydrogens(result.structure)
    assert removed.deleted_atom_ids == result.created_atom_ids
    assert [atom.id for atom in removed.structure.atoms] == [1, 2, 3]


def test_hydrogen_add_preserves_existing_stereo_and_each_conformer() -> None:
    editor = RdkitLigandEditor()
    before = ligand("F/C=C/Cl")
    first, = before.conformers
    second = first.model_copy(update={
        "id": 20, "name": "Translated",
        "coordinates": [(x - 2.0, y + 1.0, z - 1.0) for x, y, z in first.coordinates],
    })
    before = before.model_copy(update={
        "active_conformer_id": 5,
        "conformers": [first.model_copy(update={"id": 5}), second],
    })
    assert any(bond.stereo == "E" for bond in before.bonds)
    result = editor.add_hydrogens(before, next_atom_id=5, next_bond_id=4)
    after = result.structure
    assert result.created_atom_ids == (5, 6)
    assert after.atoms[:4] == before.atoms
    assert after.bonds[:3] == before.bonds
    assert after.active_conformer_id == 5
    for frame, source in zip(after.conformers, before.conformers, strict=True):
        assert (frame.id, frame.name) == (source.id, source.name)
        assert frame.coordinates[:4] == source.coordinates
    assert [atom.coordinates for atom in after.atoms[4:]] == after.conformers[0].coordinates[4:]


def test_hydrogen_add_refuses_nonfinite_positions_in_an_inactive_conformer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    before = ligand("CC")
    frame, = before.conformers
    before = before.model_copy(update={
        "conformers": [frame, frame.model_copy(update={"id": 9, "name": "Alternate"})],
    })
    original = before.to_bytes()
    add_hydrogens = Chem.AddHs

    def nonfinite_placement(mol: Any, *, addCoords: bool, onlyOnAtoms: list[int]) -> Any:
        edited = add_hydrogens(mol, addCoords=addCoords, onlyOnAtoms=onlyOnAtoms)
        _, alternate = edited.GetConformers()
        alternate.SetAtomPosition(mol.GetNumAtoms(), (float("nan"), 0.0, 0.0))
        return edited

    monkeypatch.setattr(Chem, "AddHs", nonfinite_placement)
    with pytest.raises(
        InvalidLigandEditError, match="nonfinite coordinates in conformer 9"
    ):
        RdkitLigandEditor().add_hydrogens(before, next_atom_id=3, next_bond_id=2)
    assert before.to_bytes() == original


def test_hydrogen_add_supports_known_isotope_elsewhere_in_selected_scope() -> None:
    before = ligand("[13CH3]C")
    result = RdkitLigandEditor().add_hydrogens(
        before, next_atom_id=3, next_bond_id=2, atom_ids=[2]
    )
    assert result.created_atom_ids == (3, 4, 5)
    assert result.structure.atoms[:2] == before.atoms
    assert protection_facts(result.structure)[1] == protection_facts(before)[1]
    assert protection_facts(result.structure)[1].isotope == 13
    assert all(bond.atom_1_id == 2 for bond in result.structure.bonds[1:])


@pytest.mark.parametrize("marker", ["warning", "source fact"])
def test_hydrogen_add_preserves_topology_only_sources_and_their_stereo(marker: str) -> None:
    editor = RdkitLigandEditor()
    before = mol_to_normalized(
        Chem.MolFromSmiles("F/C=C/Cl"), filename="alkene.smi", format_name="smiles",
    )
    if marker == "source fact":
        before = before.model_copy(update={
            "warnings": [],
            "source": before.source.model_copy(update={
                "facts": {**before.source.facts, "missing_coordinates": True},
            }),
        })
    assert before.bonds[1].stereo == "E"
    result = editor.add_hydrogens(before, next_atom_id=5, next_bond_id=4)
    after = NormalizedStructureV1.model_validate_json(result.structure.to_bytes())

    assert result.created_atom_ids == (5, 6)
    assert after.source == before.source
    assert after.atoms[:4] == before.atoms
    assert after.bonds[:3] == before.bonds
    assert after.active_conformer_id == before.active_conformer_id
    assert after.conformers[0].name == before.conformers[0].name
    assert after.conformers[0].coordinates == [
        *before.conformers[0].coordinates, (0, 0, 0), (0, 0, 0),
    ]
    assert all(
        atom.coordinates == (0, 0, 0) and atom.inferred_fields == ["element"]
        for atom in after.atoms[4:]
    )
    assert any(
        warning.code == "missing_coordinates" and warning.operation == "hydrogen.add"
        for warning in after.warnings
    )
    assert {warning.code for warning in result.warnings}.isdisjoint({
        "severe_atomic_clash", "stereochemistry_changed",
    })
    with pytest.raises(InvalidLigandEditError, match="requires available source coordinates"):
        editor.cleanup(after, force_field="auto", max_iterations=20)


@pytest.mark.parametrize("marker", ["warning", "source fact"])
def test_hydrogen_remove_does_not_measure_topology_only_positions(marker: str) -> None:
    editor = RdkitLigandEditor()
    before = mol_to_normalized(
        Chem.MolFromSmiles("CCO"), filename="ethanol.smi", format_name="smiles",
    )
    added = editor.add_hydrogens(before, next_atom_id=4, next_bond_id=3).structure
    if marker == "source fact":
        added = added.model_copy(update={
            "warnings": [],
            "source": added.source.model_copy(update={"facts": {"missing_coordinates": True}}),
        })
    result = editor.remove_hydrogens(added, [4])
    saved = NormalizedStructureV1.from_bytes(result.structure.to_bytes())

    assert result.deleted_atom_ids == (4,)
    assert saved.source == added.source
    assert all(warning in saved.warnings for warning in added.warnings)
    assert saved.atoms == [atom for atom in added.atoms if atom.id != 4]
    assert saved.bonds == [
        bond for bond in added.bonds if 4 not in (bond.atom_1_id, bond.atom_2_id)
    ]
    assert saved.active_coordinates == [(0.0, 0.0, 0.0)] * len(saved.atoms)
    assert not any(warning.code.startswith("model_bond_geometry") for warning in saved.warnings)


def test_distal_hydrogen_removal_preserves_confirmed_alkene_stereo_and_all_coordinates() -> None:
    before = ligand("F/C=C/CCC", explicit_hydrogens=True)
    e_bond, = (bond for bond in before.bonds if bond.order == 2.0)
    assert e_bond.stereo == "E"
    first, = before.conformers
    second = first.model_copy(update={
        "id": 9,
        "name": "Translated",
        "coordinates": [(x, y + 5, z - 2) for x, y, z in first.coordinates],
    })
    before = before.model_copy(update={"conformers": [first, second]})
    retained = [index for index, atom in enumerate(before.atoms) if atom.id != 13]
    assert before.atoms[12].element == "H"

    result = RdkitLigandEditor().remove_hydrogens(before, [13])

    assert result.deleted_atom_ids == (13,)
    assert result.changed_atom_ids == (6,)
    assert result.structure.atoms == [before.atoms[index] for index in retained]
    assert e_bond in result.structure.bonds
    assert result.structure.active_conformer_id == before.active_conformer_id
    for actual, expected in zip(result.structure.conformers, before.conformers, strict=True):
        assert (actual.id, actual.name) == (expected.id, expected.name)
        assert actual.coordinates == [expected.coordinates[index] for index in retained]
    assert not any(w.code == "model_stereo_unassigned" for w in result.warnings)
    assert not any(w.code == "model_stereo_unassigned" for w in result.structure.warnings)


def test_defining_hydrogen_removal_retires_tetrahedral_intent_and_reports_its_center() -> None:
    before = ligand("F[C@H](Cl)Br", explicit_hydrogens=True)
    assert before.atoms[1].stereo in {"TETRAHEDRAL_CW", "TETRAHEDRAL_CCW"}
    assert before.atoms[4].element == "H"
    result = RdkitLigandEditor().remove_hydrogens(before, [5])

    assert result.deleted_atom_ids == (5,)
    assert result.changed_atom_ids == (2,)
    assert result.structure.atoms[1].stereo is None
    assert result.structure.active_coordinates == before.active_coordinates[:4]
    assert any(w.code == "model_stereo_unassigned" for w in result.warnings)


@pytest.mark.parametrize(
    "uncertainty", ["conflicting conformer", "missing coordinates", "unknown charge", "defining H"]
)
def test_hydrogen_removal_retains_warning_for_unverified_alkene_stereo(uncertainty: str) -> None:
    before = ligand("F/C=C/CCC", explicit_hydrogens=True)
    assert before.bonds[1].stereo == "E"
    explicit_hydrogen = 13
    if uncertainty == "conflicting conformer":
        opposite = ligand(r"F/C=C\CCC", explicit_hydrogens=True)
        assert opposite.bonds[1].stereo == "Z"
        before = before.model_copy(update={
            "conformers": [*before.conformers, opposite.conformers[0].model_copy(update={"id": 9})],
        })
    elif uncertainty == "missing coordinates":
        before = before.model_copy(update={
            "source": before.source.model_copy(update={"facts": {"missing_coordinates": True}}),
        })
    elif uncertainty == "unknown charge":
        before = before.model_copy(update={
            "atoms": [
                before.atoms[0].model_copy(update={"formal_charge": None}), *before.atoms[1:],
            ],
        })
    else:
        explicit_hydrogen = 7
    result = RdkitLigandEditor().remove_hydrogens(before, [explicit_hydrogen])

    assert result.deleted_atom_ids == (explicit_hydrogen,)
    assert result.structure.bonds[1].stereo is None
    assert result.structure.source == before.source
    assert any(w.code == "model_stereo_unassigned" for w in result.warnings)
    assert any(w.code == "model_stereo_unassigned" for w in result.structure.warnings)


def test_hydrogen_removal_requires_a_ligand_entry() -> None:
    before = ligand("CC", explicit_hydrogens=True).model_copy(update={"structure_type": "complex"})
    with pytest.raises(InvalidLigandEditError, match="requires a ligand entry"):
        RdkitLigandEditor().remove_hydrogens(before)


def test_cleanup_reports_wedged_mdl_orientation_unavailable_from_coordinates() -> None:
    block = b"""Wedged 2D example
                    2D

  4  3  0  0  0  0  0  0  0  0999 V2000
    1.2990    0.7500    0.0000 F   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2990    0.7500    0.0000 Cl  0  0  0  0  0  0  0  0  0  0  0  0
    0.0000   -1.5000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0
  2  1  1  1
  2  3  1  0
  2  4  1  0
M  END
"""
    before, = MolAdapter().parse(block, "wedged.mol").structures
    assert before.atoms[1].stereo in {"TETRAHEDRAL_CW", "TETRAHEDRAL_CCW"}
    assert len(set(before.active_coordinates)) == 4
    assert all(z == 0 for _, _, z in before.active_coordinates)
    original = before.to_bytes()
    with pytest.raises(
        InvalidLigandEditError, match="do not establish an orientation for supplied tetrahedral"
    ):
        RdkitLigandEditor().cleanup(before, force_field="auto", max_iterations=10)
    assert before.to_bytes() == original


def test_rotatable_bond_requires_exact_nonterminal_component() -> None:
    editor = RdkitLigandEditor()
    butane = ligand("CCCC")
    central = next(
        bond
        for bond in butane.bonds
        if {bond.atom_1_id, bond.atom_2_id} == {2, 3}
    )
    before = list(butane.active_coordinates)
    rotated = editor.rotate_bond(
        butane,
        bond_id=central.id,
        movable_atom_ids=[3, 4],
        angle_degrees=60,
    )
    assert rotated.changed_atom_ids == (3, 4)
    assert rotated.structure.active_coordinates[3] != pytest.approx(before[3])

    terminal = next(bond for bond in butane.bonds if 1 in {bond.atom_1_id, bond.atom_2_id})
    with pytest.raises(InvalidLigandEditError, match="Terminal"):
        editor.rotate_bond(
            butane,
            bond_id=terminal.id,
            movable_atom_ids=[1],
            angle_degrees=30,
        )
    with pytest.raises(InvalidLigandEditError, match="exactly one side"):
        editor.rotate_bond(
            butane,
            bond_id=central.id,
            movable_atom_ids=[4],
            angle_degrees=30,
        )

    ring = ligand("C1CCCCC1")
    with pytest.raises(InvalidLigandEditError, match="Ring"):
        editor.rotate_bond(
            ring,
            bond_id=ring.bonds[0].id,
            movable_atom_ids=[1, 2, 3],
            angle_degrees=30,
        )


def test_stereo_change_is_reported_with_before_after_identity() -> None:
    editor = RdkitLigandEditor()
    chiral = ligand("F[C@](Cl)(Br)I")
    chlorine = next(atom for atom in chiral.atoms if atom.element == "Cl")
    result = editor.change_element(chiral, chlorine.id, "F")
    assert any(warning.code == "stereochemistry_changed" for warning in result.warnings)


def test_coordinate_cleanup_reports_force_field_and_parameter_failure() -> None:
    editor = RdkitLigandEditor()
    result = editor.cleanup(
        ligand("CCO"),
        force_field="auto",
        max_iterations=200,
    )
    assert result.force_field is not None
    assert result.force_field.force_field in {"MMFF", "UFF"}
    assert result.changed_atom_ids == (1, 2, 3)

    unsupported = ligand("[U]")
    with pytest.raises(InvalidLigandEditError, match="parameters are unavailable"):
        editor.cleanup(
            unsupported,
            force_field="mmff",
            max_iterations=20,
        )


def test_xyz_partial_chemistry_does_not_authorize_cleanup_or_torsion() -> None:
    editor = RdkitLigandEditor()
    (before,) = XyzAdapter().parse(
        b"5\nUnknown-order skeleton\nC 0 1 0\nC 1 0 0\nC 2.5 0 0\n"
        b"C 3.5 1 0\nH -0.9 1.2 0\n",
        "partial.xyz",
    ).structures
    original = before.to_bytes()
    central = next(
        b for b in before.bonds if {b.atom_1_id, b.atom_2_id} == {2, 3}
    )
    assert all(atom.formal_charge is None for atom in before.atoms)
    assert central.order is None

    with pytest.raises(InvalidLigandEditError, match="known formal charges"):
        editor.cleanup(before, force_field="auto", max_iterations=200, atom_ids=[1])
    with pytest.raises(InvalidLigandEditError, match="known formal charges"):
        editor.add_hydrogens(before, next_atom_id=6, next_bond_id=5, atom_ids=[1])
    with pytest.raises(InvalidLigandEditError, match="known order"):
        editor.rotate_bond(before, bond_id=central.id, movable_atom_ids=[3, 4], angle_degrees=60)
    assert before.to_bytes() == original

    removal = editor.remove_hydrogens(before, [5])
    assert removal.deleted_atom_ids == (5,)
    assert removal.structure.atoms == before.atoms[:-1]
    assert removal.structure.bonds == [
        b for b in before.bonds if 5 not in (b.atom_1_id, b.atom_2_id)
    ]
    assert "canonical_smiles" not in removal.structure.metadata
    assert all(atom.formal_charge is None for atom in removal.structure.atoms)
    assert all(bond.order is None for bond in removal.structure.bonds)


def test_only_explicit_assignments_replace_unknown_legacy_chemistry() -> None:
    editor = RdkitLigandEditor()
    (before,) = XyzAdapter().parse(
        b"3\nUnknown values\nC 0 0 0\nC 1.5 0 0\nO 2.9 0 0\n", "partial.xyz"
    ).structures
    first, second = before.bonds
    charge = editor.change_formal_charge(before, 1, 0).structure
    assert [atom.formal_charge for atom in charge.atoms] == [0, None, None]
    assert all(bond.order is None for bond in charge.bonds)
    order = editor.change_bond_order(charge, first.id, 1.0).structure
    assert order.bonds[0].order == 1.0
    assert order.bonds[1] == second
    assert "canonical_smiles" not in order.metadata


def test_cleanup_preserves_chemical_records_and_conformer_ids_for_a_selected_scope() -> None:
    editor = RdkitLigandEditor()
    molecule = Chem.AddHs(Chem.MolFromSmiles("F/C=C/Cl"))
    assert all_chem.EmbedMolecule(molecule, randomSeed=2026) == 0
    before = mol_to_normalized(
        molecule, filename="alkene.mol", format_name="mol", title="Alkene"
    )
    original_frame, = before.conformers
    extra = [(x + 3.0, y - 2.0, z + 1.0) for x, y, z in original_frame.coordinates]
    before = before.model_copy(update={
        "active_conformer_id": 20,
        "atoms": [
            atom.model_copy(update={"coordinates": xyz})
            for atom, xyz in zip(before.atoms, extra, strict=True)
        ],
        "conformers": [
            original_frame.model_copy(update={"id": 5}),
            Conformer(id=20, name="Offset", coordinates=extra),
        ],
    })
    assert any(b.stereo == "E" for b in before.bonds)

    edited = editor.cleanup(before, force_field="uff", max_iterations=50, atom_ids=[1]).structure
    assert edited.bonds == before.bonds
    assert edited.metadata == before.metadata
    assert edited.annotations == before.annotations
    assert edited.active_conformer_id == 20
    assert [frame.id for frame in edited.conformers] == [5, 20]
    assert [frame.name for frame in edited.conformers] == [c.name for c in before.conformers]
    for result, original in zip(edited.conformers, before.conformers, strict=True):
        assert result.coordinates[0] != original.coordinates[0]
        assert result.coordinates[1:] == original.coordinates[1:]
    assert edited.atoms[1:] == before.atoms[1:]
    assert edited.atoms[0].coordinates == edited.conformers[1].coordinates[0]


def test_cleanup_requires_observed_coordinates_and_a_nonempty_explicit_scope() -> None:
    editor = RdkitLigandEditor()
    before = ligand("CCO")
    missing = before.model_copy(update={"source": before.source.model_copy(
        update={"facts": {**before.source.facts, "missing_coordinates": True}},
    )})
    with pytest.raises(InvalidLigandEditError, match="available source coordinates"):
        editor.cleanup(missing, force_field="auto", max_iterations=20)
    with pytest.raises(InvalidLigandEditError, match="at least one atom"):
        editor.cleanup(before, force_field="auto", max_iterations=20, atom_ids=[])


def test_cleanup_refuses_preexisting_and_optimization_induced_stereo_conflicts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    editor = RdkitLigandEditor()
    before = ligand("F/C=C/Cl")
    opposite = ligand(r"F/C=C\Cl")
    assert [b.stereo for b in before.bonds if b.order == 2.0] == ["E"]
    assert [b.stereo for b in opposite.bonds if b.order == 2.0] == ["Z"]
    conflict = opposite.model_copy(update={"bonds": before.bonds})
    with pytest.raises(InvalidLigandEditError, match="E/Z intent"):
        editor.cleanup(conflict, force_field="uff", max_iterations=200)

    class InvertingField:
        def __init__(self, mol: Any, conf_id: int) -> None:
            self.frame = mol.GetConformer(conf_id)

        def AddFixedPoint(self, _index: int) -> None:
            pass

        def Initialize(self) -> None:
            pass

        def Minimize(self, *, maxIts: int) -> int:
            assert maxIts == 200
            for index, point in enumerate(opposite.active_coordinates):
                self.frame.SetAtomPosition(index, point)
            return 0

    monkeypatch.setattr(
        all_chem, "UFFGetMoleculeForceField", lambda mol, confId: InvertingField(mol, confId)
    )
    unchanged = before.to_bytes()
    with pytest.raises(InvalidLigandEditError, match="E/Z intent"):
        editor.cleanup(before, force_field="uff", max_iterations=200)
    assert before.to_bytes() == unchanged


def test_cleanup_uses_real_uff_fallback_only_when_auto_is_requested() -> None:
    editor = RdkitLigandEditor()
    mol = Chem.AddHs(Chem.MolFromSmiles("B(O)O"))
    assert all_chem.EmbedMolecule(mol, randomSeed=2026) == 0
    before = mol_to_normalized(mol, filename="borane.mol", format_name="mol", title="Fallback")
    with pytest.raises(InvalidLigandEditError, match="MMFF parameters are unavailable"):
        editor.cleanup(before, force_field="mmff", max_iterations=200, atom_ids=[1])
    auto = editor.cleanup(before, force_field="auto", max_iterations=200, atom_ids=[1])
    uff = editor.cleanup(before, force_field="uff", max_iterations=200, atom_ids=[1])
    assert auto.force_field is not None and auto.force_field.force_field == "UFF"
    assert auto.force_field == uff.force_field
    assert {warning.code for warning in auto.warnings} == {
        *[warning.code for warning in uff.warnings], "force_field_fallback",
    }
    assert auto.structure.active_coordinates == uff.structure.active_coordinates
    assert auto.structure.active_coordinates[1:] == before.active_coordinates[1:]


def test_addition_validates_elements_coordinates_and_monotonic_ids() -> None:
    editor = RdkitLigandEditor()
    structure = ligand("CC")
    with pytest.raises(InvalidLigandEditError, match="new and positive"):
        editor.add_atom(
            structure,
            atom_id=1,
            element="O",
            coordinates=(0.0, 0.0, 0.0),
        )
    with pytest.raises(InvalidLigandEditError, match="Unknown chemical element"):
        editor.add_atom(
            structure,
            atom_id=3,
            element="NotAnElement",
            coordinates=(0.0, 0.0, 0.0),
        )
    with pytest.raises(InvalidLigandEditError, match="finite"):
        editor.add_atom(
            structure,
            atom_id=3,
            element="O",
            coordinates=(float("nan"), 0.0, 0.0),
        )


def test_normalized_structure_coordinates_follow_list_order_not_id_minus_one() -> None:
    structure = ligand("CC")
    atoms = [
        structure.atoms[0],
        Atom(
            id=7,
            name="C7",
            element="C",
            coordinates=structure.atoms[1].coordinates,
            source_index=1,
        ),
    ]
    gapped = structure.model_copy(
        update={
            "atoms": atoms,
            "bonds": [
                structure.bonds[0].model_copy(
                    update={"atom_1_id": 1, "atom_2_id": 7}
                )
            ],
            "conformers": [
                Conformer(
                    id=1,
                    name="Active",
                    coordinates=[atom.coordinates for atom in atoms],
                )
            ],
        }
    )
    assert [atom.id for atom in gapped.atoms] == [1, 7]
