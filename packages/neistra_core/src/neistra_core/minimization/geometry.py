"""Shared geometric acceptance checks without preparation-engine imports."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import numpy as np
from numpy.typing import NDArray
from rdkit import Chem
from scipy.spatial import cKDTree  # type: ignore[import-untyped]

from neistra_core.molecular import NormalizedStructureV1


def introduces_severe_overlap(
    original: NDArray[np.float64],
    final: NDArray[np.float64],
    movable: NDArray[np.int64],
    bonds: set[frozenset[int]],
    checkpoint: Callable[[], None],
) -> bool:
    # All fixed-only pairs are unchanged. Avoid an unbounded global pair set.
    before_tree, after_tree = cKDTree(original), cKDTree(final)
    for index in movable:
        checkpoint()
        i = int(index)
        original_neighbors = set(before_tree.query_ball_point(original[i], 0.6))
        if any(
            j != i and j not in original_neighbors and frozenset((i, j)) not in bonds
            for j in after_tree.query_ball_point(final[i], 0.6)
        ):
            return True
    return False


def geometry_stereo(molecule: Any, coordinates: NDArray[np.float64]) -> tuple[str, ...]:
    copy = Chem.Mol(molecule)
    Chem.RemoveStereochemistry(copy)
    conformer = copy.GetConformer()
    for i, point in enumerate(coordinates):
        conformer.SetAtomPosition(i, tuple(float(v) for v in point))
    Chem.AssignStereochemistryFrom3D(copy, confId=conformer.GetId(), replaceExistingTags=True)
    return tuple(
        [str(a.GetChiralTag()) for a in copy.GetAtoms()]
        + [str(b.GetStereo()) for b in copy.GetBonds()]
    )


def stereo_intent_issue(
    structure: NormalizedStructureV1, perceived: tuple[str, ...]
) -> tuple[str, str] | None:
    for i, atom in enumerate(structure.atoms):
        if atom.stereo and f"CHI_{atom.stereo}" != perceived[i]:
            if (
                atom.stereo not in {"TETRAHEDRAL_CW", "TETRAHEDRAL_CCW"}
                or perceived[i] not in {"CHI_TETRAHEDRAL_CW", "CHI_TETRAHEDRAL_CCW"}
            ):
                return (
                    "stereo_conflict",
                    "Current coordinates do not establish an orientation for "
                    "supplied tetrahedral intent",
                )
            return (
                "stereo_conflict",
                "Current coordinates conflict with supplied tetrahedral intent",
            )
    offset = len(structure.atoms)
    for i, bond in enumerate(structure.bonds):
        if bond.stereo in {None, "", "NONE", "ANY"}:
            continue
        if bond.stereo not in {"E", "Z"}:
            return "unsupported_stereo", "Bond stereo encoding lacks qualified reference semantics"
        observed = perceived[offset + i]
        if f"STEREO{bond.stereo}" != observed:
            if observed not in {"STEREOE", "STEREOZ"}:
                return (
                    "stereo_conflict",
                    "Current coordinates do not establish an orientation for "
                    "supplied E/Z intent",
                )
            return "stereo_conflict", "Current coordinates conflict with supplied E/Z intent"
    return None
