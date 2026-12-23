from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from neistra_core.ligands.assignments import assigned, decode
from neistra_core.ligands.models import LigandDesignationV1
from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from neistra_api.database import Base


def utc_now() -> datetime:
    return datetime.now(UTC)


class WorkspacePresentation(Base):
    """Installation preference with its own revision, independent of projects."""

    __tablename__ = "workspace_presentations"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_workspace_presentation_singleton"),
        CheckConstraint("schema_version = 1", name="ck_workspace_presentation_schema"),
        CheckConstraint("revision >= 1", name="ck_workspace_presentation_revision"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    camera: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Project(Base):
    __tablename__ = "project_documents_v7"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    checkpoint_revision: Mapped[int] = mapped_column(Integer, default=0)
    checkpoint_state: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    entries: Mapped[list[StructureEntry]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    groups: Mapped[list[EntryGroup]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    commands: Mapped[list[CommandRecord]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    saved_selections: Mapped[list[SavedSelection]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    measurements: Mapped[list[Measurement]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    scenes: Mapped[list[Scene]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    jobs: Mapped[list[Job]] = relationship(back_populates="project", cascade="all, delete-orphan")


class LigandDepictionCache(Base):
    """Regenerable derived output; never authoritative ligand designation."""

    __tablename__ = "ligand_depiction_cache"

    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    input_hash: Mapped[str] = mapped_column(String(64))
    artifact_id: Mapped[str] = mapped_column(ForeignKey("artifacts.id", ondelete="RESTRICT"))
    implementation: Mapped[str] = mapped_column(String(80))
    library_version: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandDepictionBinding(Base):
    __tablename__ = "ligand_depiction_bindings"

    request_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    cache_key: Mapped[str] = mapped_column(
        ForeignKey("ligand_depiction_cache.cache_key", ondelete="CASCADE")
    )
    summary: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class EntryGroup(Base):
    __tablename__ = "entry_groups"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    parent_id: Mapped[str | None] = mapped_column(
        ForeignKey("entry_groups.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    project: Mapped[Project] = relationship(back_populates="groups")


class StructureEntry(Base):
    __tablename__ = "structure_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    group_id: Mapped[str | None] = mapped_column(
        ForeignKey("entry_groups.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    structure_type: Mapped[str] = mapped_column(String(24), default="unknown")
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_format: Mapped[str | None] = mapped_column(String(32), nullable=True)
    normalized_data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    atom_count: Mapped[int] = mapped_column(Integer, default=0)
    atom_ids: Mapped[list[int]] = mapped_column(JSON, default=list)
    bond_count: Mapped[int] = mapped_column(Integer, default=0)
    residue_count: Mapped[int] = mapped_column(Integer, default=0)
    conformer_count: Mapped[int] = mapped_column(Integer, default=0)
    warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    next_atom_id: Mapped[int] = mapped_column(Integer, default=1)
    next_bond_id: Mapped[int] = mapped_column(Integer, default=1)
    viewer_settings: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    visible: Mapped[bool] = mapped_column(Boolean, default=True)
    trajectory: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True), nullable=True
    )
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    user_metadata: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    ligand_designation: Mapped[dict[str, Any]] = mapped_column(
        JSON, default=lambda: {"schema_version": 1, "status": "unresolved"}
    )
    dirty: Mapped[bool] = mapped_column(Boolean, default=False)
    job_links: Mapped[list[str]] = mapped_column(JSON, default=list)
    generated_results: Mapped[list[str]] = mapped_column(JSON, default=list)
    original_artifact_id: Mapped[str | None] = mapped_column(
        ForeignKey("artifacts.id", ondelete="RESTRICT"), nullable=True
    )
    current_artifact_id: Mapped[str | None] = mapped_column(
        ForeignKey("artifacts.id", ondelete="RESTRICT"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    project: Mapped[Project] = relationship(back_populates="entries")

    @property
    def ligand_assignments(self) -> list[LigandDesignationV1]:
        """Project the stored state without reinterpreting serialized response timestamps."""
        return assigned(decode(self.ligand_designation))


class CommandRecord(Base):
    __tablename__ = "command_records"
    __table_args__ = (UniqueConstraint("project_id", "position"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)
    command_type: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(String(240))
    forward_actions: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    inverse_actions: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    affected_entry_ids: Mapped[list[str]] = mapped_column(JSON, default=list)
    selection_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    is_applied: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    project: Mapped[Project] = relationship(back_populates="commands")


class SavedSelection(Base):
    __tablename__ = "saved_selections"
    __table_args__ = (UniqueConstraint("project_id", "name"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(120))
    atom_references: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    granularity: Mapped[str] = mapped_column(String(16), default="atom")
    warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    project: Mapped[Project] = relationship(back_populates="saved_selections")


class Measurement(Base):
    __tablename__ = "measurements"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16))
    atom_references: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    visible: Mapped[bool] = mapped_column(Boolean, default=True)
    warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    project: Mapped[Project] = relationship(back_populates="measurements")


class Scene(Base):
    __tablename__ = "scenes"
    __table_args__ = (UniqueConstraint("project_id", "name"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(120))
    camera: Mapped[dict[str, Any]] = mapped_column(JSON)
    entry_states: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    selection: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    project: Mapped[Project] = relationship(back_populates="scenes")


class Artifact(Base):
    __tablename__ = "artifacts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64), unique=True)
    size: Mapped[int] = mapped_column(Integer)
    media_type: Mapped[str] = mapped_column(String(120))
    filename: Mapped[str] = mapped_column(String(255))
    relative_path: Mapped[str] = mapped_column(String(512), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE")
    )
    plugin_name: Mapped[str] = mapped_column(String(120))
    job_type: Mapped[str] = mapped_column(String(120))
    implementation_version: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON)
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    status_message: Mapped[str] = mapped_column(String(500), default="Queued")
    result_values: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    error: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    provenance: Mapped[dict[str, Any]] = mapped_column(JSON)
    cancellation_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    event_sequence: Mapped[int] = mapped_column(Integer, default=0)
    worker_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    modified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    purpose: Mapped[str] = mapped_column(String(24), default="user", server_default="user")

    project: Mapped[Project] = relationship(back_populates="jobs")
    inputs: Mapped[list[JobInput]] = relationship(
        back_populates="job", cascade="all, delete-orphan"
    )
    results: Mapped[list[JobResultArtifact]] = relationship(
        back_populates="job", cascade="all, delete-orphan"
    )
    events: Mapped[list[JobEvent]] = relationship(
        back_populates="job", cascade="all, delete-orphan"
    )


class JobInput(Base):
    __tablename__ = "job_inputs"
    __table_args__ = (UniqueConstraint("job_id", "ordinal"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    ordinal: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(64))
    entry_id: Mapped[str] = mapped_column(String(36))
    entry_name: Mapped[str] = mapped_column(String(160))
    structure_type: Mapped[str] = mapped_column(String(24))
    artifact_id: Mapped[str] = mapped_column(ForeignKey("artifacts.id", ondelete="RESTRICT"))
    artifact_sha256: Mapped[str] = mapped_column(String(64))
    artifact_size: Mapped[int] = mapped_column(Integer)
    media_type: Mapped[str] = mapped_column(String(120))
    filename: Mapped[str] = mapped_column(String(255))

    job: Mapped[Job] = relationship(back_populates="inputs")


class JobResultArtifact(Base):
    __tablename__ = "job_result_artifacts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    artifact_id: Mapped[str] = mapped_column(ForeignKey("artifacts.id", ondelete="RESTRICT"))
    role: Mapped[str] = mapped_column(String(64))
    filename: Mapped[str] = mapped_column(String(255))
    media_type: Mapped[str] = mapped_column(String(120))
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    importable_structure: Mapped[bool] = mapped_column(Boolean, default=False)
    imported_entry_ids: Mapped[list[str]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    job: Mapped[Job] = relationship(back_populates="results")


class JobEvent(Base):
    __tablename__ = "job_events"
    __table_args__ = (UniqueConstraint("job_id", "sequence"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    sequence: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(32))
    stream: Mapped[str | None] = mapped_column(String(16), nullable=True)
    message: Mapped[str] = mapped_column(Text)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    job: Mapped[Job] = relationship(back_populates="events")

class LigandPropertyPreferences(Base):
    __tablename__ = "ligand_property_preferences"
    __table_args__ = (CheckConstraint("id = 1"), CheckConstraint("revision >= 1"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer)
    enabled_categories: Mapped[list[str]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandPropertyContent(Base):
    __tablename__ = "ligand_property_content"
    input_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer)
    relative_path: Mapped[str] = mapped_column(String(128))
    coverage: Mapped[list[str]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandPropertyBinding(Base):
    __tablename__ = "ligand_property_bindings"
    entry_id: Mapped[str] = mapped_column(
        ForeignKey("structure_entries.id", ondelete="CASCADE"), primary_key=True
    )
    incarnation: Mapped[str] = mapped_column(String(36))
    source_key: Mapped[str] = mapped_column(String(64), index=True)
    input_hash: Mapped[str] = mapped_column(
        ForeignKey("ligand_property_content.input_hash", ondelete="CASCADE")
    )
    source: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandPropertyConsumer(Base):
    __tablename__ = "ligand_property_consumers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE"), index=True
    )
    sequence: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer, default=0)
    entries_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    descriptor_ids: Mapped[list[str]] = mapped_column(JSON)
    active_entry_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    released: Mapped[bool] = mapped_column(Boolean, default=False)
    failures: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandPropertyExecution(Base):
    __tablename__ = "ligand_property_executions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    job_id: Mapped[str] = mapped_column(String(36), unique=True)
    project_id: Mapped[str] = mapped_column(String(36), index=True)
    captures: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    reaped: Mapped[bool] = mapped_column(Boolean, default=False)
    child_pid: Mapped[int | None] = mapped_column(Integer, nullable=True)
    child_start_token: Mapped[str | None] = mapped_column(String(32), nullable=True)
    group_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class LigandPropertyProof(Base):
    __tablename__ = "ligand_property_proofs"
    fingerprint: Mapped[str] = mapped_column(String(64), primary_key=True)
    input_hash: Mapped[str] = mapped_column(
        ForeignKey("ligand_property_content.input_hash", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class TrajectoryPresentation(Base):
    """Resume after undo by keeping preferences independent of the live entry row."""

    __tablename__ = "trajectory_presentations"

    project_id: Mapped[str] = mapped_column(
        ForeignKey("project_documents_v7.id", ondelete="CASCADE"), primary_key=True
    )
    entry_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer)
    settings: Mapped[dict[str, Any]] = mapped_column(JSON)
