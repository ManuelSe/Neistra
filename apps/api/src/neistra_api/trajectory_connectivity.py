"""Keep graph perception at validation boundaries and replay the accepted graph."""

from collections.abc import Callable, Iterator
from dataclasses import replace
from typing import Any

import numpy as np
from neistra_core.artifacts import LocalArtifactStore
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.trajectory.connectivity import ConnectivityOptions, recover, sample_indices
from neistra_core.trajectory.reader import FrameReader
from neistra_core.trajectory.topology import TrajectoryTopology
from numpy.typing import NDArray
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .import_export import ArtifactService, StructureArtifactConflictError
from .models import StructureEntry
from .settings import Settings

KEY = "trajectory_connectivity"


def preview(structure: NormalizedStructureV1 | None) -> dict[str, Any] | None:
    evidence = structure.metadata.get(KEY) if structure else None
    if not evidence:
        return None
    return {k: evidence[k] for k in ("version", "counts", "samples", "unresolved", "issues")}


def saved_options(structure: NormalizedStructureV1) -> ConnectivityOptions:
    evidence = structure.metadata.get(KEY)
    if evidence is None:
        return ConnectivityOptions(infer=False)
    if not isinstance(evidence, dict) or evidence.get("version") != 1:
        raise ValueError("Unsupported saved trajectory connectivity.")
    try:
        return ConnectivityOptions.model_validate(evidence.get("options"))
    except ValueError as exc:
        raise ValueError("Invalid saved connectivity options.") from exc


def perceive(
    reader: FrameReader,
    lengths: tuple[int, ...],
    options: ConnectivityOptions,
    progress: Callable[[int, int], None],
) -> TrajectoryTopology:
    total = sum(lengths)
    current = 0

    def samples() -> Iterator[tuple[int, NDArray[np.float32], NDArray[np.float64] | None]]:
        nonlocal current
        for current in sample_indices(lengths):
            progress(current, total)
            frame = reader.read(current)
            yield current, frame.xyz, frame.box

    return recover(reader.topology, samples(), options, lambda: progress(current, total))


def saved_frame(
    factory: sessionmaker[Session], settings: Settings, project: str, entry: str
) -> NormalizedStructureV1:
    with factory() as session:
        artifact = session.scalar(
            select(StructureEntry.current_artifact_id).where(
                StructureEntry.id == entry, StructureEntry.project_id == project
            )
        )
        if artifact:
            try:
                return ArtifactService(
                    session, LocalArtifactStore(settings.data_dir)
                ).load_normalized(artifact)
            except (LookupError, StructureArtifactConflictError) as exc:
                raise ValueError(
                    "Cannot verify the saved trajectory graph. Restore the project."
                ) from exc
    raise ValueError("Missing trajectory reference frame.")


def reviewed_graph(raw: TrajectoryTopology, saved: NormalizedStructureV1) -> TrajectoryTopology:
    # Managed restores validate by replaying the recipe. Linked restores require
    # relinking and the same check before any frame can be read. Here the store
    # has already verified the immutable artifact and recording source identities.
    evidence = saved.metadata.get(KEY)
    if evidence is None:
        return raw
    saved_options(saved)
    edges = tuple((b.atom_1_id, b.atom_2_id) for b in saved.bonds)
    if (
        len(saved.atoms) != raw.atom_count
        or edges[: len(raw.edges)] != raw.edges
        or any(b.inferred != (i >= len(raw.edges)) for i, b in enumerate(saved.bonds))
    ):
        raise ValueError("Saved connectivity differs from the recording.")
    return replace(
        raw,
        edges=edges,
        connectivity=evidence,
        warnings=tuple(w.message for w in saved.warnings),
    )
