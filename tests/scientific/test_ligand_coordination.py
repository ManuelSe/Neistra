from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from neistra_core.adapters.macromolecular import MmcifAdapter, PdbAdapter
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.ligands.chemistry import depict_qualified, prepare_chemistry
from neistra_core.ligands.models import LigandCandidateV1
from neistra_core.ligands.reconcile import reconcile_designation, select_candidate
from neistra_core.ligands.source_evidence import assess_connection_evidence
from neistra_core.molecular import Bond, NormalizedStructureV1
from rdkit import Chem

FIXTURES = Path(__file__).parents[1] / "fixtures"
# Published 3TDA struct_conn metalc1-3 and metalc5-8, mapped to prepared PDB serials.
PREPARED_METAL_PAIRS = {
    (3596, 7449),
    (3795, 7449),
    (3841, 7449),
    (6201, 7450),
    (6246, 7450),
    (6518, 7418),
    (7418, 7471),
}
PN0_FE = (7418, 7471)
AZM_ZN = (2087, 2098)


@pytest.fixture(scope="module")
def prepared_3tda() -> tuple[bytes, NormalizedStructureV1]:
    original = (FIXTURES / "hydrogens" / "3tda-prepared.pdb").read_bytes()
    return original, PdbAdapter().parse(original, "3tda-prepared.pdb").structures[0]


@pytest.fixture(scope="module")
def deposited_3hs4() -> tuple[bytes, NormalizedStructureV1]:
    original = (FIXTURES / "complex" / "3hs4.cif").read_bytes()
    return original, MmcifAdapter().parse(original, "3hs4.cif").structures[0]


def _serial_pairs(
    structure: NormalizedStructureV1,
    edge_ids: frozenset[int],
) -> set[tuple[int, int]]:
    serial = {atom.id: atom.source_index + 1 for atom in structure.atoms}
    return {
        (
            min(serial[bond.atom_1_id], serial[bond.atom_2_id]),
            max(serial[bond.atom_1_id], serial[bond.atom_2_id]),
        )
        for bond in structure.bonds
        if bond.id in edge_ids
    }


def _edge_at_serials(structure: NormalizedStructureV1, pair: tuple[int, int]) -> Bond:
    ids = {atom.id for atom in structure.atoms if atom.source_index + 1 in pair}
    assert len(ids) == 2
    edges = [bond for bond in structure.bonds if {bond.atom_1_id, bond.atom_2_id} == ids]
    assert len(edges) == 1
    return edges[0]


def _candidate(
    structure: NormalizedStructureV1,
    original: bytes,
    name: str,
    number: int,
) -> LigandCandidateV1:
    inventory = resolve_candidates(structure, original_bytes=original)
    candidates = [
        candidate
        for candidate in inventory.candidates
        if any(
            (location.residue_name, location.author_number, location.chain_name)
            == (name, number, "A")
            for location in candidate.locations
        )
    ]
    assert len(candidates) == 1
    return candidates[0]


def test_prepared_3tda_qualifies_seven_existing_local_coordination_edges(
    prepared_3tda: tuple[bytes, NormalizedStructureV1],
) -> None:
    original, structure = prepared_3tda
    frozen = structure.to_bytes()
    evidence = assess_connection_evidence(structure, original)
    assert _serial_pairs(structure, evidence.coordination) == PREPARED_METAL_PAIRS
    assert len(evidence.coordination) == 7
    assert not evidence.covalent
    assert structure.to_bytes() == frozen
    assert assess_connection_evidence(structure, None).coordination == frozenset()
    # Still parses the same PDB atoms and CONECT pairs, but this is unpinned input.
    modified_original = original.replace(b"\n", b"\nREMARK 999 TEST VARIANT\n", 1)
    assert not assess_connection_evidence(structure, modified_original).coordination
    assert not _candidate(structure, modified_original, "PN0", 503).selectable


@pytest.mark.parametrize(
    "change", ["source_index", "endpoint", "order", "aromatic", "id", "missing", "duplicate"],
)
def test_prepared_provenance_cannot_override_changed_current_link(
    prepared_3tda: tuple[bytes, NormalizedStructureV1], change: str,
) -> None:
    original, structure = prepared_3tda
    link = _edge_at_serials(structure, PN0_FE)
    update: dict[str, object] = {}
    if change == "source_index":
        update["atoms"] = [
            atom.model_copy(update={"source_index": 99999})
            if atom.source_index + 1 == 7471 else atom
            for atom in structure.atoms
        ]
    elif change == "endpoint":
        atom_by_serial = {atom.source_index + 1: atom.id for atom in structure.atoms}
        changed = link.model_copy(update={
            "atom_1_id": atom_by_serial[7418], "atom_2_id": atom_by_serial[7452],
        })
        update["bonds"] = [changed if bond.id == link.id else bond for bond in structure.bonds]
    elif change in {"order", "aromatic", "id"}:
        alteration = {
            "order": {"order": 1.0},
            "aromatic": {"aromatic": True},
            "id": {"id": structure.bonds[-1].id + 1},
        }[change]
        update["bonds"] = [
            bond.model_copy(update=alteration) if bond.id == link.id else bond
            for bond in structure.bonds
        ]
    elif change == "missing":
        update["bonds"] = [bond for bond in structure.bonds if bond.id != link.id]
    else:
        duplicate = link.model_copy(update={"id": structure.bonds[-1].id + 1})
        update["bonds"] = [*structure.bonds, duplicate]
    current = structure.model_copy(update=update)
    evidence = assess_connection_evidence(current, original)
    assert _serial_pairs(current, evidence.coordination) == PREPARED_METAL_PAIRS - {PN0_FE}
    assert not evidence.covalent
    if change != "missing":
        assert not _candidate(current, original, "PN0", 503).selectable


def test_prepared_pn0_has_attributed_reference_drawing_without_current_chemistry(
    prepared_3tda: tuple[bytes, NormalizedStructureV1],
) -> None:
    original, structure = prepared_3tda
    frozen = structure.to_bytes()
    candidate = _candidate(structure, original, "PN0", 503)
    assert candidate.selectable and candidate.potential_ligand
    assert candidate.heavy_atom_count == 28
    assert {atom.source_index + 1 for atom in structure.atoms if atom.id in candidate.atom_ids} == (
        set(range(7451, 7500))
    )

    context = prepare_chemistry(structure, original_bytes=original)
    evidence = assess_connection_evidence(structure, original)
    assert context.qualify(candidate.atom_ids).status == "unavailable"
    assert context.qualify_depiction(candidate.atom_ids).status == "unavailable"
    reference = context.qualify_depiction(candidate.atom_ids, coordination=evidence.coordination)
    assert reference.status == "qualified" and reference.input_hash
    assert reference.molecule is not None
    assert reference.provenance and "ccd" in reference.provenance.lower()
    assert "PN0" in reference.provenance
    assert (reference.formula, reference.molecular_weight, reference.formal_charge) == (None,) * 3
    # Independent stereospecific identifier published in the wwPDB PN0 dictionary record.
    assert Chem.MolToInchiKey(reference.molecule) == "YKPYIPVDTNNYCN-INIZCTEOSA-N"
    drawing = depict_qualified(reference)
    assert drawing.status == "ready" and drawing.svg and "<svg" in drawing.svg
    assert drawing.input_hash == reference.input_hash
    assert structure.to_bytes() == frozen


@pytest.mark.parametrize(
    "change", ["mirror", "hydrogen_orientation", "coordinate_basis", "charge", "bond_order",
               "heavy_edge", "hydrogen_edge"],
)
def test_conflicting_pn0_representation_leaves_designation_selectable(
    prepared_3tda: tuple[bytes, NormalizedStructureV1], change: str,
) -> None:
    original, structure = prepared_3tda
    candidate = _candidate(structure, original, "PN0", 503)
    update: dict[str, object] = {}
    if change == "mirror":
        # Reflect about the plane through N2. Distances within PN0 and the
        # N2-Fe link are preserved, while the C2 configuration is inverted.
        plane_x = next(
            atom.coordinates[0] for atom in structure.atoms if atom.source_index + 1 == 7471
        )
        members = set(candidate.atom_ids)

        def reflect(point: tuple[float, float, float]) -> tuple[float, float, float]:
            return 2 * plane_x - point[0], point[1], point[2]

        update["atoms"] = [
            atom.model_copy(update={"coordinates": reflect(atom.coordinates)})
            if atom.id in members else atom
            for atom in structure.atoms
        ]
        update["conformers"] = [
            conformer.model_copy(update={
                "coordinates": [
                    reflect(point) if atom.id in members else point
                    for atom, point in zip(structure.atoms, conformer.coordinates, strict=True)
                ],
            })
            for conformer in structure.conformers
        ]
    elif change in {"hydrogen_orientation", "coordinate_basis"}:
        # Reflect only C2's H across the face through N1, C1 and C16.
        sites = {atom.source_index + 1: atom for atom in structure.atoms}
        a, b, c = (np.asarray(sites[serial].coordinates) for serial in (7451, 7462, 7475))
        normal = np.cross(b - a, c - a)
        normal /= np.linalg.norm(normal)
        h = np.asarray(sites[7489].coordinates)
        reflected = h - 2 * np.dot(h - a, normal) * normal
        changed = tuple(float(axis) for axis in reflected)
        update["atoms"] = [
            atom.model_copy(update={"coordinates": changed})
            if atom.source_index + 1 == 7489 else atom
            for atom in structure.atoms
        ]
        if change == "hydrogen_orientation":
            update["conformers"] = [
                conformer.model_copy(update={
                    "coordinates": [
                        changed if atom.source_index + 1 == 7489 else point
                        for atom, point in zip(structure.atoms, conformer.coordinates, strict=True)
                    ],
                })
                for conformer in structure.conformers
            ]
    elif change == "charge":
        update["atoms"] = [
            atom.model_copy(update={"formal_charge": 1}) if atom.source_index + 1 == 7471 else atom
            for atom in structure.atoms
        ]
    else:
        pair = (7453, 7479) if change == "hydrogen_edge" else (7459, 7471)
        edge = _edge_at_serials(structure, pair)
        if change == "bond_order":
            update["bonds"] = [
                bond.model_copy(update={"order": 3.0}) if bond.id == edge.id else bond
                for bond in structure.bonds
            ]
        else:
            update["bonds"] = [bond for bond in structure.bonds if bond.id != edge.id]

    current = structure.model_copy(update=update)
    current_candidate = _candidate(current, original, "PN0", 503)
    assert current_candidate.selectable and current_candidate.atom_ids == candidate.atom_ids
    context = prepare_chemistry(current, original_bytes=original)
    evidence = assess_connection_evidence(current, original)
    reference = context.qualify_depiction(
        current_candidate.atom_ids, coordination=evidence.coordination,
    )
    assert reference.status == "unavailable" and reference.input_hash is None and reference.reason


def test_3hs4_coordination_preserves_exact_azm_instances(
    deposited_3hs4: tuple[bytes, NormalizedStructureV1],
) -> None:
    original, structure = deposited_3hs4
    evidence = assess_connection_evidence(structure, original)
    assert _edge_at_serials(structure, AZM_ZN).id in evidence.coordination
    site = _candidate(structure, original, "AZM", 701)
    assert site.selectable and site.heavy_atom_count == 13
    assert {atom.source_index + 1 for atom in structure.atoms if atom.id in site.atom_ids} == set(
        range(2094, 2107)
    )
    others = [_candidate(structure, original, "AZM", number) for number in (702, 703)]
    assert len({candidate.candidate_key for candidate in [site, *others]}) == 3
    assert all(candidate.selectable and candidate.heavy_atom_count == 13 for candidate in others)
    assert set(site.atom_ids).isdisjoint(others[0].atom_ids + others[1].atom_ids)


@pytest.mark.parametrize(
    ("variant", "selectable"),
    [
        ("nonlocal_only", False),
        ("conflicting_local", False),
        ("conflicting_unknown_symmetry", False),
        ("conflicting_label_address", False),
        ("distinct_nonlocal_covalent", True),
        ("uppercase_type", True),
    ],
)
def test_3hs4_qualification_accounts_for_every_contributing_connection_row(
    deposited_3hs4: tuple[bytes, NormalizedStructureV1], variant: str, selectable: bool,
) -> None:
    original, _ = deposited_3hs4
    row = next(line for line in original.splitlines() if line.startswith(b"metalc4 metalc "))
    assert row.count(b"1_555") == 2
    covalent_row = row.replace(b"metalc4 metalc", b"covale1 covale")
    replacement = {
        "nonlocal_only": row.replace(b"1_555", b"4_555"),
        "conflicting_local": row + b"\n" + covalent_row,
        "conflicting_unknown_symmetry": row + b"\n" + covalent_row.replace(b"1_555", b"?", 1),
        "conflicting_label_address": row + b"\n" + covalent_row.replace(b" D AZM ", b" X AZM "),
        "distinct_nonlocal_covalent": row + b"\n" + covalent_row.replace(b"1_555", b"1_556"),
        "uppercase_type": row.replace(b" metalc ", b" METALC "),
    }[variant]
    assert replacement != row
    changed = original.replace(row, replacement, 1)
    structure = MmcifAdapter().parse(changed, "changed-3hs4.cif").structures[0]
    edge = _edge_at_serials(structure, AZM_ZN)
    evidence = assess_connection_evidence(structure, changed)
    assert (edge.id in evidence.coordination) == selectable
    assert edge.id not in evidence.covalent
    assert _candidate(structure, changed, "AZM", 701).selectable == selectable


def test_6oim_retains_covalent_mov_membership_and_independent_gdp_coordination() -> None:
    original = (FIXTURES / "complex" / "6oim.cif").read_bytes()
    structure = MmcifAdapter().parse(original, "6oim.cif").structures[0]
    evidence = assess_connection_evidence(structure, original)
    # Deposited struct_conn covale1 (CYS12.SG-MOV303.C25) and metalc2 (MG301-GDP302.O2B).
    covalent = _edge_at_serials(structure, (93, 1373))
    assert covalent.id in evidence.covalent and covalent.id not in evidence.coordination
    assert _edge_at_serials(structure, (1337, 1340)).id in evidence.coordination
    mov = _candidate(structure, original, "MOV", 303)
    assert mov.selectable and not mov.automatic_eligible
    assert "verified_covalent_attachment" in mov.provenance
    assert mov.heavy_atom_count == 41
    assert mov.atom_ids == list(range(1366, 1407))
    assert not any(
        edge.atom_1_id in mov.atom_ids and edge.atom_2_id in mov.atom_ids
        for edge in structure.bonds
    )
    inventory = resolve_candidates(structure, original_bytes=original)
    selected = select_candidate(inventory, mov.candidate_key, "before")
    for order in (1.0, 2.0):
        edited = structure.model_copy(update={"bonds": [
            edge.model_copy(update={"order": order}) if edge == covalent else edge
            for edge in structure.bonds
        ]})
        current = resolve_candidates(edited, original_bytes=original)
        after = reconcile_designation(selected, structure, edited, current, "after")
        assert after == selected.model_copy(update={"source_artifact_id": "after"})
    assert _candidate(structure, original, "GDP", 302).selectable


def test_verified_coordination_allows_a_drawing_of_complete_explicit_internal_chemistry() -> None:
    # Isolate drawing qualification from the upstream typed-source matching
    # covered by the deposits above. Use a complete explicit NH3 ligand.
    molecule = Chem.AddHs(Chem.MolFromSmiles("N.[Zn+2]"))
    structure = mol_to_normalized(molecule, filename="prepared.cif", format_name="mmcif")
    nitrogen = next(atom for atom in structure.atoms if atom.element == "N")
    metal = next(atom for atom in structure.atoms if atom.element == "Zn")
    ligand_ids = [atom.id for atom in structure.atoms if atom.id != metal.id]
    bond = Bond(id=len(structure.bonds) + 1, atom_1_id=nitrogen.id, atom_2_id=metal.id)
    structure = structure.model_copy(update={"bonds": [*structure.bonds, bond]})
    frozen = structure.to_bytes()
    context = prepare_chemistry(structure)

    assert context.qualify(ligand_ids).status == "unavailable"
    assert context.qualify_depiction(ligand_ids).status == "unavailable"
    drawing = context.qualify_depiction(ligand_ids, coordination=frozenset({bond.id}))
    assert drawing.status == "qualified" and drawing.molecule.GetNumAtoms() == 4
    assert drawing.provenance == "current_graph_without_coordination"
    assert (drawing.formula, drawing.molecular_weight, drawing.formal_charge) == (None,) * 3
    assert depict_qualified(drawing).status == "ready"
    assert structure.to_bytes() == frozen


@pytest.mark.parametrize("order", [b"doub", b"trip", b"arom", b"sing"])
def test_deposited_attachment_order_must_be_supported(order: bytes) -> None:
    original = (FIXTURES / "complex" / "6oim.cif").read_bytes()
    changed = original.replace(b"1.805 ? ?", b"1.805 " + order + b" ?")
    assert changed != original
    structure = MmcifAdapter().parse(changed, "6oim.cif").structures[0]
    mov = _candidate(structure, changed, "MOV", 303)
    assert mov.selectable == (order == b"sing")


def test_pdb_explicit_polymer_attachment_respects_insertion_code() -> None:
    data = b"""ATOM      1  SG  CYS A  12      13.000  14.000  15.000  1.00 20.00           S
HETATM    2  C1  LIG A 303      14.800  14.000  15.000  1.00 20.00           C
HETATM    3  C2  LIG A 303      16.300  14.000  15.000  1.00 20.00           C
HETATM    4  C1  LIG A 303B     16.300  10.000  15.000  1.00 20.00           C
END
"""
    structure = PdbAdapter().parse(data, "adduct.pdb").structures[0]
    edge = Bond(id=1, atom_1_id=2, atom_2_id=1, order=1)
    attached = structure.model_copy(update={"bonds": [edge]})
    inventory = resolve_candidates(attached, original_bytes=data)
    ligand, other = [c for c in inventory.candidates if c.selectable]
    assert ligand.atom_ids == [2, 3] and "verified_covalent_attachment" in ligand.provenance
    assert other.atom_ids == [4] and other.locations[0].insertion_code == "B"
    assert inventory.automatic_candidate is None
