"""Recover a fixed display adjacency from ordered PDB particles and sampled frames.

Distances are in Å. Every pair uses one-based simulation particle IDs. No
electronic structure, chemical order, charge or hydrogen is assigned here.
"""

from __future__ import annotations

import itertools
from array import array
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from typing import Any

import numpy as np
from numpy.typing import NDArray
from rdkit import Chem

from neistra_core.ligands.ccd_catalog import CATALOG_RELEASE

from .connectivity_reference import ConnectivityOptions as ConnectivityOptions
from .connectivity_reference import ConnectivityReference as ConnectivityReference
from .connectivity_reference import reference_edges
from .connectivity_templates import (
    Edge,
    Terminals,
    adjacent,
    match_component,
    match_standard,
    templates,
)
from .periodic import checked_box, nearest
from .topology import _BONDS, _EXPLICIT, TrajectoryTopology

type Sample = tuple[int, NDArray[np.float32], NDArray[np.float64] | None]
# Conservative coordination limits, not a bond-order model.
_LIMITS = {"C": 4, "N": 3, "O": 2, "H": 1, "F": 1, "Cl": 1, "Br": 1, "I": 1, "S": 2, "P": 4}
_MAX_GEOMETRY_PAIRS = 262_144


def sample_indices(segment_frames: tuple[int, ...]) -> tuple[int, ...]:
    """Use first, middle and last from up to eight evenly spaced segments."""
    n = len(segment_frames)
    if not n or min(segment_frames) < 1:
        raise ValueError("Expected nonempty trajectory segments.")
    chosen = {i * (n - 1) // 7 for i in range(8)}
    offset = 0
    indices = []
    for i, size in enumerate(segment_frames):
        if i in chosen:
            indices.extend(sorted({offset, offset + size // 2, offset + size - 1}))
        offset += size
    return tuple(indices)


@dataclass(slots=True)
class _Proposal:
    residue: int
    particles: range
    source: str
    first: int
    stop: int


def _connected(particles: range, pairs: set[Edge]) -> bool:
    if len(particles) < 2 or len(pairs) < len(particles) - 1:
        return False
    adjacent_ids: dict[int, list[int]] = defaultdict(list)
    for a, b in pairs:
        adjacent_ids[a].append(b)
        adjacent_ids[b].append(a)
    stack = [particles.start]
    seen = set(stack)
    while stack:
        for neighbor in adjacent_ids[stack.pop()]:
            if neighbor not in seen:
                stack.append(neighbor)
                seen.add(neighbor)
    return len(seen) == len(particles)


class _Recovery:
    def __init__(self, top: TrajectoryTopology, options: ConnectivityOptions) -> None:
        self.top = top
        self.options = options
        self.references: dict[int, ConnectivityReference] = {}
        for reference in options.references:
            if max(reference.atom_ids) > top.atom_count:
                raise ValueError("Reference particle outside the topology.")
            rid = top.sites[reference.atom_ids[0] - 1].residue_id
            if rid in self.references:
                raise ValueError("Provide only one reference per residue.")
            self.references[rid] = reference

        self.supplied: dict[int, set[Edge]] = defaultdict(set)
        self.external: set[int] = set()
        self.degree: Counter[int] = Counter()
        for a, b in top.edges:
            self.degree.update((a, b))
            r, s = top.sites[a - 1].residue_id, top.sites[b - 1].residue_id
            if r == s:
                self.supplied[r].add((a, b))
            else:
                self.external.update((r, s))

        self.pairs = array("I")
        self.units: list[_Proposal] = []
        self.links: list[_Proposal] = []
        self.budget = _MAX_GEOMETRY_PAIRS
        self.issues: dict[int, str] = {
            rid: "Unresolved cross-link. Supply the missing explicit bond."
            for rid in top.annotation_gaps
        }
        self.additions: dict[Edge, str] = {}

    def propose(self, rid: int, ids: range, source: str, pairs: Iterable[Edge]) -> None:
        first = len(self.pairs) // 2
        for pair in pairs:
            self.pairs.extend(pair)
        proposal = _Proposal(rid, ids, source, first, len(self.pairs) // 2)
        (self.links if source == "link" else self.units).append(proposal)

    def residue(self, rid: int, ids: range, explicit: set[Edge]) -> Terminals | None:
        residue = self.top.residues[rid - 1]
        reference = self.references.get(rid)
        standard = templates().get(residue.name.upper())
        if reference and (
            residue.component_type != "ligand"
            or standard
            or sorted(reference.atom_ids) != list(ids)
        ):
            raise ValueError("Map every particle of exactly one nonstandard ligand residue.")
        if residue.component_type == "ion":
            return None
        if len(ids) < 2 or len(ids) > 256:
            raise ValueError("Unsupported residue size for connectivity recovery.")
        sites = self.top.sites[ids.start - 1 : ids.stop - 1]
        if any(s.alternate or s.element not in _LIMITS for s in sites):
            raise ValueError("Alternate locations, metals or unsupported elements.")
        terminals = None
        if standard:
            source = "template"
            edges, terminals = match_standard(standard, sites, ids)
        elif residue.component_type != "ligand" or rid in self.external or rid in self.issues:
            raise ValueError("Supply explicit connectivity for this residue.")
        elif reference:
            source = "reference"
            edges = reference_edges(self.top, reference)
            try:
                definition = match_component(residue.name.upper(), sites, ids)
            except ValueError:
                # A reference can disambiguate nonstandard atom naming.
                definition = None
            if definition is not None and definition != edges:
                raise ValueError("Reference conflicts with the matching component definition.")
        elif _connected(ids, explicit):
            return None
        else:
            source = "component"
            component = match_component(residue.name.upper(), sites, ids)
            if component is None:
                count = len(ids) * (len(ids) - 1) // 2
                if (
                    len(ids) > 128
                    or count > self.budget
                    or len({s.name for s in sites}) != len(ids)
                    or not any(s.element == "C" for s in sites)
                    or any(s.charge or s.element == "P" for s in sites)
                ):
                    raise ValueError("No unambiguous small organic residue for distance checks.")
                self.budget -= count
                self.propose(rid, ids, "geometry", itertools.combinations(ids, 2))
                return None
            edges = component
        if not explicit <= edges or not _connected(ids, edges):
            raise ValueError("Disconnected or conflicting residue definition.")
        if edges != explicit or reference:
            self.propose(rid, ids, source, sorted(edges))
        return terminals

    def prepare(self, cancel: Callable[[], None]) -> None:
        previous: Terminals | None = None
        offset = 1
        supplied = set(self.top.edges)
        for rid, group in itertools.groupby(self.top.sites, key=lambda s: s.residue_id):
            if rid % 512 == 1:
                cancel()
            ids = range(offset, offset + sum(1 for _ in group))
            offset = ids.stop
            explicit = self.supplied.get(rid, set())
            try:
                terminals = self.residue(rid, ids, explicit)
            except ValueError as error:
                if rid in self.references:
                    raise
                # Preserve the authority of a complete supplied graph even when
                # its residue falls outside our recognized template vocabulary.
                if not _connected(ids, explicit) and not (len(ids) == 1 and rid in self.external):
                    self.issues.setdefault(rid, str(error))
                terminals = None

            if previous and terminals and previous.family == terminals.family and previous.family:
                a, b = previous.end, terminals.start
                left, right = self.top.residues[rid - 2 : rid]
                if a and b and (a, b) not in supplied and left.chain_id == right.chain_id:
                    if adjacent(left, right):
                        self.propose(rid, ids, "link", [(a, b)])
                    else:
                        self.issues[rid] = "Nonconsecutive polymer numbering. Check chain breaks."
            previous = terminals

    def check_valence(self, additions: set[Edge], source: str) -> None:
        for i, extra in Counter(itertools.chain.from_iterable(additions)).items():
            atom = self.top.sites[i - 1]
            limit = _LIMITS[atom.element]
            if atom.charge:
                limit = {
                    ("N", 1): 4,
                    ("N", -1): 2,
                    ("O", -1): 1,
                    ("C", 1): 3,
                    ("C", -1): 3,
                    ("S", -1): 1,
                }.get((atom.element, atom.charge), 0)
            elif atom.element == "N" and source == "template" and atom.charge is None:
                limit = 4
            if self.degree[i] + extra > limit:
                raise ValueError("Conflicting valence or ambiguous neighbors.")

    def accept(self, proposal: _Proposal, pairs: set[Edge]) -> None:
        rid, source = proposal.residue, proposal.source
        if source == "link":
            if rid in self.issues or rid - 1 in self.issues:
                return
            additions = pairs
            source = "template"
        else:
            supplied = self.supplied.get(rid, set())
            if not supplied <= pairs or not _connected(proposal.particles, pairs):
                raise ValueError("Disconnected ligand or conflict with supplied bonds.")
            additions = pairs - supplied
        self.check_valence(additions, source)
        for pair in sorted(additions):
            self.degree.update(pair)
            self.additions[pair] = source

    def finish(self, samples: list[int]) -> TrajectoryTopology:
        additions = tuple(sorted(self.additions))
        sources = [self.additions[edge] for edge in additions]
        counts = {
            key: sources.count(key) for key in ("template", "component", "reference", "geometry")
        }
        counts["explicit"] = len(self.top.edges)
        evidence: dict[str, Any] = {
            "version": 1,
            "catalog": CATALOG_RELEASE if counts["component"] else None,
            "options": self.options.model_dump(mode="json"),
            "samples": samples,
            "counts": counts,
            "sources": sources,
            "unresolved": len(self.issues),
            "issues": [
                {"residue_id": rid, "reason": self.issues[rid]} for rid in sorted(self.issues)[:100]
            ],
        }
        warnings = [w for w in self.top.warnings if w not in {_BONDS, _EXPLICIT}]
        if additions:
            warnings.append("Inferred bonds have no assigned bond orders.")
        if counts["geometry"]:
            warnings.append("Distance-based ligand bonds are provisional. Verify connectivity.")
        if self.issues:
            warnings.append(
                f"Unresolved connectivity in {len(self.issues):,} residues. "
                "Check the topology or supply a mapped reference."
            )
        return replace(
            self.top,
            edges=self.top.edges + additions,
            warnings=tuple(warnings),
            connectivity=evidence,
        )


def _distances(
    delta: NDArray[np.float64],
    box: NDArray[np.float64] | None,
    cancel: Callable[[], None],
) -> NDArray[np.float64]:
    if box is None:
        return np.asarray(np.linalg.norm(delta, axis=1), dtype=np.float64)
    try:
        return np.asarray(np.linalg.norm(nearest(delta, box), axis=1), dtype=np.float64)
    except ValueError:
        # Isolate ambiguous images. A half-cell tie cannot choose an edge.
        if len(delta) == 1:
            return np.array([np.nan])
        if len(delta) >= 128:
            cancel()
        mid = len(delta) // 2
        return np.concatenate(
            (_distances(delta[:mid], box, cancel), _distances(delta[mid:], box, cancel))
        )


def _measure(
    topology: TrajectoryTopology,
    pairs: NDArray[np.uint32],
    frames: Iterable[Sample],
    cancel: Callable[[], None],
) -> tuple[list[int], NDArray[np.float64], NDArray[np.float64]]:
    """Bound resident coordinate data to the current sample and a batch of pairs."""
    indices: list[int] = []
    low, high = np.full(len(pairs), np.inf), np.zeros(len(pairs))
    for index, xyz, box in frames:
        cancel()
        if (
            index < 0
            or (indices and index <= indices[-1])
            or len(indices) >= 24
            or xyz.shape != (topology.atom_count, 3)
            or xyz.dtype != np.float32
            or not np.isfinite(xyz).all()
        ):
            raise ValueError("Expected ordered, finite float32 trajectory samples in Å.")
        if box is not None:
            if box.dtype != np.float64:
                raise ValueError("Expected a float64 periodic cell in Å.")
            checked_box(box)
        indices.append(index)
        for start in range(0, len(pairs), 16384):
            cancel()
            batch = slice(start, start + 16384)
            a, b = pairs[batch].T - 1
            distances = _distances(xyz[a].astype(np.float64) - xyz[b], box, cancel)
            low[batch] = np.minimum(low[batch], distances)
            high[batch] = np.maximum(high[batch], distances)
    if not indices:
        raise ValueError("Connectivity recovery requires a recorded sample.")
    return indices, low, high


def recover(
    topology: TrajectoryTopology,
    frames: Iterable[Sample],
    options: ConnectivityOptions,
    cancel: Callable[[], None] = lambda: None,
) -> TrajectoryTopology:
    """Recover once from a raw topology. Revalidate with the same options and samples."""
    if topology.connectivity is not None:
        raise ValueError("Connectivity must be evaluated from the original topology.")
    if not options.infer or not topology.filename.lower().endswith(".pdb"):
        if options.references:
            raise ValueError("Mapped references require a PDB topology.")
        return topology
    cancel()
    recovery = _Recovery(topology, options)
    recovery.prepare(cancel)
    pairs = np.frombuffer(recovery.pairs, dtype=np.uint32).reshape((-1, 2))
    indices, low, high = _measure(topology, pairs, frames, cancel)
    table = Chem.GetPeriodicTable()
    radii = {key: table.GetRcovalent(key) for key in _LIMITS}
    by_id = np.fromiter((radii.get(site.element, 0) for site in topology.sites), dtype=np.float64)
    a, b = pairs.T - 1
    ideal = by_id[a] + by_id[b]
    # Named bonds permit force-field variation. Unknown organics require a
    # narrower interval at every sample and a gap to all competing contacts.
    plausible = (low >= 0.73 * ideal) & (high <= 1.23 * ideal)
    bonded = (low >= 0.75 * ideal) & (high <= 1.14 * ideal) & (high - low <= 0.25)
    distant = low > np.maximum(1.30 * ideal, 1.0)

    for i, unit in enumerate(itertools.chain(recovery.units, recovery.links)):
        if i % 512 == 0:
            cancel()
        selection = slice(unit.first, unit.stop)
        try:
            accepted = pairs[selection]
            if unit.source == "geometry":
                if len(indices) < 2:
                    raise ValueError("Distance-based recovery needs at least two frames.")
                if not (bonded[selection] | distant[selection]).all():
                    raise ValueError("Clash, ambiguous distance or variable contact across frames.")
                accepted = accepted[bonded[selection]]
            elif unit.source == "link":
                peptide = topology.sites[int(accepted[0, 1]) - 1].element == "N"
                minimum, maximum = (1.15, 1.55) if peptide else (1.40, 1.85)
                if not (minimum <= low[unit.first] <= high[unit.first] <= maximum):
                    raise ValueError("Polymer link distance does not support chain continuity.")
            elif not plausible[selection].all():
                raise ValueError("Sampled distances disagree with the bond definition.")
            recovery.accept(unit, {(int(a), int(b)) for a, b in accepted})
        except ValueError as error:
            if unit.source == "reference":
                raise
            recovery.issues[unit.residue] = str(error)
    cancel()
    return recovery.finish(indices)
