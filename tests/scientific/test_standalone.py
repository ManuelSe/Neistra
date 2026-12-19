"""Independent structures and stereochemical controls for isolated calculations."""

from pathlib import Path

import pytest
from neistra_core.adapters.macromolecular import MmcifAdapter, PdbAdapter
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.editing.model import DirectMolecularEditor, ModelElement, ModelFragmentAdd
from neistra_core.ligands.standalone import Boundary, standalone
from neistra_core.molecular import InferenceRecord, NormalizedStructureV1
from neistra_core.retained_chemistry import with_evidence
from rdkit import Chem
from rdkit.Chem import rdMolDescriptors

FIXTURES = Path(__file__).parents[1] / "fixtures"


def _model(smiles: str) -> NormalizedStructureV1:
    return mol_to_normalized(Chem.MolFromSmiles(smiles), filename="control.sdf", format_name="sdf")


def _separate(s: NormalizedStructureV1, ids: list[int]) -> None:
    if len(s.atoms) == len(ids):
        return
    s.residues.append(
        s.residues[0].model_copy(update={"id": 3, "name": "CYS", "component_type": "polymer"})
    )
    for n, a in enumerate(s.atoms):
        if a.id not in ids:
            s.atoms[n] = a.model_copy(update={"residue_id": 3})


@pytest.mark.parametrize(
    ("smiles", "ids", "expected", "cuts"),
    [
        ("CSCCO", [3, 4, 5], "CCO", 1),
        ("CSCCSC", [3, 4], "CC", 2),
        ("C[N+](C)(C)C", [2, 3, 4, 5], "C[NH+](C)C", 1),
        ("CCO", [1, 2, 3], "CCO", 0),
    ],
)
def test_controls(smiles: str, ids: list[int], expected: str, cuts: int) -> None:
    s = _model(smiles)
    _separate(s, ids)
    stored = s.to_bytes()
    result = standalone(s, ids, None)
    assert result.reason is None
    assert result.input_hash == standalone(s, ids[::-1], None).input_hash
    assert result.provenance == ("standalone_capped" if cuts else "working_current")
    assert result.atom_ids == tuple(ids)
    assert result.molecule.GetNumAtoms() == len(ids)
    assert sum(b.cap_count for b in result.boundaries) == cuts
    assert Chem.MolToSmiles(result.molecule) == Chem.MolToSmiles(Chem.MolFromSmiles(expected))
    assert s.to_bytes() == stored


def test_explicit_multi_residue_and_internal_metal() -> None:
    s = _model("CSCCO")
    assert standalone(s, [3, 4, 5], None).reason == "standalone_incomplete_residue"
    _separate(s, [3, 4, 5])
    s.residues.append(s.residues[0].model_copy(update={"id": 2, "insertion_code": "A"}))
    s.atoms[-1] = s.atoms[-1].model_copy(update={"residue_id": 2})
    result = standalone(s, [3, 4, 5], None)
    assert Chem.MolToSmiles(result.molecule) == "CCO"
    assert result.boundaries == (Boundary(2, 3, 2, "capped", 1),)
    metal = _model("C[Mg]Cl")
    internal = standalone(metal, [1, 2, 3], None)
    assert internal.boundaries == ()
    assert [a.GetSymbol() for a in internal.molecule.GetAtoms()] == ["C", "Mg", "Cl"]
    assert internal.molecule.GetNumBonds() == 2
    _separate(metal, [1])
    assert standalone(metal, [1], None).reason == "standalone_boundary_unresolved"


@pytest.mark.parametrize("order", [2.0, 3.0, None])
def test_ambiguous_boundary(order: float | None) -> None:
    s = _model("CSCCO")
    _separate(s, [3, 4, 5])
    s.bonds[1] = s.bonds[1].model_copy(update={"order": order})
    result = standalone(s, [3, 4, 5], None)
    assert result.molecule is None and result.reason == "standalone_boundary_unresolved"
    assert result.boundaries == (Boundary(2, 3, 2, "unresolved"),)


def test_cysteine_mov_single_cap_preserves_stereo_and_atom_mapping() -> None:
    raw = (FIXTURES / "complex/6oim.cif").read_bytes()
    s = MmcifAdapter().parse(raw, "6oim.cif").structures[0]
    ids = [a.id for a in s.atoms if a.residue_id == 170]
    result = standalone(s, ids, raw)
    assert result.reason is None and result.provenance == "standalone_capped"
    assert result.boundaries == (Boundary(1, 1373, 93, "capped", 1),)
    assert rdMolDescriptors.CalcMolFormula(result.molecule) == "C30H32F2N6O3"
    assert result.molecule.GetAtomWithIdx(ids.index(1373)).GetTotalNumHs() == 3
    assert result.molecule.GetAtomWithIdx(ids.index(1367)).GetProp("_CIPCode") == "S"
    assert any(f.source == "template" and f.atom_ids == (1372, 1373) for f in result.facts)
    s.metadata["neistra_modeling"] = {"excluded_bonds": [[1372, 1373]]}
    assert standalone(s, ids, raw).reason == "ccd_current_bond_removed"


@pytest.fixture(scope="module")
def pn0() -> tuple[bytes, NormalizedStructureV1]:
    raw = (FIXTURES / "hydrogens/3tda-prepared.pdb").read_bytes()
    s = PdbAdapter().parse(raw, "3tda-prepared.pdb").structures[0]
    return raw, with_evidence(s, raw, [7494])


@pytest.mark.parametrize(
    ("target", "fragment", "c1"), [(7494, False, "S"), (7494, True, "S"), (7485, False, "R")]
)
def test_edited_pn0(
    pn0: tuple[bytes, NormalizedStructureV1], target: int, fragment: bool, c1: str
) -> None:
    raw, s = pn0
    edit = DirectMolecularEditor().edit(
        s,
        [target],
        ModelFragmentAdd(operation="fragment.attach", fragment="methyl")
        if fragment
        else ModelElement(operation="atom.element", element="C"),
        next_atom_id=s.atoms[-1].id + 1,
        next_bond_id=s.bonds[-1].id + 1,
        hydrogen_policy="automatic",
    )
    current = edit.edit.structure
    ids = [a.id for a in current.atoms if a.residue_id == 471]
    result = standalone(current, ids, raw)
    assert result.reason is None and result.provenance == "standalone_coordinated"
    assert result.boundaries == (Boundary(88, 7470, 7417, "coordination"),)
    assert len(result.atom_ids) == result.molecule.GetNumAtoms() == 52
    assert rdMolDescriptors.CalcMolFormula(result.molecule) == "C19H23N3O5S2"
    assert {
        ids[a.GetIdx()]: a.GetProp("_CIPCode")
        for a in result.molecule.GetAtoms()
        if a.HasProp("_CIPCode")
    } == {7461: c1, 7462: "S"}
    expected = "CC[C@]1(C)SCCN([C@H]1C(=O)NO)S(=O)(=O)c2ccc(Oc3ccncc3)cc2"
    if c1 == "R":
        expected = expected.replace("[C@]", "[C@@]")
    assert Chem.MolToSmiles(Chem.RemoveHs(result.molecule)) == Chem.MolToSmiles(
        Chem.MolFromSmiles(expected)
    )


def test_reflection_across_frames(pn0: tuple[bytes, NormalizedStructureV1]) -> None:
    _, s = pn0
    frame = s.conformers[0]
    mirror = frame.model_copy(
        update={"id": 2, "coordinates": [(-x, y, z) for x, y, z in frame.coordinates]}
    )
    changed = s.model_copy(update={"conformers": [frame, mirror]})
    ids = [a.id for a in s.atoms if a.residue_id == 471]
    assert standalone(changed, ids, None).reason == "standalone_conformer_stereo_conflict"


def test_legacy_substitution_and_site_specific_hydrogen_intent(
    pn0: tuple[bytes, NormalizedStructureV1],
) -> None:
    raw, s = pn0
    original = s.model_copy(
        update={"metadata": {k: v for k, v in s.metadata.items() if k != "neistra_retained"}}
    )
    legacy = (
        DirectMolecularEditor()
        .edit(
            original,
            [7494],
            ModelElement(operation="atom.element", element="C"),
            next_atom_id=s.atoms[-1].id + 1,
            next_bond_id=s.bonds[-1].id + 1,
            hydrogen_policy="preserve",
        )
        .edit.structure
    )
    ids = [a.id for a in legacy.atoms if a.residue_id == 471]
    assert len(ids) == 49
    unaffected = InferenceRecord(code="model_hydrogen_deleted", atom_ids=[1], message="Other site")
    legacy = legacy.model_copy(update={"inferences": [*legacy.inferences, unaffected]})
    result = standalone(legacy, ids, raw)
    assert result.reason is None
    assert rdMolDescriptors.CalcMolFormula(result.molecule) == "C19H23N3O5S2"
    assert [(f.atom_ids, f.value) for f in result.facts if f.field == "hydrogen_count"] == [
        ((7494,), 3)
    ]
    legacy.inferences.append(unaffected.model_copy(update={"atom_ids": [7494]}))
    assert standalone(legacy, ids, raw).molecule is None
