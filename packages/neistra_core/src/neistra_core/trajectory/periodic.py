"""Molecular image operations on Cartesian Å row vectors in simulation order."""

from dataclasses import dataclass
from itertools import product
from math import prod

import numpy as np
from numpy.typing import NDArray
from scipy.sparse import csr_matrix  # type: ignore[import-untyped]
from scipy.sparse.csgraph import (  # type: ignore[import-untyped]
    breadth_first_order,
    connected_components,
)

from .topology import TrajectoryTopology

Points = NDArray[np.float64]


def checked_box(box: Points | None) -> Points:
    if box is None or box.shape != (3, 3) or not np.isfinite(box).all():
        raise ValueError("Periodic display needs a valid cell for each sample.")
    cell = np.asarray(box, dtype=np.float64)
    if np.linalg.det(cell) <= 0 or np.linalg.cond(cell) >= 1e8:
        raise ValueError("Unsupported singular or ill-conditioned periodic cell.")
    return cell


def nearest(delta: Points, box: Points) -> Points:
    """Closest Cartesian displacement, rejecting ambiguous periodic images."""
    cell = checked_box(box)
    inverse = np.linalg.inv(cell)
    reciprocal = np.linalg.norm(inverse, axis=0)
    frac = delta @ inverse
    if not np.isfinite(frac).all() or np.any(np.abs(frac) > 1e10):
        raise ValueError("Periodic displacement exceeds reliable numerical range.")
    frac -= np.rint(frac)
    result = frac @ cell
    # Account for float32 sample precision near a bisector.
    tol = 2e-7 * np.linalg.norm(cell)
    if not np.count_nonzero(cell - np.diag(np.diag(cell))):
        if np.any((0.5 - np.abs(frac)) * np.abs(np.diag(cell)) <= tol):
            raise ValueError("Ambiguous periodic jump at half a box length.")
        return result
    # Any competitive lattice translation n satisfies
    # |frac_i - n_i| <= (candidate radius + tolerance) * ||inverse[:, i]||.
    # Most bonded displacements therefore need only the zero translation.
    radii = np.linalg.norm(result, axis=1)
    mask = (radii + tol) * reciprocal.max() >= 0.5
    if not mask.any():
        return result
    base = result[mask]
    best = base.copy()
    distance = radii[mask]
    second = np.full_like(distance, np.inf)
    limits = np.floor(0.5 + (distance.max() + tol) * reciprocal)
    if prod(int(limit) * 2 + 1 for limit in limits) > 729:
        raise ValueError("Cell too skewed for bounded periodic image search.")
    for offset in product(*(range(-int(k), int(k) + 1) for k in limits)):
        if offset == (0, 0, 0):
            continue
        trial = base - np.asarray(offset) @ cell
        length = np.linalg.norm(trial, axis=1)
        better = length < distance
        best[better] = trial[better]
        second = np.minimum(second, np.maximum(length, distance))
        distance = np.minimum(distance, length)
    if np.any(second - distance <= tol):
        raise ValueError("Ambiguous periodic jump between equally near images.")
    result[mask] = best
    return result


@dataclass(frozen=True)
class ImageState:
    recorded: Points
    continuous: Points

    @property
    def nbytes(self) -> int:
        return self.recorded.nbytes + self.continuous.nbytes


class Periodic:
    """Use fixed components reviewed during import."""

    def __init__(self, topology: TrajectoryTopology) -> None:
        if topology.unresolved:
            raise ValueError("Unresolved connectivity. Reimport with a bonded topology.")
        n = topology.atom_count
        pairs = np.asarray(topology.edges, dtype=np.int64).reshape(-1, 2) - 1
        self.a, self.b = pairs.T
        graph = csr_matrix((np.ones(len(pairs)), (self.a, self.b)), shape=(n, n))
        count, components = connected_components(graph, directed=False)
        self.groups = np.asarray(components, dtype=np.int64)
        self.sizes = np.bincount(self.groups)
        roots = np.full(count, n)
        np.minimum.at(roots, self.groups, np.arange(n))
        residue_groups: dict[int, int] = {}
        chain_groups: dict[int, int] = {}
        solvent = np.empty(n, dtype=np.bool_)
        for i, site in enumerate(topology.sites):
            residue = topology.residues[site.residue_id - 1]
            group = int(self.groups[i])
            kind = residue.component_type
            solvent[i] = kind in {"water", "ion"}
            if (
                residue_groups.setdefault(site.residue_id, group) != group
                or (kind != "ion" and self.sizes[group] == 1)
                or (
                    kind == "polymer"
                    and topology.filename.lower().endswith(".pdb")
                    and chain_groups.setdefault(residue.chain_id, group) != group
                )
            ):
                raise ValueError(
                    "Incomplete molecular connectivity. Supply explicit bonds or PRMTOP."
                )
        self.solvent = solvent[roots]
        if (self.solvent[self.groups] != solvent).any():
            raise ValueError("Solvent and solute share a connected component.")
        # One auxiliary vertex connects all roots. Precompute a spanning forest.
        rows = np.concatenate([self.a, np.full(count, n)])
        cols = np.concatenate([self.b, roots])
        tree = csr_matrix((np.ones(len(rows)), (rows, cols)), shape=(n + 1, n + 1))
        _, parent = breadth_first_order(tree, n, directed=False)
        self.parent = np.asarray(parent[:n], dtype=np.int64)
        self.parent[roots] = roots

    def _whole(self, xyz: Points, cell: Points) -> Points:
        differences = xyz[self.b] - xyz[self.a]
        vectors = nearest(differences, cell)
        if np.allclose(differences, vectors, atol=1e-9, rtol=1e-12):
            return xyz.copy()
        # Propagate edge translations by pointer doubling, even on long chains.
        parent = self.parent
        shifts = np.zeros_like(xyz)
        correction = vectors - differences
        for child, other, sign in ((self.b, self.a, 1), (self.a, self.b, -1)):
            branch = parent[child] == other
            shifts[child[branch]] = sign * correction[branch]
        while True:
            ancestor = parent[parent]
            if np.array_equal(parent, ancestor):
                break
            shifts += shifts[parent]
            parent = ancestor
        whole = xyz + shifts
        if not np.allclose(whole[self.b] - whole[self.a], vectors, atol=1e-7, rtol=1e-10):
            raise ValueError("Periodic cycle does not close. Check bonds and cell.")
        return whole

    def apply(
        self, xyz: Points, box: Points | None, mode: str, previous: ImageState | None = None
    ) -> tuple[Points, ImageState | None]:
        if xyz.shape != (len(self.groups), 3) or not np.isfinite(xyz).all():
            raise ValueError("Expected finite Cartesian coordinates in simulation order.")
        cell = checked_box(box)
        whole = self._whole(np.asarray(xyz, dtype=np.float64), cell)
        if mode == "whole":
            return whole, None
        centers = np.column_stack([np.bincount(self.groups, weights=x) for x in whole.T]).astype(
            np.float64, copy=False
        )
        centers /= self.sizes[:, None]
        state = None
        if mode == "wrap":
            shift = -np.floor(centers @ np.linalg.inv(cell)) @ cell
        elif mode == "solvent":
            if self.solvent.all() or not self.solvent.any():
                raise ValueError("Reimaging requires both solute and solvent molecules.")
            origin = whole[~self.solvent[self.groups]].mean(axis=0)
            delta = centers[self.solvent] - origin
            shift = np.zeros_like(centers)
            shift[self.solvent] = nearest(delta, cell) - delta
        elif mode == "continuous":
            unwrapped = centers
            if previous is not None:
                unwrapped = previous.continuous + nearest(centers - previous.recorded, cell)
            state = ImageState(centers, unwrapped)
            shift = unwrapped - centers
        else:
            raise ValueError("Unknown periodic operation.")
        whole += shift[self.groups]
        return whole, state
