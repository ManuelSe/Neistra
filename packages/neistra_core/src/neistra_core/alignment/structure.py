"""Sequence-independent C-alpha paths and a single proper fit for the whole assembly."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Literal, NamedTuple

import numpy as np
from Bio.PDB.ccealign import run_cealign  # type: ignore[import-not-found]
from pydantic import BaseModel

from neistra_core.alignment.sequence import assign_chains, protein_chains
from neistra_core.molecular import Atom, NormalizedStructureV1
from neistra_core.transforms import Point3D

Pair = tuple[int, int]


class Fit(BaseModel):
    rotation: tuple[Point3D, Point3D, Point3D]
    translation: Point3D
    rmsd: float
    retained: list[int]


def rigid_fit(
    reference: Sequence[Point3D],
    mobile: Sequence[Point3D],
    cutoff: float | None = None,
    *,
    reject_improper_optimum: bool = True,
) -> Fit:
    """Indices refer to the original pair array, including after iterative trimming."""
    x, y = np.asarray(mobile, dtype=float), np.asarray(reference, dtype=float)
    if x.shape != y.shape or x.shape != (len(x), 3) or len(x) < 3:
        raise ValueError("Choose at least three corresponding atoms.")
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        raise ValueError("Fit coordinates must be finite.")
    if cutoff is not None and (not np.isfinite(cutoff) or cutoff <= 0):
        raise ValueError("Outlier distance must be positive.")
    keep = np.arange(len(x))
    for iteration in range(11):
        a, b = x[keep], y[keep]
        u, v = a.mean(axis=0), b.mean(axis=0)
        left, values, right = np.linalg.svd((a - u).T @ (b - v))
        tolerance = max(1e-10, values[0] * 1e-10)
        if values[1] <= tolerance:
            raise ValueError("Fit geometry is underdetermined. Choose noncollinear pairs.")
        rotation = right.T @ left.T
        if np.linalg.det(rotation) < 0:
            if reject_improper_optimum and values[2] > tolerance:
                raise ValueError("The correspondence requires a reflection. Check the pairs.")
            right[-1] *= -1
            rotation = right.T @ left.T
        translation = v - rotation @ u
        errors = np.linalg.norm(a @ rotation.T + translation - b, axis=1)
        if cutoff is None or errors.max() <= cutoff:
            if cutoff is not None and len(keep) < len(x):
                distances = np.linalg.norm(x @ rotation.T + translation - y, axis=1)
                recovered = np.flatnonzero(distances <= cutoff)
                if len(recovered) > len(keep):
                    keep = recovered
                    continue
            return Fit(
                rotation=rotation.tolist(),
                translation=translation.tolist(),
                rmsd=float(np.sqrt(np.mean(errors**2))),
                retained=keep.tolist(),
            )
        # Trim progressively so a displaced domain cannot remove the core at once.
        median = float(np.median(errors))
        limit = median + 3 * float(np.median(np.abs(errors - median)))
        keep = keep[errors <= max(cutoff, min(limit, float(np.quantile(errors, 0.9))))]
        if len(keep) < 3 or len(keep) == len(a) or iteration == 10:
            break
    raise ValueError("Outlier rejection left no stable fit. Review the region or cutoff.")


def anchors(
    model: NormalizedStructureV1, mode: Literal["ca", "backbone"] = "ca"
) -> dict[tuple[int, str], Atom]:
    elements = {"CA": "C"} if mode == "ca" else {"CA": "C", "N": "N", "C": "C", "O": "O"}
    unique: dict[tuple[int, str], Atom] = {}
    seen: set[tuple[int, str]] = set()
    for atom in model.atoms:
        name = atom.name.strip().upper()
        if atom.residue_id is None or elements.get(name) != atom.element.strip().upper():
            continue
        key = (atom.residue_id, name)
        if key in seen:
            unique.pop(key, None)
        else:
            unique[key] = atom
        seen.add(key)
    return unique


def _traces(model: NormalizedStructureV1) -> dict[str, list[Atom]]:
    ca = anchors(model)
    return {
        key: [ca[r.id, "CA"] for r in residues if (r.id, "CA") in ca]
        for key, residues in protein_chains(model).items()
    }


class _Path(NamedTuple):
    support: float
    pairs: list[Pair]
    ambiguous: bool


def _path(ref: list[Atom], mob: list[Atom]) -> _Path:
    n, m = len(ref), len(mob)
    if min(n, m) < 16:
        return _Path(0, [], False)
    if n * n + m * m + n * m > 32_000_000:
        raise ValueError("Structural comparison too large. Narrow the chains or use sequence.")
    x = [a.coordinates for a in ref]
    y = [a.coordinates for a in mob]
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        raise ValueError("Nonfinite C-alpha coordinates.")
    # CE uses eight-residue fragments with a maximum inter-fragment gap of 30.
    paths = run_cealign([list(p) for p in x], [list(p) for p in y], 8, 30)
    candidates: list[tuple[float, Fit]] = []
    best = 0.0
    pairs: list[Pair] = []
    winner: Fit | None = None
    for path in paths:
        i, j = path.path
        if len(i) < max(16, 0.5 * max(n, m)):
            continue
        try:
            fit = rigid_fit([x[k] for k in i], [y[k] for k in j])
        except ValueError:
            continue
        delta = np.asarray(y)[j] @ np.asarray(fit.rotation).T + fit.translation - np.asarray(x)[i]
        # Rank paths by the effective number of close anchors at a 3 Å scale.
        support = float(np.sum(1 / (1 + np.sum(delta**2, axis=1) / 9)))
        if not np.isfinite(support) or support < 0.45 * max(n, m):
            continue
        candidates.append((support, fit))
        if support > best:
            best = support
            pairs = [
                (int(ref[a].residue_id or 0), int(mob[b].residue_id or 0))
                for a, b in zip(i, j, strict=True)
            ]
            winner = fit
    if winner is None:
        return _Path(0, [], False)

    # Compare transformed copies of the same trace, independent of the coordinate
    # origin. Fragment endpoints may differ while giving the same placement.
    trace = np.asarray(y)
    placed = trace @ np.asarray(winner.rotation).T + winner.translation
    for score, alternative in candidates:
        if score < 0.98 * best or alternative is winner:
            continue
        other = trace @ np.asarray(alternative.rotation).T + alternative.translation
        # A near-tie shifting the mobile by at least 1 Å RMS needs manual resolution.
        if np.mean(np.sum((other - placed) ** 2, axis=1)) >= 1.0:
            return _Path(best, pairs, True)
    return _Path(best, pairs, False)


def structural_pairs(
    reference: NormalizedStructureV1, mobile: NormalizedStructureV1, overrides: Mapping[str, str]
) -> tuple[list[Pair], list[tuple[str, str]]]:
    a, b = _traces(reference), _traces(mobile)
    paths = {
        (i, j): _path(x, y)
        for i, x in a.items()
        for j, y in b.items()
        if i not in overrides or overrides[i] == j
    }
    chains = assign_chains({k: v.support for k, v in paths.items() if v.support > 0}, overrides)
    if not chains:
        raise ValueError("No supported fold match. Check coverage or choose explicit pairs.")
    if any(paths[key].ambiguous for key in chains):
        raise ValueError("Ambiguous structural register. Choose explicit residue or atom pairs.")
    return [pair for key in chains for pair in paths[key].pairs], list(chains)
