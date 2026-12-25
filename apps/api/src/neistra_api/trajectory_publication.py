"""Validate a complete source pair before the short project transaction."""

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
from neistra_core.artifacts import LocalArtifactStore
from neistra_core.molecular import MolecularWarning, NormalizedStructureV1
from neistra_core.trajectory.connectivity import ConnectivityOptions
from sqlalchemy.orm import Session
from uuid6 import uuid7

from neistra_api.import_export import NORMALIZED_MEDIA_TYPE, ArtifactService
from neistra_api.project_service import ProjectService
from neistra_api.schemas import ProjectRead
from neistra_api.settings import Settings
from neistra_api.trajectory_connectivity import KEY, perceive
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_types import TrajectoryDescriptor, TrajectorySource, recording_receipt
from neistra_api.viewer_state import imported_viewer_settings


def inspect_pair(
    store: TrajectoryStore,
    topology: TrajectorySource,
    segment: TrajectorySource,
    progress: Callable[[int, int], None],
    options: ConnectivityOptions = ConnectivityOptions(infer=False),
) -> tuple[TrajectoryDescriptor, NormalizedStructureV1]:
    reader, _ = store.open_reader(topology, segment, progress)
    with reader:
        index = reader.index
        first = reader.read(0)
        last = reader.read(len(index.offsets) - 1)
        graph = perceive(reader, (len(index.offsets),), options, progress)
        structure = graph.structure(first.xyz)
        duration = None
        if index.times_ps is not None and np.all(np.diff(index.times_ps) > 0):
            duration = float(index.times_ps[-1] - index.times_ps[0])
        warnings = tuple(
            dict.fromkeys((*graph.warnings, *index.warnings, *first.warnings, *last.warnings))
        )
        descriptor = TrajectoryDescriptor(
            topology=topology,
            segments=(segment,),
            atom_count=len(structure.atoms),
            frame_count=len(index.offsets),
            timing=index.timing,
            duration_ps=duration,
            warnings=warnings,
        )
        return descriptor, structure


def _appearance(structure: NormalizedStructureV1) -> dict[str, Any]:
    settings = imported_viewer_settings()
    kinds = {r.id: r.component_type for r in structure.residues}
    if "polymer" in kinds.values() or "ligand" in kinds.values():
        settings["components"].update(solvent=False, ions=False)
    if "polymer" in kinds.values():
        settings["representations"][0]["style"] = "cartoon"
        for kind, style in (("ligand", "stick"), ("water", "line"), ("ion", "space-filling")):
            ids = [a.id for a in structure.atoms if a.residue_id and kinds[a.residue_id] == kind]
            if ids:
                settings["selection_representations"].append({"style": style, "atom_ids": ids})
    return settings


def inspect_segments(
    store: TrajectoryStore,
    topology: TrajectorySource,
    segments: tuple[TrajectorySource, ...],
    progress: Callable[[int, int], None],
    options: ConnectivityOptions = ConnectivityOptions(infer=False),
) -> tuple[TrajectoryDescriptor, NormalizedStructureV1]:
    if len(segments) == 1:
        return inspect_pair(store, topology, segments[0], progress, options)
    reader, _ = store.open_timeline(topology, segments, progress)
    with reader:
        first = reader.read(0)
        graph = perceive(reader, reader.segment_frames, options, progress)
        structure = graph.structure(first.xyz)
        warnings = dict.fromkeys((*graph.warnings, *reader.index.warnings))
        times = reader.index.times_ps
        duration = None
        if times is not None and not reader.boundaries and np.all(np.diff(times) > 0):
            duration = float(times[-1] - times[0])
        for i, seam in enumerate(reader.seams, 2):
            if seam != "continuous":
                warnings[f"Segment {i} starts a new span ({seam}). All frames retained."] = None
        offset = 0
        for length in reader.segment_frames:
            for index in {offset, offset + length - 1}:
                progress(index, len(reader.index.offsets))
                warnings.update(dict.fromkeys(reader.read(index).warnings))
            offset += length
        return TrajectoryDescriptor(
            topology=topology,
            segments=segments,
            segment_frames=reader.segment_frames,
            seams=reader.seams,
            atom_count=len(structure.atoms),
            frame_count=offset,
            timing=reader.index.timing,
            duration_ps=duration,
            warnings=tuple(warnings),
        ), structure


def publish(
    session: Session,
    settings: Settings,
    project_id: str,
    revision: int,
    descriptor: TrajectoryDescriptor,
    structure: NormalizedStructureV1,
) -> ProjectRead:
    artifacts = ArtifactService(session, LocalArtifactStore(settings.data_dir))
    name = Path(descriptor.segments[0].name).stem
    receipt = recording_receipt(descriptor)
    source = artifacts.publish(
        json.dumps(receipt, sort_keys=True).encode(),
        "trajectory.json",
        "application/vnd.neistra.trajectory+json",
    )
    structure = structure.model_copy(
        update={
            "source": structure.source.model_copy(update={"filename": descriptor.topology.name}),
            "title": name,
            "warnings": [
                MolecularWarning(code="trajectory_source", operation="trajectory.import", message=w)
                for w in descriptor.warnings
            ],
        }
    )
    normalized = artifacts.publish(
        structure.to_bytes(), "frame.normalized.json", NORMALIZED_MEDIA_TYPE
    )
    entry = {
        "id": str(uuid7()),
        "group_id": None,
        "name": name[:160],
        "description": None,
        "structure_type": structure.structure_type,
        "original_filename": "trajectory.json",
        "source_format": None,
        "normalized_data": {"schema_version": 1, "storage": "artifact"},
        "atom_count": len(structure.atoms),
        "atom_ids": [atom.id for atom in structure.atoms],
        "bond_count": len(structure.bonds),
        "residue_count": len(structure.residues),
        "conformer_count": 1,
        "warnings": [w.model_dump(mode="json") for w in structure.warnings],
        "next_atom_id": len(structure.atoms) + 1,
        "next_bond_id": len(structure.bonds) + 1,
        "viewer_settings": _appearance(structure),
        "visible": True,
        "locked": True,
        "user_metadata": {},
        "job_links": [],
        "generated_results": [],
        "original_artifact_id": source.id,
        "current_artifact_id": normalized.id,
        "created_at": datetime.now(UTC).isoformat(),
        "trajectory": descriptor.model_dump(mode="json"),
    }
    return ProjectService(session).import_entries(
        project_id, revision, [entry], len(descriptor.sources)
    )


def validate_recording(existing: NormalizedStructureV1, observed: NormalizedStructureV1) -> None:
    if (
        existing.atoms != observed.atoms
        or existing.bonds != observed.bonds
        or existing.metadata.get(KEY) != observed.metadata.get(KEY)
        or existing.residues != observed.residues
        or existing.chains != observed.chains
        or existing.conformers != observed.conformers
    ):
        raise ValueError("The recording does not match the saved topology and first frame.")
