"""Local bound ligand roles. No virtual atoms, boundary caps or viewer state."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
from typing import TYPE_CHECKING, Any, cast

from rdkit import Chem
from rdkit.Chem import Lipinski

from neistra_core.hydrogen_protection import protection_facts
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1
from neistra_core.retained_chemistry import retained_source_digest, with_evidence
from neistra_core.working_chemistry import Interpretation, interpret

if TYPE_CHECKING:
    from neistra_core.interaction_chemistry import Chemistry
    from neistra_core.interactions import InteractionWarning, Site

_ORDERS = {
    1: Chem.BondType.SINGLE,
    1.5: Chem.BondType.AROMATIC,
    2: Chem.BondType.DOUBLE,
    3: Chem.BondType.TRIPLE,
}


@dataclass(frozen=True)
class BoundLigands:
    atom_ids: frozenset[int]
    interpretation: Interpretation


def bound_ligands(
    s: NormalizedStructureV1, original: bytes | None, excluded: set[int], chosen: set[int]
) -> BoundLigands | None:
    """One shared interpretation for eligible current graphs, never entire proteins."""
    macromolecule = s.source.format.lower() in {"pdb", "mmcif", "cif"}
    ligand_residues = {r.id for r in s.residues if r.component_type == "ligand"} - excluded
    groups: dict[int | None, set[int]] = defaultdict(set)
    by_atom = {}
    for a in s.atoms:
        if a.residue_id in ligand_residues or (a.residue_id is None and not macromolecule):
            groups[a.residue_id].add(a.id)
            by_atom[a.id] = a
    # Do not turn disconnected heavy sites or an isolated unknown ion into a
    # molecule. Connectivity roles require actual current edges.
    linked: set[int] = set()
    missing = {a.id for a in by_atom.values() if a.formal_charge is None}
    for b in s.bonds:
        if b.atom_1_id in by_atom and b.atom_2_id in by_atom:
            linked.update((b.atom_1_id, b.atom_2_id))
            if b.order is None:
                missing.update((b.atom_1_id, b.atom_2_id))
    ids = {
        i
        for group in groups.values()
        if len(group) <= 1024
        and group <= linked
        and (not group.isdisjoint(missing) or not group.isdisjoint(chosen))
        for i in group
    }
    if not ids:
        return None
    # Existing retained records are validated on read by interpret(). Replay
    # older edits once, without reparsing an entire entry for unrelated sites.
    if macromolecule and original:
        digest = retained_source_digest(s)
        if digest and digest != sha256(original).hexdigest():
            raise ValueError("Bound ligand evidence disagrees with the uploaded structure.")
        if not digest and any(w.operation.startswith("model.") for w in s.warnings):
            s = with_evidence(s, original, ids)
    return BoundLigands(frozenset(ids), interpret(s, ids))


def _graph(ids: list[int], atoms: dict[int, Atom], edges: list[Bond]) -> Any:
    graph = Chem.RWMol()
    positions = {}
    for i in ids:
        atom = atoms[i]
        node = Chem.Atom(atom.element)
        if atom.formal_charge is None:
            raise ValueError("Missing charge")
        node.SetFormalCharge(atom.formal_charge)
        node.SetNoImplicit(True)
        positions[i] = graph.AddAtom(node)
    for b in edges:
        if b.order is None:
            raise ValueError("Missing bond order")
        graph.AddBond(positions[b.atom_1_id], positions[b.atom_2_id], _ORDERS[b.order])
    model = graph.GetMol()
    Chem.SanitizeMol(model)
    if any(
        a.GetFormalCharge() != atoms[i].formal_charge
        for i, a in zip(ids, model.GetAtoms(), strict=True)
    ) or any(
        native.GetBondTypeAsDouble() != edge.order
        for native, edge in zip(model.GetBonds(), edges, strict=True)
    ):
        raise ValueError("Sanitization changed interpreted chemistry")
    return model


def apply_bound_roles(
    bound: BoundLigands,
    chemistry: Chemistry,
    entry: str,
    indices: dict[tuple[str, int], int],
    sites: list[Site],
    warnings: list[InteractionWarning],
) -> set[int]:
    from neistra_core.interactions import InteractionWarning

    result = bound.interpretation
    atoms = {a.id: a for a in result.structure.atoms if a.id in bound.atom_ids}
    local = {i: indices[entry, i] for i in atoms if (entry, i) in indices}
    try:
        protection = protection_facts(result.structure)
    except ValueError:
        protection = {}
    invalid = {
        i
        for i, a in atoms.items()
        if i not in local
        or a.formal_charge is None
        or a.alternate_location
        or a.occupancy not in {None, 1.0}
        or i not in protection
        or not protection[i].matches(a)
        or not protection[i].ordinary
    }
    invalid.update(
        i for fact in result.facts if fact.source == "conflict" for i in fact.atom_ids if i in atoms
    )
    adj: dict[int, dict[int, Bond]] = defaultdict(dict)
    for edge in result.structure.bonds:
        i, j = edge.atom_1_id, edge.atom_2_id
        if edge.id in result.coordination or i not in atoms or j not in atoms:
            continue
        if edge.order not in _ORDERS or edge.aromatic != (edge.order == 1.5) or i in adj[j]:
            invalid.update((i, j))
        adj[i][j] = adj[j][i] = edge
    skipped = set(invalid)
    visited = set(invalid)
    for start in sorted(local):
        if start in visited:
            continue
        component = [start]
        visited.add(start)
        for i in component:
            for j in adj[i]:
                if j not in visited:
                    component.append(j)
                    visited.add(j)
        if not 2 <= len(component) <= 1024:
            skipped.update(component)
            continue
        ids = sorted(component)
        edges = [b for i in ids for j, b in adj[i].items() if j > i and j not in invalid]
        if len(edges) > 4096:
            skipped.update(ids)
            continue
        try:
            mol = _graph(ids, atoms, edges)
        except (ValueError, RuntimeError, OverflowError):
            skipped.update(ids)
            continue
        mapped = [local[i] for i in ids]
        # An omitted or ambiguous neighbor prevents local typing. In particular
        # the ligand side of a protein attachment never becomes a free terminus.
        uncertain = set()
        for n, node in enumerate(mol.GetAtoms()):
            site = sites[mapped[n]]
            if (
                site.uncertain_link
                or site.omitted_neighbor
                or node.GetNumRadicalElectrons()
                or {mapped[x.GetIdx()] for x in node.GetNeighbors()} != site.neighbors
            ):
                uncertain.add(n)
        blocked = uncertain | {
            x.GetIdx() for n in uncertain for x in mol.GetAtomWithIdx(n).GetNeighbors()
        }
        skipped.update(ids[n] for n in blocked)
        chemistry.typed.update(i for n, i in enumerate(mapped) if n not in blocked)
        if not blocked:
            chemistry.validated_molecules.append((mol, mapped))
        for match in mol.GetSubstructMatches(cast(Any, Lipinski).HAcceptorSmarts):
            n = match[0]
            node = mol.GetAtomWithIdx(n)
            if (
                n not in blocked
                and node.GetFormalCharge() <= 0
                and not (
                    node.GetAtomicNum() == 7 and node.GetIsAromatic() and node.GetDegree() == 3
                )
            ):
                chemistry.acceptors.add(mapped[n])
        for match in mol.GetSubstructMatches(cast(Any, Lipinski).HDonorSmarts):
            n = match[0]
            if n in blocked:
                continue
            hydrogens = [
                mapped[x.GetIdx()]
                for x in mol.GetAtomWithIdx(n).GetNeighbors()
                if x.GetAtomicNum() == 1 and x.GetIdx() not in blocked
            ]
            if hydrogens:
                chemistry.donors[mapped[n]] = sorted(hydrogens)
    if used := sorted(local.keys() - skipped):
        warnings.append(
            InteractionWarning(
                entry_id=entry,
                code="working_ligand_chemistry",
                message="Bound ligand roles use interpreted bonds and charges with real H.",
                atom_ids=used,
            )
        )
    if skipped:
        warnings.append(
            InteractionWarning(
                entry_id=entry,
                code="unresolved_bound_sites",
                message="Check charge, order, occupancy and H at skipped ligand sites.",
                atom_ids=sorted(skipped),
            )
        )
    return set(local.values())
