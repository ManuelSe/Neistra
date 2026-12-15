"""Ephemeral analysis admission and cancellable execution; no viewer export."""

from __future__ import annotations

import asyncio
import hashlib
import multiprocessing
import time
from collections.abc import Callable
from dataclasses import dataclass
from multiprocessing.connection import Connection
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from neistra_core.artifacts import ArtifactRecord, LocalArtifactStore
from neistra_core.interaction_source import interaction_source_evidence
from neistra_core.interactions import (
    AnalysisInput,
    InteractionInputIdentity,
    InteractionLimitError,
    InteractionResult,
    analyze_interactions,
)
from neistra_core.molecular import NormalizedStructureV1
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from neistra_api.models import Artifact, Project, StructureEntry
from neistra_api.settings import Settings


class InteractionQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    inputs: list[InteractionInputIdentity] = Field(min_length=1, max_length=1000)
    profile: Literal["interaction-v1"]
    frame: Literal["workspace-cartesian"]

    @model_validator(mode="after")
    def unique_entries(self) -> InteractionQuery:
        if len({item.entry_id for item in self.inputs}) != len(self.inputs):
            raise ValueError("Interaction entries must be unique")
        return self


@dataclass(frozen=True)
class _InputArtifacts:
    identity: InteractionInputIdentity
    current: ArtifactRecord
    original: ArtifactRecord | None
    missing_original: bool


def _artifact_record(artifact: Artifact) -> ArtifactRecord:
    return ArtifactRecord(artifact.sha256, artifact.size, artifact.relative_path)


def _verified_input(store: LocalArtifactStore, record: ArtifactRecord) -> bytes:
    payload = store.read_bytes_bounded(record.relative_path, max(1, record.size))
    if len(payload) != record.size or hashlib.sha256(payload).hexdigest() != record.sha256:
        raise ValueError("The molecular source failed its integrity check")
    return payload


def _load_input(
    store: LocalArtifactStore, source: _InputArtifacts, max_original_bytes: int,
) -> AnalysisInput:
    structure = NormalizedStructureV1.from_bytes(_verified_input(store, source.current))
    original = None
    unavailable = source.missing_original
    if source.original:
        if source.original.size > max_original_bytes:
            unavailable = True
        else:
            try:
                original = _verified_input(store, source.original)
            except (OSError, ValueError):
                unavailable = True
    evidence = interaction_source_evidence(structure, original, unavailable=unavailable)
    return AnalysisInput(source.identity, structure, evidence)


def _analyze_child(
    connection: Connection,
    data_dir: Path,
    sources: list[_InputArtifacts],
    max_original_bytes: int,
    max_original_request_bytes: int,
) -> None:
    try:
        store = LocalArtifactStore(data_dir)
        loaded: dict[tuple[ArtifactRecord, ArtifactRecord | None, bool], AnalysisInput] = {}
        distinct = {(source.current, source.original) for source in sources}
        original_bytes = sum(
            original.size for _, original in distinct
            if original is not None and 0 < original.size <= max_original_bytes
        )
        if original_bytes > max_original_request_bytes:
            raise InteractionLimitError(
                "Preserved source files exceed the analysis byte limit. Hide entries and retry."
            )
        inputs = []
        for source in sorted(sources, key=lambda item: item.identity.entry_id):
            key = source.current, source.original, source.missing_original
            previous = loaded.get(key)
            if previous is None:
                previous = _load_input(store, source, max_original_bytes)
                loaded[key] = previous
            inputs.append(
                AnalysisInput(source.identity, previous.structure, previous.source_evidence)
            )
        connection.send(("result", analyze_interactions(inputs)))
    except InteractionLimitError as error:
        connection.send(("limit", str(error)))
    except (ValueError, OSError) as error:
        connection.send(("invalid", str(error)))
    except Exception:
        connection.send(("failed", "Interaction analysis failed; no complete result is available."))
    finally:
        connection.close()


def interaction_router(settings: Settings, session_dependency: Callable[..., object]) -> APIRouter:
    router = APIRouter(prefix="/api/v1")
    active = False

    @router.post("/projects/{project_id}/interactions", response_model=InteractionResult)
    async def interactions(
        project_id: str,
        payload: InteractionQuery,
        request: Request,
        session: Session = Depends(session_dependency),
    ) -> InteractionResult:
        nonlocal active
        if active:
            raise HTTPException(
                429,
                detail={
                    "code": "interactions_busy",
                    "message": "Another interaction analysis is running. Try again shortly.",
                },
            )
        revision = session.scalar(select(Project.revision).where(Project.id == project_id))
        if revision is None:
            raise HTTPException(404, detail="Project not found")
        entries: list[tuple[InteractionInputIdentity, str | None]] = []
        atoms = 0
        for identity in payload.inputs:
            entry = session.get(StructureEntry, identity.entry_id)
            if entry is None or entry.project_id != project_id:
                raise HTTPException(404, detail="Interaction entry not found in project")
            if not entry.visible:
                raise HTTPException(
                    422,
                    detail={
                        "code": "entry_excluded",
                        "message": "Include each entry before analyzing interactions.",
                    },
                )
            if entry.current_artifact_id != identity.artifact_id:
                raise HTTPException(
                    409,
                    detail={
                        "code": "stale_interaction_input",
                        "message": "Structure changed; refresh interaction inputs.",
                    },
                )
            original = (
                entry.original_artifact_id if entry.source_format in {"pdb", "mmcif", "cif"}
                else None
            )
            entries.append((identity, original))
            atoms += entry.atom_count
        if atoms > 100_000:
            raise HTTPException(
                413,
                detail={
                    "code": "interaction_limit",
                    "message": "Interaction atom limit exceeded (100,000).",
                },
            )
        artifact_ids = {identity.artifact_id for identity, _ in entries}
        artifact_ids.update(original for _, original in entries if original is not None)
        artifacts = {
            artifact.id: _artifact_record(artifact)
            for artifact in session.scalars(select(Artifact).where(Artifact.id.in_(artifact_ids)))
        }
        sources = []
        for identity, original_id in entries:
            current = artifacts.get(identity.artifact_id)
            if current is None:
                raise HTTPException(404, detail="Normalized artifact unavailable")
            original_record = artifacts.get(original_id) if original_id else None
            sources.append(_InputArtifacts(
                identity, current, original_record,
                original_id is not None and original_record is None,
            ))
        context = multiprocessing.get_context("spawn")
        receiver, sender = context.Pipe(duplex=False)
        process = context.Process(
            target=_analyze_child,
            args=(
                sender, settings.data_dir, sources, settings.max_structure_file_bytes,
                settings.max_upload_request_bytes,
            ),
            daemon=True,
        )
        active = True  # No await between admission check and acquisition.
        started = False
        try:
            process.start()
            started = True
            sender.close()
            deadline = time.monotonic() + 30
            while True:
                if await request.is_disconnected():
                    raise HTTPException(499, detail="Interaction request cancelled")
                if time.monotonic() >= deadline:
                    raise HTTPException(
                        504,
                        detail={
                            "code": "interaction_timeout",
                            "message": "Interaction analysis exceeded its 30-second deadline.",
                        },
                    )
                if receiver.poll():
                    try:
                        kind, value = receiver.recv()
                    except EOFError as error:
                        raise HTTPException(
                            500, detail="Interaction analysis exited without a result"
                        ) from error
                    if kind == "result":
                        # A rapid exclude/reinclude may leave every artifact ID unchanged.
                        current_revision = session.scalar(
                            select(Project.revision).where(Project.id == project_id)
                        )
                        if current_revision != revision:
                            raise HTTPException(
                                409,
                                detail={
                                    "code": "stale_interaction_input",
                                    "message": "Workspace changed. Refresh interaction inputs.",
                                },
                            )
                        return InteractionResult.model_validate(value)
                    raise HTTPException(
                        413 if kind == "limit" else 422 if kind == "invalid" else 500,
                        detail={"code": f"interaction_{kind}", "message": value},
                    )
                if not process.is_alive():
                    raise HTTPException(500, detail="Interaction analysis exited without a result")
                await asyncio.sleep(0.025)
        finally:
            async def cleanup() -> None:
                nonlocal active
                try:
                    if started:
                        if process.is_alive():
                            process.terminate()
                        await asyncio.to_thread(process.join, 2)
                        if process.is_alive():
                            process.kill()
                            await asyncio.to_thread(process.join)
                        process.close()
                finally:
                    receiver.close()
                    sender.close()
                    active = False

            # A second task cancellation must not interrupt reaping/admission cleanup.
            await asyncio.shield(cleanup())

    return router
