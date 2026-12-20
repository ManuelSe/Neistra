"""Validate a deposited, heavy-only component with a typed covalent attachment."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace
from typing import Any

from rdkit import Chem

from neistra_core.chemistry_intent import read_intent
from neistra_core.ligands.ccd_catalog import CcdComponent, load_component
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from neistra_core.ligands.ccd_match import match_ccd_instance
from neistra_core.working_chemistry import SiteFact


def _normalize_aromaticity(component: CcdComponent) -> CcdComponent:
    """Re-perceive only aromatic flags from an explicit Kekulé dictionary graph."""
    if (
        len(component.atoms) > 1024
        or len(component.bonds) > 4096
        or any(b.order not in {1, 2, 3} for b in component.bonds)
    ):
        return component
    graph = Chem.RWMol()
    ix = {}
    for atom in component.atoms:
        node = Chem.Atom(atom.element)
        node.SetNoImplicit(True)
        node.SetFormalCharge(atom.charge)
        ix[atom.name] = graph.AddAtom(node)
    for b in component.bonds:
        graph.AddBond(ix[b.first], ix[b.second], Chem.BondType.values[int(b.order)])
    Chem.SanitizeMol(graph)
    if any(graph.GetAtomWithIdx(ix[a.name]).GetFormalCharge() != a.charge for a in component.atoms):
        return component
    return replace(
        component,
        atoms=tuple(
            replace(a, aromatic=graph.GetAtomWithIdx(ix[a.name]).GetIsAromatic())
            for a in component.atoms
        ),
        bonds=tuple(
            replace(
                b, aromatic=graph.GetBondBetweenAtoms(ix[b.first], ix[b.second]).GetIsAromatic()
            )
            for b in component.bonds
        ),
    )


def capped_template(
    ctx: CcdInstanceContext, ids: tuple[int, ...], caps: Counter[int]
) -> tuple[Any, tuple[SiteFact, ...]]:
    """Count each virtual cap against the saturated reference's total H inventory."""
    residue = ctx.atoms[ids[0]].residue_id
    if (
        residue is None
        or residue not in ctx.codes
        or set(ids) != {a.id for a in ctx.by_residue[residue]}
        or any(ctx.atoms[i].element == "H" for i in ids)
        or not set(ids).isdisjoint(read_intent(ctx.structure).charges)
    ):
        raise ValueError("standalone_template_membership_unqualified")
    component = load_component(ctx.codes[residue])
    if component is None:
        raise ValueError("ccd_component_unavailable")
    if ctx.embedded and (reason := ctx.embedded.conflict(component)):
        raise ValueError(reason)
    result = match_ccd_instance(
        ctx.structure,
        _normalize_aromaticity(component),
        ctx.by_residue[residue],
        (),
        forbidden_pairs=ctx.forbidden_pairs,
        protections=ctx.protections,
        source_names=ctx.atom_labels,
        source_charges=ctx.source_charges,
    )
    match = result.match
    if match is None:
        raise ValueError(result.reason or "standalone_template_unqualified")
    if any(n > match.reference_hydrogen_counts.get(i, 0) for i, n in caps.items()):
        raise ValueError("standalone_cap_valence_unqualified")
    if any(
        match.reference_hydrogen_counts.get(i, 0) > caps[i]
        for record in ctx.structure.inferences
        if record.code == "model_hydrogen_deleted"
        for i in record.atom_ids
    ):
        raise ValueError("standalone_deleted_hydrogen")
    model = match.reference_molecule
    index = {match.heavy_atom_ids[a.GetProp("ccd_atom_id")]: a.GetIdx() for a in model.GetAtoms()}
    facts = [
        SiteFact(
            (i,),
            None,
            "formal_charge",
            match.charges[i],
            "template",
            "Matched heavy sites and hydrogen inventory of the capped component.",
        )
        for i in ids
    ]
    for pair in match.bonds:
        native = model.GetBondBetweenAtoms(*(index[i] for i in pair))
        facts.append(
            SiteFact(
                pair,
                None,
                "order",
                native.GetBondTypeAsDouble(),
                "template",
                "Dictionary connectivity with aromaticity from Kekulé orders.",
            )
        )
    return Chem.RenumberAtoms(model, [index[i] for i in ids]), tuple(facts)
