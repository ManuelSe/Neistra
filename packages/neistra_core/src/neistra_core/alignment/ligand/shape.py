"""Independent volumetric and feature-site objectives on observed heavy atoms."""

from collections import Counter
from dataclasses import dataclass
from functools import cache
from itertools import combinations, islice, product
from math import isfinite
from pathlib import Path
from typing import Any, Literal

import numpy as np
from rdkit import Chem, RDConfig
from rdkit.Chem import ChemicalFeatures, rdShapeAlign
from rdkit.Geometry import Point3D as RDPoint
from scipy.optimize import linear_sum_assignment  # type: ignore[import-untyped]

from neistra_core.alignment.structure import Fit, rigid_fit
from neistra_core.transforms import Point3D

from .model import Graph, LigandReport, Pose

FeatureMethod = Literal["shape", "combined", "pharmacophore"]
FAMILIES = ("Donor", "Acceptor", "Aromatic", "PosIonizable", "NegIonizable", "Hydrophobe")
MAX_TRIPLETS = 8192
MAX_FITS = 256
RADIUS = 1.5


@dataclass(frozen=True)
class Sites:
    families: tuple[int, ...]
    points: tuple[Point3D, ...]


@cache
def _factory() -> Any:
    factory: Any = ChemicalFeatures
    return factory.BuildFeatureFactory(str(Path(RDConfig.RDDataDir) / "BaseFeatures.fdef"))


def features(graph: Graph) -> Sites:
    labels: list[int] = []
    points: list[Point3D] = []
    for site in _factory().GetFeaturesForMol(graph.mol):
        family = site.GetFamily()
        if family not in FAMILIES:
            continue
        p = site.GetPos()
        labels.append(FAMILIES.index(family) + 1)
        points.append((p.x, p.y, p.z))
    return Sites(tuple(labels), tuple(points))


def common_sites(left: Sites, right: Sites) -> int:
    return sum((Counter(left.families) & Counter(right.families)).values())


def _shape_options(sites: Sites | None) -> Any:
    opts: Any = rdShapeAlign.ShapeInputOptions()
    opts.useColors = sites is not None
    if sites is not None:
        opts.customFeatures = tuple(
            (label, RDPoint(*coords), 1.0)
            for label, coords in zip(sites.families, sites.points, strict=True)
        )
    return opts


def color_support(graph: Graph, sites: Sites) -> bool:
    # Some graphs receive custom sites but zero native color self-overlap.
    # Such a search would silently optimize only the shape.
    return (
        bool(sites.points)
        and rdShapeAlign.PrepareConformer(graph.mol, -1, _shape_options(sites)).sof > 0
    )


def _unit(value: float) -> float:
    # Float accumulation can exceed unity slightly for a self-overlay.
    if not isfinite(value) or not -1e-5 <= value <= 1.00001:
        raise ValueError("Overlap scoring failed for this geometry.")
    return max(0.0, min(1.0, value))


def _symmetric(graph: Graph) -> bool:
    points = np.asarray(graph.points)
    values = np.linalg.svd(points - points.mean(axis=0), compute_uv=False)
    if values[1] <= max(1e-8, values[0] * 1e-6):
        raise ValueError("Choose a shape with at least three noncollinear heavy atoms.")
    ranks = Chem.CanonicalRankAtoms(graph.mol, breakTies=False)
    return (
        len(set(ranks)) < len(ranks)
        or min(values[0] - values[1], values[1] - values[2]) <= 0.03 * values[0]
    )


def volume(ref: Graph, mob: Graph, combined: bool) -> Pose:
    warnings = []
    if any((_symmetric(ref), _symmetric(mob))):
        warnings.append("Symmetry or similar dimensions may allow alternative orientations.")
    left = features(ref) if combined else None
    right = features(mob) if combined else None
    if left and right:
        support = common_sites(left, right)
        if not support:
            raise ValueError("No shared chemical features. Try Shape.")
        if not (color_support(ref, left) and color_support(mob, right)):
            raise ValueError("Feature overlap is unavailable for this graph. Try Shape.")
        if support < 3:
            warnings.append("Fewer than three chemical features can match.")
    probe = Chem.Mol(mob.mol)
    shape, color = rdShapeAlign.AlignMol(
        ref.mol,
        probe,
        _shape_options(left),
        _shape_options(right),
        opt_param=0.5 if combined else 1.0,
    )
    # Reconstruct the proper transform in double precision. The toolkit writes
    # approximate single-precision atom positions into its disposable probe.
    fit = rigid_fit(probe.GetConformer().GetPositions().tolist(), mob.points)
    if fit.rmsd > 1e-3:
        raise ValueError("Shape optimizer failed to preserve the rigid geometry.")
    if shape < 0.5:
        warnings.append("Weak shape overlap. Inspect the pose.")
    if combined and color < 0.25:
        warnings.append("Weak chemical feature overlap. Check the chemical state.")
    return Pose(
        fit,
        LigandReport(
            method="combined" if combined else "shape",
            reason="Equal weight for shape and chemical overlap."
            if combined
            else "Geometry only. Different chemical groups can occupy the same volume.",
            shape_score=_unit(shape),
            feature_score=_unit(color) if combined else None,
            warnings=warnings,
        ),
    )


def _compare(left: Sites, right: Sites, fit: Fit) -> tuple[int, float]:
    moved = np.asarray(right.points) @ np.asarray(fit.rotation).T + fit.translation
    distances = np.linalg.norm(np.asarray(left.points)[:, None] - moved, axis=2)
    same = np.asarray(left.families)[:, None] == np.asarray(right.families)
    # Prefer one more valid site over any improvement in residual distances.
    ok = same & (distances <= RADIUS)
    assignment = linear_sum_assignment(np.where(ok, distances, RADIUS * (len(left.points) + 1)))
    residuals = distances[assignment][ok[assignment]]
    return len(residuals), float(residuals.sum())


def pharmacophore(ref: Graph, mob: Graph) -> Pose:
    left, right = features(ref), features(mob)
    if common_sites(left, right) < 3:
        raise ValueError("Fewer than three compatible pharmacophore sites.")
    if max(len(left.points), len(right.points)) > 64:
        raise ValueError("Too many feature sites for bounded pharmacophore matching.")
    x, y = np.asarray(left.points), np.asarray(right.points)
    dx = np.linalg.norm(x[:, None] - x, axis=2)
    dy = np.linalg.norm(y[:, None] - y, axis=2)
    # Enumerate distinct sites before spending the fit budget. Otherwise one
    # repeated family can exhaust the search without a single valid triplet.
    compatible = {
        i: [j for j, family in enumerate(right.families) if family == label]
        for i, label in enumerate(left.families)
    }
    triplets = (
        tuple(zip(indices, partners, strict=True))
        for indices in combinations(compatible, 3)
        for partners in product(*(compatible[i] for i in indices))
        if len(set(partners)) == 3
    )
    trials: list[tuple[int, float, Fit]] = []
    truncated = False
    for index, triplet in enumerate(islice(triplets, MAX_TRIPLETS + 1)):
        if index == MAX_TRIPLETS or len(trials) == MAX_FITS:
            truncated = True
            break
        if any(
            dx[i, k] < 0.25 or dy[j, other] < 0.25 or abs(dx[i, k] - dy[j, other]) > RADIUS
            for (i, j), (k, other) in combinations(triplet, 2)
        ):
            continue
        try:
            fit = rigid_fit(
                [left.points[i] for i, _ in triplet], [right.points[j] for _, j in triplet]
            )
        except ValueError:
            continue
        count, residual = _compare(left, right, fit)
        if count >= 3:
            trials.append((count, residual, fit))
    if not trials:
        if truncated:
            raise ValueError("Feature search truncated before finding a supported triplet.")
        raise ValueError("No supported noncollinear feature triplet in the bounded search.")
    trials.sort(key=lambda trial: (-trial[0], trial[1]))
    count, residual, best = trials[0]
    warnings = []
    score = 2 * count / (len(left.points) + len(right.points))
    if score < 0.5 or count == 3:
        warnings.append("Limited pharmacophore support. Inspect other orientations.")
    if truncated:
        warnings.append("Feature triplet search truncated. Other orientations may fit.")
    if any(
        n == count
        and error <= residual + 0.1 * count
        and (
            not np.allclose(candidate.rotation, best.rotation, atol=0.05)
            or not np.allclose(candidate.translation, best.translation, atol=0.5)
        )
        for n, error, candidate in trials[1:]
    ):
        warnings.append("Ambiguous feature alignment. Other orientations score similarly.")
    return Pose(
        best,
        LigandReport(
            method="pharmacophore",
            reason="Matched same-family feature sites within 1.5 Å.",
            warnings=warnings,
            feature_score=score,
            matched_features=count,
        ),
    )


@dataclass(frozen=True)
class Overlap:
    method: FeatureMethod
    reason: str | None = None

    def fit(self, ref: Graph, mob: Graph) -> Pose:
        if self.method == "pharmacophore":
            return pharmacophore(ref, mob)
        pose = volume(ref, mob, self.method == "combined")
        if self.reason:
            pose.report.reason = self.reason
            if "Stereo or isotope" in self.reason:
                pose.report.warnings.append(
                    "Stereo or isotope mismatch. No chemical mapping was applied."
                )
        return pose
