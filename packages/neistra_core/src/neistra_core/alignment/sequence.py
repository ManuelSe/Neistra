"""Correspondence between observed protein residues in two normalized artifacts.

Every pair is ordered (reference, mobile). IDs are local to their respective
artifacts. A sequence match proposes anchors, never authorizes a coordinate edit.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from math import fsum, isfinite

import gemmi
import numpy as np
from scipy.optimize import linear_sum_assignment  # type: ignore[import-untyped]

from neistra_core.components import PROTEIN_NAMES, derive_component_hierarchy
from neistra_core.molecular import NormalizedStructureV1, Residue

type ChainPair = tuple[str, str]
type Chain = tuple[Residue, ...]
type Column = tuple[Residue | None, Residue | None]


class AmbiguousChains(ValueError):
    """More than one assignment is supported by the chain evidence."""


@dataclass(frozen=True, slots=True)
class Correspondence:
    chain_pairs: tuple[ChainPair, ...]
    columns: tuple[Column, ...]
    pairs: tuple[tuple[int, int], ...]
    reference_coverage: float
    mobile_coverage: float
    identity: float

    @property
    def gaps(self) -> tuple[Column, ...]:
        return tuple((a, b) for a, b in self.columns if a is None or b is None)


def protein_chains(structure: NormalizedStructureV1) -> dict[str, Chain]:
    """Keep distinct source polymers even where authors reused a chain ID."""
    membership = {
        residue_id: component.id
        for component in derive_component_hierarchy(structure).components
        if component.category == "protein" and component.classification_status == "assigned"
        for residue_id in component.residue_ids
    }
    groups: dict[str, list[Residue]] = {}
    for residue in structure.residues:
        if residue.id in membership:
            groups.setdefault(membership[residue.id], []).append(residue)
    return {key: tuple(residues) for key, residues in groups.items()}


def assign_chains(
    scores: Mapping[ChainPair, float],
    overrides: Mapping[str, str] | None = None,
) -> tuple[ChainPair, ...]:
    """Maximize total support, treating absent or nonpositive edges as unavailable.

    An override pins one edge, leaving the other assignments free. Reject a
    competing solution within 2% of the support on the *displaced* edges so
    large unaffected chains cannot obscure a difference on a smaller chain.
    """
    fixed = dict(overrides or {})
    if len(set(fixed.values())) != len(fixed):
        raise ValueError("Assign each mobile protein chain at most once.")
    if not all(isfinite(value) for value in scores.values()):
        raise ValueError("Chain scores must be finite.")
    if any(scores.get(pair, 0) <= 0 for pair in fixed.items()):
        raise ValueError("Choose existing protein chains with a supported match.")
    fixed_mobiles = set(fixed.values())
    edges = [
        (a, b)
        for (a, b), score in scores.items()
        if score > 0 and a not in fixed and b not in fixed_mobiles
    ]
    refs = list(dict.fromkeys(a for a, _ in edges))
    mobs = list(dict.fromkeys(b for _, b in edges))
    chosen = fixed.copy()
    if edges:
        # Unavailable edges carry zero weight. Every partial matching can
        # be completed with zeroes, then stripped back to supported pairs.
        if len(refs) * len(mobs) > 16_384:
            raise ValueError("Too many candidate chains. Specify a chain mapping.")
        weights = np.zeros((len(refs), len(mobs)), dtype=np.float64)
        rows = {key: i for i, key in enumerate(refs)}
        cols = {key: i for i, key in enumerate(mobs)}
        for a, b in edges:
            weights[rows[a], cols[b]] = scores[a, b]

        def solve() -> set[ChainPair]:
            ri, ci = linear_sum_assignment(weights, maximize=True)
            return {(refs[i], mobs[j]) for i, j in zip(ri, ci, strict=True) if weights[i, j] > 0}

        best = solve()
        for a, b in best:
            weights[rows[a], cols[b]] = 0
            alternate = solve()
            weights[rows[a], cols[b]] = scores[a, b]
            lost = fsum(scores[p] for p in best - alternate)
            gained = fsum(scores[p] for p in alternate - best)
            if gained >= 0.98 * lost:
                raise AmbiguousChains("Equivalent chain assignments. Choose a chain mapping.")
        chosen.update(best)
    return tuple((a, chosen[a]) for a in dict.fromkeys(a for a, _ in scores) if a in chosen)


def _align(reference: Chain, mobile: Chain) -> gemmi.AlignmentResult:
    # Gemmi's BLOSUM62 alphabet uses three-letter residue names.
    return gemmi.align_string_sequences(
        [r.name.strip().upper() for r in reference],
        [r.name.strip().upper() for r in mobile],
        [],
        gemmi.AlignmentScoring("b"),
    )


def _columns(chain: Chain, other: Chain, result: gemmi.AlignmentResult) -> list[Column]:
    left = result.add_gaps("x" * len(chain), 1)
    right = result.add_gaps("x" * len(other), 2)
    ref_iter, mob_iter = iter(chain), iter(other)
    return [
        (next(ref_iter) if x != "-" else None, next(mob_iter) if y != "-" else None)
        for x, y in zip(left, right, strict=True)
    ]


def sequence_correspondence(
    reference: NormalizedStructureV1,
    mobile: NormalizedStructureV1,
    overrides: Mapping[str, str] | None = None,
) -> Correspondence:
    """Canonical forward traceback for inspection. Check alternatives before fitting."""
    return sequence_candidates(reference, mobile, overrides)[0]


def sequence_candidates(
    reference: NormalizedStructureV1,
    mobile: NormalizedStructureV1,
    overrides: Mapping[str, str] | None = None,
) -> tuple[Correspondence, ...]:
    """Global BLOSUM62 alignment with affine gaps (open 10, extend 1).

    Coverage denominators include every observed protein residue on each
    side. Identity is exact canonical matches per paired column. Unrecognized
    residue names contribute no positive identity evidence.
    """
    refs, mobs = protein_chains(reference), protein_chains(mobile)
    if not refs or not mobs:
        raise ValueError("Both entries need observed protein residues.")
    nref = sum(map(len, refs.values()))
    nmob = sum(map(len, mobs.values()))
    # Bound native traceback allocation and repeated global assignment work.
    if nref * nmob > 64_000_000 or len(refs) * len(mobs) > 16_384:
        raise ValueError("Protein alignment is too large. Use smaller input assemblies.")
    scores = {(a, b): _align(r, m).score for a, r in refs.items() for b, m in mobs.items()}
    chain_pairs = assign_chains(scores, overrides)
    mapping = dict(chain_pairs)
    matched = set(mapping.values())
    columns: list[Column] = []
    reverse: list[Column] = []
    for key, chain in refs.items():
        if key not in mapping:
            columns.extend((residue, None) for residue in chain)
            reverse.extend((residue, None) for residue in chain)
            continue
        other = mobs[mapping[key]]
        result = _align(chain, other)
        forward = _columns(chain, other, result)
        columns.extend(forward)
        # Probe the opposite traceback preference on gapped alignments. This
        # exposes terminal and internal repeats without enumerating all optima.
        if len(forward) > min(len(chain), len(other)):
            backward = _align(chain[::-1], other[::-1])
            if backward.score == result.score:
                reverse.extend(reversed(_columns(chain[::-1], other[::-1], backward)))
                continue
        reverse.extend(forward)
    for key, chain in mobs.items():
        if key not in matched:
            columns.extend((None, residue) for residue in chain)
            reverse.extend((None, residue) for residue in chain)
    first = _correspondence(columns, chain_pairs, nref, nmob)
    if reverse == columns:
        return (first,)
    return first, _correspondence(reverse, chain_pairs, nref, nmob)


def _correspondence(
    columns: list[Column], chain_pairs: tuple[ChainPair, ...], nref: int, nmob: int
) -> Correspondence:
    paired = [(a, b) for a, b in columns if a is not None and b is not None]
    identical = sum(
        a.name.strip().upper() == b.name.strip().upper() in PROTEIN_NAMES for a, b in paired
    )
    return Correspondence(
        chain_pairs=chain_pairs,
        columns=tuple(columns),
        pairs=tuple((a.id, b.id) for a, b in paired),
        reference_coverage=len(paired) / nref,
        mobile_coverage=len(paired) / nmob,
        identity=identical / len(paired) if paired else 0.0,
    )
