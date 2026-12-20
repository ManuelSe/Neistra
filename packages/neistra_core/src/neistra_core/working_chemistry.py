"""Disposable interpretation of real atoms and bonds, without protonation or capping.

A scope limits published charge and incident bond facts. Neighbours outside the
scope still contribute to valence. Cache only against the complete normalized
artifact (including coordinates, protection, evidence and intent), scope and
POLICY_VERSION. No mutable cross-request cache is maintained here.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from typing import Literal

import numpy as np
from rdkit import Chem

from neistra_core.chemistry_intent import read_intent
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1
from neistra_core.retained_chemistry import retained_facts

POLICY_VERSION = "working-chemistry-v1"
# SSSR is restricted to small carbon/nitrogen systems of degree <= 3.
_MAX_RING_CONTEXT = 256
_MAX_FRAMES = 32
_MAX_VALENCE = {"C": 4, "O": 3, "N": 4, "H": 1, "P": 5, "S": 6, "F": 1, "Cl": 1, "Br": 1, "I": 1}


@dataclass(frozen=True, slots=True)
class SiteFact:
    atom_ids: tuple[int, ...]
    bond_id: int | None
    field: Literal["formal_charge", "order", "hydrogen_count"]
    value: int | float | None
    source: str
    reason: str


@dataclass(frozen=True, slots=True)
class Interpretation:
    structure: NormalizedStructureV1
    facts: tuple[SiteFact, ...]
    coordination: frozenset[int]


def _pair(bond: Bond) -> tuple[int, int]:
    return min(bond.atom_1_id, bond.atom_2_id), max(bond.atom_1_id, bond.atom_2_id)


class _Context:
    def __init__(self, structure: NormalizedStructureV1, scope: set[int]) -> None:
        self.scope = scope
        self.atoms = {a.id: a for a in structure.atoms}
        self.rows = {a.id: idx for idx, a in enumerate(structure.atoms)}
        self.intent = read_intent(structure)
        self.charges, self.orders, self.coordination = retained_facts(structure, None)
        self.edges: dict[int, dict[int, Bond]] = defaultdict(dict)
        self.invalid: set[int] = set()
        self.blocked: set[int] = set()
        self.duplicates: set[int] = set()
        self.limits: set[int] = set()
        self.frames = structure.conformers
        self.too_many_frames = len(self.frames) > _MAX_FRAMES
        if (
            self.too_many_frames
            or structure.source.facts.get("missing_coordinates")
            or any(w.code == "missing_coordinates" for w in structure.warnings)
        ):
            self.frames = []
        try:
            for i, fact in protection_facts(structure).items():
                if i in self.atoms and (not fact.matches(self.atoms[i]) or not fact.ordinary):
                    self.invalid.add(i)
        except ValueError:
            self.invalid.update(scope)
        self.invalid.update(
            a.id for a in structure.atoms if a.alternate_location or a.occupancy not in {None, 1.0}
        )
        for bond in structure.bonds:
            if bond.id in self.coordination:
                continue
            i, j = _pair(bond)
            if j in self.edges[i]:
                self.invalid.update((i, j))
                self.duplicates.update((self.edges[i][j].id, bond.id))
            self.edges[i][j] = self.edges[j][i] = bond
            if (
                (bond.id in self.intent.orders and bond.order is None)
                or bond.order not in {None, 1.0, 1.5, 2.0, 3.0}
                or (bond.aromatic != (bond.order == 1.5) and bond.order is not None)
            ):
                self.blocked.add(bond.id)
        self.invalid.update(
            i
            for i, adj in self.edges.items()
            if len(adj) > _MAX_VALENCE.get(self.atoms[i].element, 0)
        )
        self.reasons: dict[int, tuple[str, str]] = {}
        self.resonance: dict[int, int] = {}

    def distance(self, i: int, j: int) -> tuple[float, ...]:
        # Angstroms, in normalized atom row order. Require every frame to agree.
        return tuple(
            math.dist(c.coordinates[self.rows[i]], c.coordinates[self.rows[j]]) for c in self.frames
        )

    def order(self, edge: Bond) -> float | None:
        if edge.order is not None or edge.id in self.blocked:
            return edge.order
        return self.orders.get(edge.id)

    def charge(self, i: int) -> int | None:
        atom = self.atoms[i]
        if atom.formal_charge is not None or i in self.intent.charges:
            return atom.formal_charge
        return self.charges.get(i)

    def assign(self, edge: Bond, value: float, source: str, reason: str) -> None:
        if self.order(edge) is None and edge.id not in self.blocked:
            self.orders[edge.id] = value
            self.reasons[edge.id] = source, reason

    def rings(self) -> Iterator[list[int]]:
        eligible = {
            i
            for i, adj in self.edges.items()
            if i not in self.invalid and self.atoms[i].element in {"C", "N"} and 2 <= len(adj) <= 3
        }
        for start in sorted(self.scope):
            if start not in eligible:
                continue
            eligible.remove(start)
            group = [start]
            for i in group:
                for j in self.edges[i]:
                    if j in eligible:
                        eligible.remove(j)
                        group.append(j)
            if len(group) > _MAX_RING_CONTEXT:
                members = set(group)
                omitted = {
                    b.id
                    for i in group
                    for j, b in self.edges[i].items()
                    if j in members and self.order(b) is None
                }
                self.limits.update(omitted)
                self.blocked.update(omitted)
                continue
            if len(group) < 5 or not any(
                self.order(b) is None for i in group for b in self.edges[i].values()
            ):
                continue
            ids = sorted(group)
            index = {i: n for n, i in enumerate(ids)}
            mol = Chem.RWMol()
            for i in ids:
                mol.AddAtom(Chem.Atom(self.atoms[i].element))
            for i in ids:
                for j in self.edges[i]:
                    if j in index and i < j:
                        mol.AddBond(index[i], index[j], Chem.BondType.SINGLE)
            try:
                rings = Chem.GetSymmSSSR(mol)
            except (RuntimeError, ValueError):
                self.blocked.update(
                    b.id
                    for i in ids
                    for j, b in self.edges[i].items()
                    if j in index and self.order(b) is None
                )
                continue
            for ring in rings:
                yield [ids[n] for n in ring]

    def aromatic(self) -> None:
        for ring in self.rings():
            pairs = list(zip(ring, ring[1:] + ring[:1], strict=True))
            bonds = [self.edges[i][j] for i, j in pairs]
            if not any(self.order(b) is None for b in bonds):
                continue
            lengths = [d for i, j in pairs for d in self.distance(i, j)]
            # An isolated planar six-member perimeter near aromatic lengths
            # supports a provisional aromatic assignment. Leave ambiguous
            # conjugated perimeters open instead of saturating the ring.
            short = bool(lengths) and all(1.29 <= d <= 1.46 for d in lengths)
            if (
                len(ring) == 6
                and short
                and all(self.order(b) in {None, 1.5} and b.id not in self.blocked for b in bonds)
                and all(
                    self.charge(i) in {None, 0}
                    and (self.atoms[i].element != "N" or len(self.edges[i]) == 2)
                    and all(
                        self.order(b) in {None, 1}
                        for j, b in self.edges[i].items()
                        if j not in ring
                    )
                    for i in ring
                )
                and all(self.planar(ring, n) for n in range(len(self.frames)))
            ):
                for b in bonds:
                    self.assign(b, 1.5, "aromatic", "Planar six-member C/N ring with short bonds.")
            elif (
                not lengths
                or any(1.29 <= d <= 1.43 for d in lengths)
                or any(b.aromatic or self.order(b) in {1.5, 2} for b in bonds)
            ):
                self.blocked.update(b.id for b in bonds if self.order(b) is None)

    def planar(self, ring: list[int], frame: int) -> bool:
        points = np.asarray(
            [self.frames[frame].coordinates[self.rows[i]] for i in ring], dtype=np.float64
        )
        # Singular values in Å. Reject near-collinear coordinates as well as puckering.
        try:
            _, width, thickness = np.linalg.svd(points - points.mean(axis=0), compute_uv=False)
        except np.linalg.LinAlgError:
            return False
        return bool(width > 1.5 and thickness <= 0.15)

    def resolve_resonance(self, i: int) -> None:
        element = self.atoms[i].element
        if element not in {"C", "N"} or len(self.edges[i]) != 3:
            return
        oxygens = [
            j for j in self.edges[i] if self.atoms[j].element == "O" and len(self.edges[j]) == 1
        ]
        if len(oxygens) != 2 or any(j in self.invalid for j in self.edges[i]):
            return
        other = next(j for j in self.edges[i] if j not in oxygens)
        if self.order(self.edges[i][other]) not in {None, 1}:
            return
        lengths = {j: self.distance(i, j) for j in oxygens}
        if not (
            all(ds and all(1.16 <= d <= 1.30 for d in ds) for ds in lengths.values())
            or any(self.charge(j) == -1 for j in oxygens)
            # A localized single/double pair with explicit nearby H but no
            # hydroxyl H supports the anion even without usable coordinates.
            or (
                {self.order(self.edges[i][j]) for j in oxygens} == {1, 2}
                and (element == "N" or any(
                    self.atoms[j].element == "H" for j in self.edges[other]
                ))
            )
        ):
            return
        # Explicit chemistry constrains the choice. Break equivalent resonance
        # ties by immutable source position before using current identity.
        oxygens.sort(key=lambda j: (sum(lengths[j]), self.atoms[j].source_index, j))
        # Two confirmed neutral terminal oxygens cannot support the anion.
        # Preserve one carbonyl when every frame agrees on its location.
        # Otherwise keep the competing sites open for an explicit order.
        if (
            element == "C" and self.charge(i) in {None, 0}
            and all(self.charge(j) == 0 for j in oxygens)
            and all(self.order(self.edges[i][j]) is None for j in oxygens)
        ):
            short, long = oxygens
            edges = [self.edges[i][j] for j in oxygens]
            if (
                not any(b.id in self.blocked for b in edges)
                # Leave ties within the precision of PDB coordinates unresolved.
                and all(a <= 1.28 and b - a > 0.003 for a, b in zip(
                    lengths[short], lengths[long], strict=True
                ))
            ):
                self.assign(edges[0], 2, "geometry", "Shorter carbonyl with neutral oxygens.")
                self.assign(edges[1], 1, "geometry", "Longer single bond with neutral oxygens.")
            else:
                self.blocked.update(b.id for b in edges)
            return
        center = int(element == "N")
        for double, single in (oxygens, reversed(oxygens)):
            if all(
                self.charge(j) in {None, q}
                and j not in self.invalid
                and not (j in self.intent.charges and self.charge(j) is None)
                for j, q in ((i, center), (double, 0), (single, -1))
            ) and all(
                self.order(self.edges[i][j]) in {None, order}
                and self.edges[i][j].id not in self.blocked
                for j, order in ((double, 2), (single, 1), (other, 1))
            ):
                self.resonance.update({i: center, double: 0, single: -1})
                for j in self.edges[i]:
                    self.assign(
                        self.edges[i][j],
                        2 if j == double else 1,
                        "resonance",
                        "Localized equivalent terminal oxygens.",
                    )
                return

    def resolve_orders(self) -> None:
        self.aromatic()
        neighbours = self.scope | {j for i in self.scope for j in self.edges[i]}
        for i in sorted(neighbours - self.invalid):
            self.resolve_resonance(i)
        candidates: dict[int, tuple[Bond, int]] = {}
        demand: dict[int, int] = defaultdict(int)
        for i in neighbours - self.invalid:
            for j, edge in self.edges[i].items():
                if (
                    j in self.invalid
                    or self.order(edge) is not None
                    or edge.id in self.blocked
                    or edge.id in candidates
                ):
                    continue
                if edge.aromatic:
                    self.assign(edge, 1.5, "aromatic", "Supplied aromatic bond flag.")
                    continue
                if self.atoms[i].element != "C":
                    continue
                element = self.atoms[j].element
                lengths = self.distance(i, j)
                if not lengths:
                    if self.too_many_frames and element in {"C", "N", "O"}:
                        self.limits.add(edge.id)
                        self.blocked.add(edge.id)
                    continue
                if not all(math.isfinite(d) for d in lengths):
                    self.blocked.add(edge.id)
                    continue
                if element == "O" and len(self.edges[j]) == 1 and self.charge(j) in {None, 0}:
                    low, high, order = 1.15, 1.28, 2
                elif element == "N" and len(self.edges[j]) == 1:
                    low, high, order = 1.12, 1.19, 3
                elif element == "C":
                    low, high, order = 1.30, 1.36, 2
                else:
                    continue
                short = [low <= d <= high for d in lengths]
                if any(short) and not all(short):
                    self.blocked.add(edge.id)
                elif all(short):
                    candidates[edge.id] = edge, order
                    demand[i] += order - 1
                    demand[j] += order - 1
        # Evaluate competing short bonds together to avoid iteration-order bias.
        allowed = {
            i
            for i, extra in demand.items()
            if sum(self.order(b) or 1 for b in self.edges[i].values()) + extra
            <= {"C": 4, "O": 2, "N": 3}[self.atoms[i].element]
        }
        for edge, order in candidates.values():
            if edge.atom_1_id in allowed and edge.atom_2_id in allowed:
                self.assign(edge, order, "geometry", "Short bond consistent with local valence.")
        for i in self.scope - self.invalid:
            for j, edge in self.edges[i].items():
                if j not in self.invalid:
                    self.assign(edge, 1.0, "valence", "Assumed single covalent bond.")

    def bond_fact(self, b: Bond) -> SiteFact | None:
        pair = _pair(b)
        value = self.order(b)
        if b.id in self.duplicates:
            source, reason = "conflict", "Multiple bonds share the same endpoints."
        elif b.id in self.coordination:
            source, reason = "coordination", "Metal coordination excluded from covalent valence."
            value = b.order
        elif b.id in self.intent.orders:
            source, reason = "explicit", "User-selected order."
        elif b.id in self.blocked and value is not None:
            source, reason = "conflict", "Check bond order and aromatic flag."
        elif b.id in self.limits:
            source, reason = "unresolved", "Ring or conformer analysis limit exceeded."
        elif value is None:
            source, reason = "unresolved", "Check geometry, ring or unsupported bond."
        elif b.order is not None:
            return None
        else:
            source, reason = self.reasons.get(b.id, ("retained", "Validated source bond."))
        return SiteFact(pair, b.id, "order", value, source, reason)

    def atom_fact(self, atom: Atom) -> SiteFact | None:
        i = atom.id
        value = self.charge(i)
        element = atom.element
        orders = [self.order(b) for b in self.edges[i].values()]
        # A fused aromatic atom can have three aromatic neighbours, and
        # pyrrole-like N can have two aromatic bonds plus H.
        aromatic = orders.count(1.5)
        total = sum(o or 1 for o in orders)
        if aromatic == 3:
            total -= 0.5
        if aromatic == 2 and element in {"N", "O", "S"} and len(orders) >= 2:
            total = len(orders)
        maximum = _MAX_VALENCE.get(element)
        if value is not None:
            if element in {"N", "O"}:
                maximum = {"N": 3, "O": 2}[element] + value
            elif element == "C":
                maximum = 4 - abs(value)
        if maximum is not None and total > maximum:
            source, reason = "conflict", "Bond orders exceed supported valence. Check charge."
        elif i in self.intent.charges:
            source, reason = "explicit", "User-selected charge."
        elif atom.formal_charge is not None:
            return None
        elif value is not None:
            source, reason = "retained", "Validated source charge."
        elif i in self.invalid or maximum is None or None in orders:
            source, reason = "unresolved", "Check atomic identity, occupancy or incident bonds."
        elif i in self.resonance:
            value = self.resonance[i]
            source, reason = "resonance", "Localized equivalent terminal oxygens."
        elif (element, total) in {("N", 4), ("O", 3)} and not aromatic:
            value = 1
            source, reason = "valence", "Positive charge for filled covalent valence."
        elif (
            (element == "P" and total not in {3, 5})
            or (element == "S" and total not in {2, 4, 6})
            or (not orders and element not in {"C", "N", "O"})
            or total % 1
        ):
            source, reason = "unresolved", "Assign charge for this uncommon valence."
        else:
            value = 0
            source, reason = "valence", "Assumed neutral from local valence and H inventory."
        return SiteFact((i,), None, "formal_charge", value, source, reason)


def interpret(
    structure: NormalizedStructureV1, atom_ids: Collection[int] | None = None
) -> Interpretation:
    """Project selected atoms and incident bonds while preserving all real edges."""
    scope = {a.id for a in structure.atoms} if atom_ids is None else set(atom_ids)
    if not scope:
        return Interpretation(structure, (), frozenset())
    ctx = _Context(structure, scope)
    if not scope <= ctx.atoms.keys():
        raise ValueError("Unknown working chemistry atom.")
    ctx.resolve_orders()
    facts: list[SiteFact] = []
    atoms: list[Atom] = []
    bonds: list[Bond] = []
    for atom in structure.atoms:
        if atom.id in scope and (fact := ctx.atom_fact(atom)) is not None:
            facts.append(fact)
            if fact.value is not None and atom.formal_charge is None:
                atom = atom.model_copy(update={"formal_charge": fact.value})
        atoms.append(atom)
    for bond in structure.bonds:
        if (bond.atom_1_id in scope or bond.atom_2_id in scope) and (
            fact := ctx.bond_fact(bond)
        ) is not None:
            facts.append(fact)
            if fact.value is not None and bond.order is None:
                bond = bond.model_copy(update={"order": fact.value, "aromatic": fact.value == 1.5})
        bonds.append(bond)
    projected = structure.model_copy(update={"atoms": atoms, "bonds": bonds})
    links = frozenset(
        f.bond_id for f in facts if f.source == "coordination" and f.bond_id is not None
    )
    return Interpretation(projected, tuple(facts), links)
