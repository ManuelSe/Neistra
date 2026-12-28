from __future__ import annotations

import hashlib
import io
import json
import re
import stat
import zipfile
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import IO, TYPE_CHECKING, Any, Literal
from uuid import UUID

from neistra_core.artifacts import LocalArtifactStore
from neistra_core.chemistry_intent import validate_intent
from neistra_core.hydrogen_protection import PROTECTION_KIND, ProtectionRecord
from neistra_core.ligands.assignments import (
    LigandAssignmentsV2,
    LigandState,
    active,
    assigned,
    decode,
    pack,
    remap,
    validate_source,
)
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.ligands.models import LigandDesignationV1
from neistra_core.molecular import MolecularWarning, NormalizedStructureV1, StructureType
from neistra_core.retained_chemistry import retained_source_digest, validate_evidence
from neistra_core.selection import AtomReference, SelectionGranularity, SelectionV1
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.orm import Session
from uuid6 import uuid7

from neistra_api.import_export import (
    NORMALIZED_MEDIA_TYPE,
    ArtifactService,
    safe_display_filename,
    safe_filename_stem,
)
from neistra_api.ligand_property_service import is_owned_property_job
from neistra_api.models import (
    EntryGroup,
    Job,
    JobEvent,
    JobInput,
    JobResultArtifact,
    Measurement,
    Project,
    SavedSelection,
    Scene,
    StructureEntry,
    TrajectoryPresentation,
)
from neistra_api.project_service import ProjectNotFoundError, project_read, project_state
from neistra_api.schemas import (
    VIEWER_SETTINGS,
    ArchiveExportRead,
    ArchiveImportRead,
    CameraState,
    CurrentViewerSettings,
    LegacyRepresentationSettings,
    MeasurementKind,
    SceneEntryState,
    SceneEntryStateV2,
    SelectionPocketSurface,
    SelectionSurface,
    ViewerSettingsV2,
    ViewerSettingsV3,
)
from neistra_api.settings import Settings
from neistra_api.surface_upgrade import upgrade_surface_settings
from neistra_api.trajectory_presentation import StoredPlayback
from neistra_api.trajectory_types import TrajectoryDescriptor
from neistra_api.viewer_state import (
    POLYMER_SELECTION_STYLES,
    normalize_local_channels,
    remap_pocket_seeds,
    supported_polymer_residue_ids,
    validate_polymer_selection,
)

ARCHIVE_MEDIA_TYPE = "application/vnd.molweave.project+zip"
if TYPE_CHECKING:
    from neistra_api.host_receipts import PortableRun

ARCHIVE_SCHEMA_VERSION = 6
APPLICATION_VERSION = "0.58.0"
MANIFEST_PATH = "manifest.json"
_PENDING_MEDIA_TYPE = "application/vnd.neistra.pending-growth+json"
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
_APPLICATION_VERSION_PATTERN = re.compile(
    r"^(0|[1-9][0-9]*)\."
    r"(0|[1-9][0-9]*)\."
    r"(0|[1-9][0-9]*)"
    r"(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)"
    r"(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"
)


class ArchiveValidationError(ValueError):
    def __init__(self, code: str, message: str, *, status_code: int = 422) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True, slots=True)
class ArchiveLimits:
    max_archive_bytes: int
    max_uncompressed_bytes: int
    max_members: int
    max_compression_ratio: float
    max_manifest_bytes: int = 10 * 1024 * 1024

    @classmethod
    def from_settings(cls, settings: Settings) -> ArchiveLimits:
        return cls(
            max_archive_bytes=settings.max_archive_upload_bytes,
            max_uncompressed_bytes=settings.max_archive_uncompressed_bytes,
            max_members=settings.max_archive_members,
            max_compression_ratio=settings.max_archive_compression_ratio,
        )


class ManifestModel(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


def _validate_uuid(value: str) -> str:
    try:
        return str(UUID(value))
    except ValueError as error:
        raise ValueError("Identifier must be a UUID") from error


class ManifestFile(ManifestModel):
    path: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    size: int = Field(ge=0)
    media_type: str = Field(min_length=1, max_length=120)
    filename: str = Field(min_length=1, max_length=255)

    @model_validator(mode="after")
    def path_matches_hash(self) -> ManifestFile:
        if self.path != f"artifacts/{self.sha256}":
            raise ValueError("Artifact path must be derived from its SHA-256")
        if safe_display_filename(self.filename) != self.filename:
            raise ValueError("Artifact display filename is unsafe")
        return self


class _ManifestEntryCommon(ManifestModel):
    id: str
    group_id: str | None
    name: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    structure_type: StructureType
    original_filename: str | None = Field(default=None, max_length=255)
    source_format: Literal["pdb", "mmcif", "sdf", "mol", "mol2", "xyz", "smiles"] | None = None
    normalized_data: dict[str, Any]
    atom_count: int = Field(ge=0)
    atom_ids: list[int]
    bond_count: int = Field(ge=0)
    residue_count: int = Field(ge=0)
    conformer_count: int = Field(ge=0)
    warnings: list[MolecularWarning]
    next_atom_id: int = Field(ge=1)
    next_bond_id: int = Field(ge=1)
    visible: bool
    locked: bool
    user_metadata: dict[str, Any]
    job_links: list[str]
    generated_results: list[str]
    original_file: str | None
    current_file: str | None
    created_at: datetime
    modified_at: datetime

    _entry_uuid = field_validator("id")(_validate_uuid)
    _group_uuid = field_validator("group_id")(
        lambda value: _validate_uuid(value) if value is not None else None
    )

    @model_validator(mode="after")
    def validate_atom_identity(self) -> _ManifestEntryCommon:
        if self.atom_ids != sorted(set(self.atom_ids)):
            raise ValueError("Entry atom IDs must be unique and sorted")
        if len(self.atom_ids) != self.atom_count:
            raise ValueError("Entry atom count and atom IDs differ")
        if self.atom_ids and self.next_atom_id <= max(self.atom_ids):
            raise ValueError("Next atom ID must exceed retained atom IDs")
        return self


class ManifestEntry(_ManifestEntryCommon):
    viewer_settings: ViewerSettingsV2


class _ManifestEntryWithDesignation(_ManifestEntryCommon):
    ligand_designation: LigandDesignationV1
    designation_source_file: str | None


class ManifestEntryV3(_ManifestEntryWithDesignation):
    viewer_settings: ViewerSettingsV2


class ManifestEntryV4(_ManifestEntryWithDesignation):
    viewer_settings: CurrentViewerSettings


class ManifestEntryV5(_ManifestEntryCommon):
    viewer_settings: CurrentViewerSettings
    ligand_designation: LigandState
    designation_source_file: str | None
    current_artifact_id: str | None
    pending_receipt_file: str | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def validate_assignment_source(self) -> ManifestEntryV5:
        if (self.current_artifact_id is None) != (self.current_file is None):
            raise ValueError("Current artifact and file declarations differ")
        if self.current_artifact_id is not None:
            _validate_uuid(self.current_artifact_id)
        validate_source(self.ligand_designation, self.current_artifact_id, self.atom_ids)
        return self


class ManifestGroup(ManifestModel):
    id: str
    parent_id: str | None
    name: str = Field(min_length=1, max_length=120)
    created_at: datetime
    modified_at: datetime

    _group_uuid = field_validator("id")(_validate_uuid)
    _parent_uuid = field_validator("parent_id")(
        lambda value: _validate_uuid(value) if value is not None else None
    )


class ManifestSavedSelection(ManifestModel):
    id: str
    name: str = Field(min_length=1, max_length=120)
    atom_references: list[AtomReference]
    granularity: SelectionGranularity
    warnings: list[MolecularWarning]
    created_at: datetime
    modified_at: datetime

    _selection_uuid = field_validator("id")(_validate_uuid)

    @model_validator(mode="after")
    def canonical_references(self) -> ManifestSavedSelection:
        keys = [(item.structure_id, item.atom_id) for item in self.atom_references]
        if keys != sorted(set(keys)):
            raise ValueError("Saved-selection references must be canonical")
        return self


class ManifestMeasurement(ManifestModel):
    id: str
    name: str = Field(min_length=1, max_length=120)
    kind: MeasurementKind
    atom_references: list[AtomReference]
    visible: bool
    warnings: list[MolecularWarning]
    created_at: datetime
    modified_at: datetime

    _measurement_uuid = field_validator("id")(_validate_uuid)

    @model_validator(mode="after")
    def valid_arity(self) -> ManifestMeasurement:
        expected = {"distance": 2, "angle": 3, "dihedral": 4}[self.kind]
        keys = [(item.structure_id, item.atom_id) for item in self.atom_references]
        if len(keys) != expected or len(set(keys)) != expected:
            raise ValueError(f"{self.kind} measurement requires {expected} distinct atoms")
        return self


class _ManifestSceneCommon(ManifestModel):
    id: str
    name: str = Field(min_length=1, max_length=120)
    camera: CameraState
    selection: SelectionV1
    created_at: datetime
    modified_at: datetime

    _scene_uuid = field_validator("id")(_validate_uuid)


class ManifestScene(_ManifestSceneCommon):
    entry_states: list[SceneEntryStateV2]


class ManifestSceneV4(_ManifestSceneCommon):
    entry_states: list[SceneEntryState]


class ManifestJobInput(ManifestModel):
    id: str
    ordinal: int = Field(ge=0)
    role: str = Field(min_length=1, max_length=64)
    entry_id: str
    entry_name: str = Field(min_length=1, max_length=160)
    structure_type: StructureType
    artifact_file: str
    artifact_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    artifact_size: int = Field(ge=0)
    media_type: str = Field(min_length=1, max_length=120)
    filename: str = Field(min_length=1, max_length=255)

    _input_uuid = field_validator("id")(_validate_uuid)
    _entry_uuid = field_validator("entry_id")(_validate_uuid)


class ManifestJobResult(ManifestModel):
    id: str
    role: str = Field(min_length=1, max_length=64)
    artifact_file: str
    filename: str = Field(min_length=1, max_length=255)
    media_type: str = Field(min_length=1, max_length=120)
    metadata: dict[str, Any]
    importable_structure: bool
    imported_entry_ids: list[str]
    created_at: datetime

    _result_uuid = field_validator("id")(_validate_uuid)


class ManifestJobSummary(ManifestModel):
    id: str
    plugin_name: str = Field(min_length=1, max_length=120)
    job_type: str = Field(min_length=1, max_length=120)
    implementation_version: str = Field(min_length=1, max_length=64)
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    parameters: dict[str, Any]
    progress: float = Field(ge=0, le=100)
    status_message: str = Field(max_length=500)
    result_values: dict[str, Any]
    warnings: list[dict[str, Any]]
    error: dict[str, Any] | None
    provenance: dict[str, Any]
    inputs: list[ManifestJobInput]
    results: list[ManifestJobResult]
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    modified_at: datetime

    _job_uuid = field_validator("id")(_validate_uuid)


class ProjectManifestV2(ManifestModel):
    schema_version: Literal[2] = 2
    application_version: str = Field(min_length=5, max_length=64)
    source_project_id: str
    source_revision: int = Field(ge=0)
    source_checkpoint_revision: int = Field(ge=0)
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    created_at: datetime
    modified_at: datetime
    entries: list[ManifestEntry]
    groups: list[ManifestGroup]
    saved_selections: list[ManifestSavedSelection]
    measurements: list[ManifestMeasurement]
    scenes: list[ManifestScene]
    jobs: list[ManifestJobSummary] = Field(default_factory=list)
    files: list[ManifestFile]

    _project_uuid = field_validator("source_project_id")(_validate_uuid)

    @field_validator("application_version")
    @classmethod
    def valid_application_version(cls, value: str) -> str:
        if _APPLICATION_VERSION_PATTERN.fullmatch(value) is None:
            raise ValueError("Application version must be a semantic version")
        return value


class _ProjectManifestWithDesignations(ManifestModel):
    application_version: str = Field(min_length=5, max_length=64)
    source_project_id: str
    source_revision: int = Field(ge=0)
    source_checkpoint_revision: int = Field(ge=0)
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    created_at: datetime
    modified_at: datetime
    groups: list[ManifestGroup]
    saved_selections: list[ManifestSavedSelection]
    measurements: list[ManifestMeasurement]
    jobs: list[ManifestJobSummary] = Field(default_factory=list)
    files: list[ManifestFile]

    _project_uuid = field_validator("source_project_id")(_validate_uuid)

    @field_validator("application_version")
    @classmethod
    def valid_application_version(cls, value: str) -> str:
        if _APPLICATION_VERSION_PATTERN.fullmatch(value) is None:
            raise ValueError("Application version must be a semantic version")
        return value


class ProjectManifestV3(_ProjectManifestWithDesignations):
    schema_version: Literal[3] = 3
    entries: list[ManifestEntryV3]
    scenes: list[ManifestScene]


class ProjectManifestV4(_ProjectManifestWithDesignations):
    schema_version: Literal[4] = 4
    entries: list[ManifestEntryV4]
    scenes: list[ManifestSceneV4]


class ProjectManifestV5(_ProjectManifestWithDesignations):
    schema_version: Literal[5] = 5
    entries: list[ManifestEntryV5]
    scenes: list[ManifestSceneV4]


class ProjectManifestV6(_ProjectManifestWithDesignations):
    schema_version: Literal[6] = 6
    entries: list[ManifestEntryV5]
    scenes: list[ManifestSceneV4]


CurrentManifest = ProjectManifestV3 | ProjectManifestV4 | ProjectManifestV5 | ProjectManifestV6


def _has_wall_profile(manifest: CurrentManifest) -> bool:
    def has_wall(settings: CurrentViewerSettings) -> bool:
        return any(
            obj.source.kind == "pocket" and obj.source.profile == "pocket-v2"
            for obj in settings.surface_objects
        )

    return any(has_wall(entry.viewer_settings) for entry in manifest.entries) or any(
        has_wall(state.viewer_settings) for scene in manifest.scenes for state in scene.entry_states
    )


def _upgrade_legacy_manifest(manifest: dict[str, Any]) -> dict[str, Any]:
    """Validate the original surface contracts before converting documented settings paths."""
    converted = deepcopy(manifest)

    def convert(entry_id: str, settings: dict[str, Any]) -> dict[str, Any]:
        representations = [
            LegacyRepresentationSettings.model_validate(item)
            for item in settings["representations"]
        ]
        if not 1 <= len(representations) <= 12 or len({item.id for item in representations}) != len(
            representations
        ):
            raise ValueError("Legacy representations require 1-12 unique records")
        fragment = settings.get("selection_surface")
        if fragment is not None:
            SelectionSurface.model_validate(fragment)
        pocket = settings.get("selection_pocket_surface")
        if pocket is not None:
            SelectionPocketSurface.model_validate(pocket)
        return upgrade_surface_settings(settings, _validate_uuid(entry_id))

    for entry in converted["entries"]:
        entry["viewer_settings"] = convert(entry["id"], entry["viewer_settings"])
    for scene in converted["scenes"]:
        for state in scene["entry_states"]:
            state["viewer_settings"] = convert(state["entry_id"], state["viewer_settings"])
    converted["schema_version"] = 2
    return converted


def _upgrade_v2_manifest(manifest: dict[str, Any]) -> dict[str, Any]:
    # Historical validators must reject malformed/unknown V2 data before upgrade.
    converted = ProjectManifestV2.model_validate(manifest).model_dump(mode="json")
    for entry in converted["entries"]:
        entry["ligand_designation"] = LigandDesignationV1().model_dump(mode="json")
        entry["designation_source_file"] = None
    converted["schema_version"] = 3
    return converted


@dataclass(frozen=True, slots=True)
class ArchiveBuildInput:
    manifest: CurrentManifest
    contents: dict[str, bytes]
    envelope_version: Literal[7, 8] = 7


@dataclass(frozen=True, slots=True)
class PreparedArchive:
    manifest: CurrentManifest
    contents: dict[str, bytes]


def build_project_archive(build: ArchiveBuildInput, limits: ArchiveLimits | None = None) -> bytes:
    manifest_bytes = (
        json.dumps(
            build.manifest.model_dump(mode="json"),
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=True,
        ).encode("utf-8")
        + b"\n"
    )
    files = {MANIFEST_PATH: manifest_bytes, **build.contents}
    expected_paths = {item.path for item in build.manifest.files}
    if set(build.contents) != expected_paths:
        raise ArchiveValidationError(
            "archive_content_mismatch",
            "Manifest files and supplied archive content differ.",
        )
    output = io.BytesIO()
    with zipfile.ZipFile(output, mode="w") as archive:
        for path, data in sorted(files.items()):
            _validate_member_path(path)
            info = zipfile.ZipInfo(filename=path, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, data)
        if limits is not None:
            _check_project_members(archive, limits)
    return output.getvalue()


def _check_project_members(
    archive: zipfile.ZipFile, limits: ArchiveLimits,
) -> dict[str, zipfile.ZipInfo]:
    infos = archive.infolist()
    if not infos or len(infos) > limits.max_members:
        raise ArchiveValidationError(
            "archive_member_limit_exceeded",
            f"Archive must contain between 1 and {limits.max_members} members.",
            status_code=413,
        )
    names = [info.filename for info in infos]
    if len(names) != len(set(names)):
        raise ArchiveValidationError(
            "duplicate_archive_path",
            "Archive contains duplicate member paths.",
        )
    total_size = 0
    for info in infos:
        _validate_member(info, limits)
        total_size += info.file_size
        if total_size > limits.max_uncompressed_bytes:
            raise ArchiveValidationError(
                "archive_uncompressed_limit_exceeded",
                (
                    "Archive exceeds the uncompressed limit of "
                    f"{limits.max_uncompressed_bytes} bytes."
                ),
                status_code=413,
            )
    info_by_name = {info.filename: info for info in infos}
    manifest_info = info_by_name.get(MANIFEST_PATH)
    if manifest_info is None:
        raise ArchiveValidationError(
            "archive_manifest_missing",
            "Archive does not contain manifest.json.",
        )
    if manifest_info.file_size > limits.max_manifest_bytes:
        raise ArchiveValidationError(
            "archive_manifest_too_large",
            "Archive manifest exceeds its size limit.",
            status_code=413,
        )
    return info_by_name


def read_project_archive(data: bytes, limits: ArchiveLimits) -> PreparedArchive:
    if len(data) > limits.max_archive_bytes:
        raise ArchiveValidationError(
            "archive_upload_too_large",
            f"Archive exceeds the compressed limit of {limits.max_archive_bytes} bytes.",
            status_code=413,
        )
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as error:
        raise ArchiveValidationError(
            "invalid_project_archive",
            "File is not a valid ZIP.",
        ) from error
    with archive:
        info_by_name = _check_project_members(archive, limits)
        names = list(info_by_name)
        manifest_info = info_by_name[MANIFEST_PATH]
        try:
            raw_manifest = json.loads(archive.read(manifest_info))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ArchiveValidationError(
                "invalid_archive_manifest",
                "Archive manifest must be valid UTF-8 JSON.",
            ) from error
        if not isinstance(raw_manifest, dict):
            raise ArchiveValidationError(
                "invalid_archive_manifest",
                "Archive manifest must be a JSON object.",
            )
        schema_version = raw_manifest.get("schema_version")
        if type(schema_version) is not int or schema_version not in {
            1, 2, 3, 4, 5, ARCHIVE_SCHEMA_VERSION,
        }:
            raise ArchiveValidationError(
                "unsupported_archive_schema",
                f"Archive schema {schema_version!r} is not supported.",
            )
        try:
            if schema_version == 1:
                raw_manifest = _upgrade_legacy_manifest(raw_manifest)
            if raw_manifest.get("schema_version") == 2:
                raw_manifest = _upgrade_v2_manifest(raw_manifest)
            manifest: CurrentManifest
            if schema_version == 6:
                manifest = ProjectManifestV6.model_validate(raw_manifest)
            elif schema_version == 5:
                manifest = ProjectManifestV5.model_validate(raw_manifest)
            elif schema_version == 4:
                manifest = ProjectManifestV4.model_validate(raw_manifest)
            else:
                manifest = ProjectManifestV3.model_validate(raw_manifest)
            if schema_version < 5 and _has_wall_profile(manifest):
                raise ValueError("Pocket wall profiles require archive schema 5")
        except (ValueError, TypeError, KeyError, AttributeError) as error:
            raise ArchiveValidationError(
                "invalid_archive_manifest",
                f"Archive manifest validation failed: {error}",
            ) from error
        file_by_path = {item.path: item for item in manifest.files}
        if len(file_by_path) != len(manifest.files):
            raise ArchiveValidationError(
                "duplicate_manifest_path",
                "Manifest declares a file path more than once.",
            )
        expected_names = {MANIFEST_PATH, *file_by_path}
        if set(names) != expected_names:
            missing = sorted(expected_names - set(names))
            unexpected = sorted(set(names) - expected_names)
            raise ArchiveValidationError(
                "archive_member_mismatch",
                f"Archive member mismatch; missing={missing}, unexpected={unexpected}.",
            )
        contents: dict[str, bytes] = {}
        for path, record in sorted(file_by_path.items()):
            payload = archive.read(info_by_name[path])
            digest = hashlib.sha256(payload).hexdigest()
            if len(payload) != record.size:
                raise ArchiveValidationError(
                    "archive_size_mismatch",
                    f"Archive member {path} does not match its declared size.",
                )
            if digest != record.sha256:
                raise ArchiveValidationError(
                    "archive_hash_mismatch",
                    f"Archive member {path} does not match its declared SHA-256.",
                )
            contents[path] = payload
    _validate_manifest_relationships(manifest, contents)
    return PreparedArchive(manifest=manifest, contents=contents)


class ProjectArchiveService:
    def __init__(self, session: Session, settings: Settings) -> None:
        self.session = session
        self.settings = settings
        self.artifacts = ArtifactService(session, LocalArtifactStore(settings.data_dir))

    def has_trajectories(self, project_id: str) -> bool:
        return self.session.query(StructureEntry.id).filter(
            StructureEntry.project_id == project_id, StructureEntry.trajectory.is_not(None)
        ).first() is not None

    def streamed_archive(self, project_id: str) -> bool:
        from neistra_api.host_receipts import has_portable_runs

        return self.has_trajectories(project_id) or has_portable_runs(self.settings, project_id)

    def export_source(self, project_id: str) -> ArchiveBuildInput:
        return self._export_source(project_id, None)

    def export_trajectory_archive(
        self, project_id: str, path: Path, cancelled: Callable[[], bool] | None = None,
    ) -> ArchiveBuildInput:
        from neistra_api.trajectory_archive import write_archive

        descriptors: dict[str, TrajectoryDescriptor] = {}
        source = self._export_source(project_id, descriptors)
        presentations = {
            row.entry_id: StoredPlayback.model_validate(row.settings)
            for row in self.session.query(TrajectoryPresentation).filter_by(project_id=project_id)
            if row.entry_id in descriptors
        }
        version = write_archive(path, source, descriptors, self.settings, cancelled, presentations)
        return ArchiveBuildInput(source.manifest, source.contents, version)

    def import_trajectory_archive(
        self, path: Path | IO[bytes], cancelled: Callable[[], bool] | None = None,
    ) -> ArchiveImportRead:
        from neistra_api.trajectory_archive import restore_archive

        with restore_archive(path, self.settings, cancelled) as result:
            prepared, descriptors, presentations, committed, runs = result
            return self._import_archive(
                prepared, descriptors, cancelled, committed, presentations, runs
            )

    def _export_source(
        self, project_id: str, descriptors: dict[str, TrajectoryDescriptor] | None
    ) -> ArchiveBuildInput:
        project = self.session.get(Project, project_id)
        if project is None:
            raise ProjectNotFoundError(project_id)
        artifact_paths: dict[str, str] = {}
        contents: dict[str, bytes] = {}
        file_records: dict[str, ManifestFile] = {}

        def archive_artifact(artifact_id: str | None) -> str | None:
            if artifact_id is None:
                return None
            artifact, payload = self.artifacts.read(artifact_id)
            digest = hashlib.sha256(payload).hexdigest()
            if digest != artifact.sha256 or len(payload) != artifact.size:
                raise ArchiveValidationError(
                    "artifact_integrity_failed",
                    f"Stored artifact {artifact.id} failed hash or size validation.",
                )
            path = artifact_paths.setdefault(artifact.id, f"artifacts/{artifact.sha256}")
            contents.setdefault(path, payload)
            file_records.setdefault(
                path,
                ManifestFile(
                    path=path,
                    sha256=artifact.sha256,
                    size=artifact.size,
                    media_type=artifact.media_type,
                    filename=safe_display_filename(artifact.filename),
                ),
            )
            return path

        entries = []
        for entry in sorted(project.entries, key=lambda item: item.id):
            if entry.trajectory is not None:
                if descriptors is None:
                    raise ArchiveValidationError(
                        "trajectory_archive_required", "Use streamed trajectory export."
                    )
                descriptors[entry.id] = TrajectoryDescriptor.model_validate(entry.trajectory)
            state = _archive_state(entry.ligand_designation)
            current_file = archive_artifact(entry.current_artifact_id)
            receipt = _pending_receipt(entry.id, current_file, state)
            receipt_file = None
            if receipt is not None:
                digest = hashlib.sha256(receipt).hexdigest()
                receipt_file = f"artifacts/{digest}"
                contents[receipt_file] = receipt
                file_records[receipt_file] = ManifestFile(
                    path=receipt_file, sha256=digest, size=len(receipt),
                    media_type=_PENDING_MEDIA_TYPE, filename="pending-growth.json",
                )
            entries.append(ManifestEntryV5(
                current_artifact_id=entry.current_artifact_id,
                pending_receipt_file=receipt_file,
                id=entry.id,
                group_id=entry.group_id,
                name=entry.name,
                description=entry.description,
                structure_type=entry.structure_type,
                original_filename=entry.original_filename,
                source_format=entry.source_format,
                normalized_data=deepcopy(entry.normalized_data),
                atom_count=entry.atom_count,
                atom_ids=deepcopy(entry.atom_ids),
                bond_count=entry.bond_count,
                residue_count=entry.residue_count,
                conformer_count=entry.conformer_count,
                warnings=[MolecularWarning.model_validate(item) for item in entry.warnings],
                next_atom_id=entry.next_atom_id,
                next_bond_id=entry.next_bond_id,
                viewer_settings=VIEWER_SETTINGS.validate_python(entry.viewer_settings),
                visible=entry.visible,
                locked=entry.locked,
                user_metadata=deepcopy(entry.user_metadata),
                ligand_designation=state,
                designation_source_file=archive_artifact(
                    active(state).source_artifact_id
                ),
                job_links=deepcopy(entry.job_links),
                generated_results=deepcopy(entry.generated_results),
                original_file=archive_artifact(entry.original_artifact_id),
                current_file=current_file,
                created_at=entry.created_at,
                modified_at=entry.modified_at,
            ))
        jobs = [
            ManifestJobSummary(
                id=job.id,
                plugin_name=job.plugin_name,
                job_type=job.job_type,
                implementation_version=job.implementation_version,
                status=job.status,
                parameters=deepcopy(job.parameters),
                progress=job.progress,
                status_message=job.status_message,
                result_values=deepcopy(job.result_values),
                warnings=deepcopy(job.warnings),
                error=deepcopy(job.error),
                provenance=deepcopy(job.provenance),
                inputs=[
                    ManifestJobInput(
                        id=item.id,
                        ordinal=item.ordinal,
                        role=item.role,
                        entry_id=item.entry_id,
                        entry_name=item.entry_name,
                        structure_type=item.structure_type,
                        artifact_file=archive_artifact(item.artifact_id) or "",
                        artifact_sha256=item.artifact_sha256,
                        artifact_size=item.artifact_size,
                        media_type=item.media_type,
                        filename=item.filename,
                    )
                    for item in sorted(job.inputs, key=lambda value: value.ordinal)
                ],
                results=[
                    ManifestJobResult(
                        id=item.id,
                        role=item.role,
                        artifact_file=archive_artifact(item.artifact_id) or "",
                        filename=item.filename,
                        media_type=item.media_type,
                        metadata=deepcopy(item.metadata_json),
                        importable_structure=item.importable_structure,
                        imported_entry_ids=deepcopy(item.imported_entry_ids),
                        created_at=item.created_at,
                    )
                    for item in sorted(job.results, key=lambda value: value.id)
                ],
                created_at=job.created_at,
                started_at=job.started_at,
                completed_at=job.completed_at,
                modified_at=job.modified_at,
            )
            for job in sorted(project.jobs, key=lambda item: item.id)
            if not is_owned_property_job(self.session, job)
        ]
        new_manifest = ProjectManifestV6(
            application_version=APPLICATION_VERSION,
            source_project_id=project.id,
            source_revision=project.revision,
            source_checkpoint_revision=project.checkpoint_revision,
            name=project.name,
            description=project.description,
            created_at=project.created_at,
            modified_at=project.modified_at,
            entries=entries,
            groups=[
                ManifestGroup(
                    id=group.id,
                    parent_id=group.parent_id,
                    name=group.name,
                    created_at=group.created_at,
                    modified_at=group.modified_at,
                )
                for group in sorted(project.groups, key=lambda item: item.id)
            ],
            saved_selections=[
                ManifestSavedSelection(
                    id=item.id,
                    name=item.name,
                    atom_references=[
                        AtomReference.model_validate(reference)
                        for reference in item.atom_references
                    ],
                    granularity=item.granularity,
                    warnings=[
                        MolecularWarning.model_validate(warning) for warning in item.warnings
                    ],
                    created_at=item.created_at,
                    modified_at=item.modified_at,
                )
                for item in sorted(project.saved_selections, key=lambda item: item.id)
            ],
            measurements=[
                ManifestMeasurement(
                    id=item.id,
                    name=item.name,
                    kind=item.kind,
                    atom_references=[
                        AtomReference.model_validate(reference)
                        for reference in item.atom_references
                    ],
                    visible=item.visible,
                    warnings=[
                        MolecularWarning.model_validate(warning) for warning in item.warnings
                    ],
                    created_at=item.created_at,
                    modified_at=item.modified_at,
                )
                for item in sorted(project.measurements, key=lambda item: item.id)
            ],
            scenes=[
                ManifestSceneV4(
                    id=item.id,
                    name=item.name,
                    camera=CameraState.model_validate(item.camera),
                    entry_states=[
                        SceneEntryState.model_validate(state) for state in item.entry_states
                    ],
                    selection=SelectionV1.model_validate(item.selection),
                    created_at=item.created_at,
                    modified_at=item.modified_at,
                )
                for item in sorted(project.scenes, key=lambda item: item.id)
            ],
            jobs=jobs,
            files=[file_records[path] for path in sorted(file_records)],
        )
        manifest: CurrentManifest = new_manifest
        entry_needs_v4 = any(entry.viewer_settings.schema_version == 3
                             for entry in new_manifest.entries)
        scene_needs_v4 = any(state.viewer_settings.schema_version == 3
                             for scene in new_manifest.scenes for state in scene.entry_states)
        needs_v5 = _has_wall_profile(new_manifest) or any(
            isinstance(entry.ligand_designation, LigandAssignmentsV2)
            for entry in new_manifest.entries
        )
        needs_v6 = _validate_manifest_relationships(new_manifest, contents)
        if not needs_v6 and needs_v5:
            manifest = ProjectManifestV5.model_validate({
                **new_manifest.model_dump(mode="python"), "schema_version": 5,
            })
        elif not needs_v6:
            legacy = new_manifest.model_dump(
                mode="python", exclude={"entries": {"__all__": {"current_artifact_id"}}},
            )
            if entry_needs_v4 or scene_needs_v4:
                manifest = ProjectManifestV4.model_validate({**legacy, "schema_version": 4})
            else:
                manifest = ProjectManifestV3.model_validate({**legacy, "schema_version": 3})
        return ArchiveBuildInput(manifest=manifest, contents=contents)

    def publish_export(
        self,
        project_name: str,
        source_revision: int,
        prepared: bytes,
        filename_style: Literal["legacy", "neistra"] = "legacy",
        *,
        manifest_schema_version: Literal[3, 4, 5, 6] = 3,
    ) -> ArchiveExportRead:
        suffix = "neistra" if filename_style == "neistra" else "molweave"
        filename = f"{safe_filename_stem(project_name)}.{suffix}.zip"
        artifact = self.artifacts.publish(prepared, filename, ARCHIVE_MEDIA_TYPE)
        self.session.commit()
        return ArchiveExportRead(
            artifact=self.artifacts.response(artifact, filename=filename),
            manifest_schema_version=manifest_schema_version,
            source_revision=source_revision,
        )

    def import_archive(self, prepared: PreparedArchive) -> ArchiveImportRead:
        return self._import_archive(prepared, {}, None, None, {}, [])

    def _import_archive(
        self, prepared: PreparedArchive, descriptors: dict[str, TrajectoryDescriptor],
        cancelled: Callable[[], bool] | None, committed: Callable[[], object] | None,
        presentations: dict[str, StoredPlayback],
        runs: list[PortableRun],
    ) -> ArchiveImportRead:
        from neistra_api.host_receipts import remap_incorporation, restore_runs
        from neistra_api.trajectory_archive import check_cancelled, validate_entries

        validate_entries(prepared, descriptors)
        manifest = prepared.manifest
        receipts: list[Path] = []
        try:
            published_by_path = {}
            for record in manifest.files:
                # Receipts describe the exporting entry and are regenerated after remapping.
                if record.media_type == _PENDING_MEDIA_TYPE:
                    continue
                published_by_path[record.path] = self.artifacts.publish(
                    prepared.contents[record.path],
                    record.filename,
                    record.media_type,
                )

            project = Project(
                id=str(uuid7()),
                name=manifest.name,
                description=manifest.description,
                revision=0,
                checkpoint_revision=0,
                checkpoint_state={},
                created_at=manifest.created_at,
                modified_at=manifest.modified_at,
            )
            self.session.add(project)
            self.session.flush()
            entry_ids = {item.id: str(uuid7()) for item in manifest.entries}
            for entry_id, playback in presentations.items():
                self.session.add(TrajectoryPresentation(
                    project_id=project.id, entry_id=entry_ids[entry_id],
                    settings=playback.model_dump(mode="json"), revision=1,
                ))
            group_ids = {item.id: str(uuid7()) for item in manifest.groups}
            receipt_fingerprints: dict[str, str] = {}
            artifact_ids = {a.sha256: a.id for a in published_by_path.values()}
            if runs:
                for entry in manifest.entries:
                    if entry.current_file:
                        current_artifact = published_by_path[entry.current_file]
                        artifact_ids[f"{entry.id}:{current_artifact.sha256}"] = current_artifact.id
                try:
                    receipts = restore_runs(
                        self.settings, runs, project.id, entry_ids, group_ids, artifact_ids
                    )
                except ValueError as exc:
                    raise ArchiveValidationError(
                        "invalid_results", "Invalid installed job receipt."
                    ) from exc
            selection_ids = {item.id: str(uuid7()) for item in manifest.saved_selections}
            measurement_ids = {item.id: str(uuid7()) for item in manifest.measurements}
            scene_ids = {item.id: str(uuid7()) for item in manifest.scenes}
            job_ids = {item.id: str(uuid7()) for item in manifest.jobs}
            result_ids = {
                result.id: str(uuid7()) for job in manifest.jobs for result in job.results
            }

            for group in _ordered_groups(manifest.groups):
                self.session.add(
                    EntryGroup(
                        id=group_ids[group.id],
                        project_id=project.id,
                        parent_id=(
                            group_ids[group.parent_id] if group.parent_id is not None else None
                        ),
                        name=group.name,
                        created_at=group.created_at,
                        modified_at=group.modified_at,
                    )
                )
                self.session.flush()
            for entry in manifest.entries:
                original = (
                    published_by_path[entry.original_file]
                    if entry.original_file is not None
                    else None
                )
                current = (
                    published_by_path[entry.current_file]
                    if entry.current_file is not None
                    else None
                )
                designation = remap(
                    entry.ligand_designation,
                    published_by_path[entry.designation_source_file].id
                    if entry.designation_source_file is not None else None,
                    new_id=lambda: str(uuid7()),
                ).model_dump(mode="json")
                self.session.add(
                    StructureEntry(
                        id=entry_ids[entry.id],
                        project_id=project.id,
                        group_id=(
                            group_ids[entry.group_id] if entry.group_id is not None else None
                        ),
                        name=entry.name,
                        description=entry.description,
                        structure_type=entry.structure_type,
                        original_filename=entry.original_filename,
                        source_format=entry.source_format,
                        trajectory=(
                            descriptors[entry.id].model_dump(mode="json")
                            if entry.id in descriptors else None
                        ),
                        normalized_data=deepcopy(entry.normalized_data),
                        atom_count=entry.atom_count,
                        atom_ids=deepcopy(entry.atom_ids),
                        bond_count=entry.bond_count,
                        residue_count=entry.residue_count,
                        conformer_count=entry.conformer_count,
                        warnings=[warning.model_dump(mode="json") for warning in entry.warnings],
                        next_atom_id=entry.next_atom_id,
                        next_bond_id=entry.next_bond_id,
                        viewer_settings=normalize_local_channels(remap_pocket_seeds(
                            entry.viewer_settings.model_dump(mode="json"), entry_ids,
                        )),
                        visible=entry.visible,
                        locked=entry.locked,
                        user_metadata=remap_incorporation(
                            entry.user_metadata, runs, project.id, entry_ids, artifact_ids,
                            receipt_fingerprints,
                        ) if runs else deepcopy(entry.user_metadata),
                        ligand_designation=designation,
                        job_links=[job_ids[item] for item in entry.job_links],
                        generated_results=[result_ids[item] for item in entry.generated_results],
                        original_artifact_id=original.id if original else None,
                        current_artifact_id=current.id if current else None,
                        created_at=entry.created_at,
                        modified_at=entry.modified_at,
                    )
                )
            self.session.flush()
            for archived_job in manifest.jobs:
                job_id = job_ids[archived_job.id]
                incomplete = archived_job.status in {"queued", "running"}
                status = "failed" if incomplete else archived_job.status
                completed_at = (
                    datetime.now(archived_job.created_at.tzinfo)
                    if incomplete
                    else archived_job.completed_at
                )
                error = (
                    {
                        "code": "archive_incomplete_job",
                        "message": (
                            "The source archive contained a nonterminal job; "
                            "executable process state was not imported."
                        ),
                    }
                    if incomplete
                    else deepcopy(archived_job.error)
                )
                provenance = deepcopy(archived_job.provenance)
                provenance["archive_source_job_id"] = archived_job.id
                provenance["archive_source_project_id"] = manifest.source_project_id
                provenance["job_id"] = job_id
                provenance["project_id"] = project.id
                if isinstance(provenance.get("inputs"), list):
                    provenance["inputs"] = [
                        {
                            **item,
                            "entry_id": entry_ids.get(item.get("entry_id"), item.get("entry_id")),
                        }
                        for item in provenance["inputs"]
                    ]
                job = Job(
                    id=job_id,
                    project_id=project.id,
                    plugin_name=archived_job.plugin_name,
                    job_type=archived_job.job_type,
                    implementation_version=archived_job.implementation_version,
                    status=status,
                    parameters=deepcopy(archived_job.parameters),
                    progress=archived_job.progress,
                    status_message=(
                        "Archived nonterminal job cannot be resumed"
                        if incomplete
                        else archived_job.status_message
                    ),
                    result_values=deepcopy(archived_job.result_values),
                    warnings=deepcopy(archived_job.warnings),
                    error=error,
                    provenance=provenance,
                    cancellation_requested=False,
                    event_sequence=1,
                    worker_id=None,
                    created_at=archived_job.created_at,
                    started_at=archived_job.started_at,
                    completed_at=completed_at,
                    modified_at=archived_job.modified_at,
                )
                self.session.add(job)
                self.session.flush()
                for input_item in archived_job.inputs:
                    artifact = published_by_path[input_item.artifact_file]
                    self.session.add(
                        JobInput(
                            id=str(uuid7()),
                            job_id=job.id,
                            ordinal=input_item.ordinal,
                            role=input_item.role,
                            entry_id=entry_ids[input_item.entry_id],
                            entry_name=input_item.entry_name,
                            structure_type=input_item.structure_type,
                            artifact_id=artifact.id,
                            artifact_sha256=input_item.artifact_sha256,
                            artifact_size=input_item.artifact_size,
                            media_type=input_item.media_type,
                            filename=input_item.filename,
                        )
                    )
                for result_item in archived_job.results:
                    artifact = published_by_path[result_item.artifact_file]
                    self.session.add(
                        JobResultArtifact(
                            id=result_ids[result_item.id],
                            job_id=job.id,
                            artifact_id=artifact.id,
                            role=result_item.role,
                            filename=result_item.filename,
                            media_type=result_item.media_type,
                            metadata_json=deepcopy(result_item.metadata),
                            importable_structure=result_item.importable_structure,
                            imported_entry_ids=[
                                entry_ids[entry_id] for entry_id in result_item.imported_entry_ids
                            ],
                            created_at=result_item.created_at,
                        )
                    )
                self.session.add(
                    JobEvent(
                        job_id=job.id,
                        sequence=1,
                        kind="state",
                        message=(
                            error["message"]
                            if incomplete and error is not None
                            else "Job restored from project archive"
                        ),
                        data={"status": status, "archive_import": True},
                    )
                )
            self.session.flush()
            for saved_item in manifest.saved_selections:
                self.session.add(
                    SavedSelection(
                        id=selection_ids[saved_item.id],
                        project_id=project.id,
                        name=saved_item.name,
                        atom_references=_remap_references(saved_item.atom_references, entry_ids),
                        granularity=saved_item.granularity,
                        warnings=[
                            warning.model_dump(mode="json") for warning in saved_item.warnings
                        ],
                        created_at=saved_item.created_at,
                        modified_at=saved_item.modified_at,
                    )
                )
            for measurement_item in manifest.measurements:
                self.session.add(
                    Measurement(
                        id=measurement_ids[measurement_item.id],
                        project_id=project.id,
                        name=measurement_item.name,
                        kind=measurement_item.kind,
                        atom_references=_remap_references(
                            measurement_item.atom_references, entry_ids
                        ),
                        visible=measurement_item.visible,
                        warnings=[
                            warning.model_dump(mode="json") for warning in measurement_item.warnings
                        ],
                        created_at=measurement_item.created_at,
                        modified_at=measurement_item.modified_at,
                    )
                )
            for scene_item in manifest.scenes:
                self.session.add(
                    Scene(
                        id=scene_ids[scene_item.id],
                        project_id=project.id,
                        name=scene_item.name,
                        camera=scene_item.camera.model_dump(mode="json"),
                        entry_states=[
                            {
                                **state.model_dump(mode="json"),
                                "entry_id": entry_ids[state.entry_id],
                                "viewer_settings": normalize_local_channels(remap_pocket_seeds(
                                    state.viewer_settings.model_dump(mode="json"), entry_ids,
                                )),
                            }
                            for state in scene_item.entry_states
                        ],
                        selection=_remap_selection(scene_item.selection, entry_ids),
                        created_at=scene_item.created_at,
                        modified_at=scene_item.modified_at,
                    )
                )
            self.session.flush()
            project.checkpoint_state = project_state(project)
            project.modified_at = manifest.modified_at
            check_cancelled(cancelled)
            self.session.commit()
            receipts.clear()
            if committed:
                committed()
        except BaseException:
            self.session.rollback()
            for receipt in receipts:
                receipt.unlink(missing_ok=True)
            raise
        return ArchiveImportRead(
            project=project_read(self.session, project),
            source_project_id=manifest.source_project_id,
            source_revision=manifest.source_revision,
        )


def _validate_member_path(path: str) -> None:
    parts = path.split("/")
    if not path or "\\" in path or ":" in parts[0]:
        raise ArchiveValidationError(
            "unsafe_archive_path",
            f"Archive member path is unsafe: {path!r}.",
        )
    pure = PurePosixPath(path)
    if pure.is_absolute() or any(part in {"", ".", ".."} for part in parts):
        raise ArchiveValidationError(
            "unsafe_archive_path",
            f"Archive member path is unsafe: {path!r}.",
        )


def _validate_member(info: zipfile.ZipInfo, limits: ArchiveLimits) -> None:
    _validate_member_path(info.filename)
    if info.is_dir():
        raise ArchiveValidationError(
            "archive_directory_unsupported",
            f"Archive member must be a regular file: {info.filename}.",
        )
    mode = info.external_attr >> 16
    if stat.S_ISLNK(mode):
        raise ArchiveValidationError(
            "archive_symlink_rejected",
            f"Archive symlinks are not allowed: {info.filename}.",
        )
    file_type = stat.S_IFMT(mode)
    if file_type not in {0, stat.S_IFREG}:
        raise ArchiveValidationError(
            "archive_special_file_rejected",
            f"Archive special files are not allowed: {info.filename}.",
        )
    if info.flag_bits & 0x1:
        raise ArchiveValidationError(
            "encrypted_archive_unsupported",
            "Encrypted archive members are not supported.",
        )
    if info.file_size:
        if info.compress_size == 0:
            ratio = float("inf")
        else:
            ratio = info.file_size / info.compress_size
        if ratio > limits.max_compression_ratio:
            raise ArchiveValidationError(
                "archive_compression_ratio_exceeded",
                f"Archive member {info.filename} exceeds the compression-ratio limit.",
                status_code=413,
            )


def _archive_state(raw: dict[str, Any]) -> LigandState:
    state = decode(raw)
    if isinstance(state, LigandAssignmentsV2):
        return pack(state.assignments, state.active_id, state.pending, state.manual_boundary_ids)
    return state


def _pending_receipt(entry_id: str, current_file: str | None, state: LigandState) -> bytes | None:
    """Bind editor-confirmed intent to one entry, current content hash and owner membership.

    This cross-check detects manifest-only changes. As with molecular files, the
    archive checksum does not authenticate an author who can replace both files.
    """
    if not isinstance(state, LigandAssignmentsV2) or not state.pending:
        return None
    owners = {item.instance_id: item.atom_ids for item in state.assignments}
    groups = [
        {
            "instance_id": group.instance_id,
            "owner_atom_ids": owners[group.instance_id],
            "atom_ids": group.atom_ids,
        }
        for group in sorted(state.pending, key=lambda item: item.instance_id)
    ]
    return json.dumps(
        {"schema_version": 1, "entry_id": entry_id, "current_file": current_file, "groups": groups},
        sort_keys=True, separators=(",", ":"),
    ).encode("utf-8")


def _validate_pending(state: LigandAssignmentsV2, structure: NormalizedStructureV1) -> None:
    owners = {i: group.instance_id for group in state.pending for i in group.atom_ids}
    if not owners:
        return
    if any(owners.get(b.atom_1_id) != owners.get(b.atom_2_id) for b in structure.bonds):
        raise ArchiveValidationError(
            "invalid_ligand_pending", "Pending additions must be detached from existing atoms.",
        )
    # Both editors record generated atoms in the normalized artifact. Archives
    # omit command history, so these facts corroborate identity, not edit order.
    atoms = {atom.id: atom for atom in structure.atoms}
    verified: set[int] = set()
    try:
        for annotation in structure.annotations:
            if annotation.get("kind") != PROTECTION_KIND:
                continue
            record = ProtectionRecord.model_validate(annotation)
            for fact in record.atoms:
                if fact.atom_id not in owners:
                    continue
                if record.origin != "generated" or not fact.matches(atoms[fact.atom_id]):
                    raise ValueError("Inconsistent pending atom identity")
                verified.add(fact.atom_id)
        if verified != owners.keys():
            raise ValueError("Missing pending atom identity")
    except ValueError as error:
        raise ArchiveValidationError(
            "invalid_ligand_pending", "Pending additions require matching generated atom records.",
        ) from error


def _validate_ligands(
    entry: ManifestEntryV3 | ManifestEntryV4 | ManifestEntryV5,
    structure: NormalizedStructureV1 | None,
    original: bytes | None,
) -> bool:
    """Return whether resolved membership depends on attached ligand support."""
    state = entry.ligand_designation
    source_file = entry.designation_source_file
    if bool(active(state).source_artifact_id) != bool(source_file):
        raise ArchiveValidationError(
            "invalid_ligand_source", "Ligand source identity/file declarations differ.",
        )
    if source_file is not None and source_file != entry.current_file:
        raise ArchiveValidationError(
            "invalid_ligand_source", "Ligand designation must describe the current artifact.",
        )
    resolved = [item for item in assigned(state) if item.status == "resolved"]
    if not resolved:
        return False
    if structure is None:
        raise ArchiveValidationError(
            "invalid_ligand_membership", "Resolved ligand has no current structure.",
        )
    manual: set[str] = set()
    if isinstance(state, LigandAssignmentsV2):
        _validate_pending(state, structure)
        manual.update(state.manual_boundary_ids)
    inventory = resolve_candidates(structure, original_bytes=original)
    candidates = {
        tuple(candidate.atom_ids): candidate
        for candidate in inventory.candidates if candidate.selectable
    }
    attached = False
    for item in resolved:
        candidate = candidates.get(tuple(item.atom_ids))
        if (
            candidate is None
            or (not candidate.potential_ligand and item.origin != "manual")
            or ("manual_boundary_correction" in candidate.reason_codes
                and (item.origin != "manual" or item.instance_id not in manual))
        ):
            raise ArchiveValidationError(
                "invalid_ligand_membership",
                "Resolved ligand does not match a complete current instance and its provenance.",
            )
        if "verified_covalent_attachment" in candidate.provenance:
            attached = True
    return attached


def _validate_manifest_relationships(
    manifest: CurrentManifest,
    contents: dict[str, bytes],
) -> bool:
    """Validate referenced molecules and report whether they require schema 6."""
    needs_v6 = False
    checked: set[tuple[str, str | None]] = set()
    originals = {entry.id: entry.original_file for entry in manifest.entries}
    uploads = set(originals.values())

    def check_molecule(
        path: str, original: str | None, molecule: NormalizedStructureV1 | None = None,
    ) -> None:
        nonlocal needs_v6
        if (path, original) in checked:
            return
        checked.add((path, original))
        if molecule is None:
            try:
                molecule = NormalizedStructureV1.from_bytes(contents[path])
            except ValueError as error:
                raise ArchiveValidationError(
                    "invalid_normalized_artifact", "Invalid normalized molecular snapshot.",
                ) from error
        if not {"neistra_chemistry", "neistra_retained"}.intersection(
            molecule.metadata,
        ) and not any(i.code == "model_hydrogen_deleted" for i in molecule.inferences):
            return
        needs_v6 = True
        if manifest.schema_version < 6:
            raise ArchiveValidationError(
                "invalid_archive_manifest", "Working chemistry requires archive schema 6.",
            )
        try:
            validate_intent(molecule)
            digest = retained_source_digest(molecule)
            if digest is not None:
                # A translated job result can itself be the entry's original.
                # Replay the deposited source from its input entry in that case.
                source = f"artifacts/{digest}"
                if original and file_by_path[original].media_type != NORMALIZED_MEDIA_TYPE:
                    if original != source:
                        raise ValueError("Mismatched retained source.")
                elif source not in uploads or source not in contents:
                    raise ValueError("Missing retained source.")
                validate_evidence(molecule, contents[source])
        except ValueError as error:
            raise ArchiveValidationError(
                "invalid_archive_chemistry", "Invalid or inconsistent molecular chemistry.",
            ) from error

    _require_unique("entry", [item.id for item in manifest.entries])
    _require_unique("group", [item.id for item in manifest.groups])
    _require_unique("saved selection", [item.id for item in manifest.saved_selections])
    _require_unique("measurement", [item.id for item in manifest.measurements])
    _require_unique("scene", [item.id for item in manifest.scenes])
    _require_unique("job", [item.id for item in manifest.jobs])
    _require_unique(
        "job input",
        [item.id for job in manifest.jobs for item in job.inputs],
    )
    _require_unique(
        "job result",
        [item.id for job in manifest.jobs for item in job.results],
    )
    _require_unique(
        "saved selection name",
        [item.name.casefold() for item in manifest.saved_selections],
    )
    _require_unique("scene name", [item.name.casefold() for item in manifest.scenes])
    entry_ids = {item.id for item in manifest.entries}
    group_ids = {item.id for item in manifest.groups}
    file_paths = {item.path for item in manifest.files}
    file_by_path = {item.path: item for item in manifest.files}
    job_ids = {item.id for item in manifest.jobs}
    result_ids = {result.id for job in manifest.jobs for result in job.results}
    referenced_file_paths: set[str] = set()
    structures_by_entry: dict[str, NormalizedStructureV1] = {}
    for entry in manifest.entries:
        if entry.group_id is not None and entry.group_id not in group_ids:
            raise ArchiveValidationError(
                "invalid_archive_relationship",
                f"Entry {entry.id} references an unknown group.",
            )
        for path in (entry.original_file, entry.current_file, entry.designation_source_file):
            if path is not None and path not in file_paths:
                raise ArchiveValidationError(
                    "invalid_archive_relationship",
                    f"Entry {entry.id} references an undeclared artifact.",
                )
            if path is not None:
                referenced_file_paths.add(path)
        if not set(entry.job_links).issubset(job_ids):
            raise ArchiveValidationError(
                "invalid_archive_relationship",
                f"Entry {entry.id} links an unknown job.",
            )
        if not set(entry.generated_results).issubset(result_ids):
            raise ArchiveValidationError(
                "invalid_archive_relationship",
                f"Entry {entry.id} links an unknown generated result.",
            )
        if entry.current_file is None:
            if entry.atom_count or entry.bond_count or entry.residue_count:
                raise ArchiveValidationError(
                    "archive_structure_missing",
                    f"Entry {entry.id} has molecular counts without current data.",
                )
            continue
        if entry.normalized_data != {"schema_version": 1, "storage": "artifact"}:
            raise ArchiveValidationError(
                "invalid_archive_normalized_reference",
                f"Entry {entry.id} has an unsupported normalized-data reference.",
            )
        if (
            file_by_path[entry.current_file].media_type
            != "application/vnd.molweave.normalized-structure+json"
        ):
            raise ArchiveValidationError(
                "invalid_normalized_artifact_media_type",
                f"Entry {entry.id} current artifact has the wrong media type.",
            )
        try:
            structure = NormalizedStructureV1.from_bytes(contents[entry.current_file])
        except (KeyError, ValueError) as error:
            raise ArchiveValidationError(
                "invalid_normalized_artifact",
                f"Entry {entry.id} current artifact is not NormalizedStructureV1.",
            ) from error
        check_molecule(entry.current_file, entry.original_file, structure)
        structures_by_entry[entry.id] = structure
        if (
            entry.atom_count != len(structure.atoms)
            or entry.atom_ids != [atom.id for atom in structure.atoms]
            or entry.bond_count != len(structure.bonds)
            or entry.residue_count != len(structure.residues)
            or entry.conformer_count != len(structure.conformers)
            or entry.structure_type != structure.structure_type
        ):
            raise ArchiveValidationError(
                "archive_structure_summary_mismatch",
                f"Entry {entry.id} summary does not match its normalized artifact.",
            )
    for job in manifest.jobs:
        ordinals = [item.ordinal for item in job.inputs]
        if ordinals != list(range(len(ordinals))):
            raise ArchiveValidationError(
                "invalid_archive_job_inputs",
                f"Job {job.id} input ordinals must be contiguous and ordered.",
            )
        for item in job.inputs:
            if item.entry_id not in entry_ids or item.artifact_file not in file_paths:
                raise ArchiveValidationError(
                    "invalid_archive_relationship",
                    f"Job {job.id} has an invalid input entry or artifact.",
                )
            record = file_by_path[item.artifact_file]
            if (
                record.sha256 != item.artifact_sha256
                or record.size != item.artifact_size
                or record.media_type != item.media_type
            ):
                raise ArchiveValidationError(
                    "archive_job_input_mismatch",
                    f"Job {job.id} input snapshot does not match its artifact.",
                )
            check_molecule(item.artifact_file, originals[item.entry_id])
            referenced_file_paths.add(item.artifact_file)
        for result in job.results:
            if result.artifact_file not in file_paths:
                raise ArchiveValidationError(
                    "invalid_archive_relationship",
                    f"Job {job.id} result references an undeclared artifact.",
                )
            record = file_by_path[result.artifact_file]
            if record.media_type != result.media_type:
                raise ArchiveValidationError(
                    "archive_job_result_mismatch",
                    f"Job {job.id} result media type does not match its artifact.",
                )
            if not set(result.imported_entry_ids).issubset(entry_ids):
                raise ArchiveValidationError(
                    "invalid_archive_relationship",
                    f"Job {job.id} result links an unknown imported entry.",
                )
            if result.importable_structure:
                try:
                    snapshot = NormalizedStructureV1.from_bytes(contents[result.artifact_file])
                except (KeyError, ValueError) as error:
                    raise ArchiveValidationError(
                        "invalid_archive_job_result",
                        f"Job {job.id} importable result is not normalized structure data.",
                    ) from error
                check_molecule(result.artifact_file, None, snapshot)
            referenced_file_paths.add(result.artifact_file)
    checked_paths = {path for path, _ in checked}
    for record in manifest.files:
        if record.media_type == NORMALIZED_MEDIA_TYPE and record.path not in checked_paths:
            check_molecule(record.path, None)
    receipt_paths = {item.path for item in manifest.files if item.media_type == _PENDING_MEDIA_TYPE}
    declared_receipts = {
        entry.pending_receipt_file for entry in manifest.entries
        if isinstance(entry, ManifestEntryV5) and entry.pending_receipt_file is not None
    }
    if receipt_paths != declared_receipts or receipt_paths & referenced_file_paths:
        raise ArchiveValidationError(
            "invalid_ligand_receipt", "Pending additions require dedicated receipt files.",
        )
    if file_paths != referenced_file_paths | receipt_paths:
        raise ArchiveValidationError(
            "unreferenced_archive_artifact",
            "Archive manifest declares an artifact that no project entry references.",
        )
    _ordered_groups(manifest.groups)
    for entry in manifest.entries:
        if _validate_ligands(
            entry, structures_by_entry.get(entry.id),
            contents.get(entry.original_file) if entry.original_file else None,
        ):
            needs_v6 = True
            if manifest.schema_version < 6:
                raise ArchiveValidationError(
                    "invalid_archive_manifest", "Attached ligand roles require archive schema 6.",
                )

        if isinstance(entry, ManifestEntryV5):
            expected = _pending_receipt(entry.id, entry.current_file, entry.ligand_designation)
            actual = contents[entry.pending_receipt_file] if entry.pending_receipt_file else None
            if expected != actual:
                raise ArchiveValidationError(
                    "invalid_ligand_receipt",
                    "Pending additions do not match the entry's creation receipt.",
                )

    atom_ids_by_entry = {item.id: set(item.atom_ids) for item in manifest.entries}
    for entry in manifest.entries:
        _validate_selection_assignments(
            entry.viewer_settings,
            atom_ids_by_entry[entry.id],
            structures_by_entry.get(entry.id),
            atom_ids_by_entry,
        )
    for saved in manifest.saved_selections:
        _validate_references(saved.atom_references, entry_ids, atom_ids_by_entry)
    for measurement in manifest.measurements:
        _validate_references(measurement.atom_references, entry_ids, atom_ids_by_entry)
    for scene in manifest.scenes:
        scene_entry_ids = [state.entry_id for state in scene.entry_states]
        if len(scene_entry_ids) != len(set(scene_entry_ids)) or not set(scene_entry_ids).issubset(
            entry_ids
        ):
            raise ArchiveValidationError(
                "invalid_archive_relationship",
                f"Scene {scene.id} contains invalid or duplicate entry state.",
            )
        _validate_references(scene.selection.atoms, entry_ids, atom_ids_by_entry)
        for state in scene.entry_states:
            _validate_selection_assignments(
                state.viewer_settings,
                atom_ids_by_entry[state.entry_id],
                structures_by_entry.get(state.entry_id),
                atom_ids_by_entry,
            )

    return needs_v6


def _validate_selection_assignments(
    settings: CurrentViewerSettings,
    valid_atom_ids: set[int],
    structure: NormalizedStructureV1 | None,
    atom_ids_by_entry: dict[str, set[int]],
) -> None:
    for surface in settings.surface_objects:
        if surface.source.kind == "pocket":
            _validate_references(
                surface.source.seed_atom_references, set(atom_ids_by_entry), atom_ids_by_entry
            )
    for atom_ids in [
        settings.selection_hidden_atoms,
        *(item.atom_ids for item in settings.selection_colors),
        *(
            surface.source.atom_ids
            for surface in settings.surface_objects
            if surface.source.kind == "fragment"
        ),
        *(item.atom_ids for item in settings.selection_nonpolar_hydrogens),
    ]:
        if not set(atom_ids).issubset(valid_atom_ids):
            raise ArchiveValidationError(
                "invalid_archive_atom_reference", "Archive appearance targets a missing atom."
            )
    for assignment in settings.selection_representations:
        target = set(assignment.atom_ids)
        if not target.issubset(valid_atom_ids):
            raise ArchiveValidationError(
                "invalid_archive_atom_reference",
                "Archive selection representation targets an atom that is not present.",
            )
        if assignment.style in POLYMER_SELECTION_STYLES:
            if structure is None:
                raise ArchiveValidationError(
                    "invalid_archive_selection_representation",
                    "Archive polymer representation does not have normalized structure data.",
                )
            try:
                validate_polymer_selection(structure, target)
            except ValueError as error:
                raise ArchiveValidationError(
                    "invalid_archive_selection_representation", str(error)
                ) from error

    if isinstance(settings, ViewerSettingsV3):
        residue_ids = set(settings.selection_hidden_polymer_residues)
        for item in [*settings.selection_channel_colors, *settings.selection_channel_opacities]:
            if item.channel == "polymer":
                residue_ids.update(item.target_ids)
            elif not valid_atom_ids.issuperset(item.target_ids):
                raise ArchiveValidationError(
                    "invalid_archive_atom_reference",
                    "Archive local appearance targets a missing atom.",
                )
        if residue_ids and (
            structure is None or not residue_ids <= supported_polymer_residue_ids(structure)
        ):
            raise ArchiveValidationError(
                "invalid_archive_selection_representation",
                "Archive local appearance targets a missing or unsupported polymer residue.",
            )


def _ordered_groups(groups: list[ManifestGroup]) -> list[ManifestGroup]:
    by_id = {group.id: group for group in groups}
    ordered: list[ManifestGroup] = []
    remaining = set(by_id)
    while remaining:
        ready = sorted(
            group_id
            for group_id in remaining
            if by_id[group_id].parent_id is None
            or by_id[group_id].parent_id in {item.id for item in ordered}
        )
        if not ready:
            raise ArchiveValidationError(
                "invalid_archive_group_tree",
                "Archive groups contain an unknown parent or a cycle.",
            )
        for group_id in ready:
            group = by_id[group_id]
            if group.parent_id is not None and group.parent_id not in by_id:
                raise ArchiveValidationError(
                    "invalid_archive_group_tree",
                    f"Group {group.id} references an unknown parent.",
                )
            ordered.append(group)
            remaining.remove(group_id)
    return ordered


def _validate_references(
    references: list[AtomReference],
    entry_ids: set[str],
    atom_ids_by_entry: dict[str, set[int]],
) -> None:
    for reference in references:
        if (
            reference.structure_id not in entry_ids
            or reference.atom_id not in atom_ids_by_entry[reference.structure_id]
        ):
            raise ArchiveValidationError(
                "invalid_archive_atom_reference",
                "Archive contains an atom reference that is not present.",
            )


def _require_unique(label: str, values: list[str]) -> None:
    if len(values) != len(set(values)):
        raise ArchiveValidationError(
            "duplicate_archive_identity",
            f"Archive contains a duplicate {label}.",
        )


def _remap_references(
    references: list[AtomReference],
    entry_ids: dict[str, str],
) -> list[dict[str, Any]]:
    return [
        {"structure_id": entry_ids[item.structure_id], "atom_id": item.atom_id}
        for item in references
    ]


def _remap_selection(
    selection: SelectionV1,
    entry_ids: dict[str, str],
) -> dict[str, Any]:
    return {
        **selection.model_dump(mode="json"),
        "atoms": _remap_references(selection.atoms, entry_ids),
    }
