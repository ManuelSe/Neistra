"""Disposable chemistry for a designated species, never a bound-state model."""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import asdict, dataclass
from hashlib import sha256
from typing import Any, Literal

import gemmi
from rdkit import Chem, rdBase
from rdkit.Chem import rdCIPLabeler

from neistra_core.chemistry_intent import read_intent
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from neistra_core.ligands.ccd_match import _orientation
from neistra_core.ligands.standalone_template import capped_template
from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1
from neistra_core.retained_chemistry import retained_source_digest, with_evidence
from neistra_core.working_chemistry import POLICY_VERSION, SiteFact, interpret

_TYPES = {
    1: Chem.BondType.SINGLE,
    1.5: Chem.BondType.AROMATIC,
    2: Chem.BondType.DOUBLE,
    3: Chem.BondType.TRIPLE,
}


@dataclass(frozen=True, slots=True)
class Boundary:
    bond_id: int
    inside: int
    outside: int
    kind: Literal["coordination", "capped", "unresolved"]
    cap_count: int = 0


@dataclass(frozen=True, slots=True)
class StandaloneResult:
    molecule: Any
    reason: str | None
    provenance: str
    input_hash: str
    atom_ids: tuple[int, ...]
    facts: tuple[SiteFact, ...]
    boundaries: tuple[Boundary, ...]


def _boundary(
    b: Bond,
    atoms: dict[int, Atom],
    selected: set[int],
    coordination: frozenset[int],
    covalent: frozenset[int],
    unknown: set[int],
) -> Boundary:
    i, j = b.atom_1_id, b.atom_2_id
    if j in selected:
        i, j = j, i
    if b.id not in unknown and not b.inferred and not b.aromatic and b.stereo in {None, "NONE"}:
        if (
            b.id in coordination
            and gemmi.Element(atoms[j].element).is_metal
            and not gemmi.Element(atoms[i].element).is_metal
        ):
            return Boundary(b.id, i, j, "coordination")
        if (
            (b.order == 1 or (b.order is None and b.id in covalent))
            and atoms[i].element in {"C", "N", "O", "S"}
            and atoms[j].element in {"C", "N", "O", "S", "P"}
        ):
            return Boundary(b.id, i, j, "capped", 1)
    return Boundary(b.id, i, j, "unresolved")


def _stereo(s: NormalizedStructureV1, molecule: Any, ids: tuple[int, ...]) -> Any:
    """Only expose configurations supported by all input conformers."""
    if s.source.facts.get("missing_coordinates") or any(
        w.code == "missing_coordinates" for w in s.warnings
    ):
        return molecule
    positions = {a.id: i for i, a in enumerate(s.atoms)}
    first = None
    signature = None
    for source in s.conformers:
        view = Chem.Conformer(len(ids))
        view.Set3D(True)
        for i, k in enumerate(ids):
            view.SetAtomPosition(i, source.coordinates[positions[k]])
        trial = Chem.Mol(molecule)
        trial.AddConformer(view)
        Chem.AssignStereochemistryFrom3D(trial)
        # The apparent handedness of a four-neighbour center can disagree
        # with its heavy substituents if its H lies across the opposite face.
        points = view.GetPositions()
        for node in trial.GetAtoms():
            if node.GetChiralTag() not in {
                Chem.ChiralType.CHI_TETRAHEDRAL_CW,
                Chem.ChiralType.CHI_TETRAHEDRAL_CCW,
            }:
                continue
            neighbors = sorted(node.GetNeighbors(), key=lambda a: a.GetAtomicNum() == 1)
            if len(neighbors) not in {3, 4}:
                raise ValueError("standalone_stereo_geometry_conflict")
            center = points[node.GetIdx()]
            xyz = points[[a.GetIdx() for a in neighbors]]
            sign = _orientation(center, xyz)
            if abs(sign) < 0.05 or (
                len(neighbors) == 4
                and neighbors[-1].GetAtomicNum() == 1
                and sign * _orientation(center, xyz[:3]) <= 0
            ):
                raise ValueError("standalone_stereo_geometry_conflict")
        rdCIPLabeler.AssignCIPLabels(trial, maxRecursiveIterations=100000)
        current = (
            [a.GetChiralTag() for a in trial.GetAtoms()],
            [b.GetStereo() for b in trial.GetBonds()],
        )
        if signature is not None and current != signature:
            raise ValueError("standalone_conformer_stereo_conflict")
        signature = current
        if source.id == s.active_conformer_id:
            first = trial
    if first is None:
        raise ValueError("standalone_conformer_unavailable")
    return first


def _build(
    s: NormalizedStructureV1,
    ids: tuple[int, ...],
    caps: Counter[int],
    coordination: frozenset[int],
    facts: list[SiteFact],
) -> Any:
    indices = {k: i for i, k in enumerate(ids)}
    blocked = {i for pair in modeling_metadata(s).excluded_bonds for i in pair}
    # Older projects may mix explicit H with an unfilled substitution.
    # Respect local deletion records without vetoing unrelated components.
    blocked.update(
        i
        for record in s.inferences
        if record.code == "model_hydrogen_deleted"
        for i in record.atom_ids
    )
    graph = Chem.RWMol()
    for a in s.atoms:
        if a.id not in indices:
            continue
        if a.formal_charge is None:
            raise ValueError("formal_charge_unknown")
        if a.stereo not in {None, "", "UNSPECIFIED"} and "stereo" not in a.inferred_fields:
            raise ValueError("stereochemistry_requires_exact_source_evidence")
        node = Chem.Atom(a.element)
        if node.GetAtomicNum() <= 0:
            raise ValueError("query_or_dummy_atom_unsupported")
        node.SetFormalCharge(a.formal_charge)
        node.SetNumExplicitHs(caps[a.id])
        node.SetNoImplicit(a.id in blocked or a.element not in {"C", "N", "O", "S"})
        graph.AddAtom(node)
    for b in s.bonds:
        if b.atom_1_id not in indices or b.atom_2_id not in indices:
            continue
        i, j = indices[b.atom_1_id], indices[b.atom_2_id]
        if b.stereo not in {None, "NONE"}:
            raise ValueError("stereochemistry_requires_exact_source_evidence")
        if b.id in coordination:
            if gemmi.Element(graph.GetAtomWithIdx(i).GetSymbol()).is_metal:
                i, j = j, i
            graph.AddBond(i, j, Chem.BondType.DATIVE)
        elif b.order is not None and b.order in _TYPES and b.aromatic == (b.order == 1.5):
            graph.AddBond(i, j, _TYPES[b.order])
        else:
            raise ValueError("bond_order_or_aromaticity_unqualified")
    molecule = graph.GetMol()
    if len(Chem.GetMolFrags(molecule)) != 1:
        raise ValueError("candidate_is_disconnected")
    Chem.SanitizeMol(molecule)
    for a in molecule.GetAtoms():
        if (
            a.GetNumRadicalElectrons()
            or a.GetFormalCharge() != graph.GetAtomWithIdx(a.GetIdx()).GetFormalCharge()
        ):
            raise ValueError("standalone_valence_unqualified")
        if count := a.GetNumImplicitHs():
            facts.append(
                SiteFact(
                    (ids[a.GetIdx()],),
                    None,
                    "hydrogen_count",
                    count,
                    "valence",
                    "Implicit hydrogen count in the isolated calculation.",
                )
            )
    for b in molecule.GetBonds():
        if b.GetBondType() != graph.GetBondWithIdx(b.GetIdx()).GetBondType():
            raise ValueError("sanitization_would_change_current_graph")
    return _stereo(s, molecule, ids)


def standalone(
    structure: NormalizedStructureV1,
    atom_ids: list[int],
    original_bytes: bytes | None,
    *,
    context: CcdInstanceContext | None = None,
) -> StandaloneResult:
    ids = tuple(sorted(atom_ids))
    selected = set(ids)
    boundaries: tuple[Boundary, ...] = ()
    facts: list[SiteFact] = []
    provenance = "working_current"
    try:
        if not ids or len(ids) != len(selected):
            raise ValueError("invalid_candidate_membership")
        if len(ids) > 1024 or len(structure.conformers) > 32:
            raise ValueError("standalone_limit")
        atoms = {a.id: a for a in structure.atoms}
        if not selected <= atoms.keys():
            raise ValueError("candidate_atoms_missing")
        residues = {atoms[i].residue_id for i in ids if atoms[i].residue_id is not None}
        if any(a.id not in selected and a.residue_id in residues for a in structure.atoms):
            raise ValueError("standalone_incomplete_residue")
        edges = [b for b in structure.bonds if b.atom_1_id in selected or b.atom_2_id in selected]
        if len(edges) > 4096:
            raise ValueError("standalone_limit")
        external = [b for b in edges if b.atom_1_id not in selected or b.atom_2_id not in selected]
        if any(atoms[b.atom_1_id].residue_id == atoms[b.atom_2_id].residue_id for b in external):
            raise ValueError("standalone_incomplete_residue")
        no_internal = len(external) == len(edges) and len(ids) > 1
        if no_internal and not external:
            raise ValueError("candidate_is_disconnected")
        touched = selected | {i for b in external for i in (b.atom_1_id, b.atom_2_id)}
        if len({tuple(sorted((b.atom_1_id, b.atom_2_id))) for b in edges}) != len(edges):
            raise ValueError("standalone_duplicate_edge")
        if context is not None and context.structure is not structure:
            raise ValueError("standalone_context_mismatch")
        if (
            context is None
            and original_bytes
            and structure.source.format.lower() in {"pdb", "mmcif", "cif"}
        ):
            context = CcdInstanceContext(structure, original_bytes)
        if context and context.match_members(ids).reason in {
            "ccd_observed_stereo_conflict",
            "ccd_observed_hydrogen_geometry_conflict",
            "ccd_embedded_atom_conflict",
            "ccd_embedded_bond_conflict",
        }:
            raise ValueError("standalone_source_conflict")
        if any(
            a.coordinates != point
            for a, point in zip(structure.atoms, structure.active_coordinates, strict=True)
            if a.id in touched
        ):
            raise ValueError("standalone_coordinate_conflict")
        protection = protection_facts(structure)
        for i in touched:
            a = atoms[i]
            if a.alternate_location or a.occupancy not in {None, 1.0}:
                raise ValueError("ccd_alternate_or_partial_site_unresolved")
            if i not in protection or not protection[i].matches(a) or not protection[i].ordinary:
                raise ValueError("isotope_radical_or_hydrogen_evidence_unavailable")
            if context:
                if i in context.active_zero_occupancy:
                    raise ValueError("ccd_alternate_or_partial_site_unresolved")
                if a.residue_id is not None and a.residue_id in context.source_refusals:
                    raise ValueError(context.source_refusals[a.residue_id])
        intent = read_intent(structure)
        unknown = {k for k, v in intent.orders.items() if v.value is None}
        covalent = context.connections.covalent if context else frozenset()
        # A typed covalent component with no deposited internal edges can
        # only qualify through the independently validated template below.
        current = structure if no_internal else with_evidence(structure, original_bytes, ids)
        working = None if no_internal else interpret(current, ids)
        coordination = working.coordination if working else frozenset()
        boundaries = tuple(
            _boundary(b, atoms, selected, coordination, covalent, unknown) for b in external
        )
        if working:
            facts.extend(working.facts)
        if any(link.kind == "unresolved" for link in boundaries):
            raise ValueError("standalone_boundary_unresolved")
        caps = Counter(link.inside for link in boundaries if link.kind == "capped")
        if caps:
            provenance = "standalone_capped"
        elif boundaries:
            provenance = "standalone_coordinated"
        if (
            caps
            and context
            and no_internal
            and all(link.bond_id in covalent for link in boundaries)
        ):
            molecule, template_facts = capped_template(context, ids, caps)
            facts = list(template_facts)
        else:
            if working is None:
                raise ValueError("candidate_is_disconnected")
            if any(f.source == "conflict" for f in facts):
                raise ValueError("standalone_valence_conflict")
            molecule = _build(working.structure, ids, caps, working.coordination, facts)
        identity = [
            "standalone-v1",
            POLICY_VERSION,
            rdBase.rdkitVersion,
            provenance,
            ids,
            sha256(original_bytes).hexdigest()
            if original_bytes
            else retained_source_digest(current),
            [atoms[k].model_dump() for k in sorted(touched)],
            [b.model_dump() for b in edges],
            [
                [p for a, p in zip(structure.atoms, c.coordinates, strict=True) if a.id in touched]
                for c in structure.conformers
            ],
            structure.active_conformer_id,
            intent.model_dump(mode="json"),
            [asdict(f) for f in facts],
            [asdict(b) for b in boundaries],
            Chem.MolToSmiles(molecule, isomericSmiles=True, allHsExplicit=True),
        ]
        digest = sha256(
            json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        return StandaloneResult(molecule, None, provenance, digest, ids, tuple(facts), boundaries)
    except (RuntimeError, ValueError, OverflowError, KeyError, IndexError) as exc:
        reason = (
            str(exc)
            if isinstance(exc, ValueError) and str(exc).isidentifier()
            else "chemical_representation_not_qualified"
        )
        return StandaloneResult(None, reason, provenance, "", ids, tuple(facts), boundaries)
