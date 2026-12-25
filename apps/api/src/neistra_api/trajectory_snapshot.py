"""Create an editable static structure from an independently decoded recorded sample."""

from threading import Lock

from fastapi import APIRouter, HTTPException
from neistra_core.molecular import MolecularWarning, NormalizedStructureV1
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from .import_export import NORMALIZED_MEDIA_TYPE, ImportExportService, PreparedFile
from .models import Project, StructureEntry
from .project_service import RevisionConflictError
from .schemas import ProjectRead
from .settings import Settings
from .trajectory_connectivity import KEY, reviewed_graph, saved_frame
from .trajectory_store import TrajectoryStore
from .trajectory_types import TrajectoryDescriptor, recording_receipt


class SnapshotRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    expected_revision: int = Field(ge=0)
    topology: str
    segment: str
    index: int = Field(ge=0)


def _snapshot(
    store: TrajectoryStore,
    source: TrajectoryDescriptor,
    index: int,
    name: str,
    saved: NormalizedStructureV1 | None = None,
) -> PreparedFile:
    ordinal, local = source.locate(index)
    # A mixed archive cannot verify its normalized first frame until relink.
    for item in source.sources:
        store.resolve(item)
    segment = source.segments[ordinal]
    reader, _ = store.open_reader(source.topology, segment, lambda done, total: None)
    with reader:
        count = (source.segment_frames or (source.frame_count,))[ordinal]
        if reader.topology.atom_count != source.atom_count or len(reader.index.offsets) != count:
            raise ValueError("Recording size changed. Locate the original files.")
        frame = reader.read(local)
        for item in source.sources:
            store.resolve(item)
        graph = reviewed_graph(reader.topology, saved) if saved else reader.topology
        structure = graph.structure(frame.xyz)
        timing = reader.index.timing
    provenance: dict[str, object] = {
        "version": 1,
        "recording": recording_receipt(source),
        "topology": source.topology.name,
        "topology_sha256": source.topology.sha256,
        "segment": segment.name,
        "segment_sha256": segment.sha256,
        "segment_number": ordinal + 1,
        "segment_frame": local + 1,
        "frame": index + 1,
        "step": frame.step,
        "time_ps": frame.time_ps,
        "timing": timing,
        "box_angstrom": None if frame.box is None else frame.box.tolist(),
        "coordinate_unit": "angstrom",
        "basis": "recorded",
        "transformations": [],
        "averaging_window": 1,
    }
    if KEY in structure.metadata:
        provenance["connectivity"] = structure.metadata[KEY]
    warnings = dict.fromkeys(
        (
            *graph.warnings,
            *reader.index.warnings,
            *frame.warnings,
            "Recorded coordinates may split molecules across periodic boundaries. "
            "Check missing bond orders and charges before modeling.",
        )
    )
    filename = f"frame-{index + 1}.normalized.json"
    snapshot = structure.model_copy(
        update={
            "title": f"{name[:130]} · frame {index + 1}",
            "metadata": {"trajectory_snapshot": provenance},
            "source": structure.source.model_copy(
                update={"filename": filename, "format": "normalized"}
            ),
            "warnings": [
                MolecularWarning(
                    code="recorded_snapshot", message=w, operation="trajectory.extract"
                )
                for w in warnings
            ],
        }
    )
    return PreparedFile(filename, snapshot.to_bytes(), NORMALIZED_MEDIA_TYPE, None, (snapshot,))


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "trajectory_snapshot", "message": message})


def register_snapshot(
    router: APIRouter, factory: sessionmaker[Session], settings: Settings
) -> None:
    # Bound extra decoder and normalized structure memory during extraction.
    active = Lock()

    @router.post("/{entry_id}/snapshots")
    def extract(project_id: str, entry_id: str, payload: SnapshotRequest) -> ProjectRead:
        with factory() as session:
            project = session.get(Project, project_id)
            entry = session.get(StructureEntry, entry_id)
            if not project or not entry or entry.project_id != project_id or not entry.trajectory:
                raise _error(404, "Trajectory unavailable.")
            source = TrajectoryDescriptor.model_validate(entry.trajectory)
            name = entry.name
            if project.revision != payload.expected_revision or (
                source.topology.id,
                source.binding,
            ) != (payload.topology, payload.segment):
                raise _error(409, "Recording or project changed. Refresh before extracting.")
        if not active.acquire(blocking=False):
            raise _error(429, "Another extraction is running. Retry shortly.")
        try:
            saved = (
                saved_frame(factory, settings, project_id, entry_id)
                if source.topology.suffix == ".pdb"
                else None
            )
            prepared = _snapshot(TrajectoryStore(settings), source, payload.index, name, saved)
            # Recheck the project revision after reading, including any relink or deletion.
            with factory() as session:
                return (
                    ImportExportService(session, settings)
                    .commit_import(project_id, payload.expected_revision, [prepared])
                    .project
                )
        except (RevisionConflictError, LookupError) as exc:
            raise _error(409, "Project changed. Refresh before extracting.") from exc
        except ValueError as exc:
            raise _error(422, str(exc)) from exc
        except OSError as exc:
            raise _error(422, "Cannot read or store this frame. Check access and space.") from exc
        finally:
            active.release()
