"""Publish verified rigid alignment results as a single reversible project command."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from neistra_core.artifacts import LocalArtifactStore
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.selection import SelectionV1
from sqlalchemy.orm import Session, sessionmaker

from neistra_api.coordinate_service import CoordinateService
from neistra_api.edit_artifacts import StagedArtifact, publish_staged_artifact
from neistra_api.edit_attempts import EditAttempt
from neistra_api.edit_execution import EditExecutionController
from neistra_api.import_export import ArtifactService, safe_filename_stem
from neistra_api.models import Project, StructureEntry
from neistra_api.project_service import (
    InvalidProjectOperationError,
    ProjectService,
    _require_static,
    require_included,
)
from neistra_api.schemas import ProjectRead
from neistra_api.settings import Settings


@dataclass(frozen=True, slots=True)
class PreparedMobile:
    """Construct off-loop after verifying the staged model against its descriptor."""

    entry_id: str
    artifact_id: str
    before: NormalizedStructureV1
    after: NormalizedStructureV1
    staged: StagedArtifact
    receipt: dict[str, Any]
    moved: bool = field(init=False)

    def __post_init__(self) -> None:
        if (
            [a.id for a in self.before.atoms] != [a.id for a in self.after.atoms]
            or self.before.active_conformer_id != self.after.active_conformer_id
            or [c.id for c in self.before.conformers] != [c.id for c in self.after.conformers]
        ):
            raise InvalidProjectOperationError("Alignment changed atom or conformer identities.")
        moved = any(
            abs(a - b) > 1e-9
            for old, new in zip(self.before.conformers, self.after.conformers, strict=True)
            for left, right in zip(old.coordinates, new.coordinates, strict=True)
            for a, b in zip(left, right, strict=True)
        )
        object.__setattr__(self, "moved", moved)


def _source(project: Project, entry_id: str, artifact_id: str) -> StructureEntry:
    entry = require_included(ProjectService._entry(project, entry_id))
    _require_static(entry)
    if entry.current_artifact_id != artifact_id:
        raise InvalidProjectOperationError(f"{entry.name} changed. Preview the alignment again.")
    return entry


def publish_alignment(
    factory: sessionmaker[Session],
    settings: Settings,
    *,
    project_id: str,
    expected_revision: int,
    reference_id: str,
    reference_artifact_id: str,
    mobiles: Sequence[PreparedMobile],
    copies: bool,
    selection: SelectionV1 | None = None,
    attempt: EditAttempt | None = None,
) -> ProjectRead:
    """Use a fresh, locked transaction after all computation and cancellation checks."""
    ids = {item.entry_id for item in mobiles}
    if not ids or len(ids) != len(mobiles) or reference_id in ids:
        raise InvalidProjectOperationError("Choose distinct mobile entries and a fixed reference.")
    with factory() as session:
        artifacts = ArtifactService(session, LocalArtifactStore(settings.data_dir))
        # Supply the already verified coordinate models to ligand reconciliation.
        models = {item.artifact_id: item.before for item in mobiles}
        service = ProjectService(
            session,
            load_structure=models.__getitem__,
            load_original_bytes=artifacts.read_verified_bytes,
        )
        project = service._locked_project(project_id, expected_revision)
        reference = _source(project, reference_id, reference_artifact_id)
        snapshot = service._group_selection(project, selection)
        entries = []
        for item in mobiles:
            source = _source(project, item.entry_id, item.artifact_id)
            if source.locked and not copies:
                raise InvalidProjectOperationError(f"Unlock {source.name} or align a copy.")
            if source.atom_ids != [atom.id for atom in item.before.atoms]:
                raise InvalidProjectOperationError(f"Atom identities changed for {source.name}.")
            entries.append(source)

        results: list[dict[str, Any]] = []
        receipt = {
            "reference_id": reference.id,
            "reference_artifact_id": reference_artifact_id,
            "copies": copies,
            "mobiles": results,
        }
        names = {entry.name for entry in project.entries}
        duplicates: list[dict[str, Any]] = []
        changes: list[dict[str, Any]] = []
        for source, item in zip(entries, mobiles, strict=True):
            output_id = source.id
            artifact_id = item.artifact_id
            if copies or item.moved:
                artifact = publish_staged_artifact(
                    session,
                    item.staged,
                    f"{safe_filename_stem(source.name)}-aligned.normalized.json",
                )
                artifact_id = artifact.id
                models[artifact_id] = item.after
                if copies:
                    duplicate = service.duplicate_state(
                        source,
                        names,
                        aligned_artifact_id=artifact_id,
                        revision=expected_revision + 1,
                    )
                    names.add(duplicate["name"])
                    duplicates.append(duplicate)
                    output_id = duplicate["id"]
                else:
                    changes.append(
                        CoordinateService._change(
                            source,
                            item.before,
                            item.after,
                            source.atom_ids,
                            artifact_id,
                        )
                    )
            results.append(
                {
                    "entry_id": source.id,
                    "source_artifact_id": item.artifact_id,
                    "output_entry_id": output_id,
                    "output_artifact_id": artifact_id,
                    "fit": item.receipt,
                }
            )

        if not copies and not changes:
            if attempt is not None:
                attempt.reason = "no_change"
                attempt.phase = "finishing"
            return service.get_project(project_id)
        if attempt is not None:
            # The reference identity is fixed even when mobile copies receive new IDs.
            EditExecutionController._observe_commit(session, attempt, project, reference)
            attempt.publication_started = True
            attempt.phase = "finishing"
        if copies:
            forward: list[dict[str, Any]] = [
                {"kind": "entry.create", "entry": state} for state in duplicates
            ]
            forward[0]["alignment"] = receipt
            return service._record(
                project,
                "coordinates.align_copies",
                f"Align {len(duplicates)} copies to {reference.name}",
                forward,
                [{"kind": "entry.delete", "entry_id": d["id"]} for d in reversed(duplicates)],
                [d["id"] for d in duplicates],
                selection_snapshot=snapshot,
            )
        return service.record_coordinate_change(
            project_id,
            expected_revision,
            "coordinates.align",
            f"Align {len(mobiles)} to {reference.name}",
            changes,
            snapshot,
            alignment_receipt=receipt,
        )
