"""Bounded heavy-atom correspondences and exact, untrimmed proper fits."""

from dataclasses import dataclass
from itertools import product
from typing import Any

import numpy as np
from rdkit import Chem
from rdkit.Chem import rdFMCS

from neistra_core.alignment.structure import Fit, Pair, rigid_fit

from .model import Graph, LigandReport, Method, Pose

MAX_MATCHES = 128
MAX_EMBEDDINGS = 32


class NoScaffold(ValueError):
    """A completed search found insufficient support for a common scaffold."""


@dataclass(frozen=True)
class Mappings:
    method: Method
    reason: str
    alternatives: list[tuple[Pair, ...]]
    warnings: list[str]

    def fit(self, ref: Graph, mob: Graph) -> Pose:
        fits: list[tuple[Fit, tuple[Pair, ...]]] = []
        problem = "No admissible mapping."
        for pairs in self.alternatives:
            try:
                # Opposite rotamers can have an improper unconstrained optimum.
                # Fit the best proper rotation, keeping its nonzero residual.
                fit = rigid_fit(
                    [ref.points[i] for i, _ in pairs],
                    [mob.points[j] for _, j in pairs],
                    reject_improper_optimum=False,
                )
            except ValueError as error:
                problem = str(error)
                continue
            fits.append((fit, pairs))
        if not fits:
            raise ValueError(problem)
        fits.sort(key=lambda item: (item[0].rmsd, item[1]))
        best, mapping = fits[0]
        warnings = list(self.warnings)
        if len(self.alternatives) > 1:
            warnings.append(f"Ambiguous mapping. Compared {len(self.alternatives)} alternatives.")
        if best.rmsd > 2:
            warnings.append("Weak agreement. Mapped RMSD exceeds 2 Å.")
        if min(len(mapping) / len(ref.ids), len(mapping) / len(mob.ids)) < 0.5:
            warnings.append("Less than half of at least one molecule supports this fit.")
        return Pose(
            best,
            LigandReport(
                method=self.method,
                reason=self.reason,
                warnings=warnings,
                atom_pairs=[(ref.ids[i], mob.ids[j]) for i, j in mapping],
                rmsd=best.rmsd,
                reference_coverage=len(mapping) / len(ref.ids),
                mobile_coverage=len(mapping) / len(mob.ids),
            ),
        )


def manual(ref: Graph, mob: Graph, pairs: list[Pair]) -> Mappings:
    for side, graph in enumerate((ref, mob)):
        selected = {p[side] for p in pairs}
        if len(selected) != len(pairs) or not selected.issubset(graph.ids):
            raise ValueError("Choose distinct heavy atoms from the indicated entries.")
    indices = tuple((ref.ids.index(i), mob.ids.index(j)) for i, j in pairs)
    return Mappings("manual", "Uses the selected atom pairs.", [indices], [])


def identical(ref: Graph, mob: Graph) -> Mappings | None:
    if Chem.MolToSmiles(ref.mol) != Chem.MolToSmiles(mob.mol):
        return None
    matches = mob.mol.GetSubstructMatches(
        ref.mol,
        useChirality=True,
        uniquify=False,
        maxMatches=MAX_MATCHES + 1,
    )
    alternatives = [tuple(enumerate(m)) for m in matches[:MAX_MATCHES]]
    if not alternatives:
        raise ValueError("Identical chemistry lacks a supported stereochemical mapping.")
    warnings = ["Symmetry search truncated at 128 mappings."] if len(matches) > MAX_MATCHES else []
    return Mappings(
        "identical", "Same heavy-atom graph, hydrogen state and stereo.", alternatives, warnings
    )


def _same_double_bond_side(a: Any, b: Any, indexes: dict[int, int]) -> bool:
    # E/Z uses priority substituents. An analogue can reverse that priority
    # while retaining the relative sides of the two mapped substituents.
    left, right = list(a.GetStereoAtoms()), list(b.GetStereoAtoms())
    if not left and not right:
        return bool(a.GetStereo() == b.GetStereo())
    if len(left) != 2 or len(right) != 2:
        return False
    if indexes[a.GetBeginAtomIdx()] != b.GetBeginAtomIdx():
        right.reverse()
    inverted = False
    for end, opposite, first, second in (
        (a.GetBeginAtom(), a.GetEndAtomIdx(), left[0], right[0]),
        (a.GetEndAtom(), a.GetBeginAtomIdx(), left[1], right[1]),
    ):
        site = next(
            (
                n.GetIdx()
                for n in end.GetNeighbors()
                if n.GetIdx() != opposite and n.GetIdx() in indexes
            ),
            None,
        )
        if site is None:
            return False
        inverted ^= (site == first) != (indexes[site] == second)
    return bool((a.GetStereo() != b.GetStereo()) == inverted)


def _consistent(ref: Graph, mob: Graph, mapping: tuple[Pair, ...]) -> bool:
    # A generated SMARTS can relax charge, stereo and isotope. Check each embedding.
    indexes = dict(mapping)
    for i, j in mapping:
        a, b = ref.mol.GetAtomWithIdx(i), mob.mol.GetAtomWithIdx(j)
        if (a.GetAtomicNum(), a.GetIsotope(), a.GetFormalCharge(), a.GetIsAromatic()) != (
            b.GetAtomicNum(),
            b.GetIsotope(),
            b.GetFormalCharge(),
            b.GetIsAromatic(),
        ):
            return False
        neighbors = []
        for bond in a.GetBonds():
            k = bond.GetOtherAtomIdx(i)
            if k not in indexes:
                continue
            other = mob.mol.GetBondBetweenAtoms(j, indexes[k])
            if other is None or other.GetBondType() != bond.GetBondType():
                return False
            if not _same_double_bond_side(bond, other, indexes):
                return False
            neighbors.append(k)
        if a.GetChiralTag() or b.GetChiralTag():
            if not (a.GetChiralTag() and b.GetChiralTag()) or len(neighbors) < 3:
                return False
            left = np.asarray([ref.points[k] for k in neighbors[:3]]) - ref.points[i]
            right = np.asarray([mob.points[indexes[k]] for k in neighbors[:3]]) - mob.points[j]
            if np.linalg.det(left) * np.linalg.det(right) <= 0:
                return False
    return True


def scaffold(ref: Graph, mob: Graph) -> Mappings:
    if Chem.MolToSmiles(ref.mol, isomericSmiles=False) == Chem.MolToSmiles(
        mob.mol, isomericSmiles=False
    ) and Chem.MolToSmiles(ref.mol) != Chem.MolToSmiles(mob.mol):
        raise NoScaffold("Stereo or isotope differs on the same graph.")
    params: Any = rdFMCS.MCSParameters()
    params.Timeout = 1
    params.MaximizeBonds = False
    params.BondTyper = rdFMCS.BondCompare.CompareOrderExact
    params.AtomCompareParameters.MatchFormalCharge = True
    # Search topology first. Stereo constraints in the initial toolkit search
    # can drop matching alkenes adjacent to tetrahedral sites or exchanging
    # priorities. Enforce mapped tetrahedra and double-bond sides in _consistent.
    params.AtomCompareParameters.MatchChiralTag = False
    params.BondCompareParameters.MatchStereo = False
    for constraints in (params.AtomCompareParameters, params.BondCompareParameters):
        constraints.CompleteRingsOnly = True
        constraints.RingMatchesRingOnly = True
    result = rdFMCS.FindMCS([ref.mol, mob.mol], params)
    if result.canceled:
        raise ValueError("Scaffold search timed out. Try shape or manual pairs.")
    if result.numAtoms < 3 or result.queryMol is None:
        raise NoScaffold("Inadequate scaffold. Fewer than three heavy atoms match.")
    left, right = (
        graph.mol.GetSubstructMatches(
            result.queryMol, useChirality=True, uniquify=False, maxMatches=MAX_EMBEDDINGS + 1
        )
        for graph in (ref, mob)
    )
    truncated = max(len(left), len(right)) > MAX_EMBEDDINGS
    seen: set[tuple[Pair, ...]] = set()
    alternatives: list[tuple[Pair, ...]] = []
    for a, b in product(left[:MAX_EMBEDDINGS], right[:MAX_EMBEDDINGS]):
        pairs = tuple(sorted(zip(a, b, strict=True)))
        if pairs in seen:
            continue
        seen.add(pairs)
        if _consistent(ref, mob, pairs):
            if len(alternatives) == MAX_MATCHES:
                truncated = True
                break
            alternatives.append(pairs)
    if not alternatives:
        raise NoScaffold("No chemically consistent stereo mapping for this scaffold.")
    return Mappings(
        "scaffold",
        "Largest supported connected heavy-atom scaffold.",
        alternatives,
        ["Scaffold mapping search truncated."] if truncated else [],
    )
