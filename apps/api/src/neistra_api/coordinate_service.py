from __future__ import annotations

from typing import Any

from neistra_core.artifacts import LocalArtifactStore
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.selection import SelectionV1
from neistra_core.superposition import (
    InvalidSuperpositionError,
    SuperpositionResult,
    superpose_backbone,
    superpose_selected,
)
from neistra_core.transforms import (
    InvalidTransformError,
    apply_rigid_transform,
    centroid,
    transform_structure,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from neistra_api.import_export import (
    NORMALIZED_MEDIA_TYPE,
    ArtifactService,
    StructureUnavailableError,
    safe_filename_stem,
)
from neistra_api.models import Project, StructureEntry
from neistra_api.project_service import (
    EntryNotFoundError,
    InvalidProjectOperationError,
    ProjectNotFoundError,
    ProjectService,
    RevisionConflictError,
    require_included,
)
from neistra_api.schemas import (
    CoordinatePatch,
    CoordinateTransformCreate,
    ProjectRead,
    SelectionTransformCreate,
    SuperpositionCreate,
    SuperpositionRead,
    SuperpositionReport,
)
from neistra_api.settings import Settings


class CoordinateService:
    def __init__(self, session: Session, settings: Settings) -> None:
        self.session = session
        self.artifacts = ArtifactService(
            session,
            LocalArtifactStore(settings.data_dir),
        )

    def transform_selection(
        self, project_id: str, payload: SelectionTransformCreate
    ) -> ProjectRead:
        project = self._project(project_id, payload.expected_revision)
        ids_by_entry: dict[str, list[int]] = {}
        for reference in payload.selection.atoms:
            ids_by_entry.setdefault(reference.structure_id, []).append(reference.atom_id)
        prepared: list[
            tuple[StructureEntry, NormalizedStructureV1, NormalizedStructureV1, list[int]]
        ] = []
        # Preflight the complete batch before any publication or project mutation.
        for entry_id, atom_ids in ids_by_entry.items():
            entry = self._entry(project.id, entry_id)
            before = self._structure(entry)
            try:
                after = apply_rigid_transform(
                    before, atom_ids, payload.rotation_matrix, payload.translation
                )
            except InvalidTransformError as error:
                raise InvalidProjectOperationError(str(error)) from error
            moved = any(
                abs(old - new) > 1e-9
                for old_conformer, new_conformer in zip(
                    before.conformers, after.conformers, strict=True
                )
                for old_point, new_point in zip(
                    old_conformer.coordinates, new_conformer.coordinates, strict=True
                )
                for old, new in zip(old_point, new_point, strict=True)
            )
            if moved:
                prepared.append((entry, before, after, atom_ids))
        service = ProjectService(
            self.session,
            load_structure=self.artifacts.load_normalized,
            load_original_bytes=self.artifacts.read_verified_bytes,
        )
        if not prepared:
            return service.get_project(project.id)
        changes = [
            self._change(entry, before, after, atom_ids, self._publish(entry, after))
            for entry, before, after, atom_ids in prepared
        ]
        return service.record_coordinate_change(
            project.id,
            payload.expected_revision,
            "coordinates.transform",
            f"Move {len(payload.selection.atoms)} selected atoms in {len(ids_by_entry)} structures",
            changes,
            self._selection_snapshot(payload.selection),
        )

    def transform(
        self,
        project_id: str,
        payload: CoordinateTransformCreate,
    ) -> ProjectRead:
        project = self._project(project_id, payload.expected_revision)
        entry = self._entry(project.id, payload.entry_id)
        ProjectService._validate_atom_references(
            project, self._selection_snapshot(payload.selection)
        )
        structure = self._structure(entry)
        selected_ids = sorted(
            reference.atom_id
            for reference in payload.selection.atoms
            if reference.structure_id == entry.id
        )
        atom_ids = (
            [atom.id for atom in structure.atoms]
            if payload.scope == "structure"
            else selected_ids
        )
        if payload.pivot_mode == "custom":
            if payload.pivot is None:
                raise InvalidProjectOperationError("Custom pivot is required")
            pivot = payload.pivot
        elif payload.pivot_mode == "selection_centroid":
            pivot = centroid(structure, atom_ids)
        else:
            pivot = centroid(structure)
        try:
            transformed = transform_structure(
                structure,
                atom_ids,
                translation=payload.translation,
                rotation_degrees=payload.rotation_degrees,
                pivot=pivot,
            )
        except InvalidTransformError as error:
            raise InvalidProjectOperationError(str(error)) from error
        if transformed.to_bytes() == structure.to_bytes():
            raise InvalidProjectOperationError(
                "Transform does not move the requested atoms"
            )
        after_artifact_id = self._publish(entry, transformed)
        change = self._change(
            entry,
            structure,
            transformed,
            atom_ids,
            after_artifact_id,
        )
        action = self._transform_action(payload)
        scope = "structure" if payload.scope == "structure" else f"{len(atom_ids)} selected atoms"
        return ProjectService(
            self.session,
            load_structure=self.artifacts.load_normalized,
            load_original_bytes=self.artifacts.read_verified_bytes,
        ).record_coordinate_change(
            project.id,
            payload.expected_revision,
            "coordinates.transform",
            f"{action} {scope} in {entry.name}",
            [change],
            self._selection_snapshot(payload.selection),
        )

    def superpose(
        self,
        project_id: str,
        payload: SuperpositionCreate,
    ) -> SuperpositionRead:
        project = self._project(project_id, payload.expected_revision)
        moving_entry = self._entry(project.id, payload.moving_entry_id)
        reference_entry = self._entry(project.id, payload.reference_entry_id)
        moving = self._structure(moving_entry)
        reference = self._structure(reference_entry)
        try:
            result = self._superposition_result(payload, moving, reference)
        except InvalidSuperpositionError as error:
            raise InvalidProjectOperationError(str(error)) from error
        if result.structure.to_bytes() == moving.to_bytes():
            raise InvalidProjectOperationError(
                f"{moving_entry.name} is already aligned to {reference_entry.name}"
            )
        atom_ids = [atom.id for atom in moving.atoms]
        after_artifact_id = self._publish(moving_entry, result.structure)
        change = self._change(
            moving_entry,
            moving,
            result.structure,
            atom_ids,
            after_artifact_id,
        )
        project_read = ProjectService(
            self.session,
            load_structure=self.artifacts.load_normalized,
            load_original_bytes=self.artifacts.read_verified_bytes,
        ).record_coordinate_change(
            project.id,
            payload.expected_revision,
            "coordinates.superpose",
            (
                f"Superpose {moving_entry.name} onto {reference_entry.name} "
                f"using {result.fit.atom_count} {payload.mode} atoms"
            ),
            [change],
            self._selection_snapshot(payload.selection),
        )
        return SuperpositionRead(
            project=project_read,
            report=SuperpositionReport(
                moving_entry_id=moving_entry.id,
                reference_entry_id=reference_entry.id,
                mode=payload.mode,
                atom_count=result.fit.atom_count,
                rmsd=result.fit.rmsd,
            ),
        )

    def _superposition_result(
        self,
        payload: SuperpositionCreate,
        moving: NormalizedStructureV1,
        reference: NormalizedStructureV1,
    ) -> SuperpositionResult:
        if payload.mode == "backbone":
            return superpose_backbone(moving, reference)
        moving_ids = [
            item.atom_id
            for item in payload.selection.atoms
            if item.structure_id == payload.moving_entry_id
        ]
        reference_ids = [
            item.atom_id
            for item in payload.selection.atoms
            if item.structure_id == payload.reference_entry_id
        ]
        return superpose_selected(moving, reference, moving_ids, reference_ids)

    def _project(self, project_id: str, expected_revision: int) -> Project:
        project = self.session.get(Project, project_id)
        if project is None:
            raise ProjectNotFoundError(project_id)
        if project.revision != expected_revision:
            raise RevisionConflictError(project.revision)
        return project

    def _entry(self, project_id: str, entry_id: str) -> StructureEntry:
        entry = self.session.scalar(
            select(StructureEntry).where(
                StructureEntry.project_id == project_id,
                StructureEntry.id == entry_id,
            )
        )
        if entry is None:
            raise EntryNotFoundError(entry_id)
        require_included(entry)
        if entry.locked:
            raise InvalidProjectOperationError(
                f"Unlock {entry.name} before changing coordinates"
            )
        return entry

    def _structure(self, entry: StructureEntry) -> NormalizedStructureV1:
        if entry.current_artifact_id is None:
            raise StructureUnavailableError(entry.id)
        _, payload = self.artifacts.read(entry.current_artifact_id)
        return NormalizedStructureV1.from_bytes(payload)

    def _publish(
        self,
        entry: StructureEntry,
        structure: NormalizedStructureV1,
    ) -> str:
        artifact = self.artifacts.publish(
            structure.to_bytes(),
            f"{safe_filename_stem(entry.name)}-coordinates.normalized.json",
            NORMALIZED_MEDIA_TYPE,
        )
        return artifact.id

    @staticmethod
    def _change(
        entry: StructureEntry,
        before: NormalizedStructureV1,
        after: NormalizedStructureV1,
        atom_ids: list[int],
        after_artifact_id: str,
    ) -> dict[str, Any]:
        if entry.current_artifact_id is None:
            raise StructureUnavailableError(entry.id)
        return {
            "entry_id": entry.id,
            "before_artifact_id": entry.current_artifact_id,
            "after_artifact_id": after_artifact_id,
            "before_patch": CoordinateService._patch(
                entry.id, entry.current_artifact_id, before, atom_ids
            ).model_dump(mode="json"),
            "after_patch": CoordinateService._patch(
                entry.id, after_artifact_id, after, atom_ids
            ).model_dump(mode="json"),
        }

    @staticmethod
    def _patch(
        entry_id: str,
        artifact_id: str,
        structure: NormalizedStructureV1,
        atom_ids: list[int],
    ) -> CoordinatePatch:
        coordinates = {atom.id: atom.coordinates for atom in structure.atoms}
        return CoordinatePatch(
            entry_id=entry_id,
            artifact_id=artifact_id,
            atom_ids=atom_ids,
            coordinates=[coordinates[atom_id] for atom_id in atom_ids],
        )

    @staticmethod
    def _selection_snapshot(selection: SelectionV1) -> list[dict[str, Any]]:
        return [item.model_dump(mode="json") for item in selection.atoms]

    @staticmethod
    def _transform_action(payload: CoordinateTransformCreate) -> str:
        has_translation = any(value != 0 for value in payload.translation)
        has_rotation = any(value % 360 != 0 for value in payload.rotation_degrees)
        if has_translation and has_rotation:
            return "Transform"
        return "Translate" if has_translation else "Rotate"
