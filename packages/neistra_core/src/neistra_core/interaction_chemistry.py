"""Conservative site typing; supplied molecular data remains immutable."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any, cast

from rdkit import Chem
from rdkit.Chem import Lipinski

from neistra_core.adapters.rdkit_common import normalized_to_mol
from neistra_core.interaction_working import apply_bound_roles
from neistra_core.interactions import AnalysisInput, InteractionWarning, Site, _template_bonds
from neistra_core.ligands.ccd_match import CcdMatch
from neistra_core.ligands.prepared_instance import PreparedMatch

# Explicit site registry. Backbone amide N is never an acceptor; proline N is
# not a donor. Histidine requires observed tautomer evidence, not assumed charge.
SIDE_DONORS = {
    "ASP": {"OD1", "OD2"},
    "GLU": {"OE1", "OE2"},
    "ARG": {"NE", "NH1", "NH2"},
    "ASN": {"ND2"},
    "GLN": {"NE2"},
    "LYS": {"NZ"},
    "SER": {"OG"},
    "THR": {"OG1"},
    "TYR": {"OH"},
    "TRP": {"NE1"},
    "CYS": {"SG"},
    "HIS": {"ND1", "NE2"},
}
SIDE_ACCEPTORS = {
    "ASN": {"OD1"},
    "GLN": {"OE1"},
    "ASP": {"OD1", "OD2"},
    "GLU": {"OE1", "OE2"},
    "SER": {"OG"},
    "THR": {"OG1"},
    "TYR": {"OH"},
    "MET": {"SD"},
    "CYS": {"SG"},
    "HIS": {"ND1", "NE2"},
}


@dataclass
class Chemistry:
    typed: set[int] = field(default_factory=set)
    donors: dict[int, list[int]] = field(default_factory=dict)
    acceptors: set[int] = field(default_factory=set)
    hydrophobic: set[int] = field(default_factory=set)
    validated_molecules: list[tuple[Any, list[int]]] = field(default_factory=list)
    protein_residues: list[tuple[str, str, dict[str, int]]] = field(default_factory=list)
    missing_hydrogens: set[int] = field(default_factory=set)
    source_topology_atoms: set[int] = field(default_factory=set)
    source_rings: list[list[int]] = field(default_factory=list)
    prepared_terminals: set[int] = field(default_factory=set)
    source_hbond_atoms: set[int] = field(default_factory=set)


def _apply_prepared_roles(
    chemistry: Chemistry,
    model: PreparedMatch,
    entry: str,
    indices: dict[tuple[str, int], int],
    sites: list[Site],
    warnings: list[InteractionWarning],
) -> None:
    mol = model.molecule
    mapped = [indices[(entry, atom_id)] for atom_id in model.atom_ids]
    for atom, index in zip(mol.GetAtoms(), mapped, strict=True):
        if {mapped[n.GetIdx()] for n in atom.GetNeighbors()} != sites[index].neighbors:
            warnings.append(InteractionWarning(
                entry_id=entry, code="incomplete_ligand_graph",
                message="Current connectivity differs from the prepared ligand graph.",
                atom_ids=list(model.atom_ids),
            ))
            return
    chemistry.typed.update(mapped)
    chemistry.validated_molecules.append((mol, mapped))
    chemistry.prepared_terminals.update(indices[(entry, i)] for i in model.phosphate_terminals)

    def supported(index: int) -> bool:
        site = sites[index]
        return not (site.coordinated or site.uncertain_link or site.omitted_neighbor)

    for match in mol.GetSubstructMatches(cast(Any, Lipinski).HAcceptorSmarts):
        atom = mol.GetAtomWithIdx(match[0])
        index = mapped[match[0]]
        # An explicitly substituted pyrrole-like N contributes its lone pair
        # to the aromatic system, including when the substituent is H.
        if atom.GetAtomicNum() == 7 and atom.GetIsAromatic() and atom.GetDegree() == 3:
            continue
        if (atom.GetFormalCharge() <= 0 and supported(index)
                and all(supported(n) for n in sites[index].neighbors)):
            chemistry.acceptors.add(index)
    for match in mol.GetSubstructMatches(cast(Any, Lipinski).HDonorSmarts):
        donor = mapped[match[0]]
        observed = model.observed_hydrogens.get(sites[donor].atom.id, ())
        hydrogens = sorted(
            n for n in sites[donor].neighbors
            if sites[n].atom.id in observed and sites[n].atom.element == "H" and supported(n)
        )
        if hydrogens and supported(donor):
            chemistry.donors[donor] = hydrogens
    description = "fragment" if model.fragment else "ligand"
    warnings.append(InteractionWarning(
        entry_id=entry, code="prepared_ligand_chemistry",
        message=(f"Prepared {model.component_code} {description} roles inferred from the "
                 "observed graph, explicit H and charges with CCD support."),
        atom_ids=list(model.atom_ids),
    ))


def _apply_reference_roles(
    chemistry: Chemistry,
    model: CcdMatch,
    entry: str,
    indices: dict[tuple[str, int], int],
    sites: list[Site],
    warnings: list[InteractionWarning],
) -> None:
    members = set(model.heavy_atom_ids.values())
    mapped = {atom_id: indices[(entry, atom_id)] for atom_id in members
              if (entry, atom_id) in indices}
    if mapped.keys() != members or set(mapped.values()) & chemistry.typed:
        return
    molecule = model.reference_molecule
    atom_ids = [model.heavy_atom_ids[atom.GetProp("ccd_atom_id")]
                for atom in molecule.GetAtoms()]
    positions = [mapped[atom_id] for atom_id in atom_ids]
    if chemistry.source_topology_atoms.isdisjoint(positions):
        chemistry.source_topology_atoms.update(positions)
        for ring in molecule.GetRingInfo().AtomRings():
            if len(ring) in {5, 6} and all(
                molecule.GetAtomWithIdx(index).GetIsAromatic() for index in ring
            ):
                chemistry.source_rings.append([positions[index] for index in ring])
        for atom, index in zip(molecule.GetAtoms(), positions, strict=True):
            if (
                atom.GetAtomicNum() == 6 and atom.GetFormalCharge() == 0
                and all(neighbor.GetAtomicNum() == 6 for neighbor in atom.GetNeighbors())
                and not sites[index].coordinated and not sites[index].uncertain_link
            ):
                chemistry.hydrophobic.add(index)

    polar = model.hydrogen_complete and all(
        sites[mapped[atom_id]].atom.formal_charge is not None or charge == 0
        for atom_id, charge in model.charges.items()
    ) and all(mapped[b] in sites[mapped[a]].neighbors for a, b in model.bonds)
    if polar:
        for match in molecule.GetSubstructMatches(cast(Any, Lipinski).HAcceptorSmarts):
            index = match[0]
            site = sites[positions[index]]
            if (molecule.GetAtomWithIdx(index).GetFormalCharge() <= 0
                    and not site.omitted_neighbor and not site.coordinated
                    and not site.uncertain_link):
                chemistry.acceptors.add(positions[index])
        for match in molecule.GetSubstructMatches(cast(Any, Lipinski).HDonorSmarts):
            index = match[0]
            donor = positions[index]
            site = sites[donor]
            hydrogens = [indices[(entry, atom_id)]
                         for atom_id in model.observed_hydrogens.get(atom_ids[index], ())
                         if (entry, atom_id) in indices]
            if (hydrogens and not site.omitted_neighbor and not site.coordinated
                    and not site.uncertain_link):
                chemistry.donors[donor] = sorted(hydrogens)
        chemistry.source_hbond_atoms.update(
            index for index in positions
            if not sites[index].omitted_neighbor and not sites[index].coordinated
            and not sites[index].uncertain_link
        )
    warning = (
        "Compatible observed hydrogens support qualified local hydrogen-bond roles. "
        if polar else "Hydrogen-bond roles still require qualified current chemistry and H. "
    )
    warnings.append(InteractionWarning(
        entry_id=entry,
        code="ccd_reference_ligand",
        message=(f"CCD reference {model.component_code} ({model.component_revision}) "
                 f"matches this ligand. {warning}Bound charge is assessed independently."),
        atom_ids=sorted(members),
    ))


def type_sites(
    inputs: list[AnalysisInput], sites: list[Site], warnings: list[InteractionWarning]
) -> Chemistry:
    chemistry = Chemistry()
    indices = {
        (site.reference.structure_id, site.atom.id): index for index, site in enumerate(sites)
    }
    templates = _template_bonds()
    for source in inputs:
        structure, entry = source.structure, source.identity.entry_id
        residues = {residue.id: residue for residue in structure.residues}
        residue_atoms: dict[int | None, list[int]] = defaultdict(list)
        for atom in structure.atoms:
            index = indices.get((entry, atom.id))
            if index is not None:
                residue_atoms[atom.residue_id].append(index)
        templated: set[int] = set()
        for residue in structure.residues:
            members = residue_atoms.get(residue.id, [])
            if not members:
                continue
            names = {sites[index].atom.name: index for index in members}
            if residue.component_type == "water":
                oxygen = [index for index in members if sites[index].atom.element == "O"]
                if (
                    len(oxygen) == 1
                    and all(
                        sites[index].atom.element in {"H", "O"}
                        and sites[index].atom.formal_charge in {None, 0}
                        and not sites[index].omitted_neighbor
                        for index in members
                    )
                    and sum(sites[index].atom.element == "H" for index in members) <= 2
                ):
                    chemistry.typed.update(members)
                    chemistry.acceptors.update(oxygen)
                    templated.update(members)
                else:
                    warnings.append(
                        InteractionWarning(
                            entry_id=entry,
                            code="contradictory_water_chemistry",
                            message=(
                                "Water identity contradicts observed charge/composition; "
                                "typing is skipped."
                            ),
                            atom_ids=[sites[index].atom.id for index in members],
                        )
                    )
                # Invalid source water must not fall through to ligand assumptions.
                templated.update(members)
                continue
            if residue.component_type != "polymer" or residue.name not in templates:
                continue
            expected = defaultdict(set)
            for first, second in templates[residue.name]:
                if first.startswith(("-", "+")) or second.startswith(("-", "+")):
                    continue
                expected[first].add(second)
                expected[second].add(first)
            valid: dict[str, int] = {}
            disulfides: set[int] = set()
            acid_names = {"ASP": {"OD1", "OD2"}, "GLU": {"OE1", "OE2"}}.get(
                residue.name, set()
            )
            acid_sites = [index for name, index in names.items() if name in acid_names]
            conflicting_acid = any(
                (sites[index].atom.formal_charge or 0) < 0 for index in acid_sites
            ) and any(
                sites[neighbor].atom.element == "H"
                for index in acid_sites
                for neighbor in sites[index].neighbors
            )
            if conflicting_acid:
                warnings.append(
                    InteractionWarning(
                        entry_id=entry,
                        code="conflicting_protonation",
                        message=(
                            f"Observed {residue.name} acid H conflicts with supplied negative "
                            "side-chain charge; affected ionic and H-bond sites are skipped."
                        ),
                        atom_ids=sorted(sites[index].atom.id for index in acid_sites),
                    )
                )
            histidine_evidence = any(
                sites[neighbor].atom.element == "H"
                for atom_name in ("ND1", "NE2")
                if atom_name in names
                for neighbor in sites[names[atom_name]].neighbors
            )
            if residue.name == "HIS" and not histidine_evidence:
                warnings.append(
                    InteractionWarning(
                        entry_id=entry,
                        code="unresolved_histidine_tautomer",
                        message=(
                            "Histidine acceptor nitrogens lack observed tautomer evidence; "
                            "their H-bond typing is skipped."
                        ),
                        atom_ids=sorted(
                            sites[names[name]].atom.id
                            for name in ("ND1", "NE2")
                            if name in names
                        ),
                    )
                )
            for name, index in names.items():
                if name not in expected or (conflicting_acid and name in acid_names):
                    continue
                atom = sites[index].atom
                # Missing heavy neighbors prevent defensible chemistry assignment.
                required = {
                    neighbor
                    for neighbor in expected[name]
                    if not neighbor.startswith("H") and neighbor != "OXT"
                }
                expected_element = "H" if name.startswith("H") else name[0]
                neighbors = sites[index].neighbors
                conflicts = any(
                    sites[neighbor].reference.structure_id == entry
                    and sites[neighbor].atom.residue_id == residue.id
                    and sites[neighbor].atom.name not in expected[name]
                    for neighbor in neighbors
                )
                external = [
                    neighbor
                    for neighbor in neighbors
                    if sites[neighbor].atom.residue_id != residue.id
                ]
                heavy_external = [
                    neighbor for neighbor in external if sites[neighbor].atom.element != "H"
                ]
                peptide = disulfide = False
                if len(heavy_external) == 1:
                    other = sites[heavy_external[0]].atom
                    other_residue = residues.get(other.residue_id or -1)
                    canonical_other = (
                        other_residue is not None
                        and other_residue.component_type == "polymer"
                        and other_residue.name in templates
                        and other.element == other.name[:1]
                    )
                    peptide = canonical_other and (name, other.name) in {("N", "C"), ("C", "N")}
                    disulfide = (
                        canonical_other
                        and residue.name == "CYS"
                        and name == "SG"
                        and other_residue is not None
                        and other_residue.name == "CYS"
                        and other.name == "SG"
                    )
                conflicts |= bool(heavy_external) and not (peptide or disulfide)
                conflicts |= len(external) != len(heavy_external)
                conflicts |= disulfide and any(
                    sites[neighbor].atom.element == "H" for neighbor in neighbors
                )
                if disulfide:
                    disulfides.add(index)
                if (
                    atom.element != expected_element or sites[index].omitted_neighbor
                    or not required.issubset(names)
                    or any(
                        names[neighbor] not in neighbors
                        or sites[names[neighbor]].atom.element != neighbor[:1]
                        for neighbor in required
                    )
                    or conflicts
                ):
                    continue
                valid[name] = index
                chemistry.typed.add(index)
                templated.add(index)
                if name == "O" or name in SIDE_ACCEPTORS.get(residue.name, set()):
                    if (atom.formal_charge or 0) <= 0:
                        # Protonated histidine N and carboxylic OH are not acceptors.
                        has_h = any(sites[neighbor].atom.element == "H" for neighbor in neighbors)
                        if not (has_h and residue.name in {"HIS", "ASP", "GLU"}) and (
                            residue.name != "HIS" or histidine_evidence
                        ):
                            chemistry.acceptors.add(index)
            chemistry.protein_residues.append((entry, residue.name, valid))
            missing = [sites[index].atom.id for index in members if index not in templated]
            if missing:
                warnings.append(
                    InteractionWarning(
                        entry_id=entry,
                        code="incomplete_template_sites",
                        message=(
                            f"{residue.name} has incomplete or contradictory observed sites; "
                            "affected typing is skipped."
                        ),
                        atom_ids=missing,
                    )
                )
            for name, index in valid.items():
                if index in disulfides:
                    continue  # Disulfide sulfur is not an unprepared thiol donor.
                if name in SIDE_DONORS.get(residue.name, set()) or (
                    name == "N" and residue.name != "PRO"
                ):
                    hydrogens = [
                        neighbor
                        for neighbor in sites[index].neighbors
                        if sites[neighbor].atom.element == "H" and neighbor in chemistry.typed
                    ]
                    if hydrogens:
                        chemistry.donors[index] = sorted(hydrogens)
                    else:
                        chemistry.missing_hydrogens.add(index)
        # Each supplied connected graph is validated independently: unknown protein
        # bond orders cannot poison or silently supply defaults for a typed ligand.
        protein_members = {
            index
            for residue in structure.residues
            if residue.component_type == "polymer"
            for index in residue_atoms.get(residue.id, [])
        }
        pending = (
            {index for (owner, _), index in indices.items() if owner == entry}
            - templated
            - protein_members
        )
        macromolecular = structure.source.format.lower() in {"pdb", "mmcif", "cif"}
        topology_edges: dict[int, set[tuple[int, int]]] = defaultdict(set)
        for topology in source.source_evidence.ligand_topologies:
            for pair in topology.bonds:
                topology_edges[pair[0]].add(pair)
        prepared = {
            frozenset(variant.atom_ids): variant
            for variant in source.source_evidence.prepared_models
        }
        if bound := source.source_evidence.working:
            pending.difference_update(
                apply_bound_roles(bound, chemistry, entry, indices, sites, warnings)
            )
        while pending:
            first_index = min(pending)
            component, frontier = {first_index}, {first_index}
            while frontier:
                frontier = {
                    neighbor for index in frontier for neighbor in sites[index].neighbors
                } - component
                component.update(frontier)
            pending.difference_update(component)
            if component & templated:
                continue
            ids = {sites[index].atom.id for index in component}
            incomplete_neighborhood = any(sites[index].omitted_neighbor for index in component)
            if macromolecular:
                counts = Counter(sites[index].atom.residue_id for index in component)
                incomplete_neighborhood |= any(
                    residue is not None and count != len(residue_atoms[residue])
                    for residue, count in counts.items()
                )
            if incomplete_neighborhood:
                warnings.append(InteractionWarning(
                    entry_id=entry,
                    code="incomplete_ligand_graph",
                    message=(
                        "Incomplete or ambiguous connectivity prevents polar or ionic "
                        "assignment to a molecular fragment."
                    ),
                    atom_ids=sorted(ids),
                ))
                continue
            variant = prepared.get(frozenset(ids))
            if variant is not None:
                _apply_prepared_roles(chemistry, variant, entry, indices, sites, warnings)
                continue
            atoms = [atom for atom in structure.atoms if atom.id in ids]
            bonds = [
                bond for bond in structure.bonds
                if bond.atom_1_id in ids and bond.atom_2_id in ids
                and bond.id not in source.source_evidence.connections.coordination
            ]
            expected_edges = {pair for atom_id in ids for pair in topology_edges.get(atom_id, ())
                        if pair[1] in ids}
            supplied = {(min(bond.atom_1_id, bond.atom_2_id), max(bond.atom_1_id, bond.atom_2_id))
                        for bond in bonds}
            if (
                not expected_edges <= supplied
                or any(atom.formal_charge is None for atom in atoms)
                or any(
                    bond.order not in {1, 1.5, 2, 3} and not bond.aromatic for bond in bonds
                )
            ):
                warnings.append(
                    InteractionWarning(
                        entry_id=entry,
                        code="unknown_chemistry",
                        message=(
                            "Unassigned bond orders or formal charges prevent interaction typing "
                            "from the current graph. Polar and ionic roles require qualified "
                            "evidence."
                        ),
                        atom_ids=sorted(ids),
                    )
                )
                continue
            positions = [i for i, atom in enumerate(structure.atoms) if atom.id in ids]
            subset = structure.model_copy(
                update={
                    "atoms": atoms,
                    "bonds": bonds,
                    "conformers": [
                        conformer.model_copy(
                            update={"coordinates": [conformer.coordinates[i] for i in positions]}
                        )
                        for conformer in structure.conformers
                    ],
                }
            )
            try:
                mol = normalized_to_mol(subset)
                Chem.SanitizeMol(mol)
                mapped = [indices[(entry, atom.id)] for atom in atoms]
                chemistry.typed.update(mapped)
                chemistry.validated_molecules.append((mol, mapped))
                for match in mol.GetSubstructMatches(cast(Any, Lipinski).HAcceptorSmarts):
                    index = match[0]
                    if mol.GetAtomWithIdx(index).GetFormalCharge() <= 0:
                        chemistry.acceptors.add(mapped[index])
                for match in mol.GetSubstructMatches(cast(Any, Lipinski).HDonorSmarts):
                    donor = mapped[match[0]]
                    hydrogens = [
                        neighbor
                        for neighbor in sites[donor].neighbors
                        if sites[neighbor].atom.element == "H"
                    ]
                    if hydrogens:
                        chemistry.donors[donor] = sorted(hydrogens)
                    else:
                        chemistry.missing_hydrogens.add(donor)
            except (ValueError, RuntimeError):
                warnings.append(
                    InteractionWarning(
                        entry_id=entry,
                        code="invalid_chemistry",
                        message=(
                            "Supplied molecular chemistry fails RDKit validation; affected "
                            "sites are skipped."
                        ),
                        atom_ids=sorted(ids),
                    )
                )
        for index in chemistry.typed:
            site = sites[index]
            if site.reference.structure_id != entry:
                continue
            if (
                site.atom.element == "C" and not site.coordinated and not site.uncertain_link
                and (site.atom.formal_charge or 0) == 0
                and site.neighbors
                and all(
                    sites[neighbor].atom.element in {"C", "H"} and neighbor in chemistry.typed
                    for neighbor in site.neighbors
                )
            ):
                chemistry.hydrophobic.add(index)
        for topology in source.source_evidence.ligand_topologies:
            mapped_ids = {atom_id: indices[(entry, atom_id)] for atom_id in topology.atom_ids
                          if (entry, atom_id) in indices}
            topology_indices = set(mapped_ids.values())
            if mapped_ids.keys() != topology.atom_ids or topology_indices & chemistry.typed:
                continue
            chemistry.source_topology_atoms.update(topology_indices)
            chemistry.source_rings.extend(
                [mapped_ids[atom_id] for atom_id in ring] for ring in topology.rings
            )
            if topology.unqualified_aromatic_atoms:
                warnings.append(InteractionWarning(
                    entry_id=entry,
                    code="unqualified_source_aromatic_orders",
                    message=(
                        "Source aromatic flags and bond orders disagree; "
                        "affected ring contacts are skipped."
                    ),
                    atom_ids=sorted(topology.unqualified_aromatic_atoms),
                ))
            if topology.unqualified_aromatic_neighborhood_atoms:
                warnings.append(InteractionWarning(
                    entry_id=entry,
                    code="unqualified_source_aromatic_neighborhood",
                    message=(
                        "Conflicting H attachments or overfilled aromatic carbon prevent "
                        "source ring qualification."
                    ),
                    atom_ids=sorted(topology.unqualified_aromatic_neighborhood_atoms),
                ))
            chemistry.hydrophobic.update(
                mapped_ids[atom_id] for atom_id in topology.hydrophobic
                if not sites[mapped_ids[atom_id]].coordinated
            )
            warnings.append(InteractionWarning(
                entry_id=entry,
                code="source_ligand_topology",
                message=(
                    f"Verified source topology ({topology.source}) supports aromatic and "
                    "hydrophobic geometry; molecular charge and donor H require separate evidence."
                ),
                atom_ids=sorted(topology.atom_ids),
            ))

        for model in source.source_evidence.reference_models:
            _apply_reference_roles(chemistry, model, entry, indices, sites, warnings)

        # Explicitly connected water hydrogens are the only water donor evidence.
        for index in chemistry.acceptors:
            if sites[index].reference.structure_id != entry:
                continue
            water_residue = next(
                (r for r in structure.residues if r.id == sites[index].atom.residue_id), None
            )
            if water_residue and water_residue.component_type == "water":
                hydrogens = [
                    neighbor
                    for neighbor in sites[index].neighbors
                    if sites[neighbor].atom.element == "H"
                ]
                if hydrogens:
                    chemistry.donors[index] = sorted(hydrogens)
                else:
                    chemistry.missing_hydrogens.add(index)
        restricted_polar_sites = [
            index for atom in structure.atoms
            if (index := indices.get((entry, atom.id))) is not None
            and (sites[index].coordinated or sites[index].uncertain_link)
        ]
        for index in restricted_polar_sites:
            chemistry.acceptors.discard(index)
            chemistry.donors.pop(index, None)
            chemistry.missing_hydrogens.discard(index)
        if restricted_polar_sites:
            warnings.append(InteractionWarning(
                entry_id=entry,
                code="linked_polar_sites_unavailable",
                message="Metal coordination or an unqualified link prevents polar site typing.",
                atom_ids=sorted(sites[index].atom.id for index in restricted_polar_sites),
            ))
        if any(
            sites[index].reference.structure_id == entry for index in chemistry.missing_hydrogens
        ):
            warnings.append(
                InteractionWarning(
                    entry_id=entry,
                    code="explicit_hydrogens_required",
                    message=(
                        "Some donors lack explicit hydrogens: hydrogen bonds require supplied "
                        "explicit H atoms. Use existing hydrogen preparation tools."
                    ),
                    atom_ids=sorted(
                        sites[index].atom.id
                        for index in chemistry.missing_hydrogens
                        if sites[index].reference.structure_id == entry
                    ),
                )
            )
    return chemistry
