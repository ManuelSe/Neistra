"""Current ligand roles stay local, explicit-H-only and in the bound graph."""

from pathlib import Path

from neistra_core.adapters.macromolecular import PdbAdapter
from neistra_core.chemistry_intent import choose_charge, read_intent, store_intent
from neistra_core.editing.model import DirectMolecularEditor, ModelElement
from neistra_core.interaction_chemistry import type_sites
from neistra_core.interaction_source import interaction_source_evidence
from neistra_core.interactions import AnalysisInput, _sites, analyze_interactions
from neistra_core.retained_chemistry import with_evidence

from .test_interaction_source import INPUT, _load


def test_bound_substitution_retains_remote_roles_without_typing_coordinated_nitrogen() -> None:
    raw = (Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb").read_bytes()
    before = PdbAdapter().parse(raw, "3tda-prepared.pdb").structures[0]
    s = (
        DirectMolecularEditor()
        .edit(
            with_evidence(before, raw, [7494]),
            [7494],
            ModelElement(operation="atom.element", element="C"),
            hydrogen_policy="automatic",
            next_atom_id=before.atoms[-1].id + 1,
            next_bond_id=before.bonds[-1].id + 1,
        )
        .edit.structure
    )
    for unknown in (False, True):
        if unknown:
            intent = read_intent(s)
            s = s.model_copy(
                update={
                    "atoms": [
                        choose_charge(intent, a, None, False) if a.id == 7494 else a
                        for a in s.atoms
                    ]
                }
            )
            s = store_intent(s, intent)
        frozen = s.to_bytes()
        evidence = interaction_source_evidence(s, raw)
        assert evidence.working and 88 in evidence.connections.coordination
        data = AnalysisInput(INPUT, s, evidence)
        sites, warnings = _sites([data])
        typed = type_sites([data], sites, warnings)
        by_id = {site.atom.id: i for i, site in enumerate(sites)}
        assert sites[by_id[7470]].coordinated and by_id[7470] not in typed.acceptors
        assert typed.donors[by_id[7451]] == [by_id[7497]]
        assert typed.donors[by_id[7475]] == [by_id[7498]]
        assert any(w.code == "working_ligand_chemistry" and 7451 in w.atom_ids for w in warnings)
        assert (
            any(w.code == "unresolved_bound_sites" and 7494 in w.atom_ids for w in warnings)
            == unknown
        )
        assert s.to_bytes() == frozen


def test_capped_calculation_never_reaches_bound_typing() -> None:
    raw, s = _load("complex/6oim.cif")
    data = AnalysisInput(INPUT, s, interaction_source_evidence(s, raw))
    sites, warnings = _sites([data])
    typed = type_sites([data], sites, warnings)
    by_id = {site.atom.id: i for i, site in enumerate(sites)}
    assert by_id[1373] in sites[by_id[93]].neighbors
    assert by_id[1373] not in typed.donors
    records = analyze_interactions([data]).records
    assert not any(
        {93, 1373} <= {a.atom_id for group in row.participants for a in group} for row in records
    )
    assert all(a.atom_id in by_id for row in records for group in row.participants for a in group)


def test_attached_ligand_remote_donor_uses_real_hydrogen_only() -> None:
    from neistra_core.adapters.rdkit_common import mol_to_normalized
    from rdkit import Chem

    mol = Chem.AddHs(Chem.MolFromSmiles("CSCCCO"))
    view = Chem.Conformer(mol.GetNumAtoms())
    for i in range(mol.GetNumAtoms()):
        view.SetAtomPosition(i, (1.45 * i, 0.0, 0.0))
    mol.AddConformer(view)
    s = mol_to_normalized(mol, filename="adduct.sdf", format_name="sdf")
    sulfur_side = {1, 2} | {a.GetIdx() + 1 for a in mol.GetAtomWithIdx(0).GetNeighbors()}
    s.residues.append(
        s.residues[0].model_copy(update={"id": 2, "component_type": "polymer", "name": "CYS"})
    )
    s.atoms[:] = [
        a.model_copy(update={"residue_id": 2})
        if a.id in sulfur_side
        else a.model_copy(update={"formal_charge": None})
        for a in s.atoms
    ]
    evidence = interaction_source_evidence(s, None)
    data = AnalysisInput(INPUT, s, evidence)
    sites, warnings = _sites([data])
    chemistry = type_sites([data], sites, warnings)
    by_id = {site.atom.id: i for i, site in enumerate(sites)}
    assert by_id[2] in sites[by_id[3]].neighbors
    assert by_id[3] not in chemistry.typed
    assert chemistry.donors[by_id[6]] == [by_id[s.atoms[-1].id]]
    assert all(sites[n].atom.element == "H" for hs in chemistry.donors.values() for n in hs)
