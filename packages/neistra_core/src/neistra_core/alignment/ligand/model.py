"""Ligand fit contracts. Only normalized IDs cross the boundary to the workspace."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from neistra_core.alignment.structure import Fit, Pair
from neistra_core.transforms import Point3D

Method = Literal["identical", "scaffold", "shape", "combined", "pharmacophore", "manual"]
AtomId = Annotated[int, Field(strict=True, ge=1)]
Pairs = Annotated[list[tuple[AtomId, AtomId]], Field(max_length=128)]
Progress = Callable[[int, int], None]


class LigandOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["ligand"]
    method: Method | Literal["automatic"] = "automatic"
    candidate_key: str | None = None
    input_hash: str | None = None
    flexible: bool = Field(default=False, strict=True)
    samples: int = Field(default=8, ge=1, le=16, strict=True)
    pairs: dict[str, Pairs] = Field(default_factory=dict)


class Sampling(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    seed: int
    requested: int
    generated: int
    accepted: int
    change_rmsd: float
    active_conformer_id: int
    version: str


class LigandReport(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    method: Method
    reason: str
    warnings: list[str] = Field(default_factory=list)
    atom_pairs: list[Pair] = Field(default_factory=list)
    rmsd: float | None = None
    reference_coverage: float | None = None
    mobile_coverage: float | None = None
    shape_score: float | None = None
    feature_score: float | None = None
    matched_features: int | None = None
    sampling: Sampling | None = None


@dataclass(frozen=True)
class Graph:
    """Disposable heavy-atom molecule with canonical IDs in molecule order."""

    mol: Any
    ids: tuple[int, ...]
    points: tuple[Point3D, ...]
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class Pose:
    fit: Fit
    report: LigandReport
