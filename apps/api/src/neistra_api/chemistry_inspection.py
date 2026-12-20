"""On-demand site details for a current selection or the active ligand."""

from __future__ import annotations

from typing import Literal

from neistra_core.chemistry_intent import read_intent
from neistra_core.editing.reconciliation import deleted_hydrogen_parents
from neistra_core.ligands.assignments import active, decode
from neistra_core.ligands.chemistry import prepare_chemistry
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.retained_chemistry import with_evidence
from neistra_core.working_chemistry import SiteFact, interpret
from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator

from neistra_api.ligand_service import LigandService, LigandSourceIdentity
from neistra_api.project_service import InvalidProjectOperationError


class ChemistryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: StrictInt = Field(ge=0)
    expected_artifact_id: str = Field(min_length=1, max_length=128)
    instance_id: str | None = Field(default=None, min_length=1, max_length=64)
    atom_ids: list[StrictInt] = Field(max_length=2)

    @model_validator(mode="after")
    def valid_scope(self) -> ChemistryRequest:
        if (
            bool(self.instance_id) == bool(self.atom_ids)
            or any(i < 1 for i in self.atom_ids)
            or len(set(self.atom_ids)) != len(self.atom_ids)
        ):
            raise ValueError("Choose one active ligand or one or two current atoms.")
        return self


class ChemistrySite(BaseModel):
    atom_ids: tuple[int, ...]
    bond_id: int | None
    field: Literal["formal_charge", "order", "hydrogen_count", "boundary"]
    value: float | int | None
    source: str
    reason: str
    label: str
    overridden: bool
    editable: bool


class ChemistryRead(BaseModel):
    entry_id: str
    artifact_id: str
    revision: int
    instance_id: str | None
    atom_ids: list[int]
    sites: list[ChemistrySite]
    total: int


def _sites(
    structure: NormalizedStructureV1,
    original: bytes | None,
    ids: list[int],
    ligand: bool,
) -> list[ChemistrySite]:
    atoms = {a.id: a for a in structure.atoms}
    selected = set(ids)
    if not selected <= atoms.keys():
        raise InvalidProjectOperationError("Select current atoms in one included entry.")
    choice = read_intent(structure)
    standalone = (
        prepare_chemistry(structure, original_bytes=original).qualify_current(ids).standalone
        if ligand
        else None
    )
    facts = (
        standalone.facts
        if standalone and standalone.facts
        else interpret(with_evidence(structure, original, ids), ids).facts
    )
    rows: list[ChemistrySite] = []

    def row(fact: SiteFact, *, boundary: bool = False) -> None:
        override = (
            fact.atom_ids[0] in choice.charges
            if fact.field == "formal_charge"
            else fact.bond_id in choice.orders
        )
        rows.append(
            ChemistrySite(
                atom_ids=fact.atom_ids,
                bond_id=fact.bond_id,
                field="boundary" if boundary else fact.field,
                value=fact.value,
                source=fact.source,
                reason=fact.reason,
                label="-".join(atoms[i].name or atoms[i].element for i in fact.atom_ids),
                overridden=override and not boundary,
                editable=not boundary
                and (
                    fact.field == "formal_charge"
                    or (fact.field == "order" and fact.bond_id is not None)
                ),
            )
        )

    boundaries = {b.bond_id: b for b in standalone.boundaries} if standalone else {}
    for b in boundaries.values():
        kind = (
            b.kind
            if standalone and standalone.molecule is not None
            else ("coordination" if b.kind == "coordination" else "unresolved")
        )
        reason = {
            "coordination": "Metal link kept in the complex and omitted from properties.",
            "capped": "One virtual H replaces this external bond for ligand properties only.",
            "unresolved": "Check the attachment and local valence before using a capped model.",
        }[kind]
        row(SiteFact((b.inside, b.outside), b.bond_id, "order", None, kind, reason), boundary=True)
    for f in facts:
        if f.bond_id in boundaries or (not ligand and not set(f.atom_ids) <= selected):
            continue
        if f.source == "coordination":
            row(
                SiteFact(
                    f.atom_ids,
                    f.bond_id,
                    "order",
                    None,
                    "coordination",
                    "Metal link retained in the complex and excluded from covalent valence.",
                ),
                boundary=True,
            )
        elif not set(f.atom_ids) <= selected:
            row(
                SiteFact(
                    f.atom_ids,
                    f.bond_id,
                    "order",
                    f.value,
                    "unresolved",
                    "External bond. Inspect both endpoints to check the attachment.",
                ),
                boundary=True,
            )
        else:
            row(f)
    if not ligand:
        for i in ids:
            if not any(r.field == "formal_charge" and r.atom_ids == (i,) for r in rows):
                row(
                    SiteFact(
                        (i,),
                        None,
                        "formal_charge",
                        atoms[i].formal_charge,
                        "supplied",
                        "Charge in the current structure.",
                    )
                )
        if len(ids) == 2 and not any(r.bond_id is not None for r in rows):
            for edge in structure.bonds:
                if {edge.atom_1_id, edge.atom_2_id} == selected:
                    row(
                        SiteFact(
                            tuple(ids),
                            edge.id,
                            "order",
                            edge.order,
                            "supplied",
                            "Bond order in the current structure.",
                        )
                    )
                    break
    suppressed = deleted_hydrogen_parents(structure)
    reconciled = {
        record.atom_ids[0]
        for record in structure.inferences
        if record.code == "model_hydrogen_reconciliation" and record.atom_ids
    }
    parents = selected & (suppressed | reconciled)
    if parents:
        counts = dict.fromkeys(parents, 0)
        for edge in structure.bonds:
            for i, j in ((edge.atom_1_id, edge.atom_2_id), (edge.atom_2_id, edge.atom_1_id)):
                if i in parents and atoms[j].element == "H":
                    counts[i] += 1
        for i, count in sorted(counts.items()):
            row(
                SiteFact(
                    (i,),
                    None,
                    "hydrogen_count",
                    count,
                    "explicit" if i in suppressed else "valence",
                    "H removed. Add or complete H to resume automatic addition."
                    if i in suppressed
                    else "Explicit H attached after local maintenance.",
                )
            )
    priority = {
        "conflict": 0,
        "unresolved": 1,
        "explicit": 2,
        "capped": 3,
        "coordination": 3,
        "retained": 6,
    }
    rows.sort(key=lambda r: (priority.get(r.source, 4), r.atom_ids, r.field))
    return rows


def inspect_chemistry(
    service: LigandService,
    project_id: str,
    entry_id: str,
    request: ChemistryRequest,
) -> ChemistryRead:
    project = service.projects._project(project_id)
    service.projects._check_revision(project, request.expected_revision)
    entry = service._entry(project, entry_id, request.expected_artifact_id)
    ids = sorted(request.atom_ids)
    if request.instance_id:
        ligand = active(decode(entry.ligand_designation))
        if (
            ligand.status != "resolved"
            or ligand.instance_id != request.instance_id
            or ligand.source_artifact_id != request.expected_artifact_id
        ):
            raise InvalidProjectOperationError("Inspect the current active ligand.")
        ids = sorted(ligand.atom_ids)
    if not ids or len(ids) > 1024:
        raise InvalidProjectOperationError("Choose up to 1,024 atoms for chemical inspection.")
    identity = LigandSourceIdentity.capture(entry)
    structure = service._source_read(
        identity, "current", lambda: service.artifacts.load_normalized(request.expected_artifact_id)
    )
    original_id = entry.original_artifact_id
    original = (
        service._source_read(
            identity, "original", lambda: service.artifacts.read_verified_bytes(original_id)
        )
        if original_id
        else None
    )
    try:
        rows = _sites(structure, original, ids, bool(request.instance_id))
    except (ValueError, RuntimeError, OverflowError) as error:
        raise InvalidProjectOperationError("Check site identity and molecular evidence.") from error
    service._check_read_revision(project_id, request.expected_revision)
    return ChemistryRead(
        entry_id=entry_id,
        artifact_id=request.expected_artifact_id,
        revision=request.expected_revision,
        instance_id=request.instance_id,
        atom_ids=ids,
        sites=rows[:200],
        total=len(rows),
    )
