"""Bind reference chemistry to one complete current macromolecular ligand."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence

import gemmi

from neistra_core.hydrogen_protection import protection_facts
from neistra_core.ligands.ccd_catalog import (
    CCD_CATALOG_UNAVAILABLE,
    CcdCatalogError,
    load_component,
)
from neistra_core.ligands.ccd_embedded import EmbeddedCcdChemistry
from neistra_core.ligands.ccd_match import CcdMatchResult, match_ccd_instance
from neistra_core.ligands.connection_evidence import ConnectionEvidence, prepared_pdb_connections
from neistra_core.ligands.prepared_instance import (
    PreparedResult,
    PreparedSource,
    interpret_prepared,
)
from neistra_core.ligands.source_evidence import MmcifSourceInventory, inspect_mmcif_source
from neistra_core.ligands.source_occupancy import (
    active_model_zero_occupancy,
    pdb_zero_occupancy_serials,
)
from neistra_core.modeling_metadata import modeling_metadata
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1

_PdbSite = tuple[str, str, int | None, str, str, str]


def _pdb_site_key(
    chain: gemmi.Chain, residue: gemmi.Residue, atom: gemmi.Atom,
) -> _PdbSite:
    return (
        chain.name, residue.name, residue.seqid.num, str(residue.seqid.icode).strip("\x00 "),
        atom.name.strip(), str(atom.altloc).strip("\x00 "),
    )


def _pdb_instance_labels(
    structure: NormalizedStructureV1, original_bytes: bytes,
) -> tuple[dict[int, str], dict[int, str], dict[int, str], dict[int, int], frozenset[int]]:
    """Bind canonical IDs and verify site chemistry in every deposited model."""
    candidates = {res.id: res for res in structure.residues if res.component_type == "ligand"}
    zero_serials = pdb_zero_occupancy_serials(original_bytes, structure.active_conformer_id)
    if not candidates and not zero_serials:
        return {}, {}, {}, {}, frozenset()
    try:
        native = gemmi.read_pdb_string(original_bytes.decode("utf-8"))
        first_model = native[0]
    except (IndexError, RuntimeError, ValueError):
        return {}, {}, {}, {}, frozenset()
    active_zero = active_model_zero_occupancy(structure, native, zero_serials)
    if not candidates:
        return {}, {}, {}, {}, active_zero
    by_id = {atom.id: atom for atom in structure.atoms}
    atom_id, residue_id = 0, 0
    labels, codes = {}, {}
    sites: dict[_PdbSite, tuple[int, gemmi.Atom]] = {}
    refusals: dict[int, str] = {}
    charges: dict[int, int] = {}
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
                    key = _pdb_site_key(chain, residue, atom)
                    if key in sites:
                        refusals[residue_id] = "ccd_source_model_identity_conflict"
                    if key[-1] or atom.occ != 1.0:
                        refusals.setdefault(residue_id, "ccd_alternate_or_partial_site_unresolved")
                    if atom.charge:
                        charges[atom_id] = atom.charge
                    sites[key] = residue_id, atom
    for observed in structure.atoms:
        if observed.id not in labels and observed.residue_id in codes:
            del codes[observed.residue_id]
    if len(native) != len(structure.conformers):
        refusals.update(dict.fromkeys(codes, "ccd_source_model_identity_conflict"))
        return codes, labels, refusals, charges, active_zero
    for model_index in range(1, len(native)):
        seen = set()
        for chain in native[model_index]:
            for residue in chain:
                for atom in residue:
                    key = _pdb_site_key(chain, residue, atom)
                    source = sites.get(key)
                    if source is None:
                        continue
                    residue_id, first = source
                    if key in seen or atom.element != first.element:
                        refusals[residue_id] = "ccd_source_model_identity_conflict"
                    elif key[-1] or atom.occ != 1.0:
                        refusals.setdefault(residue_id, "ccd_alternate_or_partial_site_unresolved")
                    elif atom.charge != first.charge:
                        refusals.setdefault(residue_id, "ccd_source_model_charge_conflict")
                    seen.add(key)
        for key in sites.keys() - seen:
            refusals[sites[key][0]] = "ccd_source_model_identity_conflict"
    return codes, labels, refusals, charges, active_zero


class CcdInstanceContext:
    """Index the exact structure and verified source once for its consumers."""

    def __init__(
        self,
        structure: NormalizedStructureV1,
        original_bytes: bytes,
        *,
        mmcif_source: tuple[MmcifSourceInventory, gemmi.cif.Block | None] | None = None,
        connections: ConnectionEvidence | None = None,
    ) -> None:
        self.structure = structure
        self.atoms = {atom.id: atom for atom in structure.atoms}
        self.by_residue: dict[int, list[Atom]] = defaultdict(list)
        self.internal_bonds: dict[int, list[Bond]] = defaultdict(list)
        self.external_bonds: dict[int, list[Bond]] = defaultdict(list)
        self.atom_labels: dict[int, str] = {}
        self.source_charges: dict[int, int] = {}
        self.source_refusals: dict[int, str] = {}
        self.active_zero_occupancy: frozenset[int] = frozenset()
        self.embedded_refusals: dict[str, str | None] = {}
        self.embedded: EmbeddedCcdChemistry | None = None
        format_name = structure.source.format.lower()
        self._original_pdb = original_bytes if format_name == "pdb" else None
        self._prepared_source: PreparedSource | None = None
        if format_name in {"mmcif", "cif"}:
            source_inventory, source_block = mmcif_source or inspect_mmcif_source(
                structure, original_bytes,
            )
            self.codes = source_inventory.component_codes
            self.atom_labels = source_inventory.atom_labels
            self.source_charges = source_inventory.ccd_source_charges
            self.source_refusals = source_inventory.ccd_source_refusals
            self.active_zero_occupancy = source_inventory.active_zero_occupancy
            self.connections = connections or source_inventory.connections
            if source_block is not None and self.codes:
                self.embedded = EmbeddedCcdChemistry.from_block(
                    source_block, set(self.codes.values()),
                )
        elif format_name == "pdb":
            (self.codes, self.atom_labels, self.source_refusals, self.source_charges,
             self.active_zero_occupancy) = _pdb_instance_labels(structure, original_bytes)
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
        if reason := self.source_refusals.get(residue_id):
            return CcdMatchResult(None, reason)
        if any(
            edge.id not in self.connections.coordination
            for edge in self.external_bonds.get(residue_id, ())
        ):
            return CcdMatchResult(None, "ccd_covalent_or_unresolved_attachment")
        try:
            component = load_component(code)
        except CcdCatalogError:
            return CcdMatchResult(None, CCD_CATALOG_UNAVAILABLE)
        if component is None:
            return CcdMatchResult(None, "ccd_component_unavailable")
        if self.embedded is not None:
            if code not in self.embedded_refusals:
                self.embedded_refusals[code] = self.embedded.conflict(component)
            if reason := self.embedded_refusals[code]:
                return CcdMatchResult(None, reason)
        return match_ccd_instance(
            self.structure, component, self.by_residue[residue_id],
            self.internal_bonds.get(residue_id, ()), forbidden_pairs=self.forbidden_pairs,
            protections=self.protections, source_names=self.atom_labels,
            source_charges=self.source_charges,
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

    def interpret_residue(self, residue_id: int) -> PreparedResult:
        atoms = self.by_residue.get(residue_id)
        if (
            self._original_pdb is None or not atoms
            or not {"H", "P"} <= {a.element for a in atoms}
            or not any(a.element == "O" and a.formal_charge == -1 for a in atoms)
        ):
            return PreparedResult()
        if reason := self.source_refusals.get(residue_id):
            return PreparedResult(reason=reason)
        if self.external_bonds.get(residue_id):
            return PreparedResult(reason="ccd_covalent_or_unresolved_attachment")
        if self._prepared_source is None:
            self._prepared_source = PreparedSource(
                self._original_pdb, (self.atoms[i] for i in self.atom_labels),
            )
        return interpret_prepared(
            self.structure, self._prepared_source, self.codes[residue_id], atoms,
            self.internal_bonds.get(residue_id, ()), self.atom_labels, self.source_charges,
            self.protections, self.forbidden_pairs,
        )

    def interpret_members(self, atom_ids: Sequence[int]) -> PreparedResult:
        if not atom_ids or (first := self.atoms.get(atom_ids[0])) is None:
            return PreparedResult()
        residue_id = first.residue_id
        if residue_id is None or residue_id not in self.by_residue:
            return PreparedResult()
        if sorted(atom_ids) != sorted(a.id for a in self.by_residue[residue_id]):
            return PreparedResult(reason="ccd_instance_not_qualified")
        return self.interpret_residue(residue_id)
