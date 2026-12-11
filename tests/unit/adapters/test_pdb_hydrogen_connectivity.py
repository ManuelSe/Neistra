from __future__ import annotations

import hashlib
from collections import Counter
from pathlib import Path

import pytest
from neistra_core.adapters.base import ImportOptions
from neistra_core.adapters.macromolecular import PdbAdapter
from neistra_core.molecular import NormalizedStructureV1
from rdkit import Chem
from rdkit.Chem import AllChem

PREPARED_3TDA = Path(__file__).parents[2] / "fixtures/hydrogens/3tda-prepared.pdb"


def parse(data: bytes, *, infer: bool = True) -> NormalizedStructureV1:
    return PdbAdapter().parse(data, "protein.pdb", ImportOptions(infer_bonds=infer)).structures[0]


def hydrogen_parents(structure: NormalizedStructureV1) -> list[tuple[int, int]]:
    atoms = {atom.id: atom for atom in structure.atoms}
    return sorted(
        (h.source_index + 1, parent.source_index + 1)
        for bond in structure.bonds
        for h, parent in (
            (atoms[bond.atom_1_id], atoms[bond.atom_2_id]),
            (atoms[bond.atom_2_id], atoms[bond.atom_1_id]),
        )
        if h.element in {"H", "D"} and parent.element not in {"H", "D"}
    )


def test_prepared_3tda_recovers_every_parent_and_preserves_source_facts():
    data = PREPARED_3TDA.read_bytes()
    explicit = parse(data, infer=False)
    repaired = parse(data)
    assert len(repaired.atoms) == 7522
    assert repaired.atoms == explicit.atoms
    assert repaired.residues == explicit.residues
    assert repaired.conformers == explicit.conformers
    assert repaired.annotations == explicit.annotations
    assert repaired.source == explicit.source
    assert len(explicit.bonds) == 155
    assert repaired.bonds[:155] == explicit.bonds
    assert len(hydrogen_parents(explicit)) == 68
    parents = hydrogen_parents(repaired)
    assert Counter(h for h, _ in parents) == {
        atom.source_index + 1: 1 for atom in repaired.atoms if atom.element == "H"
    }
    # Independent OpenMM PDBFile topology checked against fixed-column coordinates.
    digest = hashlib.sha256("".join(f"{h},{p}\n" for h, p in parents).encode()).hexdigest()
    assert digest == "a1a8ddc2c3aaea2533bacd2d5d2bed89e0b9067394b8ad9e87fe28e5f5f1e304"
    assert (7363, 7352) in parents  # Supplied terminal linkage.
    assert len(parents) == 3751
    provenance = repaired.inferences[-1]
    assert provenance.code == "pdb_hydrogen_connectivity_v1"
    assert len(provenance.bond_ids) == 3683
    inferred_ids = set(provenance.bond_ids)
    inferred = [bond for bond in repaired.bonds if bond.id in inferred_ids]
    assert all(bond.inferred and bond.order is None for bond in inferred)
    assert not any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


def test_rdkit_pdb_export_with_generic_hydrogen_names_matches_pre_export_graph():
    molecule = Chem.AddHs(Chem.MolFromSequence("AGST"), addResidueInfo=True)
    assert AllChem.EmbedMolecule(molecule, randomSeed=82) == 0
    pdb = Chem.MolToPDBBlock(molecule, flavor=2).encode()
    assert not hydrogen_parents(parse(pdb, infer=False))
    expected = sorted(
        (h.GetIdx() + 1, h.GetNeighbors()[0].GetIdx() + 1)
        for h in molecule.GetAtoms() if h.GetAtomicNum() == 1
    )
    assert len(expected) == 22
    assert hydrogen_parents(parse(pdb)) == expected


def site(
    serial: int,
    name: str,
    element: str,
    x: float,
    alt: str = " ",
    *,
    residue: str = "ALA",
    number: int = 1,
) -> str:
    return (
        f"ATOM  {serial:5d} {name:^4}{alt}{residue} A{number:4d}    "
        f"{x:8.3f}{0.:8.3f}{0.:8.3f}{1.:6.2f}{0.:6.2f}          {element:>2s}  "
    )


def pdb(*records: str) -> bytes:
    return ("\n".join((*records, "END")) + "\n").encode()


@pytest.mark.parametrize(("name", "element"), [("HB2", "H"), ("2HB", "H"), ("2DB", "D")])
def test_name_conventions_keep_atom_identity_and_do_not_replace_explicit_edges(name, element):
    source = pdb(
        site(1, "N", "N", 0.0),
        site(2, "CB", "C", 3.0),
        site(3, name, element, 4.09),
        site(4, "H", "H", 1.01),
        "CONECT    1    4",
    )
    explicit = parse(source, infer=False)
    repaired = parse(source)
    assert repaired.atoms == explicit.atoms
    assert repaired.atoms[2].element == element
    assert repaired.bonds[0] == explicit.bonds[0]
    assert hydrogen_parents(repaired) == [(3, 2), (4, 1)]
    assert hydrogen_parents(explicit) == [(4, 1)]


def test_alternate_locations_match_or_use_shared_parent_but_never_cross():
    repaired = parse(pdb(
        site(1, "N", "N", 0.0),
        site(2, "CB", "C", 5.0, "A"),
        site(3, "CB", "C", 5.4, "B"),
        site(4, "HB1", "H", 3.91, "A"),
        site(5, "HB1", "H", 6.49, "B"),
        site(6, "H", "H", 1.01, "A"),
        site(7, "HB2", "H", 6.09),          # A/B parent, H shared.
        site(8, "HB3", "H", 6.49, "A"),     # Only a plausible B parent.
    ))
    assert hydrogen_parents(repaired) == [(4, 2), (5, 3), (6, 1)]
    warning = next(w for w in repaired.warnings if w.code == "pdb_hydrogen_parent_unresolved")
    assert "2 protein hydrogen" in warning.message


def test_models_must_agree_and_ambiguity_has_no_nearest_atom_tiebreaker():
    model_1 = [site(1, "CA", "C", 0.0), site(2, "CB", "C", 3.0), site(3, "H7", "H", 1.08)]
    model_switch = [*model_1[:2], site(3, "H7", "H", 1.92)]
    model_ambiguous = [model_1[0], site(2, "CB", "C", 2.22), model_1[2]]
    for model_2 in (model_switch, model_ambiguous):
        repaired = parse(pdb("MODEL        1", *model_1, "ENDMDL",
                             "MODEL        2", *model_2, "ENDMDL"))
        assert len(repaired.conformers) == 2
        assert not hydrogen_parents(repaired)
        assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


def test_parent_candidates_respect_residue_boundary_and_site_capacity():
    repaired = parse(pdb(
        site(1, "CA", "C", 0.0),
        site(2, "HA", "H", 1.09),
        site(3, "H7", "H", -1.09),  # This would exceed the ALA CA site's capacity.
        site(4, "CB", "C", 5.0),
        site(5, "HB1", "H", 6.09, number=2),  # Nearest eligible parent is in another residue.
        site(6, "C", "C", 10.0),
        site(7, "H9", "H", 11.09),  # Carbonyl C is never a fallback parent.
    ))
    assert not hydrogen_parents(repaired)
    warning = next(w for w in repaired.warnings if w.code == "pdb_hydrogen_parent_unresolved")
    assert "4 protein hydrogen" in warning.message


def test_suspect_explicit_contact_is_reported_without_asserting_a_second_parent():
    data = pdb(
        site(1, "N", "N", 0.0),
        site(2, "H", "H", 1.01),
        site(3, "O", "O", 2.91, number=2),
        "CONECT    2    3",
    )
    explicit = parse(data, infer=False)
    repaired = parse(data)
    assert repaired.bonds[0] == explicit.bonds[0]
    assert hydrogen_parents(repaired) == [(2, 3)]
    assert any(w.code == "pdb_hydrogen_connectivity_suspect" for w in repaired.warnings)


def test_unknown_name_near_both_supported_and_unsupported_sites_remains_unresolved():
    repaired = parse(pdb(
        site(1, "CA", "C", 0.0),
        site(2, "O", "O", 2.10),
        site(3, "H7", "H", 1.09),
    ))
    assert not hydrogen_parents(repaired)
    assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


def test_shared_parent_capacity_is_checked_per_alternate_population():
    repaired = parse(pdb(
        site(1, "CA", "C", 0.0),
        site(2, "HA", "H", 1.09, "A"),
        site(3, "HA", "H", 1.10, "B"),
    ))
    assert hydrogen_parents(repaired) == [(2, 1), (3, 1)]


def test_nonstandard_residue_reports_missing_parent_and_preserves_supplied_parent():
    repaired = parse(pdb(
        site(1, "CA", "C", 0.0, residue="MSE"),
        site(2, "HA", "H", 1.09, residue="MSE"),
        site(3, "CB", "C", 3.0, residue="MSE"),
        site(4, "HB1", "H", 4.09, residue="MSE"),
        "CONECT    1    2",
    ))
    assert hydrogen_parents(repaired) == [(2, 1)]
    assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


def test_oversized_local_inventory_warns_without_discarding_atoms():
    damaged = [
        site(serial, f"C{serial}", "C", 100.0 + serial)
        for serial in range(3, 36)
    ]
    repaired = parse(pdb(site(1, "CA", "C", 0.0), site(2, "HA", "H", 1.09), *damaged))
    assert len(repaired.atoms) == 35
    assert not hydrogen_parents(repaired)
    assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


@pytest.mark.parametrize(
    ("residue", "parent", "hydrogen"),
    [("ILE", "CD", "HD1"), ("SER", "OG1", "HG"), ("ALA", "OT2", "HXT")],
)
def test_common_heavy_site_aliases_keep_source_labels(residue, parent, hydrogen):
    repaired = parse(pdb(
        site(1, parent, parent[0], 0.0, residue=residue),
        site(2, hydrogen, "H", 1.09, residue=residue),
    ))
    assert [atom.name for atom in repaired.atoms] == [parent, hydrogen]
    assert hydrogen_parents(repaired) == [(2, 1)]


def test_internal_proline_keeps_internal_n_capacity_when_heavy_inference_skips_altloc():
    data = pdb(
        site(1, "C", "C", -1.34),
        site(2, "N", "N", 0.0, residue="PRO", number=2),
        site(3, "CB", "C", 4.0, "A", residue="PRO", number=2),
        site(4, "H2", "H", 1.01, residue="PRO", number=2),
        site(5, "H3", "H", -1.01, residue="PRO", number=2),
    )
    assert not hydrogen_parents(parse(data))
    terminal = data.replace(b"\nATOM      2", b"\nTER\nATOM      2")
    assert hydrogen_parents(parse(terminal)) == [(4, 2), (5, 2)]


def test_supplied_crosslink_can_occupy_a_hydrogen_attachment_site():
    repaired = parse(pdb(
        site(1, "CB", "C", -1.43, residue="SER"),
        site(2, "OG", "O", 0.0, residue="SER"),
        site(3, "HG", "H", 0.96, residue="SER"),
        site(4, "P", "P", 1.58, residue="PO4", number=2),
        "CONECT    2    4",
    ))
    assert not hydrogen_parents(repaired)
    assert any(
        {bond.atom_1_id, bond.atom_2_id} == {2, 4} and not bond.inferred
        for bond in repaired.bonds
    )
    assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


def test_unknown_residue_in_peptide_entity_warns_without_assigning_parent():
    serial = 0
    records = []
    for number, residue in enumerate(("ALA", "HIE", "GLY"), start=1):
        for name, element, x in (
            ("N", "N", 0.0), ("CA", "C", 1.43), ("C", "C", 2.95), ("O", "O", 3.9)
        ):
            serial += 1
            records.append(site(serial, name, element, x + 4.28 * number,
                                residue=residue, number=number))
        if residue == "HIE":
            serial += 1
            records.append(site(serial, "H", "H", 4.28 * number + 1.01,
                                residue=residue, number=number))
    repaired = parse(pdb(*records, "TER"))
    assert repaired.residues[1].source_polymer_type == "peptide_l"
    assert not hydrogen_parents(repaired)
    assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)


@pytest.mark.parametrize(
    "model_breaks", [(True, False), (False, True), (True, True), (False, False)]
)
def test_extra_n_terminal_capacity_requires_a_consistent_ter_boundary(model_breaks):
    records = []
    for model_number, terminated in enumerate(model_breaks, start=1):
        records.extend([f"MODEL     {model_number:4d}", site(1, "C", "C", -1.34)])
        if terminated:
            records.append("TER")
        records.extend([
            site(2, "N", "N", 0.0, residue="PRO", number=2),
            site(3, "CB", "C", 4.0, "A", residue="PRO", number=2),
            site(4, "H2", "H", 1.01, residue="PRO", number=2),
            site(5, "H3", "H", -1.01, residue="PRO", number=2),
            "ENDMDL",
        ])
    repaired = parse(pdb(*records))
    assert len(repaired.conformers) == 2
    if all(model_breaks):
        assert hydrogen_parents(repaired) == [(4, 2), (5, 2)]
    else:
        assert not hydrogen_parents(repaired)
        assert any(w.code == "pdb_hydrogen_parent_unresolved" for w in repaired.warnings)
