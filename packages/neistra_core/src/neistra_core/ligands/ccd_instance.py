"""Bind reference chemistry to one complete current macromolecular ligand."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence

import gemmi

from neistra_core.hydrogen_protection import protection_facts
from neistra_core.ligands.ccd_catalog import CcdCatalogError, load_component
from neistra_core.ligands.ccd_match import CcdMatchResult, match_ccd_instance
from neistra_core.ligands.connection_evidence import ConnectionEvidence, prepared_pdb_connections
from neistra_core.ligands.source_evidence import MmcifSourceInventory, assess_mmcif_source
from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1


def _pdb_instance_labels(
    structure: NormalizedStructureV1, original_bytes: bytes,
) -> tuple[dict[int, str], dict[int, str]]:
    """Confirm the adapter's first-model IDs against preserved PDB records."""
    candidates = {res.id: res for res in structure.residues if res.component_type == "ligand"}
    if not candidates:
        return {}, {}
    try:
        native = gemmi.read_pdb_string(original_bytes.decode("utf-8"))
        first_model = native[0]
    except (IndexError, RuntimeError, ValueError):
        return {}, {}
    by_id = {atom.id: atom for atom in structure.atoms}
    atom_id, residue_id = 0, 0
    labels, codes = {}, {}
    for chain_id, chain in enumerate(first_model, 1):
        for residue in chain:
            residue_id += 1
            current = candidates.get(residue_id)
            if current is not None and (
                current.chain_id == chain_id and current.name == residue.name
                and current.author_number == residue.seqid.num
                and (current.insertion_code or "") == str(residue.seqid.icode).strip("\x00 ")
            ):
                codes[residue_id] = residue.name
            for atom in residue:
                atom_id += 1
                observed = by_id.get(atom_id)
                if residue_id not in codes or observed is None:
                    continue
                source_index = int(atom.serial - 1) if atom.serial > 0 else atom_id - 1
                if (
                    observed.residue_id == residue_id and observed.source_index == source_index
                    and observed.element == atom.element.name
                    and (observed.alternate_location or "") == str(atom.altloc).strip("\x00 ")
                ):
                    labels[atom_id] = atom.name.strip()
    for observed in structure.atoms:
        if observed.id not in labels and observed.residue_id in codes:
            del codes[observed.residue_id]
    return codes, labels


class CcdInstanceContext:
    """Index the exact structure and verified source once for its consumers."""

    def __init__(
        self,
        structure: NormalizedStructureV1,
        original_bytes: bytes,
        *,
        source_inventory: MmcifSourceInventory | None = None,
        connections: ConnectionEvidence | None = None,
    ) -> None:
        self.structure = structure
        self.atoms = {atom.id: atom for atom in structure.atoms}
        self.by_residue: dict[int, list[Atom]] = defaultdict(list)
        self.internal_bonds: dict[int, list[Bond]] = defaultdict(list)
        self.external_bonds: dict[int, list[Bond]] = defaultdict(list)
        self.atom_labels: dict[int, str] = {}
        format_name = structure.source.format.lower()
        if format_name in {"mmcif", "cif"}:
            inventory = source_inventory or assess_mmcif_source(structure, original_bytes)
            self.codes = inventory.component_codes
            self.atom_labels = inventory.atom_labels
            self.connections = connections or inventory.connections
        elif format_name == "pdb":
            self.codes, self.atom_labels = _pdb_instance_labels(structure, original_bytes)
            self.connections = connections or prepared_pdb_connections(structure, original_bytes)
        else:
            self.codes = {}
            self.connections = ConnectionEvidence()
        for atom in structure.atoms:
            if atom.residue_id is not None and atom.residue_id in self.codes:
                self.by_residue[atom.residue_id].append(atom)
        current_pairs = set()
        for edge in structure.bonds:
            first = self.atoms[edge.atom_1_id].residue_id
            second = self.atoms[edge.atom_2_id].residue_id
            current_pairs.add((min(edge.atom_1_id, edge.atom_2_id),
                               max(edge.atom_1_id, edge.atom_2_id)))
            if first == second:
                if first is not None and first in self.codes:
                    self.internal_bonds[first].append(edge)
            else:
                if first is not None and first in self.codes:
                    self.external_bonds[first].append(edge)
                if second is not None and second in self.codes:
                    self.external_bonds[second].append(edge)
        self.forbidden_pairs = set(modeling_metadata(structure).excluded_bonds)
        self.forbidden_pairs.update(self.connections.source_pairs - current_pairs)
        try:
            self.protections = protection_facts(structure)
        except ValueError:
            self.protections = {}

    def match_residue(self, residue_id: int) -> CcdMatchResult:
        code = self.codes.get(residue_id)
        if code is None or not self.by_residue.get(residue_id):
            return CcdMatchResult(None, "ccd_instance_not_qualified")
        if any(
            edge.id not in self.connections.coordination
            for edge in self.external_bonds.get(residue_id, ())
        ):
            return CcdMatchResult(None, "ccd_covalent_or_unresolved_attachment")
        try:
            component = load_component(code)
        except CcdCatalogError:
            return CcdMatchResult(None, "ccd_catalog_unavailable")
        if component is None:
            return CcdMatchResult(None, "ccd_component_unavailable")
        return match_ccd_instance(
            self.structure, component, self.by_residue[residue_id],
            self.internal_bonds.get(residue_id, ()), forbidden_pairs=self.forbidden_pairs,
            protections=self.protections, source_names=self.atom_labels,
        )

    def match_members(self, atom_ids: Sequence[int]) -> CcdMatchResult:
        if not atom_ids or not all(atom_id in self.atoms for atom_id in atom_ids):
            return CcdMatchResult(None, "ccd_instance_not_qualified")
        residue_ids = {self.atoms[atom_id].residue_id for atom_id in atom_ids}
        if len(residue_ids) != 1 or (residue_id := next(iter(residue_ids))) is None:
            return CcdMatchResult(None, "ccd_instance_not_qualified")
        expected = sorted(atom.id for atom in self.by_residue[residue_id])
        if sorted(atom_ids) != expected:
            return CcdMatchResult(None, "ccd_instance_not_qualified")
        return self.match_residue(residue_id)
