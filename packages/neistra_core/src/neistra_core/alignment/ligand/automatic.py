"""Deterministic per-mobile policy. Compare chemical support before scoring."""

from dataclasses import replace

from .mapping import Mappings, NoScaffold, identical, scaffold
from .model import Graph
from .shape import Overlap, color_support, common_sites, features


def automatic(ref: Graph, mob: Graph) -> Mappings | Overlap:
    if match := identical(ref, mob):
        return match
    try:
        match = scaffold(ref, mob)
    except NoScaffold as error:
        explanation = str(error)
    else:
        count = len(match.alternatives[0])
        if count >= 4 and 2 * count >= max(len(ref.ids), len(mob.ids)):
            try:
                match.fit(ref, mob)
            except ValueError:
                explanation = "The common scaffold cannot establish a proper fit."
            else:
                return replace(
                    match, reason="At least four scaffold atoms cover half or more of each ligand."
                )
        else:
            explanation = "Too few atoms share a useful scaffold."
    left, right = features(ref), features(mob)
    if common_sites(left, right) >= 3 and color_support(ref, left) and color_support(mob, right):
        return Overlap("combined", explanation + " Three or more features can match.")
    return Overlap("shape", explanation + " Limited feature support. Compared geometry only.")
