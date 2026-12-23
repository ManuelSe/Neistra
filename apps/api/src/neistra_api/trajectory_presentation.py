"""Per-entry settled playback preferences independent of project commands."""

from typing import Literal

from fastapi import APIRouter, HTTPException
from neistra_core.trajectory.transforms import DisplaySettings
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .models import StructureEntry, TrajectoryPresentation
from .trajectory_types import TrajectoryDescriptor


class PlaybackSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    frame: int = Field(default=0, ge=0)
    start: int = Field(default=0, ge=0)
    end: int = Field(ge=0)
    stride: int = Field(default=1, ge=1, le=4_194_304)
    fps: float = Field(default=24.0, ge=0.1, le=120)
    direction: Literal[1, -1] = 1
    loop: Literal["once", "loop", "pingpong"] = "loop"
    mode: Literal["realtime", "every"] = "realtime"
    diagnostics: bool = False
    collapsed: bool = False
    window: int = Field(default=1, ge=1, le=33)
    display: DisplaySettings = Field(default_factory=DisplaySettings)

    @field_validator("window")
    @classmethod
    def _odd(cls, value: int) -> int:
        if value % 2 == 0:
            raise ValueError("Use an odd smoothing window.")
        return value

    @field_validator("direction", mode="before")
    @classmethod
    def _signed_integer(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("Expected direction 1 or -1")
        return value

    def validate_for(self, source: TrajectoryDescriptor) -> None:
        self.display.validate_for(source.atom_count, source.frame_count)
        if self.frame >= source.frame_count or not self.start <= self.end < source.frame_count:
            raise ValueError("Check the frame and inclusive range for this trajectory.")


class PlaybackRead(BaseModel):
    revision: int
    settings: PlaybackSettings


class PlaybackWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    expected_revision: int = Field(ge=0)
    topology: str
    segment: str
    settings: PlaybackSettings


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "trajectory_presentation", "message": message})


def _source(session: Session, project: str, entry: str, *, lock: bool) -> TrajectoryDescriptor:
    statement = select(StructureEntry.trajectory).where(
        StructureEntry.project_id == project, StructureEntry.id == entry
    )
    if lock:
        if session.get_bind().dialect.name == "sqlite":
            session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        else:
            statement = statement.with_for_update()
    raw = session.scalar(statement)
    if not raw:
        raise _error(404, "Trajectory unavailable. Refresh the project.")
    return TrajectoryDescriptor.model_validate(raw)


def register_presentation(router: APIRouter, factory: sessionmaker[Session]) -> None:
    @router.get("/{entry_id}/presentation")
    def read(project_id: str, entry_id: str) -> PlaybackRead:
        with factory() as session:
            source = _source(session, project_id, entry_id, lock=False)
            row = session.get(TrajectoryPresentation, (project_id, entry_id))
            if row is None:
                return PlaybackRead(
                    revision=0, settings=PlaybackSettings(end=source.frame_count - 1)
                )
            settings = PlaybackSettings.model_validate(row.settings)
            settings.validate_for(source)
            return PlaybackRead(revision=row.revision, settings=settings)

    @router.put("/{entry_id}/presentation")
    def write(project_id: str, entry_id: str, change: PlaybackWrite) -> PlaybackRead:
        with factory.begin() as session:
            source = _source(session, project_id, entry_id, lock=True)
            if (source.topology.id, source.segments[0].id) != (change.topology, change.segment):
                raise _error(409, "Recording changed. Refresh the project.")
            try:
                change.settings.validate_for(source)
            except ValueError as exc:
                raise _error(422, str(exc)) from exc
            row = session.get(TrajectoryPresentation, (project_id, entry_id))
            revision = row.revision if row else 0
            if revision != change.expected_revision:
                raise _error(409, "Playback settings changed elsewhere. Reload before saving.")
            if row is None:
                row = TrajectoryPresentation(project_id=project_id, entry_id=entry_id)
                session.add(row)
            row.revision = revision + 1
            row.settings = change.settings.model_dump(mode="json")
            return PlaybackRead(revision=row.revision, settings=change.settings)
