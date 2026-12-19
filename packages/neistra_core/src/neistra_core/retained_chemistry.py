"""Sparse evidence from verified deposited ligand instances, independent of user intent."""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Collection, Iterable
from hashlib import sha256
from typing import TYPE_CHECKING, Annotated

from pydantic import BaseModel, ConfigDict, Field

from neistra_core.chemistry_intent import read_intent
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import Bond, NormalizedStructureV1

if TYPE_CHECKING:
    from neistra_core.ligands.ccd_instance import CcdInstanceContext

_KEY = "neistra_retained"
_Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
_Id = Annotated[int, Field(ge=1)]
_MAX_SITES = 32768


class _Record(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid")


class _Site(_Record):
    atom: _Id
    charge: int = Field(ge=-8, le=8)


class _Order(_Record):
    bond: _Id
    order: float = Field(gt=0, le=3)


class _Group(_Record):
    # Conjugated atoms share one support check. Each order must be supported
    # by both endpoints, even across different groups.
    residue: _Id
    sites: list[_Site] = Field(min_length=1, max_length=1024)
    orders: list[_Order] = Field(max_length=4096)
    proof: _Digest


class _Coordination(_Record):
    bond: _Id
    proof: _Digest


class _Evidence(_Record):
    version: int = Field(ge=1, le=1)
    source: _Digest
    groups: list[_Group] = Field(max_length=_MAX_SITES)
    coordination: list[_Coordination] = Field(max_length=_MAX_SITES)


def _hash(data: object) -> str:
    return sha256(json.dumps(data, separators=(",", ":")).encode()).hexdigest()


def _read(structure: NormalizedStructureV1) -> _Evidence | None:
    if _KEY not in structure.metadata:
        return None
    evidence = _Evidence.model_validate(structure.metadata[_KEY])
    ids = [site.atom for group in evidence.groups for site in group.sites]
    links = [row.bond for row in evidence.coordination]
    if (
        not (ids or links)
        or len(ids) > _MAX_SITES
        or len(set(ids)) != len(ids)
        or len(set(links)) != len(links)
    ):
        raise ValueError("Invalid retained chemistry membership.")
    return evidence


class _Support:
    """Index local identity and topology once. Coordinates and CIP labels are not cached."""

    def __init__(self, structure: NormalizedStructureV1) -> None:
        self.atoms = {a.id: a for a in structure.atoms}
        self.edges = {b.id: b for b in structure.bonds}
        self.protection = protection_facts(structure)
        self.neighbors: dict[int, list[tuple[int, int]]] = defaultdict(list)
        for b in structure.bonds:
            self.neighbors[b.atom_1_id].append((b.id, b.atom_2_id))
            self.neighbors[b.atom_2_id].append((b.id, b.atom_1_id))
        self.excluded: dict[int, list[int]] = defaultdict(list)
        for left, right in modeling_metadata(structure).excluded_bonds:
            self.excluded[left].append(right)
            self.excluded[right].append(left)
        self.intent = read_intent(structure)
        self.identities: dict[int, str] = {}
        self.fingerprints: dict[int, str] = {}

    def _identity(self, i: int) -> str:
        if i in self.identities:
            return self.identities[i]
        a = self.atoms[i]
        pin = self.intent.charges.get(i)
        p = self.protection.get(a.id)
        self.identities[i] = _hash(
            (
                a.id,
                a.source_index,
                a.residue_id,
                a.name,
                a.element,
                a.alternate_location,
                a.occupancy,
                pin.previous if pin else a.formal_charge,
                a.stereo,
                bool(p and p.matches(a) and p.ordinary),
            )
        )

        return self.identities[i]

    def _edge(self, b: Bond) -> tuple[object, ...]:
        pin = self.intent.orders.get(b.id)
        return (
            b.id,
            self._identity(b.atom_1_id),
            self._identity(b.atom_2_id),
            pin.previous if pin else b.order,
            pin.aromatic if pin else b.aromatic,
            b.stereo,
            pin.inferred if pin else b.inferred,
        )

    def local(self, i: int) -> str:
        if i not in self.fingerprints:
            self.fingerprints[i] = _hash(
                (
                    self._identity(i) if i in self.atoms else None,
                    [self._edge(self.edges[k]) for k, _ in sorted(self.neighbors[i])],
                    self.excluded[i],
                )
            )
        return self.fingerprints[i]

    def proof(self, residue: int, sites: list[_Site], orders: list[_Order]) -> str:
        return _hash(
            (
                residue,
                [(s.atom, s.charge, self.local(s.atom)) for s in sites],
                [(o.bond, o.order) for o in orders],
            )
        )

    def coordination(self, bond: int) -> _Coordination:
        return _Coordination(bond=bond, proof=_hash(self._edge(self.edges[bond])))

    def prune(self, evidence: _Evidence) -> _Evidence:
        groups = [g for g in evidence.groups if g.proof == self.proof(g.residue, g.sites, g.orders)]
        links = [
            c
            for c in evidence.coordination
            if c.bond in self.edges and c == self.coordination(c.bond)
        ]
        return evidence.model_copy(update={"groups": groups, "coordination": links})


def _groups(context: CcdInstanceContext, support: _Support, residue: int) -> Iterable[_Group]:
    prepared = context.interpret_residue(residue)
    if prepared.match is not None:
        model = prepared.match.molecule
        ids = list(prepared.match.atom_ids)
        charges = dict(prepared.match.charges)
    elif prepared.reason:
        return
    else:
        match = context.match_residue(residue).match
        if match is None:
            return
        model = match.reference_molecule
        ids = [match.heavy_atom_ids[a.GetProp("ccd_atom_id")] for a in model.GetAtoms()]
        charges = dict(match.charges)
        for hydrogens in match.observed_hydrogens.values():
            charges.update(dict.fromkeys(hydrogens, 0))
    conjugated: dict[int, set[int]] = defaultdict(set)
    pairs: dict[tuple[int, int], float] = {}
    for bond in model.GetBonds():
        i, j = sorted((ids[bond.GetBeginAtomIdx()], ids[bond.GetEndAtomIdx()]))
        pairs[i, j] = bond.GetBondTypeAsDouble()
        if bond.GetIsConjugated() or bond.GetIsAromatic() or pairs[i, j] > 1:
            conjugated[i].add(j)
            conjugated[j].add(i)
    orders: dict[int, list[_Order]] = defaultdict(list)
    for edge in context.internal_bonds.get(residue, ()):
        i, j = sorted((edge.atom_1_id, edge.atom_2_id))
        if i not in charges or j not in charges:
            continue
        row = _Order(bond=edge.id, order=pairs.get((i, j), 1.0))
        orders[i].append(row)
        orders[j].append(row)
    visited: set[int] = set()
    for i in sorted(charges):
        if i in visited:
            continue
        pending = [i]
        component: set[int] = set()
        while pending:
            current = pending.pop()
            if current in component:
                continue
            component.add(current)
            pending.extend(conjugated[current] - component)
        visited.update(component)
        sites = [_Site(atom=k, charge=charges[k]) for k in sorted(component)]
        by_id = {o.bond: o for k in component for o in orders[k]}
        rows = [by_id[k] for k in sorted(by_id)]
        yield _Group(
            residue=residue, sites=sites, orders=rows, proof=support.proof(residue, sites, rows)
        )


def _recover(
    structure: NormalizedStructureV1, original: bytes, residues: set[int], selected: set[int]
) -> _Evidence:
    # Lazy imports keep the editor independent of the optional template path.
    from neistra_core.adapters.macromolecular import MmcifAdapter, PdbAdapter
    from neistra_core.ligands.ccd_instance import CcdInstanceContext

    adapter = PdbAdapter() if structure.source.format.lower() == "pdb" else MmcifAdapter()
    deposited = adapter.parse(original, structure.source.filename).structures[0]
    context = CcdInstanceContext(deposited, original)
    support = _Support(deposited)
    groups: list[_Group] = []
    count = 0
    for residue in sorted(residues.intersection(context.codes)):
        size = len(context.by_residue[residue])
        if count + size > _MAX_SITES:
            break
        count += size
        groups.extend(_groups(context, support, residue))
    selected.update(a.id for a in deposited.atoms if a.residue_id in residues)
    links = [
        support.coordination(b.id)
        for b in deposited.bonds
        if b.id in context.connections.coordination
        and (b.atom_1_id in selected or b.atom_2_id in selected)
    ]
    return _Evidence(
        version=1, source=sha256(original).hexdigest(), groups=groups, coordination=links
    )


def _write(structure: NormalizedStructureV1, evidence: _Evidence) -> NormalizedStructureV1:
    metadata = dict(structure.metadata)
    if evidence.groups or evidence.coordination:
        metadata[_KEY] = evidence.model_dump(mode="json")
    else:
        metadata.pop(_KEY, None)
    return structure.model_copy(update={"metadata": metadata})


def with_evidence(
    structure: NormalizedStructureV1, original: bytes | None, atom_ids: Collection[int]
) -> NormalizedStructureV1:
    """Recover only local facts still supported by the current graph, including old edits."""
    if (
        not original
        or not atom_ids
        or structure.source.format.lower() not in {"pdb", "mmcif", "cif"}
    ):
        return structure
    prior = _read(structure)
    if prior and prior.source != sha256(original).hexdigest():
        raise ValueError("Retained chemistry source mismatch.")
    selected = set(atom_ids)
    ligands = {r.id for r in structure.residues if r.component_type == "ligand"}
    residues = {
        a.residue_id
        for a in structure.atoms
        if a.id in selected and a.residue_id is not None and a.residue_id in ligands
    }
    previous = {g.residue for g in prior.groups} if prior else set()
    if residues and residues <= previous:
        return prune_evidence(structure)
    if not residues and not any(
        b.order is None and not b.inferred and (b.atom_1_id in selected or b.atom_2_id in selected)
        for b in structure.bonds
    ):
        return structure
    try:
        evidence = _recover(structure, original, residues - previous, selected)
    except ValueError:
        return structure
    if prior:
        if sum(len(g.sites) for g in prior.groups + evidence.groups) > _MAX_SITES:
            return prune_evidence(structure)
        evidence.groups.extend(prior.groups)
        evidence.coordination.extend(
            c for c in prior.coordination if c not in evidence.coordination
        )
        evidence.groups.sort(key=lambda g: (g.residue, g.sites[0].atom))
        evidence.coordination.sort(key=lambda c: c.bond)
    return _write(structure, _Support(structure).prune(evidence))


def prune_evidence(structure: NormalizedStructureV1) -> NormalizedStructureV1:
    evidence = _read(structure)
    return structure if evidence is None else _write(structure, _Support(structure).prune(evidence))


def validate_evidence(structure: NormalizedStructureV1, original: bytes | None = None) -> None:
    """At untrusted import, replay source qualification in addition to local proof checks."""
    evidence = _read(structure)
    if evidence is None:
        return
    support = _Support(structure)
    if support.prune(evidence) != evidence:
        raise ValueError("Stale or invalid retained chemistry.")
    if original is not None:
        expected = _recover(
            structure, original, {g.residue for g in evidence.groups}, set(support.atoms)
        )
        groups = {g.proof: g for g in expected.groups}
        links = {c.bond: c for c in expected.coordination}
        if (
            expected.source != evidence.source
            or any(groups.get(g.proof) != g for g in evidence.groups)
            or any(links.get(c.bond) != c for c in evidence.coordination)
        ):
            raise ValueError("Retained chemistry is unsupported by its source.")


def retained_facts(
    structure: NormalizedStructureV1, atom_ids: Collection[int] | None = None
) -> tuple[dict[int, int], dict[int, float], frozenset[int]]:
    evidence = _read(structure)
    if evidence is None:
        return {}, {}, frozenset()
    support = _Support(structure)
    evidence = support.prune(evidence)
    selected = set(atom_ids) if atom_ids is not None else set(support.atoms)
    # Suspend dependent assignments until a conflicting choice is reset.
    intent = support.intent
    active = [
        g
        for g in evidence.groups
        if all(
            s.atom not in intent.charges or intent.charges[s.atom].value == s.charge
            for s in g.sites
        )
        and all(
            o.bond not in intent.orders or intent.orders[o.bond].value == o.order for o in g.orders
        )
    ]
    charges = {s.atom: s.charge for g in active for s in g.sites}
    orders = {
        o.bond: o.order
        for g in active
        for o in g.orders
        if (edge := support.edges.get(o.bond)) is not None
        and edge.atom_1_id in charges
        and edge.atom_2_id in charges
        and (edge.atom_1_id in selected or edge.atom_2_id in selected)
    }
    residues = {
        a.residue_id for a in structure.atoms if a.id in selected and a.residue_id is not None
    }
    links = frozenset(
        c.bond
        for c in evidence.coordination
        if c.bond not in intent.orders
        and (
            support.edges[c.bond].atom_1_id in selected
            or support.edges[c.bond].atom_2_id in selected
            or support.atoms[support.edges[c.bond].atom_1_id].residue_id in residues
            or support.atoms[support.edges[c.bond].atom_2_id].residue_id in residues
        )
    )
    return {i: q for i, q in charges.items() if i in selected}, orders, links


def retained_source_digest(structure: NormalizedStructureV1) -> str | None:
    """Locate the original upload for replay. A digest alone does not prove support."""
    evidence = _read(structure)
    return evidence.source if evidence else None
