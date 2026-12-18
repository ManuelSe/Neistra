from __future__ import annotations

from neistra_core.artifacts import LocalArtifactStore
from neistra_core.components import component_atom_ids, derive_component_hierarchy
from neistra_core.ligands.assignments import assigned, decode
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.molecular import NormalizedStructureV1
from sqlalchemy import select
from sqlalchemy.orm import Session

from neistra_api.import_export import (
    ArtifactService,
    StructureArtifactConflictError,
    StructureUnavailableError,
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
    PocketSeedCandidate,
    PocketSeedsRead,
    PocketSurfaceSource,
    ProjectRead,
    SurfaceCreate,
    SurfaceSource,
    SurfaceUpdate,
)
from neistra_api.settings import Settings


class SurfaceService:
    """Resolve authoritative protein eligibility; commands own durable object state."""

    def __init__(self, session: Session, settings: Settings) -> None:
        self.session = session
        self._seeds: dict[str, PocketSeedsRead] = {}
        self._structures: dict[str, NormalizedStructureV1] = {}
        self.artifacts = ArtifactService(session, LocalArtifactStore(settings.data_dir))

    def create(self, project_id: str, payload: SurfaceCreate) -> ProjectRead:
        project = self._project(project_id, payload.expected_revision)
        checked: set[str] = set()
        for item in payload.surfaces:
            if item.source.kind == "pocket" and item.entry_id not in checked:
                self._validate_context(project, item.entry_id, item.source)
                checked.add(item.entry_id)
            if item.source.kind == "pocket" and item.source.profile == "pocket-v2":
                self._validate_capture(project, item.source)
        return ProjectService(self.session).create_surface_objects(project_id, payload)

    def update(
        self, project_id: str, entry_id: str, surface_id: str, payload: SurfaceUpdate
    ) -> ProjectRead:
        project = self._project(project_id, payload.expected_revision)
        if payload.source is not None:
            source = payload.source
            self._validate_context(project, entry_id, source)
            if source.kind == "pocket":
                owner = ProjectService._entry(project, entry_id)
                previous: dict[str, object] = next(
                    (obj["source"] for obj in owner.viewer_settings["surface_objects"]
                     if obj["id"] == surface_id), {},
                )
                # A radius-only change retains the original capture after edits.
                if previous and previous.get("profile") != source.profile:
                    raise InvalidProjectOperationError("Create a new pocket to change its profile")
                if source.profile == "pocket-v2" and (
                    previous.get("seed_atom_references")
                    != source.model_dump(mode="json")["seed_atom_references"]
                ):
                    self._validate_capture(project, source)
        return ProjectService(self.session).update_surface_object(
            project_id, entry_id, surface_id, payload
        )

    def _project(self, project_id: str, expected_revision: int) -> Project:
        project = self.session.get(Project, project_id)
        if project is None:
            raise ProjectNotFoundError(project_id)
        if project.revision != expected_revision:
            raise RevisionConflictError(project.revision)
        return project

    def _structure(self, artifact_id: str) -> NormalizedStructureV1:
        # This service only lives for the duration of one request.
        if artifact_id not in self._structures:
            self._structures[artifact_id] = self.artifacts.load_normalized(artifact_id)
        return self._structures[artifact_id]

    def _validate_context(self, project: Project, entry_id: str, source: SurfaceSource) -> None:
        entry = next((item for item in project.entries if item.id == entry_id), None)
        if entry is None:
            raise EntryNotFoundError(entry_id)
        require_included(entry)
        if source.kind != "pocket":
            return
        if entry.current_artifact_id is None:
            raise StructureUnavailableError(entry_id)
        structure = self._structure(entry.current_artifact_id)
        hierarchy = derive_component_hierarchy(structure)
        if not any(
            component.category == "protein" and component_atom_ids(structure, component)
            for component in hierarchy.components
        ):
            raise InvalidProjectOperationError("Choose an entry containing protein context")

    def _validate_capture(self, project: Project, source: PocketSurfaceSource) -> None:
        refs = source.seed_atom_references
        seed = require_included(ProjectService._entry(project, refs[0].structure_id))
        if not seed.current_artifact_id:
            raise StructureUnavailableError(seed.id)
        self._structure(seed.current_artifact_id)
        ids = [ref.atom_id for ref in refs]
        if any(
            role.status == "resolved" and role.source_artifact_id == seed.current_artifact_id
            and role.atom_ids == ids
            for role in assigned(decode(seed.ligand_designation))
        ):
            return
        if not any(candidate.atom_ids == ids for candidate in self._boundaries(seed).candidates):
            raise InvalidProjectOperationError("Select or assign one complete ligand")

    def pocket_seeds(
        self, project_id: str, entry_id: str, expected_artifact_id: str,
    ) -> PocketSeedsRead:
        project = ProjectService(self.session)._project(project_id)
        revision = project.revision
        entry = require_included(ProjectService._entry(project, entry_id))
        if expected_artifact_id != entry.current_artifact_id:
            raise StructureArtifactConflictError("Use the current structure for pocket seeds")
        boundaries = self._boundaries(entry)
        current = self.session.scalar(select(Project.revision).where(Project.id == project_id))
        if current != revision:
            raise StructureArtifactConflictError("The workspace changed during pocket inspection")
        return boundaries

    def _boundaries(self, seed: StructureEntry) -> PocketSeedsRead:
        """Share exact molecular membership with capture, independent of display grouping."""
        if seed.id in self._seeds:
            return self._seeds[seed.id]
        if not seed.current_artifact_id:
            raise StructureUnavailableError(seed.id)
        structure = self._structure(seed.current_artifact_id)
        original = (
            self.artifacts.read_verified_bytes(seed.original_artifact_id)
            if seed.original_artifact_id else None
        )
        inventory = resolve_candidates(structure, original_bytes=original)
        result = PocketSeedsRead(
            entry_id=seed.id,
            artifact_id=seed.current_artifact_id,
            candidates=[
                PocketSeedCandidate(label=item.label, atom_ids=item.atom_ids)
                for item in inventory.candidates if item.selectable and item.potential_ligand
            ],
        )
        self._seeds[seed.id] = result
        return result
