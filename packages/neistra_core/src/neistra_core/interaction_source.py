"""Verified source connections and heavy topology for read-only contact analysis."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field, replace
from typing import Any

import gemmi
from rdkit import Chem

from neistra_core.chemistry_intent import read_intent
from neistra_core.interaction_working import BoundLigands, bound_ligands
from neistra_core.ligands.ccd_catalog import CCD_CATALOG_UNAVAILABLE
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from neistra_core.ligands.ccd_match import CcdMatch
from neistra_core.ligands.chemistry import prepare_chemistry
from neistra_core.ligands.connection_evidence import ConnectionEvidence
from neistra_core.ligands.prepared_instance import PreparedMatch
from neistra_core.ligands.source_evidence import assess_connection_evidence, inspect_mmcif_source
from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1

_ORDERS = {"sing": 1.0, "arom": 1.5, "doub": 2.0, "trip": 3.0}
_MAX_COMPONENT_ATOMS = 1024
_MAX_HEAVY_DEGREE = 8
CCD_INTERACTION_LIMITS = {
    "prepared_graph_unresolved":
        "The prepared ligand graph lacks sufficient source, charge or hydrogen evidence.",
    "ccd_alternate_or_partial_site_unresolved":
        "Alternate or partially occupied ligand sites prevent reference-assisted typing.",
    "ccd_source_model_identity_conflict":
        "Ligand atom identities differ across models. Inspect a consistent model separately.",
    "ccd_source_model_charge_conflict":
        "Source models disagree on ligand charge. Inspect a consistent model separately.",
    "ccd_embedded_atom_conflict": "Deposited ligand atom chemistry conflicts with the CCD.",
    "ccd_embedded_bond_conflict": "Deposited ligand bond chemistry conflicts with the CCD.",
    "ccd_covalent_or_unresolved_attachment":
        "A covalent or unresolved attachment prevents typing from the free ligand reference.",
    CCD_CATALOG_UNAVAILABLE: "The offline CCD catalog could not be verified.",
    "ccd_current_bond_removed": "A removed current bond prevents CCD reference typing.",
}


@dataclass(frozen=True)
class ObservedLigandTopology:
    bonds: tuple[tuple[int, int], ...]
    rings: tuple[tuple[int, ...], ...]
    hydrophobic: frozenset[int]
    atom_ids: frozenset[int]
    source: str
    unqualified_aromatic_atoms: frozenset[int] = frozenset()
    unqualified_aromatic_neighborhood_atoms: frozenset[int] = frozenset()


@dataclass(frozen=True)
class InteractionSourceEvidence:
    connections: ConnectionEvidence = field(default_factory=ConnectionEvidence)
    ligand_topologies: tuple[ObservedLigandTopology, ...] = ()
    warning: str | None = None
    reference_models: tuple[CcdMatch, ...] = ()
    reference_limits: tuple[tuple[str, tuple[int, ...]], ...] = ()
    active_zero_occupancy: frozenset[int] = frozenset()
    prepared_models: tuple[PreparedMatch, ...] = ()
    working: BoundLigands | None = None


@dataclass(frozen=True)
class _Component:
    atoms: dict[str, tuple[str, bool]]
    bonds: dict[tuple[str, str], tuple[float, bool]]


def _aromatic_ring(ring: list[str], component: _Component) -> bool:
    sides = [
        (min(first, second), max(first, second))
        for first, second in zip(ring, [*ring[1:], ring[0]], strict=True)
    ]
    bonds = [component.bonds[pair] for pair in sides]
    if not all(aromatic for _, aromatic in bonds):
        return False
    if all(order == 1.5 for order, _ in bonds):
        return True
    if any(order not in {1.0, 2.0} for order, _ in bonds):
        return False
    doubled = [
        name for pair, (order, _) in zip(sides, bonds, strict=True) if order == 2.0
        for name in pair
    ]
    if len(doubled) != 2 * (len(ring) // 2) or len(set(doubled)) != len(doubled):
        return False
    return all(component.atoms[name][0] in {"N", "O", "S"} for name in set(ring) - set(doubled))


def _observed_topology(
    members: dict[str, Atom], component: _Component, observed_bonds: list[Bond], source: str,
) -> ObservedLigandTopology | None:
    if (
        len(members) < 2 or len(members) > _MAX_COMPONENT_ATOMS
        or {name: atom.element for name, atom in members.items()}
        != {name: element for name, (element, _) in component.atoms.items()}
        or any(atom.formal_charge not in {None, 0} for atom in members.values())
    ):
        return None

    names = {atom.id: name for name, atom in members.items()}
    seen = set()
    hydrogen_bonds: dict[int, list[tuple[str, Bond]]] = defaultdict(list)
    hydrogen_pairs: set[int] = set()
    for edge in observed_bonds:
        first, second = names.get(edge.atom_1_id), names.get(edge.atom_2_id)
        if first is None:
            if second is not None:
                hydrogen_bonds[edge.atom_1_id].append((second, edge))
            else:
                hydrogen_pairs.update((edge.atom_1_id, edge.atom_2_id))
            continue
        if second is None:
            hydrogen_bonds[edge.atom_2_id].append((first, edge))
            continue
        a, b = sorted((first, second))
        pair = a, b
        expected = component.bonds.get(pair)
        if expected is None or pair in seen or edge.inferred:
            return None
        order, aromatic = expected
        if edge.aromatic and not aromatic:
            return None
        if edge.order is not None and edge.order != order and not (
            aromatic and edge.aromatic and edge.order == 1.5
        ):
            return None
        seen.add(pair)

    adjacent: dict[str, set[str]] = defaultdict(set)
    heavy_orders: dict[str, float] = defaultdict(float)
    fractional_aromatic_bonds: dict[str, int] = defaultdict(int)
    explicit_aromatic_double: set[str] = set()
    for (first, second), (order, aromatic) in component.bonds.items():
        adjacent[first].add(second)
        adjacent[second].add(first)
        heavy_orders[first] += order
        heavy_orders[second] += order
        if aromatic and order == 1.5:
            fractional_aromatic_bonds[first] += 1
            fractional_aromatic_bonds[second] += 1
        elif aromatic and order == 2.0:
            explicit_aromatic_double.update((first, second))
        if max(len(adjacent[first]), len(adjacent[second])) > _MAX_HEAVY_DEGREE:
            return None

    inconsistent_hydrogens: set[str] = set()
    hydrogen_counts: dict[str, int] = defaultdict(int)
    for hydrogen, bonds in hydrogen_bonds.items():
        if hydrogen in hydrogen_pairs or len(bonds) != 1 or any(
            bond.aromatic or bond.order not in {None, 1.0} for _, bond in bonds
        ):
            inconsistent_hydrogens.update(name for name, _ in bonds)
        else:
            hydrogen_counts[bonds[0][0]] += 1

    def overfilled_aromatic_carbon(name: str) -> bool:
        if members[name].element != "C":
            return False
        attached_h = hydrogen_counts[name]
        # The neutral ring carbon has at most three sigma attachments. For
        # fractional aromatic orders, count one pi contribution at the site
        # rather than summing 1.5 over all edges of a degree-three fused carbon.
        fractional_bonds = fractional_aromatic_bonds[name]
        valence = heavy_orders[name] + attached_h - 0.5 * fractional_bonds
        if fractional_bonds and name not in explicit_aromatic_double:
            valence += 1
        return len(adjacent[name]) + attached_h > 3 or valence > 4

    # Use the graph only for ring membership. No H addition, valence,
    # protonation or formal-charge result is taken from this molecule.
    graph = Chem.RWMol()
    order_names = sorted(members)
    positions = {name: int(graph.AddAtom(Chem.Atom("C"))) for name in order_names}
    for first, second in component.bonds:
        graph.AddBond(positions[first], positions[second], Chem.BondType.SINGLE)
    if len(Chem.GetMolFrags(graph)) != 1:
        return None
    rings = []
    unqualified_aromatic: set[int] = set()
    unqualified_neighborhoods: set[int] = set()
    for cycle in Chem.GetSymmSSSR(graph):
        ring = [order_names[index] for index in cycle]
        if len(ring) not in {5, 6} or not all(component.atoms[name][1] for name in ring):
            continue
        atom_ids = tuple(sorted(members[name].id for name in ring))
        if not _aromatic_ring(ring, component):
            unqualified_aromatic.update(atom_ids)
            continue
        conflicting_atoms = {
            members[name].id for name in ring
            if name in inconsistent_hydrogens or overfilled_aromatic_carbon(name)
        }
        if conflicting_atoms:
            unqualified_neighborhoods.update(conflicting_atoms)
        else:
            rings.append(atom_ids)

    hydrophobic = frozenset(
        atom.id for name, atom in members.items()
        if atom.element == "C" and adjacent[name]
        and name not in inconsistent_hydrogens and heavy_orders[name] + hydrogen_counts[name] <= 4
        and all(members[neighbor].element == "C" for neighbor in adjacent[name])
    )
    edges = tuple(sorted(
        (min(members[a].id, members[b].id), max(members[a].id, members[b].id))
        for a, b in component.bonds
    ))
    return ObservedLigandTopology(
        edges, tuple(sorted(set(rings))), hydrophobic, frozenset(names), source,
        frozenset(unqualified_aromatic), frozenset(unqualified_neighborhoods),
    )


def _component_templates(block: Any, codes: set[str]) -> dict[str, _Component]:
    by_component: dict[str, _Component] = {}
    invalid = set()
    all_names: dict[str, set[str]] = defaultdict(set)
    for row in block.find(
        "_chem_comp_atom.", ["comp_id", "atom_id", "type_symbol", "pdbx_aromatic_flag"],
    ):
        comp, name, element, aromatic = map(gemmi.cif.as_string, row)
        if comp not in codes or comp in invalid:
            continue
        if name in all_names[comp] or not name or aromatic not in {"N", "Y"}:
            invalid.add(comp)
        all_names[comp].add(name)
        if len(all_names[comp]) > _MAX_COMPONENT_ATOMS:
            invalid.add(comp)
        if element != "H" and comp not in invalid:
            atom_template = by_component.setdefault(comp, _Component({}, {}))
            atom_template.atoms[name] = element.capitalize(), aromatic == "Y"

    for row in block.find(
        "_chem_comp_bond.",
        ["comp_id", "atom_id_1", "atom_id_2", "value_order", "pdbx_aromatic_flag"],
    ):
        comp, first, second, order, aromatic = map(gemmi.cif.as_string, row)
        template = by_component.get(comp)
        if template is None or comp in invalid:
            continue
        if first not in all_names[comp] or second not in all_names[comp]:
            invalid.add(comp)
            continue
        if first not in template.atoms or second not in template.atoms:
            continue
        a, b = sorted((first, second))
        if (
            a == b or (a, b) in template.bonds or aromatic not in {"N", "Y"}
            or len(template.bonds) >= len(template.atoms) * (_MAX_HEAVY_DEGREE // 2)
        ):
            invalid.add(comp)
            continue
        numeric = _ORDERS.get(order.lower())
        if numeric is None:
            invalid.add(comp)
        else:
            template.bonds[a, b] = numeric, aromatic == "Y"
    return {code: template for code, template in by_component.items() if code not in invalid}


def _deposited_topologies(
    block: Any,
    residue_atoms: dict[int, list[Atom]],
    internal_bonds: dict[int, list[Bond]],
    nonpolymers: dict[int, tuple[str, str]],
) -> tuple[ObservedLigandTopology, ...]:
    rows = block.find(
        "_atom_site.", ["id", "label_atom_id", "label_asym_id", "label_comp_id", "type_symbol"],
    )
    asyms = {asym for asym, _ in nonpolymers.values()}
    models = block.find_values("_atom_site.pdbx_PDB_model_num")
    first_model = models[0] if len(models) else None
    bound: dict[int, tuple[str, str, str, str]] = {}
    for index, row in enumerate(rows):
        if first_model is not None and models[index] != first_model:
            continue
        asym = gemmi.cif.as_string(row[2])
        if asym not in asyms:
            continue
        serial, name, _, component, element = map(gemmi.cif.as_string, row)
        if not all((serial, name, component, element)):
            return ()
        source_index = int(serial) - 1
        if source_index in bound:
            return ()
        bound[source_index] = name, asym, component, element.capitalize()

    templates = _component_templates(block, {component for _, _, component, _ in bound.values()})
    topologies = []
    for residue_id, (asym, _) in nonpolymers.items():
        atoms = residue_atoms.get(residue_id, [])
        if not atoms or any(atom.alternate_location for atom in atoms):
            continue
        heavy = [atom for atom in atoms if atom.element != "H"]
        by_name = {}
        codes = set()
        for atom in heavy:
            binding = bound.get(atom.source_index)
            if binding is None or binding[1] != asym or binding[3] != atom.element:
                break
            by_name[binding[0]] = atom
            codes.add(binding[2])
        else:
            if len(by_name) != len(heavy) or len(codes) != 1:
                continue
            code = next(iter(codes))
            template = templates.get(code)
            if template:
                topology = _observed_topology(
                    by_name, template, internal_bonds.get(residue_id, []),
                    f"preserved_mmcif_component:{code}",
                )
                if topology:
                    topologies.append(topology)
    return tuple(topologies)


def _prepared_topology(
    structure: NormalizedStructureV1,
    atoms: list[Atom],
    bonds: list[Bond],
    coordination: frozenset[int],
) -> ObservedLigandTopology | None:
    context = prepare_chemistry(structure)
    match = context.qualify_depiction([atom.id for atom in atoms], coordination=coordination)
    if match.status != "qualified" or match.provenance != "wwpdb_ccd_reference:PN0":
        return None
    molecule = match.molecule
    names = [atom.GetProp("ccd_atom_id") for atom in molecule.GetAtoms()]
    template = _Component(
        {name: (atom.GetSymbol(), atom.GetIsAromatic())
         for name, atom in zip(names, molecule.GetAtoms(), strict=True)},
        {},
    )
    for bond in molecule.GetBonds():
        first, second = sorted((names[bond.GetBeginAtomIdx()], names[bond.GetEndAtomIdx()]))
        template.bonds[first, second] = bond.GetBondTypeAsDouble(), bond.GetIsAromatic()
    return _observed_topology(
        {atom.name: atom for atom in atoms if atom.element != "H"}, template, bonds,
        match.provenance,
    )


def interaction_source_evidence(
    structure: NormalizedStructureV1, original: bytes | None, *, unavailable: bool = False,
) -> InteractionSourceEvidence:
    format_name = structure.source.format.lower()
    intent = read_intent(structure)
    chosen = set(intent.charges) | {i for pin in intent.orders.values() for i in pin.endpoints}
    if format_name not in {"pdb", "mmcif", "cif"}:
        return InteractionSourceEvidence(working=bound_ligands(structure, original, set(), chosen))
    if unavailable:
        return InteractionSourceEvidence(warning="Preserved source evidence could not be verified.")
    if original is None:
        return InteractionSourceEvidence()
    inventory, block = inspect_mmcif_source(structure, original)
    connections = assess_connection_evidence(structure, original, source_inventory=inventory)
    if inventory.status == "unsupported":
        return InteractionSourceEvidence(
            connections,
            warning="Preserved source identity is inconsistent; ligand templates skipped.",
        )
    context = CcdInstanceContext(
        structure, original, mmcif_source=(inventory, block), connections=connections,
    )
    matches = []
    variants = []
    refused: dict[str, list[int]] = defaultdict(list)
    excluded = set(context.source_refusals)
    overridden = {
        a.residue_id for a in structure.atoms if a.id in chosen and a.residue_id is not None
    }
    for residue_id in sorted(context.codes):
        if residue_id in overridden:
            continue
        variant = context.interpret_residue(residue_id)
        if variant.match is not None:
            excluded.add(residue_id)
            variants.append(variant.match)
            continue
        result = context.match_residue(residue_id)
        if result.match is not None:
            excluded.add(residue_id)
            matches.append(result.match)
        elif result.reason is not None and result.reason in CCD_INTERACTION_LIMITS:
            # The free reference is inapplicable to an adduct. Its real
            # graph may still support sites away from the attachment.
            if result.reason != "ccd_covalent_or_unresolved_attachment" or not all(
                edge.id in connections.covalent or edge.id in connections.coordination
                or (edge.order is not None and not edge.inferred)
                for edge in context.external_bonds[residue_id]
            ):
                excluded.add(residue_id)
            refused[result.reason].extend(atom.id for atom in context.by_residue[residue_id])
        elif result.reason in {
            "ccd_observed_stereo_conflict", "ccd_observed_geometry_not_qualified",
            "ccd_observed_hydrogen_geometry_conflict", "ccd_missing_edge_geometry_conflict",
        }:
            excluded.add(residue_id)
        elif variant.reason is not None:
            excluded.add(residue_id)
            reason = variant.reason if variant.reason in CCD_INTERACTION_LIMITS else (
                "prepared_graph_unresolved"
            )
            refused[reason].extend(atom.id for atom in context.by_residue[residue_id])
    reference_limits = tuple(
        (reason, tuple(sorted(ids))) for reason, ids in sorted(refused.items())
    )
    working = bound_ligands(structure, original, excluded, chosen)
    if working or intent.orders:
        coordination = set(connections.coordination)
        if working:
            coordination.update(working.interpretation.coordination)
        connections = replace(
            connections, coordination=frozenset(coordination - intent.orders.keys())
        )
    evidence = InteractionSourceEvidence(
        connections, working=working, reference_models=tuple(matches),
        reference_limits=reference_limits,
        active_zero_occupancy=context.active_zero_occupancy, prepared_models=tuple(variants),
    )
    nonpolymers = inventory.nonpolymer_residues
    prepared = {
        residue.id for residue in structure.residues if residue.name == "PN0"
    } if format_name == "pdb" and connections.coordination else set()
    candidate_residues = (set(nonpolymers) | prepared) - context.source_refusals.keys() - overridden
    if not candidate_residues:
        return evidence

    atom_residues = {atom.id: atom.residue_id for atom in structure.atoms}
    internal_bonds: dict[int, list[Bond]] = defaultdict(list)
    for edge in structure.bonds:
        first, second = atom_residues[edge.atom_1_id], atom_residues[edge.atom_2_id]
        if first is not None and first == second and first in candidate_residues:
            internal_bonds[first].append(edge)
        elif first != second and edge.id not in connections.coordination:
            if first is not None:
                candidate_residues.discard(first)
            if second is not None:
                candidate_residues.discard(second)
    if not candidate_residues:
        return evidence
    residue_atoms: dict[int, list[Atom]] = defaultdict(list)
    for atom in structure.atoms:
        if atom.residue_id is not None and atom.residue_id in candidate_residues:
            residue_atoms[atom.residue_id].append(atom)
    try:
        forbidden_edges = set(modeling_metadata(structure).excluded_bonds)
        current_pairs = {(min(bond.atom_1_id, bond.atom_2_id), max(bond.atom_1_id, bond.atom_2_id))
                         for bond in structure.bonds}
        forbidden_edges.update(connections.source_pairs - current_pairs)
        if block is not None and nonpolymers:
            topologies = _deposited_topologies(
                block, residue_atoms, internal_bonds,
                {residue: nonpolymers[residue] for residue in candidate_residues},
            )
        else:
            topologies = tuple(
                topology for residue in sorted(candidate_residues)
                if (topology := _prepared_topology(
                    structure, residue_atoms[residue], internal_bonds.get(residue, []),
                    connections.coordination,
                )) is not None
            )
    except (RuntimeError, KeyError, ValueError, IndexError):
        return replace(evidence, warning="Preserved ligand templates could not be qualified.")
    allowed = tuple(
        topology for topology in topologies if forbidden_edges.isdisjoint(topology.bonds)
    )
    return replace(
        evidence, ligand_topologies=allowed,
        warning=("Source topology conflicts with a removed current edge."
                 if len(allowed) != len(topologies) else None),
    )
