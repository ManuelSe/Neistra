from __future__ import annotations

import pytest
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.ligands.models import LigandInventoryV1
from neistra_core.ligands.reconcile import select_candidate
from neistra_core.molecular import Bond

from tests.scientific.test_ligand_instances import cif
from tests.scientific.test_ligand_source_boundaries import parsed

_CONNECTION = b"""loop_
_struct_conn.id
_struct_conn.conn_type_id
_struct_conn.ptnr1_label_asym_id
_struct_conn.ptnr1_label_comp_id
_struct_conn.ptnr1_label_seq_id
_struct_conn.ptnr1_label_atom_id
_struct_conn.ptnr1_auth_asym_id
_struct_conn.ptnr1_auth_seq_id
_struct_conn.ptnr1_symmetry
_struct_conn.ptnr2_label_asym_id
_struct_conn.ptnr2_label_comp_id
_struct_conn.ptnr2_label_seq_id
_struct_conn.ptnr2_label_atom_id
_struct_conn.ptnr2_auth_asym_id
_struct_conn.ptnr2_auth_seq_id
_struct_conn.ptnr2_symmetry
link covale B LIG . O1 B 7 1_555 C LIG . C1 C 7 1_555
"""


def _manual(inventory: LigandInventoryV1) -> list[list[int]]:
    return [
        c.atom_ids for c in inventory.candidates if "manual_boundary_correction" in c.reason_codes
    ]


def test_typed_order_unknown_covalent_link_joins_complete_units() -> None:
    original = cif(repeated=True) + _CONNECTION
    structure = parsed(original)
    assert structure.bonds == [Bond(id=1, atom_1_id=3, atom_2_id=4)]
    inventory = resolve_candidates(structure, original_bytes=original)
    assert _manual(inventory) == [[2, 3, 4, 5]]
    assert inventory.automatic_candidate is None
    (correction,) = [candidate for candidate in inventory.candidates if candidate.selectable]
    assert correction.boundary_status == "source_instance"
    assert not correction.potential_ligand
    assert correction.residue_ids == [2, 3]
    assert [loc.chain_name for loc in correction.locations] == ["B", "C"]
    assert correction.heavy_atom_count == 4
    assert len(correction.component_ids) == 2
    assert correction.formal_charge is None
    assert len({c.candidate_key for c in inventory.candidates}) == 4
    assert inventory == resolve_candidates(structure, original_bytes=original)
    assert select_candidate(inventory, correction.candidate_key, "test").atom_ids == [2, 3, 4, 5]
    with pytest.raises(ValueError):
        select_candidate(
            inventory, correction.candidate_key, "test", origin="automatic_single_candidate"
        )
    for candidate in inventory.candidates:
        if candidate != correction:
            with pytest.raises(ValueError):
                select_candidate(inventory, candidate.candidate_key, "test")


def test_verified_nonpolymer_in_misclassified_polymer_component_is_still_a_whole_unit() -> None:
    # A normalized polymer classification incorrectly groups the ligand with chain A.
    # Preserve the actual source residue and chain partitions.
    original = cif().replace(b"7 B ", b"7 A ")
    source = parsed(original)
    first, second = source.residues
    wrong = second.model_copy(
        update={
            "source_subchain_id": first.source_subchain_id,
            "source_entity_type": "polymer",
            "source_polymer_type": "peptide_l",
            "component_type": "polymer",
        }
    )
    structure = source.model_copy(update={"residues": [first, wrong]})
    inventory = resolve_candidates(structure, original_bytes=original)
    assert _manual(inventory) == [[2, 3]]
    grouped, correction = inventory.candidates
    assert not grouped.selectable and grouped.atom_ids == [1, 2, 3]
    assert grouped.component_ids == correction.component_ids
    assert correction.selectable and correction.residue_ids == [2]
    assert correction.locations[0].source_asym_id == "B"
    assert inventory.automatic_candidate is None
    assert not _manual(resolve_candidates(structure))


def test_unclassified_nonpolymer_can_be_selected_without_changing_original_classification() -> None:
    original = cif()
    source = parsed(original)
    first, second = source.residues
    ambiguous = second.model_copy(update={"source_entity_type": None, "component_type": "unknown"})
    structure = source.model_copy(update={"residues": [first, ambiguous]})
    inventory = resolve_candidates(structure, original_bytes=original)
    assert _manual(inventory) == [[2, 3]]
    _, legacy, correction = inventory.candidates
    assert legacy.atom_ids == correction.atom_ids
    assert legacy.candidate_key != correction.candidate_key
    assert legacy.reason_codes == ["source_boundary_unresolved"]
    assert not legacy.selectable and correction.selectable


@pytest.mark.parametrize(
    "case",
    [
        "polymer",
        "alternate",
        "conflict",
        "typed_conflict",
        "untyped",
        "inferred",
        "disconnected",
        "branched",
        "inconsistent",
        "explicit",
    ],
)
def test_manual_unions_require_connected_verified_nonpolymer_instances(case: str) -> None:
    original = cif(repeated=True)
    if case == "branched":
        original = original.replace(b"2 non-polymer", b"2 branched")
    if case in {"conflict", "typed_conflict"}:
        original += _CONNECTION + b"other hydrog B LIG . O1 B 7 1_555 C LIG . C1 C 7 1_555\n"
    if case == "alternate":
        original = original.replace(b"C C1 . LIG C", b"C C1 A LIG C")
    structure = parsed(original)
    bonds = [
        Bond(
            id=1,
            atom_1_id=3,
            atom_2_id=4,
            order=None if case in {"untyped", "typed_conflict"} else 1.0,
            inferred=case == "inferred",
        )
    ]
    if case == "polymer":
        bonds.append(Bond(id=2, atom_1_id=1, atom_2_id=5, order=1.0))
    if case == "disconnected":
        bonds = []
    if case == "inconsistent":
        original = original.replace(b"LIG C 2", b"LIG C 1")
    structure = structure.model_copy(update={"bonds": bonds})
    inventory = resolve_candidates(structure, original_bytes=original)
    if case == "polymer":
        (unit,) = [candidate for candidate in inventory.candidates if candidate.selectable]
        assert "verified_covalent_attachment" in unit.provenance
        assert _manual(inventory) == [[2, 3, 4, 5]]
        assert inventory.automatic_candidate is None
        return
    assert _manual(inventory) == ([[2, 3, 4, 5]] if case == "explicit" else [])
    if case == "disconnected":
        assert [c.atom_ids for c in inventory.candidates if c.selectable] == [[2, 3], [4, 5]]
    elif case != "explicit":
        assert not any(c.selectable for c in inventory.candidates)
