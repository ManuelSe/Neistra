"""Conservative parent assignment for hydrogens already present in protein PDBs."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import cache
from itertools import pairwise
from math import dist

from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import (
    Atom,
    Bond,
    InferenceRecord,
    MolecularWarning,
    NormalizedStructureV1,
)
from neistra_core.protein_connectivity import template as standard_template

_HYDROGEN = {"H", "D"}
_AMINO_ACID_KINDS = {"aa", "aad", "paa", "maa"}
_PEPTIDE_TYPES = {"peptide_l", "peptide_d", "cyclic_pseudo_peptide"}
# Common parent-site aliases from the pinned PDB atom naming definitions.
_TERMINAL_OXYGEN_NAMES = {"O2", "OT2", "OCT2", "OC2", "OT"}
_PARENT_ALIASES = {
    "ILE": {"CD": "CD1"},
    "CYS": {"SG1": "SG"},
    "SER": {"OG1": "OG"},
    "THR": {"OG": "OG1", "CG": "CG2"},
}
# A standard amino acid has at most 15 heavy atoms including OXT.
# Leave headroom for extra reported sites while bounding each local search.
_MAX_HEAVY_SITES_PER_LOCATION = 32

# Sites and names from the standard amino-acid hydrogen definitions in OpenMM
# 8.4 (hydrogens.xml), with both carboxyl oxygen labels and the PDB OXT name.
_SIDE_CHAIN_NAMES = {
    "ALA": {"CB": "HB1 HB2 HB3"},
    "ARG": {
        "CB": "HB2 HB3", "CG": "HG2 HG3", "CD": "HD2 HD3", "NE": "HE",
        "NH1": "HH11 HH12", "NH2": "HH21 HH22",
    },
    "ASN": {"CB": "HB2 HB3", "ND2": "HD21 HD22"},
    "ASP": {"CB": "HB2 HB3", "OD1": "HD1", "OD2": "HD2"},
    "CYS": {"CB": "HB2 HB3", "SG": "HG"},
    "GLN": {"CB": "HB2 HB3", "CG": "HG2 HG3", "NE2": "HE21 HE22"},
    "GLU": {"CB": "HB2 HB3", "CG": "HG2 HG3", "OE1": "HE1", "OE2": "HE2"},
    "GLY": {},
    "HIS": {"CB": "HB2 HB3", "ND1": "HD1", "CD2": "HD2", "CE1": "HE1", "NE2": "HE2"},
    "ILE": {"CB": "HB", "CG1": "HG12 HG13", "CG2": "HG21 HG22 HG23", "CD1": "HD11 HD12 HD13"},
    "LEU": {"CB": "HB2 HB3", "CG": "HG", "CD1": "HD11 HD12 HD13", "CD2": "HD21 HD22 HD23"},
    "LYS": {
        "CB": "HB2 HB3", "CG": "HG2 HG3", "CD": "HD2 HD3", "CE": "HE2 HE3", "NZ": "HZ1 HZ2 HZ3",
    },
    "MET": {"CB": "HB2 HB3", "CG": "HG2 HG3", "CE": "HE1 HE2 HE3"},
    "PHE": {"CB": "HB2 HB3", "CD1": "HD1", "CD2": "HD2", "CE1": "HE1", "CE2": "HE2", "CZ": "HZ"},
    "PRO": {"CB": "HB2 HB3", "CG": "HG2 HG3", "CD": "HD2 HD3"},
    "SER": {"CB": "HB2 HB3", "OG": "HG"},
    "THR": {"CB": "HB", "OG1": "HG1", "CG2": "HG21 HG22 HG23"},
    "TRP": {"CB": "HB2 HB3", "CD1": "HD1", "NE1": "HE1", "CE3": "HE3", "CH2": "HH2",
            "CZ2": "HZ2", "CZ3": "HZ3"},
    "TYR": {"CB": "HB2 HB3", "CD1": "HD1", "CD2": "HD2", "CE1": "HE1", "CE2": "HE2", "OH": "HH"},
    "VAL": {"CB": "HB", "CG1": "HG11 HG12 HG13", "CG2": "HG21 HG22 HG23"},
}

# Permissive covalent windows in Å, covering X-ray and nuclear bond lengths.
# A candidate must also agree across all coordinate models.
_DISTANCE_WINDOWS = {"C": (0.70, 1.25), "N": (0.70, 1.25), "O": (0.65, 1.20), "S": (1.00, 1.50)}


@dataclass(frozen=True)
class _Template:
    parents: dict[str, str]
    capacities: dict[str, int]
    heavy_neighbors: dict[str, set[str]]


@cache
def _template(residue_name: str) -> _Template:
    sites = {
        "N": "H H2 H3",
        "CA": "HA2 HA3" if residue_name == "GLY" else "HA",
        "OXT": "HXT",
        **_SIDE_CHAIN_NAMES[residue_name],
    }
    parents = {name: parent for parent, names in sites.items() for name in names.split()}
    parents.update({"H1": "N", "HN": "N"})
    heavy_neighbors: dict[str, set[str]] = defaultdict(set)
    for bond in standard_template(residue_name).GetBonds():
        a, b = (
            atom.GetPDBResidueInfo().GetName().strip()
            for atom in (bond.GetBeginAtom(), bond.GetEndAtom())
        )
        heavy_neighbors[a].add(b)
        heavy_neighbors[b].add(a)
    return _Template(
        parents, {site: len(names.split()) for site, names in sites.items()}, heavy_neighbors
    )


def _site_name(residue_name: str, atom: Atom) -> str:
    if atom.name in _TERMINAL_OXYGEN_NAMES:
        return "OXT"
    return _PARENT_ALIASES.get(residue_name, {}).get(atom.name, atom.name)


def _hydrogen_name(atom: Atom) -> str:
    name = atom.name.upper()
    if name[:1].isdigit():
        name = name[1:] + name[0]
    if atom.element == "D" and name.startswith("D"):
        name = "H" + name[1:]
    return name


def _pair(first: int, second: int) -> tuple[int, int]:
    return min(first, second), max(first, second)


def _compatible_sites(hydrogen: Atom, parent: Atom) -> bool:
    return parent.alternate_location in (None, hydrogen.alternate_location)


def _covalent_distance(parent: Atom, separation: float) -> bool:
    window = _DISTANCE_WINDOWS.get(parent.element)
    return bool(window and window[0] <= separation <= window[1])


def _inferred_parent(
    hydrogen: Atom,
    parents: list[Atom],
    residue_name: str,
    template: _Template,
    source: NormalizedStructureV1,
    indices: dict[int, int],
) -> Atom | None:
    agreed = None
    for conformer in source.conformers:
        position = conformer.coordinates[indices[hydrogen.id]]
        nearby = [
            parent for parent in parents
            if _covalent_distance(
                parent, dist(position, conformer.coordinates[indices[parent.id]])
            )
        ]
        if len(nearby) != 1 or (agreed is not None and agreed != nearby[0]):
            return None
        agreed = nearby[0]
    if agreed is None:
        return None
    site = _site_name(residue_name, agreed)
    if site not in template.capacities or agreed.element != site[0]:
        return None
    name = _hydrogen_name(hydrogen)
    expected = template.parents.get(name)
    # Some writers number every H within a residue sequentially. A bare
    # ordinal such as H2 is unreliable evidence for the intended parent.
    generic_ordinal = name.startswith("H") and name[1:].isdigit()
    if expected and site != expected and not generic_ordinal:
        return None
    return agreed


def _site_capacity(
    parent: Atom, residue_name: str, terminal_n: bool, neighbors: list[Atom]
) -> int:
    template = _template(residue_name)
    site = _site_name(residue_name, parent)
    limit = template.capacities[site]
    expected_heavy = template.heavy_neighbors.get(site, set())
    external_carbons = 0
    for other in neighbors:
        if other.element in _HYDROGEN:
            continue
        same_residue = other.residue_id == parent.residue_id
        if site == "N" and other.element == "C" and not same_residue:
            external_carbons += 1
        elif not same_residue or _site_name(residue_name, other) not in expected_heavy:
            return 0
    if site == "N":
        if external_carbons > 1:
            return 0
        if not terminal_n or external_carbons:
            return 0 if residue_name == "PRO" else 1
        if residue_name == "PRO":
            return 2
    return limit


def _within_capacity(hydrogens: list[Atom], limit: int) -> bool:
    # Each alternate location is a different site population. A blank H is
    # shared by every population and counts against each one's limit.
    by_location = Counter(atom.alternate_location for atom in hydrogens)
    shared = by_location.pop(None, 0)
    return shared + max(by_location.values(), default=0) <= limit


def infer_pdb_hydrogen_connectivity(
    source: NormalizedStructureV1, *, confirmed_breaks: set[int], disputed_breaks: set[int]
) -> NormalizedStructureV1:
    """Record only supported parent edges, leaving supplied connectivity literal."""
    residues = {
        r.id: r for r in source.residues
        if r.source_residue_kind in _AMINO_ACID_KINDS
        or (r.source_entity_type == "polymer" and r.source_polymer_type in _PEPTIDE_TYPES)
    }
    if not residues:
        return source
    hydrogens = [
        a for a in source.atoms if a.residue_id in residues and a.element in _HYDROGEN
    ]
    if not hydrogens:
        return source
    # A missing heavy edge can reflect alternate-site or sparse coordinates.
    # A first-model subchain split at TER is usable only when every model
    # confirms the break. Distinct chain labels already mark a boundary.
    chain_names = {chain.id: chain.name for chain in source.chains}
    n_termini = {source.residues[0].id}
    for previous, current in pairwise(source.residues):
        different_chain = chain_names[previous.chain_id] != chain_names[current.chain_id]
        segment_start = (
            previous.id not in disputed_breaks
            and (previous.id in confirmed_breaks
                 or previous.source_subchain_id != current.source_subchain_id)
        )
        if different_chain or segment_start:
            n_termini.add(current.id)

    indices = {a.id: i for i, a in enumerate(source.atoms)}
    by_id = {a.id: a for a in source.atoms}
    heavy_by_site: dict[tuple[int | None, str | None], list[Atom]] = defaultdict(list)
    for atom in source.atoms:
        if atom.element in _DISTANCE_WINDOWS and atom.residue_id in residues:
            heavy_by_site[(atom.residue_id, atom.alternate_location)].append(atom)
    adjacency: dict[int, list[Atom]] = defaultdict(list)
    for bond in source.bonds:
        adjacency[bond.atom_1_id].append(by_id[bond.atom_2_id])
        adjacency[bond.atom_2_id].append(by_id[bond.atom_1_id])
    excluded = set(modeling_metadata(source).excluded_bonds)
    warnings = []
    suspect = 0
    proposed: dict[int, list[Atom]] = defaultdict(list)
    unresolved = 0
    for hydrogen in hydrogens:
        supplied = adjacency[hydrogen.id]
        if supplied:
            if len(supplied) != 1 or not all(
                _compatible_sites(hydrogen, parent) and all(
                    _covalent_distance(parent, dist(
                        conformer.coordinates[indices[hydrogen.id]],
                        conformer.coordinates[indices[parent.id]],
                    ))
                    for conformer in source.conformers
                )
                for parent in supplied
            ):
                suspect += 1
            continue
        assert hydrogen.residue_id is not None
        residue = residues[hydrogen.residue_id]
        parent = None
        if residue.name in _SIDE_CHAIN_NAMES:
            template = _template(residue.name)
            common = heavy_by_site.get((residue.id, None), [])
            alternate = (
                heavy_by_site.get((residue.id, hydrogen.alternate_location), [])
                if hydrogen.alternate_location is not None else []
            )
            if len(common) + len(alternate) <= _MAX_HEAVY_SITES_PER_LOCATION:
                parent = _inferred_parent(
                    hydrogen, common + alternate, residue.name, template, source, indices
                )
        if parent is None or _pair(hydrogen.id, parent.id) in excluded:
            unresolved += 1
        else:
            proposed[parent.id].append(hydrogen)

    pairs: list[tuple[int, int]] = []
    for parent_id, assignments in proposed.items():
        parent = by_id[parent_id]
        assert parent.residue_id is not None
        residue = residues[parent.residue_id]
        neighbors = adjacency[parent_id]
        existing = [atom for atom in neighbors if atom.element in _HYDROGEN]
        limit = _site_capacity(parent, residue.name, residue.id in n_termini, neighbors)
        if _within_capacity(existing + assignments, limit):
            pairs.extend(_pair(hydrogen.id, parent_id) for hydrogen in assignments)
        else:
            unresolved += len(assignments)

    if suspect:
        warnings.append(MolecularWarning(
            code="pdb_hydrogen_connectivity_suspect",
            message=(
                f"{suspect} protein hydrogen atoms have conflicting or geometrically "
                "suspect supplied connectivity. Their source connections were retained."
            ),
            operation="import",
            field="bonds",
        ))
    if unresolved:
        warnings.append(MolecularWarning(
            code="pdb_hydrogen_parent_unresolved",
            message=(
                f"Could not establish one supported covalent parent for {unresolved} "
                "protein hydrogen atoms. They remain unbonded."
            ),
            operation="import",
            field="bonds",
        ))

    next_id = max((bond.id for bond in source.bonds), default=0) + 1
    additions = [
        Bond(id=next_id + i, atom_1_id=a, atom_2_id=b, inferred=True)
        for i, (a, b) in enumerate(sorted(pairs))
    ]
    inferences = list(source.inferences)
    if additions:
        message = (
            f"Inferred {len(additions)} covalent parent connections for existing protein "
            "hydrogen atoms. Bond orders remain unknown."
        )
        warnings.append(MolecularWarning(
            code="pdb_hydrogen_connectivity_inferred",
            message=message,
            operation="import",
            severity="info",
            field="bonds",
        ))
        inferences.append(InferenceRecord(
            code="pdb_hydrogen_connectivity_v1",
            message=message,
            atom_ids=sorted({i for bond in additions for i in (bond.atom_1_id, bond.atom_2_id)}),
            bond_ids=[bond.id for bond in additions],
        ))
    if not warnings:
        return source
    return source.model_copy(update={
        "bonds": [*source.bonds, *additions],
        "warnings": [*source.warnings, *warnings],
        "inferences": inferences,
    })
