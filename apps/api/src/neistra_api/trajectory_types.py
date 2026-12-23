"""Portable trajectory facts. Only the private store can grant file access."""

import hashlib
from pathlib import Path
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator


class TrajectorySource(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    id: str
    name: str = Field(min_length=1, max_length=255)
    size: int = Field(gt=0, le=256 * 1024**3)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    mode: Literal["link", "copy"]

    @field_validator("id")
    @classmethod
    def opaque_id(cls, value: str) -> str:
        if str(UUID(value)) != value:
            raise ValueError("Expected canonical source identifier")
        return value

    @field_validator("name")
    @classmethod
    def basename(cls, value: str) -> str:
        if not value.isprintable() or any(c in value for c in "/\\:") or value in {".", ".."}:
            raise ValueError("Expected a filename without a path")
        return value

    @property
    def suffix(self) -> str:
        return Path(self.name).suffix.lower()


class TrajectoryDescriptor(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    topology: TrajectorySource
    segments: tuple[TrajectorySource, ...] = Field(min_length=1, max_length=1024)
    segment_frames: tuple[int, ...] = ()
    seams: tuple[Literal["continuous", "gap", "overlap", "restart", "uncertain"], ...] = ()
    atom_count: int = Field(ge=1, le=1_000_000)
    frame_count: int = Field(ge=1, le=4_194_304)
    timing: Literal["recorded", "inferred", "unknown"]
    duration_ps: float | None = Field(default=None, ge=0)
    warnings: tuple[str, ...] = ()

    @property
    def sources(self) -> tuple[TrajectorySource, ...]:
        return (self.topology, *self.segments)

    @model_validator(mode="after")
    def validate_roles(self) -> Self:
        if self.topology.suffix not in {".pdb", ".prmtop"}:
            raise ValueError("Expected a PDB or PRMTOP topology")
        if any(s.suffix not in {".xtc", ".dcd"} for s in self.segments):
            raise ValueError("Expected XTC or DCD segment files")
        if len({s.id for s in self.sources}) != len(self.sources):
            raise ValueError("Duplicate source identifier")
        if len(self.seams) != len(self.segments) - 1:
            raise ValueError("Missing segment boundary information")
        if self.segment_frames or len(self.segments) > 1:
            if (
                len(self.segment_frames) != len(self.segments)
                or min(self.segment_frames) < 1
                or sum(self.segment_frames) != self.frame_count
            ):
                raise ValueError("Inconsistent segment lengths")
        if self.duration_ps is not None and any(reason != "continuous" for reason in self.seams):
            raise ValueError("Discontinuous timelines have no global time navigation")
        if self.timing == "unknown" and self.duration_ps is not None:
            raise ValueError("Duration requires known timing")
        return self

    @model_validator(mode="before")
    @classmethod
    def discard_binding(cls, raw: object) -> object:
        if isinstance(raw, dict) and "binding" in raw:
            return {key: value for key, value in raw.items() if key != "binding"}
        return raw

    @computed_field  # type: ignore[prop-decorator]
    @property
    def binding(self) -> str:
        # Recompute from the live grants after a move or portable restore.
        if not self.seams:
            return self.segments[0].id
        identity = [*(s.id for s in self.sources), *map(str, self.segment_frames), *self.seams]
        return hashlib.sha256("|".join(identity).encode()).hexdigest()

    def locate(self, index: int) -> tuple[int, int]:
        if 0 <= index < self.frame_count:
            for ordinal, length in enumerate(self.segment_frames or (self.frame_count,)):
                if index < length:
                    return ordinal, index
                index -= length
        raise ValueError("Frame outside recorded range.")

    @property
    def boundaries(self) -> tuple[int, ...]:
        starts = []
        total = 0
        for length, seam in zip(self.segment_frames[:-1], self.seams, strict=True):
            total += length
            if seam != "continuous":
                starts.append(total)
        return tuple(starts)

    def same_recording(self, other: Self) -> bool:
        return (
            self.atom_count == other.atom_count
            and self.segment_frames == other.segment_frames
            and self.seams == other.seams
            and self.frame_count == other.frame_count
            and self.timing == other.timing
            and self.duration_ps == other.duration_ps
            and [(s.suffix, s.size, s.sha256) for s in self.sources]
            == [(s.suffix, s.size, s.sha256) for s in other.sources]
        )


def managed_path(data_dir: Path, source: TrajectorySource) -> Path:
    if source.mode != "copy":
        raise ValueError("A linked source has no managed copy")
    return data_dir / "trajectories" / "copies" / (source.id + source.suffix)


def recording_receipt(descriptor: TrajectoryDescriptor) -> dict[str, object]:
    """Bind immutable recording facts without encoding grants or storage choices."""
    return {
        "trajectory": 1,
        **(
            {"segment_frames": list(descriptor.segment_frames), "seams": list(descriptor.seams)}
            if descriptor.seams
            else {}
        ),
        "sources": [
            {"format": s.suffix, "sha256": s.sha256, "size": s.size} for s in descriptor.sources
        ],
        "atom_count": descriptor.atom_count,
        "frame_count": descriptor.frame_count,
        "duration_ps": descriptor.duration_ps,
        "timing": descriptor.timing,
    }
