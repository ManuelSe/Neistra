"""Resolve correspondence and fit regions in artifact-local IDs, without editing either model."""

from __future__ import annotations

from math import isfinite
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from scipy.spatial import cKDTree  # type: ignore[import-untyped]

from neistra_core.alignment.sequence import AmbiguousChains, protein_chains, sequence_candidates
from neistra_core.alignment.structure import Fit, Pair, anchors, rigid_fit, structural_pairs
from neistra_core.components import component_atom_ids, derive_component_hierarchy
from neistra_core.molecular import NormalizedStructureV1, Residue


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    method: Literal["auto", "sequence", "structure", "identity"] = "auto"
    anchors: Literal["ca", "backbone"] = "ca"
    cutoff: float | None = Field(default=None, gt=0)
    region: Literal["whole", "residues", "atoms", "pocket", "manual-residues", "manual-atoms"] = (
        "whole"
    )
    ids: list[int] = Field(default_factory=list)
    ligand_id: str | None = None
    radius: float = Field(default=5.0, gt=0)
    overrides: dict[str, dict[str, str]] = Field(default_factory=dict)
    pairs: dict[str, list[Pair]] = Field(default_factory=dict)


class Report(BaseModel):
    method: str
    reason: str
    mapping: list[Pair]
    chains: list[tuple[str, str]]
    atom_pairs: list[Pair]
    reference_coverage: float
    mobile_coverage: float
    region_count: int
    retained_region_count: int
    warnings: list[str]
    fit: Fit


class _Protein:
    def __init__(self, model: NormalizedStructureV1) -> None:
        for atom, active in zip(model.atoms, model.active_coordinates, strict=True):
            if atom.coordinates != active or not all(map(isfinite, active)):
                raise ValueError("Atom coordinates must be finite and match the active conformer.")
        self.model = model
        chains = protein_chains(model)
        self.chain = {r.id: key for key, residues in chains.items() for r in residues}
        self.atoms = {a.id: a for a in model.atoms if a.residue_id in self.chain}
        if not self.atoms:
            raise ValueError("Both entries need observed protein residues.")

    def identities(self) -> dict[tuple[str, int | None, int | None, str, str], Residue]:
        names = {chain.id: chain.name for chain in self.model.chains}
        result = {}
        for r in self.model.residues:
            if r.id not in self.chain:
                continue
            if r.chain_id not in names or (r.author_number is None and r.label_number is None):
                raise ValueError("Missing residue identity. Try sequence matching.")
            key = (
                names[r.chain_id],
                r.author_number,
                r.label_number,
                r.insertion_code or "",
                r.name,
            )
            if key in result:
                raise ValueError("Duplicate residue identity. Choose explicit pairs.")
            result[key] = r
        return result

    def pocket(self, o: Options) -> set[int]:
        components = derive_component_hierarchy(self.model).components
        ligand = next(
            (
                c
                for c in components
                if c.id == o.ligand_id
                and c.category == "ligand"
                and c.classification_status == "assigned"
            ),
            None,
        )
        if not ligand:
            raise ValueError("Choose a reference ligand.")
        ids = set(component_atom_ids(self.model, ligand))
        heavy = [a for a in self.model.atoms if a.element.upper() not in {"H", "D", "T"}]
        points = [a.coordinates for a in heavy if a.id in ids]
        protein = [a for a in heavy if a.id in self.atoms]
        if not points or not protein:
            raise ValueError("Pocket matching needs heavy atoms in the ligand and protein.")
        distances, _ = cKDTree(points).query([a.coordinates for a in protein])
        return {
            int(a.residue_id or 0) for a, d in zip(protein, distances, strict=True) if d <= o.radius
        }


def _manual(pairs: list[Pair], left: set[int], right: set[int]) -> None:
    if not pairs or any(i not in left or j not in right for i, j in pairs):
        raise ValueError("Choose corresponding protein pairs in both entries.")
    if len({i for i, _ in pairs}) != len(pairs) or len({j for _, j in pairs}) != len(pairs):
        raise ValueError("Use each item in only one manual pair.")


def _selected_atoms(a: _Protein, b: _Protein, mapping: list[Pair], ids: list[int]) -> list[Pair]:
    targets: dict[tuple[int | None, str, str, str], list[int]] = {}
    for atom in b.atoms.values():
        key = (atom.residue_id, atom.name, atom.element, atom.alternate_location or "")
        targets.setdefault(key, []).append(atom.id)
    residues = dict(mapping)
    result = []
    for i in ids:
        if i not in a.atoms:
            raise ValueError("Choose only reference protein atoms.")
        atom = a.atoms[i]
        key = (
            residues.get(atom.residue_id or 0),
            atom.name,
            atom.element,
            atom.alternate_location or "",
        )
        matches = targets.get(key, [])
        if len(matches) == 1:
            result.append((i, matches[0]))
    if len({j for _, j in result}) != len(result):
        raise ValueError("Ambiguous selected atoms. Choose explicit pairs.")
    return result


def _fit(
    a: _Protein,
    b: _Protein,
    o: Options,
    method: str,
    reason: str,
    mapping: list[Pair],
    manual_atoms: list[Pair] | None = None,
) -> Report:
    warnings = []
    region = set(a.chain)
    if o.region == "residues":
        region = set(o.ids)
        if not region or not region <= a.chain.keys():
            raise ValueError("Choose reference protein residues.")
    elif o.region == "pocket":
        region = a.pocket(o)
        if not region:
            raise ValueError("No protein residues in this pocket. Increase the radius.")
    elif o.region.startswith("manual"):
        region = {i for i, _ in mapping}
    count = len(region)
    if manual_atoms is not None:
        atom_pairs = manual_atoms
        count = len(atom_pairs)
    elif o.region == "atoms":
        count = len(o.ids)
        atom_pairs = _selected_atoms(a, b, mapping, o.ids)
    else:
        left, right = anchors(a.model, o.anchors), anchors(b.model, o.anchors)
        names = ["CA"] if o.anchors == "ca" else ["N", "CA", "C", "O"]
        atom_pairs = [
            (left[i, name].id, right[j, name].id)
            for i, j in mapping
            if i in region
            for name in names
            if (i, name) in left and (j, name) in right
        ]
        if len(atom_pairs) < len(names) * len(region):
            warnings.append(
                "Some reference residues or anchors are unmatched, missing or ambiguous."
            )
    if len(atom_pairs) < 3:
        raise ValueError(f"Only {len(atom_pairs)} atom pairs available. Choose at least three.")
    fit = rigid_fit(
        [a.atoms[i].coordinates for i, _ in atom_pairs],
        [b.atoms[j].coordinates for _, j in atom_pairs],
        o.cutoff,
    )
    retained = {a.atoms[atom_pairs[k][0]].residue_id for k in fit.retained}
    available = len(fit.retained) if o.region in {"atoms", "manual-atoms"} else len(retained)
    if o.region == "whole":
        if len(fit.retained) * 2 < len(atom_pairs):
            raise ValueError("Too many rejected atom pairs. Check the correspondence.")
        minimum = 16 if method == "structure" else 8
        if len(retained) < max(minimum, 0.5 * max(len(a.chain), len(b.chain))) or fit.rmsd > 5:
            raise ValueError(
                "Insufficient whole-protein fit support. Review chains or select a region."
            )
    else:
        if available < count:
            warnings.append(f"Only {available} of {count} reference targets retained in the fit.")
        if len(retained) < 8 or fit.rmsd > 5:
            warnings.append("Limited local fit. Check the overlap in Preview before applying.")
    if len(fit.retained) < len(atom_pairs):
        warnings.append(f"Rejected {len(atom_pairs) - len(fit.retained)} outlier atom pairs.")
    return Report(
        method=method,
        reason=reason,
        mapping=mapping,
        chains=list(dict.fromkeys((a.chain[i], b.chain[j]) for i, j in mapping)),
        atom_pairs=atom_pairs,
        reference_coverage=len({i for i, _ in mapping}) / len(a.chain),
        mobile_coverage=len({j for _, j in mapping}) / len(b.chain),
        region_count=count,
        retained_region_count=available,
        warnings=warnings,
        fit=fit,
    )


class _RequiresReview(ValueError):
    """Do not silently settle a sequence tie or replace an invalid local selection."""


def _sequence_fit(a: _Protein, b: _Protein, o: Options, overrides: dict[str, str]) -> Report:
    reports: list[Report] = []
    failure: ValueError | None = None
    for seq in sequence_candidates(a.model, b.model, overrides):
        if seq.identity < 0.3 or min(seq.reference_coverage, seq.mobile_coverage) < 0.5:
            continue
        try:
            reports.append(
                _fit(a, b, o, "sequence", f"{seq.identity:.0%} sequence identity.", list(seq.pairs))
            )
        except ValueError as exc:
            failure = exc
    if not reports:
        if failure is not None:
            if o.region != "whole":
                raise _RequiresReview(str(failure)) from failure
            raise failure
        raise ValueError("Low sequence identity or coverage.")
    if len(reports) == 1:
        return reports[0]

    # Rank tied tracebacks by effective close-anchor count, including rejected
    # pairs, using the same 3 Å scale as structural correspondence.
    def support(report: Report) -> float:
        x = np.asarray([a.atoms[i].coordinates for i, _ in report.atom_pairs])
        y = np.asarray([b.atoms[j].coordinates for _, j in report.atom_pairs])
        delta = y @ np.asarray(report.fit.rotation).T + report.fit.translation - x
        return float(np.sum(1 / (1 + np.sum(delta**2, axis=1) / 9)))

    first, second = reports
    left, right = support(first), support(second)
    if min(left, right) >= 0.98 * max(left, right):
        # Displacements on the same mobile protein are origin-independent.
        xyz = np.asarray([atom.coordinates for atom in b.atoms.values()])
        delta = xyz @ (np.asarray(first.fit.rotation) - second.fit.rotation).T
        delta += np.asarray(first.fit.translation) - second.fit.translation
        if np.mean(np.sum(delta**2, axis=1)) >= 1.0:
            raise _RequiresReview(
                "Ambiguous sequence register. Choose explicit residue or atom pairs."
            )
    return first if left >= right else second


def align(
    ref: NormalizedStructureV1, mob: NormalizedStructureV1, mobile_id: str, o: Options
) -> Report:
    """Fit one mobile onto the fixed reference. All pairs are reference-first."""
    a, b = _Protein(ref), _Protein(mob)
    pairs = o.pairs.get(mobile_id, [])
    overrides = o.overrides.get(mobile_id, {})
    if o.region == "manual-atoms":
        _manual(pairs, set(a.atoms), set(b.atoms))
        mapping = list(
            dict.fromkeys(
                (a.atoms[i].residue_id or 0, b.atoms[j].residue_id or 0) for i, j in pairs
            )
        )
        return _fit(a, b, o, "manual", "Ordered atom pairs.", mapping, pairs)
    if o.region == "manual-residues":
        _manual(pairs, set(a.chain), set(b.chain))
        return _fit(a, b, o, "manual", "Ordered residue pairs.", pairs)
    if o.method == "identity":
        right = b.identities()
        mapping = [(r.id, right[k].id) for k, r in a.identities().items() if k in right]
        return _fit(a, b, o, "identity", "Common chain and residue identities.", mapping)
    reason = "Structure matching requested."
    if o.method in {"auto", "sequence"}:
        try:
            return _sequence_fit(a, b, o, overrides)
        except (AmbiguousChains, _RequiresReview):
            raise
        except ValueError as error:
            if o.method == "sequence":
                raise
            reason = f"{error} Used structural correspondence."
    mapping, _ = structural_pairs(ref, mob, overrides)
    return _fit(a, b, o, "structure", reason, mapping)
