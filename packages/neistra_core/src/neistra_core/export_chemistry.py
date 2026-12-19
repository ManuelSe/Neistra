"""A disposable bound interpretation for chemical files, before export filters."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from neistra_core.chemistry_intent import read_intent
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.ligands.source_evidence import assess_connection_evidence
from neistra_core.molecular import MolecularWarning, NormalizedStructureV1
from neistra_core.retained_chemistry import retained_facts, with_evidence
from neistra_core.working_chemistry import SiteFact, interpret


@dataclass(frozen=True)
class ExportChemistry:
    structure: NormalizedStructureV1
    facts: tuple[SiteFact, ...] = ()
    coordination: frozenset[int] = frozenset()
    uncertain_links: frozenset[int] = frozenset()


def project_export(structure: NormalizedStructureV1, original: bytes | None) -> ExportChemistry:
    """Preserve real bonds and identities. Do not type unsupported polymer fragments."""
    residues = {r.id for r in structure.residues if r.component_type in {"water", "ligand"}}
    linked = {i for b in structure.bonds for i in (b.atom_1_id, b.atom_2_id)}
    ids = {
        a.id
        for a in structure.atoms
        if a.id in linked and (a.residue_id is None or a.residue_id in residues)
    }
    # Include all touched endpoints for verified metal links, even when
    # coordination occurs between polymer side chains and ions.
    supported = with_evidence(structure, original, linked)
    coordination = retained_facts(supported)[2]
    # Unknown external links must not become certified covalent attachments
    # on re-import. Only the original topology or a supplied order can type them.
    source = assess_connection_evidence(structure, original)
    coordination = coordination | (source.coordination - read_intent(structure).orders.keys())
    owners = {a.id: a.residue_id for a in structure.atoms}
    uncertain = frozenset(
        b.id
        for b in structure.bonds
        if b.order is None
        and owners[b.atom_1_id] != owners[b.atom_2_id]
        and b.id not in coordination
        and b.id not in source.covalent
    )
    if not ids:
        return ExportChemistry(structure, coordination=coordination, uncertain_links=uncertain)
    result = interpret(supported, ids)
    protections = protection_facts(structure)
    unavailable = {
        a.id
        for a in structure.atoms
        if a.id in ids
        and (
            a.id not in protections
            or not protections[a.id].matches(a)
            or not protections[a.id].ordinary
            or a.alternate_location
            or a.occupancy not in {None, 1.0}
        )
    }
    unavailable.update(i for f in result.facts if f.source == "conflict" for i in f.atom_ids)
    atoms = [
        after if before.id not in unavailable else before
        for before, after in zip(structure.atoms, result.structure.atoms, strict=True)
    ]
    valid = ids - unavailable
    bonds = [
        after
        if before.atom_1_id in valid and before.atom_2_id in valid and before.id not in uncertain
        else before
        for before, after in zip(structure.bonds, result.structure.bonds, strict=True)
    ]
    return ExportChemistry(
        structure.model_copy(update={"atoms": atoms, "bonds": bonds}),
        tuple(
            f
            for f in result.facts
            if f.source == "conflict" or (set(f.atom_ids) <= valid and f.bond_id not in uncertain)
        ),
        coordination,
        uncertain,
    )


def export_diagnostics(
    projected: ExportChemistry, filtered: NormalizedStructureV1, target: str
) -> tuple[MolecularWarning, ...]:
    ids = {a.id for a in filtered.atoms}
    bonds = {b.id for b in filtered.bonds}
    warnings = []

    def add(code: str, message: str, *, blocking: bool = True) -> None:
        warnings.append(
            MolecularWarning(
                code=code,
                message=message,
                field="chemistry",
                operation=f"export:{target}",
                blocking=blocking,
            )
        )

    inferred = Counter[str]()
    conflicts: set[int] = set()
    for f in projected.facts:
        if (f.bond_id is not None and f.bond_id not in bonds) or not ids.issuperset(f.atom_ids):
            continue
        if f.source == "conflict":
            conflicts.update(f.atom_ids)
        elif (
            f.value is not None
            and f.source not in {"explicit", "coordination"}
            and not (target == "pdb" and (f.field == "order" or f.value == 0))
        ):
            inferred[f.source] += 1
    if inferred:
        detail = ", ".join(f"{count} {kind}" for kind, count in sorted(inferred.items()))
        add(
            "interpreted_chemistry",
            f"Export uses interpreted charges or bond orders ({detail}). "
            "Review these assignments. The project and original upload are unchanged.",
        )
    intent = read_intent(projected.structure)
    if ids.intersection(intent.charges) or bonds.intersection(intent.orders):
        add(
            "chemical_choices_reduced",
            "Only native archives preserve the distinction between "
            "pinned values, intentionally unknown values and automatic chemistry.",
        )
    if conflicts:
        add(
            "conflicting_chemistry",
            f"Conflicting chemistry at atoms {sorted(conflicts)[:8]}. "
            "Check local charges and bond orders before using this draft.",
        )
    if target != "mmcif" and (links := sorted(bonds & projected.coordination)):
        add(
            "coordination_type_lost",
            f"Metal coordination at bonds {links[:8]} loses its type in "
            "this format and may be read as covalent. Use mmCIF or a native archive.",
        )
    if target in {"pdb", "mmcif", "mol2", "sdf", "mol"}:
        unknown_atoms = [a.id for a in filtered.atoms if a.formal_charge is None]
        unknown_bonds = [
            b.id for b in filtered.bonds if b.order is None and b.id not in projected.coordination
        ]
        if unknown_atoms or unknown_bonds:
            add(
                "unresolved_export_sites",
                f"Check unknown charges ({len(unknown_atoms)} atoms, "
                f"IDs {unknown_atoms[:5]}) and orders ({len(unknown_bonds)} bonds, "
                f"IDs {unknown_bonds[:5]}).",
                blocking=False,
            )
    return tuple(warnings)
