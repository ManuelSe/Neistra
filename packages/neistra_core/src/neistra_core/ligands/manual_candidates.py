"""Complete non-polymer boundaries for deliberate assignment corrections."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterator

from neistra_core.ligands.models import LigandCandidateV1
from neistra_core.ligands.source_evidence import MmcifSourceInventory
from neistra_core.molecular import Atom, NormalizedStructureV1


def manual_units(
    structure: NormalizedStructureV1,
    atoms: dict[int, Atom],
    inventory: MmcifSourceInventory,
    known_edges: set[int],
    candidates: list[LigandCandidateV1],
) -> Iterator[list[int]]:
    """Join whole verified source instances, never subsets of their atoms.

    An original non-polymer instance establishes membership even when internal
    bonds were omitted. Only proven current covalent links join instances.
    One uncertain crossing disqualifies the entire connected group.
    """
    if inventory.status != "qualified":
        return
    eligible = set(inventory.nonpolymer_residues)
    for candidate in candidates:
        if candidate.selectable:
            eligible.difference_update(candidate.residue_ids)
    if not eligible:
        return

    members: dict[int, list[int]] = defaultdict(list)
    blocked: set[int] = set()
    for atom in structure.atoms:
        residue = atom.residue_id
        if residue is not None and residue in eligible:
            members[residue].append(atom.id)
            if atom.alternate_location:
                blocked.add(residue)

    links: dict[int, set[int]] = defaultdict(set)
    evidence = inventory.connections
    for bond in structure.bonds:
        first = atoms[bond.atom_1_id].residue_id
        second = atoms[bond.atom_2_id].residue_id
        if first == second or bond.id in evidence.coordination:
            continue
        pair = min(bond.atom_1_id, bond.atom_2_id), max(bond.atom_1_id, bond.atom_2_id)
        # An edited order cannot resolve conflicting original connection types.
        proven = bond.id in evidence.covalent or (
            bond.id in known_edges and pair not in evidence.source_pairs
        )
        if (
            proven
            and first is not None
            and second is not None
            and first in eligible
            and second in eligible
        ):
            links[first].add(second)
            links[second].add(first)
        else:
            blocked.update(r for r in (first, second) if r is not None and r in eligible)

    remaining = set(members)
    while remaining:
        pending = [remaining.pop()]
        unit: list[int] = []
        while pending:
            residue_id = pending.pop()
            unit.append(residue_id)
            for neighbor in links[residue_id]:
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    pending.append(neighbor)
        if blocked.isdisjoint(unit):
            yield sorted(atom_id for residue_id in unit for atom_id in members[residue_id])
