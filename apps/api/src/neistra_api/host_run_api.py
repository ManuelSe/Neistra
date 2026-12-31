"""Review, admit and inspect installation-scoped external jobs."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from neistra_core.artifacts import ArtifactRecord, LocalArtifactStore
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from . import host_editors, host_poses, host_representatives
from .environment_api import authorize_operator
from .environment_policy import Digest
from .host_adapter import HostError, Payload
from .host_api import _active
from .host_artifacts import TransferError, artifact_response
from .host_comparison import browse_results, compare_tables
from .host_incorporation import incorporate, is_primary_sdf, pdb_frame, sdf_warning
from .host_reports import has_report, numeric_report
from .host_reuse import pair_label, retained_only, reusable
from .host_review import DraftRequest, review_draft
from .host_runs import Run, admit, advance, folder, locked, path_for, read, retention_action, save
from .host_settings import producer_review, public_effective, reviewed_settings
from .host_tables import has_table, result_table
from .host_uploads import _project
from .project_service import InvalidProjectOperationError, RevisionConflictError
from .schemas import ImportRead
from .settings import Settings


class PoseSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=0)
    ordinals: list[Annotated[int, Field(ge=1, le=20000)]] = Field(min_length=1, max_length=25)


class Incorporation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=0)
    table_index: int | None = Field(default=None, ge=0)
    ordinals: list[Annotated[int, Field(ge=1, le=20000)]] | None = Field(
        default=None, min_length=1, max_length=50
    )

    @model_validator(mode="after")
    def _selection(self) -> Self:
        if self.model_fields_set & {"table_index", "ordinals"} and (
            self.table_index is None or self.ordinals is None
        ):
            raise ValueError("Provide a table index and row ordinals together.")
        return self


class RetentionChoice(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: Literal["retry", "stop"]
    updated: float = Field(allow_inf_nan=False)


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    fingerprint: Digest


def error(exc: HostError) -> HTTPException:
    message = exc.code.replace("_", " ").capitalize() + "."
    if exc.code == "invalid_ligand_atom_map":
        message = (
            "Provide a one-to-one atom map matching the exact complex and ligand files. "
            "Check the file checksums, PDB serials and zero-based template indices."
        )
    if exc.code == "workspace_pdb_unavailable":
        message = (
            "Choose an unchanged, single-model PDB entry or upload the exact PDB to use. "
            "The original file could not be verified against this entry."
        )
    if exc.code == "installed_job_capacity_reached":
        message = "Two installed jobs are active. Check Runs and retry after one finishes."
    if exc.code == "partial_import_already_present":
        message = (
            "Some records from this file are already in the project. "
            "Select the remaining rows in the results table or undo the earlier import."
        )
    return HTTPException(
        404 if exc.code == "unknown_run" else 409,
        detail={
            "code": exc.code,
            "message": message,
            "fields": exc.fields,
        },
    )


def run_router(settings: Settings, session_dependency: Callable[..., object]) -> APIRouter:
    router = APIRouter(prefix="/api/v1/projects/{project_id}/host")

    def check_target(request: Request, response: Response, draft: DraftRequest | Run) -> None:
        profile = draft.compute
        if profile and profile.backend == "slurm":
            authorize_operator(settings, request, response, "schedule")

    @router.post("/editors", status_code=201)
    def start_editor(
        project_id: str,
        draft: DraftRequest,
        request: Request,
        response: Response,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        response.headers["Cache-Control"] = "no-store"
        try:
            check_target(request, response, draft)
            env = _active(settings)
            result = review_draft(session, settings, project_id, draft, env, start_editor=True)
            if _active(settings) != env:
                raise HostError("environment_changed")
            return result
        except HostError as exc:
            raise error(exc) from None
        except (
            RevisionConflictError,
            InvalidProjectOperationError,
            LookupError,
            OSError,
            ValueError,
        ):
            raise error(HostError("editor_unavailable")) from None

    @router.post("/editors/{key}")
    def editor_action(
        project_id: str,
        key: str,
        body: host_editors.Action,
        response: Response,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        response.headers["Cache-Control"] = "no-store"
        _project(session, project_id)
        try:
            return host_editors.change(session, settings, project_id, key, body)
        except HostError as exc:
            raise error(exc) from None
        except (
            RevisionConflictError,
            InvalidProjectOperationError,
            LookupError,
            OSError,
            ValueError,
        ):
            raise error(HostError("stale_editor")) from None

    @router.post("/reviews", status_code=201)
    def review(
        project_id: str,
        draft: DraftRequest,
        request: Request,
        response: Response,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            check_target(request, response, draft)
            env = _active(settings)
            result = review_draft(session, settings, project_id, draft, env)
            if _active(settings) != env:
                raise HostError("environment_changed")
            run = Run(
                project_id=project_id,
                environment=env.digest,
                draft=draft.model_dump(),
                import_state="pending" if draft.auto_import else "off",
                **result,
            )
            effective = run.snapshot["settings"]
            public_effective(run.snapshot)
            providers = reviewed_settings(run.snapshot)
            summary, notices = producer_review(run.snapshot)
            run.warnings.extend(notices)
            save(path_for(settings, project_id, run.id), run)
            return {
                "id": run.id,
                **({"producer_review": summary} if summary else {}),
                "fingerprint": run.confirmation,
                "compute": run.draft.get("compute"),
                "effective": effective,
                **({"producer_settings": providers} if providers else {}),
                "warnings": run.warnings,
            }
        except HostError as exc:
            raise error(exc) from None
        except (RevisionConflictError, InvalidProjectOperationError, LookupError):
            raise error(HostError("stale_or_invalid_input")) from None
        except (OSError, ValueError):
            raise error(HostError("review_unavailable")) from None

    @router.post("/reviews/{key}/submit", status_code=202)
    def submit(
        project_id: str,
        key: str,
        body: Confirmation,
        request: Request,
        response: Response,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            _project(session, project_id)
            check_target(request, response, read(path_for(settings, project_id, key)))
            return admit(
                settings, session, path_for(settings, project_id, key), body.fingerprint
            ).summary()
        except HostError as exc:
            raise error(exc) from None
        except (OSError, ValueError):
            raise error(HostError("check_run_before_resubmitting")) from None

    @router.get("/results")
    def browse(
        project_id: str,
        tool_id: str | None = None,
        entry_id: str | None = None,
        after: float | None = None,
        before: float | None = None,
        offset: int = 0,
        limit: int = 50,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        _project(session, project_id)
        session.rollback()
        try:
            return browse_results(
                settings,
                project_id,
                tool_id=tool_id,
                entry_id=entry_id,
                after=after,
                before=before,
                offset=offset,
                limit=limit,
            )
        except HostError as exc:
            raise error(exc) from None

    @router.get("/results/compare")
    def compare(
        project_id: str,
        left_id: str,
        left_index: int,
        right_id: str,
        right_index: int,
        offset: int = 0,
        limit: int = 50,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        _project(session, project_id)
        session.rollback()
        try:
            return compare_tables(
                settings,
                project_id,
                left_id,
                left_index,
                right_id,
                right_index,
                offset=offset,
                limit=limit,
            )
        except HostError as exc:
            raise error(exc) from None

    @router.get("/reusable")
    def reusable_files(
        project_id: str, session: Session = Depends(session_dependency)
    ) -> list[Payload]:
        _project(session, project_id)
        files = []
        for path in folder(settings, project_id).glob("*.json"):
            run = read(path)
            for index in range(len(run.rows)):
                if binding := reusable(run, index):
                    files.append(
                        {
                            **binding.model_dump(),
                            **pair_label(run, index),
                            **({"retained_only": True} if retained_only(run, index) else {}),
                            "tool_id": run.draft["tool_id"],
                            "created": run.created,
                        }
                    )
        return sorted(files, key=lambda f: f["created"], reverse=True)

    @router.get("/runs")
    def runs(project_id: str, session: Session = Depends(session_dependency)) -> list[Payload]:
        _project(session, project_id)
        result = []
        for path in folder(settings, project_id).glob("*.json"):
            run = read(path)
            if run.status != "REVIEWED":
                result.append(run.summary())
        return sorted(result, key=lambda r: r["created"], reverse=True)

    def current(project_id: str, key: str, session: Session) -> Run:
        _project(session, project_id)
        try:
            run = read(path_for(settings, project_id, key))
            if run.status == "REVIEWED":
                raise HostError("unknown_run")
            return run
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}")
    def details(
        project_id: str, key: str, session: Session = Depends(session_dependency)
    ) -> Payload:
        run = current(project_id, key, session)
        rows = [
            {k: v for k, v in row.items() if k not in ("record", "issuance", "member")}
            for row in run.rows
        ]
        from .host_trajectory_map import has_pair

        for index, row in enumerate(rows):
            if "pipeline" in run.snapshot and run.rows[index].get("record"):
                row["sha256"] = run.rows[index]["record"]["sha256"]
                continue
            if has_pair(run, index):
                row["trajectory_pair"] = True
            if has_report(run, index):
                row["report"] = True
            if host_poses.has_poses(run, index):
                row["poses"] = True
            elif has_table(run, index):
                row["table"] = True
            if frame := pdb_frame(run, index):
                if host_representatives.supported(run, index):
                    row["representatives"] = True
                row["pdb_frame"] = frame
                row["incorporable"] = True
            elif is_primary_sdf(run, index):
                row["incorporable"] = True
            elif warning := sdf_warning(run, index):
                row["import_warning"] = warning
        return {
            **run.summary(),
            "rows": rows,
            "logs": run.logs,
            "monitor": run.monitor,
            "stages": run.stages,
            "can_review_recovery": run.can_review_recovery,
            "sources": run.sources,
            "draft": run.draft,
            "effective": run.snapshot["settings"],
            "warnings": run.warnings,
        }

    @router.post("/runs/{key}/retention")
    def retention(
        project_id: str,
        key: str,
        choice: RetentionChoice,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        current(project_id, key, session)
        try:
            return retention_action(
                path_for(settings, project_id, key), choice.action, choice.updated
            ).summary()
        except BlockingIOError:
            raise error(HostError("monitor_busy_retry_retention")) from None
        except HostError as exc:
            raise error(exc) from None

    @router.post("/runs/{key}/cancel")
    def cancel(
        project_id: str,
        key: str,
        request: Request,
        response: Response,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        current(project_id, key, session)
        path = path_for(settings, project_id, key)
        try:
            with locked(path) as run:
                check_target(request, response, run)
                if not run.complete and not run.retention_paused:
                    run.cancel = True
                    save(path, run)
                return run.summary()
        except BlockingIOError:
            raise error(HostError("monitor_busy_retry_cancellation")) from None

    @router.get("/runs/{key}/files/{index}/report")
    def report(
        project_id: str, key: str, index: int, session: Session = Depends(session_dependency)
    ) -> Payload:
        try:
            return numeric_report(settings, current(project_id, key, session), index)
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/table")
    def table(
        project_id: str,
        key: str,
        index: int,
        offset: int = 0,
        limit: int = 50,
        rank_by: str | None = None,
        diagnostic: int | None = None,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        run = current(project_id, key, session)
        try:
            return result_table(
                settings,
                run,
                index,
                offset=offset,
                limit=limit,
                rank_by=rank_by,
                diagnostic=diagnostic,
            )
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/poses")
    def poses(
        project_id: str,
        key: str,
        index: int,
        offset: int = 0,
        limit: int = 50,
        best: bool = False,
        rank_by: str | None = None,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            run = current(project_id, key, session)
            return host_poses.page(
                host_poses.resolve(settings, run, index), offset, limit, best, rank_by
            )
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/representatives")
    def representatives(
        project_id: str, key: str, index: int, session: Session = Depends(session_dependency)
    ) -> Payload:
        try:
            rows, _ = host_representatives.resolve(
                settings, current(project_id, key, session), index
            )
            return {"rows": rows}
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/representatives/{rank}")
    def representative_preview(
        project_id: str,
        key: str,
        index: int,
        rank: int,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            run = current(project_id, key, session)
            return host_representatives.preview(session, settings, run, index, rank)
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/structure")
    def structure_preview(
        project_id: str,
        key: str,
        index: int,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            return host_poses.pdb_preview(
                session, settings, current(project_id, key, session), index
            )
        except HostError as exc:
            raise error(exc) from None

    @router.get("/runs/{key}/files/{index}/poses/{ordinal}")
    def pose_preview(
        project_id: str,
        key: str,
        index: int,
        ordinal: int,
        session: Session = Depends(session_dependency),
    ) -> Payload:
        try:
            run = current(project_id, key, session)
            return host_poses.preview(
                session, settings, host_poses.resolve(settings, run, index), ordinal
            )
        except HostError as exc:
            raise error(exc) from None

    @router.post("/runs/{key}/files/{index}/poses")
    def add_poses(
        project_id: str,
        key: str,
        index: int,
        body: PoseSelection,
        session: Session = Depends(session_dependency),
    ) -> ImportRead:
        try:
            run = current(project_id, key, session)
            return host_poses.incorporate_poses(
                session, settings, run, index, body.expected_revision, body.ordinals
            )
        except HostError as exc:
            raise error(exc) from None
        except RevisionConflictError:
            raise error(HostError("project_changed_review_again")) from None
        except (InvalidProjectOperationError, LookupError, ValueError, OSError):
            raise error(HostError("unable_to_import_result")) from None

    @router.post("/runs/{key}/files/{index}/incorporate")
    def add_result(
        project_id: str,
        key: str,
        index: int,
        body: Incorporation,
        session: Session = Depends(session_dependency),
    ) -> ImportRead:
        _project(session, project_id)
        try:
            return incorporate(
                session,
                settings,
                project_id,
                key,
                index,
                body.expected_revision,
                table_index=body.table_index,
                ordinals=body.ordinals,
            )
        except HostError as exc:
            raise error(exc) from None
        except RevisionConflictError:
            raise error(HostError("project_changed_review_again")) from None
        except (InvalidProjectOperationError, LookupError, ValueError, OSError):
            raise error(HostError("unable_to_import_result")) from None

    @router.get("/runs/{key}/files/{index}")
    def download(
        project_id: str, key: str, index: int, session: Session = Depends(session_dependency)
    ) -> StreamingResponse:
        run = current(project_id, key, session)
        if not 0 <= index < len(run.rows) or not run.rows[index].get("record"):
            raise error(HostError("unknown_result"))
        row = run.rows[index]
        try:
            return artifact_response(
                LocalArtifactStore(settings.data_dir / "host-results"),
                ArtifactRecord(**row["record"]),
                row["name"] + row.get("suffix", ""),
            )
        except TransferError as exc:
            raise error(HostError(exc.code)) from None

    return router


def _tick(settings: Settings, path: Path, factory: Callable[[], Session] | None = None) -> None:
    try:
        if path.resolve() != path:
            raise ValueError
        advance(settings, path, factory)
    except BlockingIOError:
        return
    except (HostError, ValueError, OSError, HTTPException, RuntimeError):
        logging.getLogger(__name__).warning("Unable to refresh an installed job. Retrying.")


_POLL_SECONDS = 3.0


async def monitor(settings: Settings, factory: Callable[[], Session]) -> None:
    """Refresh at most two distinct jobs, independently of slow transfers."""
    root = settings.data_dir / "host-runs"
    loop = asyncio.get_running_loop()
    active: dict[asyncio.Task[None], Path] = {}
    ready_at: dict[Path, float] = {}
    try:
        while True:
            pending = await asyncio.to_thread(lambda: list(root.glob("*/*.pending")))
            ready_at = {path: ready_at.get(path, 0) for path in pending}
            now = loop.time()
            timeout = _POLL_SECONDS
            for marker in sorted(pending, key=ready_at.__getitem__):
                if len(active) >= 2:
                    break
                if marker in active.values():
                    continue
                delay = ready_at[marker] - now
                if delay > 0:
                    timeout = min(timeout, delay)
                    break
                task = asyncio.create_task(
                    asyncio.to_thread(_tick, settings, marker.with_suffix(".json"), factory)
                )
                active[task] = marker
            if not active:
                await asyncio.sleep(timeout)
                continue
            done, _ = await asyncio.wait(
                active, timeout=timeout, return_when=asyncio.FIRST_COMPLETED
            )
            for task in done:
                ready_at[active.pop(task)] = loop.time() + _POLL_SECONDS
                task.result()
    finally:
        # Cancelling a to_thread await cannot stop the worker. Finish all
        # bounded calls before the API releases its store lease and database.
        await asyncio.gather(*active, return_exceptions=True)
