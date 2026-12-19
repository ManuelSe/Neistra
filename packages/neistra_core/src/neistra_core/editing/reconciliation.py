"""Endpoint-local destructive H proposals; additive completion retains its contract."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from itertools import permutations
from typing import Any, Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from rdkit import Chem
from scipy.spatial import cKDTree  # type: ignore[import-untyped]

from neistra_core.chemistry_intent import read_intent
from neistra_core.editing.geometry import covalent_length
from neistra_core.editing.hydrogen import (
    MAX_ANALYZED,
    MAX_CONTEXT,
    MAX_COORDINATES,
    MAX_DIAGNOSTICS,
    MAX_HYDROGENS,
    MAX_SITES,
    Geometry,
    HydrogenBuilder,
    HydrogenDiagnostic,
    UnsupportedSite,
    fit_coordination,
    reconcile_current_stereo,
)
from neistra_core.hydrogen_protection import (
    ordinary_generated,
    protection_facts,
)
from neistra_core.molecular import (
    Atom,
    Bond,
    InferenceRecord,
    MolecularWarning,
    NormalizedStructureV1,
)
from neistra_core.working_chemistry import interpret


class ReconciliationSite(BaseModel):
    model_config = ConfigDict(frozen=True)
    atom_id: int
    status: Literal["complete", "unchanged", "skipped", "unprocessed"]
    geometry: Geometry | None = None
    added_hydrogen_ids: list[int] = Field(default_factory=list)
    removed_hydrogen_ids: list[int] = Field(default_factory=list)
    moved_hydrogen_ids: list[int] = Field(default_factory=list)


class ReconciliationReport(BaseModel):
    model_config = ConfigDict(frozen=True)
    policy: Literal["reconcile_if_possible", "automatic"] = "reconcile_if_possible"
    status: Literal["complete", "partial", "unchanged", "unresolved"]
    target_count: int
    completed_count: int
    unchanged_count: int
    skipped_count: int
    unprocessed_count: int
    added_hydrogen_count: int
    removed_hydrogen_count: int
    moved_hydrogen_count: int
    sites: list[ReconciliationSite]
    diagnostics: list[HydrogenDiagnostic]
    reason_counts: dict[str, int]
    diagnostics_truncated: bool


@dataclass(frozen=True)
class ReconciliationResult:
    structure: NormalizedStructureV1
    report: ReconciliationReport
    warnings: tuple[MolecularWarning, ...]


def deleted_hydrogen_parents(structure: NormalizedStructureV1) -> set[int]:
    return {
        i
        for record in structure.inferences
        if record.code == "model_hydrogen_deleted"
        for i in record.atom_ids
    }


def update_hydrogen_intent(
    before: NormalizedStructureV1,
    draft: NormalizedStructureV1,
    *,
    deletion: bool = False,
) -> NormalizedStructureV1:
    """Track only deliberate removals. Call before automatic maintenance."""
    previous = deleted_hydrogen_parents(before)
    if not previous and not deletion:
        return draft

    def attachments(model: NormalizedStructureV1) -> set[tuple[int, int]]:
        hydrogens = {a.id for a in model.atoms if a.element in {"H", "D", "T"}}
        return {
            (i, j)
            for b in model.bonds
            for i, j in ((b.atom_1_id, b.atom_2_id), (b.atom_2_id, b.atom_1_id))
            if i not in hydrogens and j in hydrogens
        }

    old, current = attachments(before), attachments(draft)
    blocked = previous.copy()
    if deletion:
        blocked.update(i for i, _ in old - current)
    blocked.difference_update(i for i, _ in current - old)
    blocked.intersection_update(a.id for a in draft.atoms if a.element not in {"H", "D", "T"})
    if blocked == previous:
        return draft
    records = [r for r in draft.inferences if r.code != "model_hydrogen_deleted"]
    if blocked:
        records.append(
            InferenceRecord(
                code="model_hydrogen_deleted",
                atom_ids=sorted(blocked),
                message="Explicit H removal. Add or complete H to resume automatic addition here.",
            )
        )
    return draft.model_copy(update={"inferences": records})


def _without(structure: NormalizedStructureV1, removed: set[int]) -> NormalizedStructureV1:
    indices = [n for n, a in enumerate(structure.atoms) if a.id not in removed]
    return structure.model_copy(
        update={
            "atoms": [structure.atoms[n] for n in indices],
            "bonds": [b for b in structure.bonds if not removed & {b.atom_1_id, b.atom_2_id}],
            "conformers": [
                c.model_copy(update={"coordinates": [c.coordinates[n] for n in indices]})
                for c in structure.conformers
            ],
        }
    )


def _covalent_projection(model: NormalizedStructureV1, targets: list[int]) -> NormalizedStructureV1:
    """Resolve target valences and their bounded stereo context without metal links."""
    scope = set(targets).intersection(a.id for a in model.atoms)
    if not scope:
        return model
    adjacency: dict[int, list[int]] = {}
    for b in model.bonds:
        adjacency.setdefault(b.atom_1_id, []).append(b.atom_2_id)
        adjacency.setdefault(b.atom_2_id, []).append(b.atom_1_id)
    # Immediate neighbours (including retained H) always inform local maintenance.
    # Additional atoms are only for complete, bounded stereo contexts.
    scope.update(j for i in targets for j in adjacency.get(i, []))
    # Stereo traversal stops at metal centers. An N-Fe contact must not
    # turn a small ligand edit into charge inference across an entire
    # protein. Retain all edges here for the actual valence decision.
    ordinary = {
        a.id for a in model.atoms
        if a.element in {"H", "C", "N", "O", "S", "P", "F", "Cl", "Br", "I"}
    }
    frontier = sorted(scope)
    limit = min(MAX_ANALYZED, max(MAX_CONTEXT, len(scope)))
    for i in frontier:
        if len(scope) >= limit:
            break
        if i not in ordinary:
            continue
        for j in adjacency.get(i, []):
            if len(scope) >= limit:
                break
            if j in ordinary and j not in scope:
                scope.add(j)
                frontier.append(j)
    result = interpret(model, scope)
    return result.structure.model_copy(
        update={"bonds": [b for b in result.structure.bonds if b.id not in result.coordination]}
    )


def _restore_authored(
    draft: NormalizedStructureV1, result: NormalizedStructureV1, removed: set[int]
) -> NormalizedStructureV1:
    """Keep new H, real geometry and stereo. Never publish projected valence evidence."""
    original = {a.id: a for a in draft.atoms}
    current = {b.id: b for b in result.bonds}
    retained = [
        b.model_copy(update={"stereo": current[b.id].stereo})
        if b.id in current and b.stereo != current[b.id].stereo
        else b
        for b in draft.bonds
        if b.atom_1_id not in removed and b.atom_2_id not in removed
    ]
    old_bonds = {b.id for b in draft.bonds}
    return result.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"formal_charge": original[a.id].formal_charge})
                if a.id in original and a.formal_charge != original[a.id].formal_charge
                else a
                for a in result.atoms
            ],
            "bonds": retained + [b for b in result.bonds if b.id not in old_bonds],
        }
    )


def reconcile_hydrogens(
    before: NormalizedStructureV1,
    draft: NormalizedStructureV1,
    targets: list[int],
    *,
    next_atom_id: int,
    next_bond_id: int,
    operation: str,
    atom_limit: int,
    inferred_deletion: bool = False,
    policy: Literal["reconcile_if_possible", "automatic"] = "reconcile_if_possible",
    suppressed_targets: set[int] | None = None,
    qualified_fragment_atom_ids: frozenset[int] = frozenset(),
) -> ReconciliationResult:
    """Compute complete per-site conformer changes before materializing any change."""
    find_centres: Any = Chem.FindMolChiralCenters
    target_count = len(targets)
    targets = sorted(targets)[:MAX_SITES]
    authored = draft
    deleted_at = deleted_hydrogen_parents(draft)
    intent = read_intent(draft)
    try:
        if policy == "automatic":
            before = _covalent_projection(before, targets)
            draft = _covalent_projection(draft, targets)
        original = HydrogenBuilder(before)
        current = HydrogenBuilder(draft)
    except ValueError as context_error:
        report = ReconciliationReport(
            policy=policy,
            status="unresolved",
            target_count=target_count,
            completed_count=0,
            unchanged_count=0,
            skipped_count=len(targets),
            unprocessed_count=target_count - len(targets),
            added_hydrogen_count=0,
            removed_hydrogen_count=0,
            moved_hydrogen_count=0,
            sites=[ReconciliationSite(atom_id=t, status="skipped") for t in targets],
            diagnostics=[
                HydrogenDiagnostic(
                    atom_id=t, reason="invalid_conformer_context", message=str(context_error)
                )
                for t in targets[:MAX_DIAGNOSTICS]
            ],
            reason_counts={"invalid_conformer_context": target_count},
            diagnostics_truncated=target_count > min(len(targets), MAX_DIAGNOSTICS),
        )
        return ReconciliationResult(
            authored,
            report,
            (
                MolecularWarning(
                    code="model_hydrogen_invalid_conformer_context",
                    operation=f"model.{operation}",
                    message=f"Direct draft retained; H reconciliation unavailable: {context_error}",
                ),
            ),
        )
    try:
        facts = protection_facts(draft if policy == "automatic" else before)
    except ValueError:
        facts = {}
    target_h = {
        t: sorted(i for i, _ in current.adjacency[t] if current.atoms[i].element in {"H", "D", "T"})
        for t in targets
    }
    stripped = _without(draft, {i for ids in target_h.values() for i in ids})
    # An edited carbon may exceed valence only because it still has the old
    # H inventory. Carry a previously supported neutral carbon through the
    # trial removal. The ordinary-identity and incident-order checks below
    # still gate any destructive change.
    retry: set[int] = set()
    if policy == "automatic":
        retry = {
            t
            for t, ids in target_h.items()
            if ids
            and t not in intent.charges
            and t in original.atoms
            and current.atoms[t].element == original.atoms[t].element == "C"
            and current.atoms[t].formal_charge is None
            and original.atoms[t].formal_charge == 0
            and sum(b.order or 0 for _, b in current.adjacency[t]) > 4
        }
        if retry:
            stripped = stripped.model_copy(
                update={
                    "atoms": [
                        a.model_copy(update={"formal_charge": 0}) if a.id in retry else a
                        for a in stripped.atoms
                    ]
                }
            )
    builder = HydrogenBuilder(stripped)
    points = {c.id: np.asarray(c.coordinates) for c in draft.conformers}
    active = next(n for n, c in enumerate(draft.conformers) if c.id == draft.active_conformer_id)
    sites: list[ReconciliationSite] = []
    diagnostics: list[HydrogenDiagnostic] = []
    reasons: Counter[str] = Counter()
    removed: set[int] = set()
    moved: dict[int, list[tuple[float, float, float]]] = {}
    substitutions: dict[int, list[tuple[float, float, float]]] = {}
    additions: list[Atom] = []
    bonds: list[Bond] = []
    added_frames: list[list[tuple[float, float, float]]] = [[] for _ in draft.conformers]
    inferences = []
    rows = work = 0
    source_floor = max((a.source_index for a in draft.atoms), default=-1) + 1

    def diagnostic(
        target: int, reason: str, message: str, conformers: list[int] | None = None
    ) -> None:
        reasons[reason] += 1
        if len(diagnostics) < MAX_DIAGNOSTICS:
            diagnostics.append(
                HydrogenDiagnostic(
                    atom_id=target, reason=reason, message=message, conformer_ids=conformers or []
                )
            )

    def require_ordinary(atom: Atom) -> None:
        fact = facts.get(atom.id)
        if (
            not fact
            or not fact.matches(atom)
            or fact.isotope is None
            or fact.radical_electrons is None
        ):
            raise UnsupportedSite(
                "protection_unknown",
                "Source isotope/radical identity is not established; H unchanged.",
            )
        if not fact.ordinary:
            raise UnsupportedSite(
                "protected_identity",
                "Isotope-labelled or radical site/H is protected; H unchanged.",
            )

    if target_count > len(targets):
        diagnostic(
            targets[-1], "target_budget", "Target-site budget exhausted; remaining H unchanged."
        )
        reasons["target_budget"] = target_count - len(targets)
    has_h_target = any(current.atoms[t].element in {"H", "D", "T"} for t in targets)
    for target in sorted(targets):
        h_ids = target_h[target]
        try:
            parent = builder.atoms.get(target, current.atoms[target])
            if (
                target in (suppressed_targets or set())
                or parent.element in {"H", "D", "T"}
                or has_h_target
            ):
                raise UnsupportedSite(
                    "explicit_hydrogen_edit",
                    "H endpoint edit retained literally; no H re-added or reconciled.",
                )
            if inferred_deletion:
                raise UnsupportedSite(
                    "inferred_bond_deletion",
                    "Display-only removal has no authoritative valence decrement; H unchanged.",
                )
            require_ordinary(parent)
            for h in h_ids:
                atom = current.atoms[h]
                require_ordinary(atom)
                incident = current.adjacency[h]
                if (
                    h in intent.charges
                    or any(b.id in intent.orders for _, b in incident)
                    or atom.element != "H"
                    or atom.formal_charge != 0
                    or len(incident) != 1
                    or incident[0][0] != target
                    or incident[0][1].order != 1.0
                    or incident[0][1].aromatic
                    or original.atoms.get(h, atom).stereo not in {None, "NONE"}
                    or atom.alternate_location not in {None, "", parent.alternate_location}
                ):
                    raise UnsupportedSite(
                        "protected_hydrogen",
                        "Charged, ambiguous, nonterminal or stereo-significant H is protected.",
                    )
            # Only the direct editor's verified five-template construction can
            # supply these fresh IDs.  Preserve its complete C/O geometry;
            # original parent sites and every other editing path still reconcile.
            if (
                target in qualified_fragment_atom_ids
                and target not in original.atoms
                and parent.element in {"C", "O"}
                and parent.formal_charge == 0
                and set(h_ids) <= qualified_fragment_atom_ids
                and all(
                    b.order in {1.0, 1.5, 2.0, 3.0} and b.aromatic == (b.order == 1.5)
                    for _, b in current.adjacency[target]
                )
                and sum(b.order or 0 for _, b in current.adjacency[target])
                == {"C": 4.0, "O": 2.0}[parent.element]
            ):
                sites.append(ReconciliationSite(atom_id=target, status="unchanged"))
                continue
            amount, shape = builder.automatic_configuration(
                target,
                bounded_sulfur=policy == "automatic",
                provisional_aromatic_carbon=policy == "automatic",
            )
            if target in deleted_at and amount > len(h_ids):
                raise UnsupportedSite(
                    "explicit_hydrogen_edit",
                    "Previously deleted H remains absent. Add or complete H here to resume.",
                )
            aromatic = any(b.aromatic or b.order == 1.5 for _, b in builder.adjacency[target])
            if aromatic and policy != "automatic":
                raise UnsupportedSite(
                    "aromatic_reconciliation",
                    "Aromatic H reconciliation is outside this profile; draft retained.",
                )
            if len(h_ids) > 4 or amount > 4:
                raise UnsupportedSite(
                    "site_capacity",
                    "Local H coordination exceeds this bounded profile; H unchanged.",
                )
            previous_orders = sorted(b.order or 0 for _, b in original.adjacency.get(target, []))
            next_orders = sorted(b.order or 0 for _, b in current.adjacency[target])
            prior = original.atoms.get(target)
            same_parent = prior is not None and (prior.element, prior.formal_charge) == (
                parent.element,
                parent.formal_charge,
            )
            if amount == len(h_ids) and previous_orders == next_orders and same_parent:
                sites.append(ReconciliationSite(atom_id=target, status="unchanged", geometry=shape))
                continue
            retained = h_ids[:amount]
            deleted = h_ids[amount:]
            new_count = max(0, amount - len(h_ids))
            needed = max(len(h_ids), amount)
            if (
                work + needed > MAX_HYDROGENS
                or rows + needed * len(draft.conformers) > MAX_COORDINATES
                or len(draft.atoms) - len(removed) - len(deleted) + len(additions) + new_count
                > atom_limit
            ):
                raise UnsupportedSite(
                    "reconciliation_budget",
                    "Whole-site H/coordinate/entry budget exhausted; H unchanged.",
                )
            work += needed
            rows += needed * len(draft.conformers)
            neighbors = [i for i, _ in builder.adjacency[target]]
            stereo = False
            if shape == "tetrahedral" and amount == 1 and len(neighbors) == 3:
                mol, mapping = builder.chemical_context(target)
                dependency_ids = set(mapping) | {
                    i for parent_id in mapping for i, _ in current.adjacency[parent_id]
                }
                for i in dependency_ids:
                    fact = facts.get(i)
                    if not fact or not fact.matches(current.atoms[i]) or not fact.ordinary:
                        raise UnsupportedSite(
                            "protected_stereo_context",
                            "Unknown/protected stereo context prevents automatic H choice.",
                        )
                stereo = mapping[target] in {
                    idx for idx, _ in find_centres(mol, includeUnassigned=True)
                }
                if stereo and len(h_ids) != 1:
                    raise UnsupportedSite(
                        "undetermined_configuration",
                        "New stereocentre needs explicit manual H placement; H unchanged.",
                    )
            frames: list[list[tuple[float, float, float]]] = []
            mismatch: list[int] = []
            replacement = (
                policy == "automatic"
                and prior is not None
                and prior.element == "H"
                and parent.element in {"C", "N", "O", "S"}
                and len(neighbors) == 1
                and len(original.adjacency[target]) == 1
                and original.adjacency[target][0][0] == neighbors[0]
                and current.adjacency[target][0][1].order == 1
            )
            positions: list[tuple[float, float, float]] = []
            # Ideal methyl spacing for both direct substitution and fragment
            # addition. Preserve established radius-based lengths elsewhere.
            h_length = (
                1.09
                if policy == "automatic"
                and parent.element == "C"
                and amount == 3
                and shape == "tetrahedral"
                else covalent_length(parent.element, "H")
            )
            for conformer in draft.conformers:
                pts = points[conformer.id]
                center = pts[current.indices[target]]
                vectors = np.asarray([pts[current.indices[i]] - center for i in neighbors]).reshape(
                    (-1, 3)
                )
                norms = np.linalg.norm(vectors, axis=1)
                if (
                    not np.isfinite(center).all()
                    or not np.isfinite(norms).all()
                    or any(norms < 1e-6)
                ):
                    raise UnsupportedSite(
                        "degenerate_geometry",
                        f"Conformer {conformer.id} has unusable heavy geometry.",
                    )
                vectors = vectors / norms[:, None]
                if replacement:
                    anchor = current.atoms[neighbors[0]]
                    require_ordinary(anchor)
                    length = covalent_length(parent.element, anchor.element)
                    origin = pts[current.indices[anchor.id]]
                    center = origin - vectors[0] * length
                    if not np.isclose(
                        np.linalg.norm(center - origin), length, rtol=1e-6, atol=1e-8
                    ):
                        raise UnsupportedSite(
                            "coordinate_precision",
                            f"Conformer {conformer.id} cannot represent the substitution distance.",
                        )
                    positions.append((float(center[0]), float(center[1]), float(center[2])))
                if (
                    shape == "trigonal_planar"
                    and amount == 1
                    and len(vectors) == 2
                    and np.linalg.norm(np.cross(vectors[0], vectors[1])) < 1e-3
                ):
                    raise UnsupportedSite(
                        "undetermined_configuration",
                        f"Conformer {conformer.id}: collinear heavy neighbors do not define "
                        "a new trigonal plane; H unchanged.",
                    )
                old_h = np.asarray([pts[current.indices[i]] for i in retained]).reshape((-1, 3))
                if not np.isfinite(old_h).all():
                    raise UnsupportedSite(
                        "degenerate_geometry",
                        f"Conformer {conformer.id} has unusable retained H geometry.",
                    )
                choices: list[tuple[float, int, tuple[int, ...], Any, float]] = []
                for orientation in range(6):
                    directions, error = fit_coordination(vectors, shape, amount, orientation)
                    generated = center + directions * h_length
                    for assignment in permutations(range(amount), len(retained)):
                        order = list(assignment) + [n for n in range(amount) if n not in assignment]
                        candidate = generated[order] if amount else np.empty((0, 3))
                        if stereo:
                            base = pts[[current.indices[i] for i in neighbors]]
                            old_volume = float(np.linalg.det(base - old_h[0]))
                            new_volume = float(np.linalg.det(base - candidate[0]))
                            if abs(old_volume) < 1e-3 or old_volume * new_volume <= 0:
                                continue
                        score = float(np.sum((candidate[: len(retained)] - old_h) ** 2))
                        choices.append(
                            (round(score, 10), orientation, assignment, candidate, error)
                        )
                if not choices:
                    raise UnsupportedSite(
                        "undetermined_configuration",
                        f"Conformer {conformer.id} cannot preserve retained stereo orientation.",
                    )
                choices.sort(key=lambda item: item[:3])
                candidate, error = choices[0][3:]
                lengths = np.linalg.norm(candidate - center, axis=1)
                if not np.isfinite(candidate).all() or not np.allclose(
                    lengths, h_length, rtol=1e-6, atol=1e-8
                ):
                    raise UnsupportedSite(
                        "coordinate_precision",
                        f"Conformer {conformer.id} cannot represent finite H bond lengths.",
                    )
                if error > 0.15:
                    mismatch.append(conformer.id)
                frames.append([(float(row[0]), float(row[1]), float(row[2])) for row in candidate])
            if len(neighbors) < 2 and amount:
                diagnostic(
                    target,
                    "orientation_underdetermined",
                    "Deterministic local H orientation chosen; geometry is unoptimized.",
                )
            if mismatch:
                diagnostic(
                    target,
                    "geometry_mismatch",
                    "Fixed heavy geometry differs from ideal coordination; heavy atoms unchanged.",
                    mismatch,
                )
            if aromatic:
                diagnostic(
                    target,
                    "provisional_aromatic_carbon",
                    "Provisional authored-sp2 carbon coordination: total attached H = 3 minus "
                    "heavy-neighbor degree, with trigonal-planar placement. This local assumption "
                    "does not validate aromaticity, assign bond chemistry or select protonation.",
                )
            if positions:
                substitutions[target] = positions
                diagnostic(
                    target,
                    "substitution_geometry",
                    "Adjusted former H bond length along the retained direction.",
                )
            moved_ids = []
            for n, h in enumerate(retained):
                coordinates = [frame[n] for frame in frames]
                if any(
                    coordinates[k] != tuple(c.coordinates[current.indices[h]])
                    for k, c in enumerate(draft.conformers)
                ):
                    moved[h] = coordinates
                    moved_ids.append(h)
            new_ids = []
            for n in range(new_count):
                atom_id = next_atom_id + len(additions)
                bond_id = next_bond_id + len(bonds)
                new_ids.append(atom_id)
                additions.append(
                    Atom(
                        id=atom_id,
                        name=f"H{atom_id}",
                        element="H",
                        formal_charge=0,
                        coordinates=frames[active][len(retained) + n],
                        residue_id=parent.residue_id,
                        alternate_location=parent.alternate_location,
                        source_index=source_floor + len(additions),
                        inferred_fields=["coordinates", "chemistry"],
                    )
                )
                bonds.append(
                    Bond(id=bond_id, atom_1_id=target, atom_2_id=atom_id, order=1.0, inferred=True)
                )
            for k, frame in enumerate(frames):
                added_frames[k].extend(frame[len(retained) :])
            removed.update(deleted)
            sites.append(
                ReconciliationSite(
                    atom_id=target,
                    status="complete",
                    geometry=shape,
                    added_hydrogen_ids=new_ids,
                    removed_hydrogen_ids=deleted,
                    moved_hydrogen_ids=moved_ids,
                )
            )
            inferences.append(
                InferenceRecord(
                    code="model_hydrogen_reconciliation",
                    atom_ids=[target, *retained, *new_ids, *deleted],
                    message=(
                        f"{operation}; policy={policy}; geometry={shape}; "
                        + (
                            "method=provisional_authored_sp2_carbon; total_H=3-heavy_degree; "
                            "aromaticity_unvalidated; "
                            if aromatic
                            else ""
                        )
                        + f"added={new_ids}; removed={deleted}; moved={moved_ids}; "
                        + (
                            "former H repositioned along its bond."
                            if positions
                            else "unoptimized endpoint-local placement, heavy coordinates fixed."
                        )
                    ),
                )
            )
        except (ValueError, RuntimeError, OverflowError) as error:
            reason = (
                error.reason if isinstance(error, UnsupportedSite) else "reconciliation_unavailable"
            )
            diagnostic(target, reason, str(error), [c.id for c in draft.conformers])
            sites.append(
                ReconciliationSite(
                    atom_id=target,
                    status="unprocessed" if reason == "reconciliation_budget" else "skipped",
                )
            )
    relocated = moved | substitutions
    retained_indices = [n for n, a in enumerate(draft.atoms) if a.id not in removed]
    after = draft.model_copy(
        update={
            "atoms": [
                a.model_copy(
                    update={
                        "coordinates": relocated[a.id][active],
                        "inferred_fields": sorted(set(a.inferred_fields) | {"coordinates"}),
                    }
                )
                if a.id in relocated
                else a
                for a in draft.atoms
                if a.id not in removed
            ]
            + additions,
            "bonds": [b for b in draft.bonds if not removed & {b.atom_1_id, b.atom_2_id}] + bonds,
            "conformers": [
                c.model_copy(
                    update={
                        "coordinates": [
                            relocated[draft.atoms[n].id][k]
                            if draft.atoms[n].id in relocated
                            else c.coordinates[n]
                            for n in retained_indices
                        ]
                        + added_frames[k]
                    }
                )
                for k, c in enumerate(draft.conformers)
            ],
            "annotations": [
                *draft.annotations,
                *([ordinary_generated(additions)] if additions else []),
            ],
            "inferences": [*draft.inferences, *inferences],
        }
    )
    changed = set(relocated) | {a.id for a in additions}
    if changed:
        for conformer in after.conformers:
            values = np.asarray(conformer.coordinates)
            finite = np.isfinite(values).all(axis=1)
            tree = cKDTree(values[finite])
            finite_indices = np.flatnonzero(finite)
            nearest = tree.query(values[finite], k=2)[0][:, 1]
            close = {
                after.atoms[int(finite_indices[n])].id for n, d in enumerate(nearest) if d < 0.6
            }
            for site in sites:
                if (site.atom_id in substitutions and site.atom_id in close) or close & set(
                    site.added_hydrogen_ids + site.moved_hydrogen_ids
                ):
                    diagnostic(
                        site.atom_id,
                        "placement_clash",
                        "Changed atom has a contact below 0.6 angstrom. Inspect geometry.",
                        [conformer.id],
                    )
    # Isotope/radical facts are protection evidence, not implemented canonical
    # chemistry fields. Never assign current E/Z/tetrahedral labels from a
    # projection that silently omits protected or unknown dependency identity.
    safe_stereo_targets: set[int] = set()
    completed_targets = {s.atom_id for s in sites if s.status == "complete"}
    if policy == "automatic" and operation in {"atom.element", "fragment.attach"}:
        # Replacing a terminal H can differentiate previously equivalent
        # branches even if the anchor already had the right H inventory.
        completed_targets.update(s.atom_id for s in sites if s.status == "unchanged")
    if completed_targets:
        if retry:
            after = after.model_copy(
                update={
                    "atoms": [
                        a.model_copy(update={"formal_charge": 0})
                        if a.id in retry and a.id in completed_targets
                        else a
                        for a in after.atoms
                    ]
                }
            )
        assessment = HydrogenBuilder(after)
        after_facts = protection_facts(after)
        assessed: dict[int, bool] = {}
        for target in sorted(completed_targets):
            members: set[int] = set()
            if target not in assessed:
                stack = [target]
                while stack and len(members) <= MAX_CONTEXT:
                    node = stack.pop()
                    if node not in members:
                        members.add(node)
                        stack.extend(i for i, _ in assessment.adjacency[node] if i not in members)
                builder.analyzed += len(members)
                safe = (
                    len(members) <= MAX_CONTEXT
                    and builder.analyzed <= MAX_ANALYZED
                    and all(
                        i in after_facts
                        and after_facts[i].matches(assessment.atoms[i])
                        and after_facts[i].ordinary
                        for i in members
                    )
                )
                assessed.update({i: safe for i in members})
            if assessed[target]:
                safe_stereo_targets.add(target)
            else:
                diagnostic(
                    target,
                    "stereo_protection_unresolved",
                    "Current stereo was not assigned: dependency identity/context is "
                    "protected, unknown or beyond the analysis budget. Source facts retained.",
                )
    counts = Counter(s.status for s in sites)
    counts["unprocessed"] += target_count - len(targets)
    failed = counts["skipped"] + counts["unprocessed"]
    report = ReconciliationReport(
        policy=policy,
        status="partial"
        if failed and counts["complete"]
        else "unresolved"
        if failed
        else "complete"
        if counts["complete"]
        else "unchanged",
        target_count=target_count,
        completed_count=counts["complete"],
        unchanged_count=counts["unchanged"],
        skipped_count=counts["skipped"],
        unprocessed_count=counts["unprocessed"],
        added_hydrogen_count=len(additions),
        removed_hydrogen_count=len(removed),
        moved_hydrogen_count=len(moved),
        sites=sites,
        diagnostics=diagnostics,
        reason_counts=dict(sorted(reasons.items())),
        diagnostics_truncated=sum(reasons.values()) > len(diagnostics),
    )
    warnings = [
        MolecularWarning(
            code="model_hydrogen_reconciliation",
            operation=f"model.{operation}",
            message=(
                f"Direct edit retained; H reconciliation {report.status}: "
                f"{len(additions)} added, {len(removed)} removed, {len(moved)} moved. "
                "Ideal geometry is unoptimized; no protonation/preparation implied."
            ),
        )
    ]
    warnings.extend(
        MolecularWarning(
            code=f"model_hydrogen_{r}",
            operation=f"model.{operation}",
            message=(
                f"Provisional authored-sp2 carbon H maintenance at {n} sites: total attached "
                "H = 3 minus heavy-neighbor degree; trigonal-planar, unoptimized placement. "
                "This local coordination assumption does not validate aromaticity, assign "
                "bond chemistry or select protonation."
                if r == "provisional_aromatic_carbon"
                else f"H reconciliation: {n} diagnostics for {r}; inspect report."
            ),
        )
        for r, n in sorted(reasons.items())
    )
    if safe_stereo_targets:
        after, stereo_warnings = reconcile_current_stereo(
            after,
            safe_stereo_targets,
            operation,
            row_budget=MAX_COORDINATES - rows,
            analyzed_atom_count=min(builder.analyzed, MAX_ANALYZED),
        )
        warnings.extend(stereo_warnings)
    if policy == "automatic":
        after = _restore_authored(authored, after, removed)
    return ReconciliationResult(after, report, tuple(warnings))
