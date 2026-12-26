"""Revision-bound project property snapshots and managed table inspection."""

from __future__ import annotations

import csv
import hashlib
import io
import math
import os
import stat
import tempfile
from collections.abc import Callable, Iterator
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .host_uploads import UploadBinding, _flush, _folder, _limit, _path, _project
from .models import Project, StructureEntry
from .settings import Settings
from .trajectory_files import _check_path

_MAX_BYTES = 8 * 1024 * 1024
_MAX_COLUMNS = 256
_MAX_RECORD = 65536
_MAX_ROWS = 20000
_PREVIEW = 20
_CELL = 256


class TableExport(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=0, lt=2**63)
    entry_ids: list[str] = Field(min_length=1, max_length=5000)


class TableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    binding: UploadBinding
    columns: list[str] = Field(default_factory=list, max_length=_MAX_COLUMNS)
    numeric_columns: list[str] = Field(default_factory=list, max_length=_MAX_COLUMNS)


class TableColumn(BaseModel):
    name: str
    numeric: bool
    missing: int


class TablePreview(BaseModel):
    columns: list[TableColumn]
    rows: list[list[str]]
    total: int
    warnings: list[str]


def _error(code: str, message: str, status: int = 422) -> HTTPException:
    return HTTPException(status, {"code": code, "message": message})


def _properties(session: Session, project_id: str, body: TableExport) -> bytes:
    if len(set(body.entry_ids)) != len(body.entry_ids) or any(
        not key or len(key) > 36 for key in body.entry_ids
    ):
        raise _error("table_entries", "Choose each project entry exactly once.")
    # One statement binds counts and artifact identities to the same project revision.
    entry = StructureEntry
    result = session.execute(
        select(
            entry.id.label("entry_id"),
            entry.current_artifact_id.label("artifact_id"),
            Project.revision,
            entry.name,
            entry.structure_type,
            entry.atom_count,
            entry.bond_count,
            entry.residue_count,
            entry.conformer_count,
        )
        .join(Project, entry.project_id == Project.id)
        .where(
            Project.id == project_id,
            Project.revision == body.expected_revision,
            entry.id.in_(body.entry_ids),
        )
    )
    header = list(result.keys())
    rows = {row.entry_id: row for row in result}
    if len(rows) != len(body.entry_ids):
        raise _error("table_stale", "Refresh the project and review the entry selection.", 409)
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(header)
    writer.writerows(rows[key] for key in body.entry_ids)
    return stream.getvalue().encode("utf-8")


def _publish(settings: Settings, project_id: str, revision: int, data: bytes) -> UploadBinding:
    if len(data) > min(_limit(settings), _MAX_BYTES):
        raise _error("table_limit", "Choose fewer entries to export.", 413)
    binding = UploadBinding(
        upload_id=uuid4().hex,
        name=f"properties-r{revision}.csv",
        sha256=hashlib.sha256(data).hexdigest(),
    )
    try:
        folder = _folder(settings, project_id, create=True)
        with tempfile.NamedTemporaryFile(dir=folder, delete_on_close=False) as stream:
            stream.write(data)
            _flush(stream.file)
            stream.close()
            os.link(stream.name, _path(folder, binding))
    except (OSError, ValueError):
        raise _error("table_unavailable", "Managed input storage is unavailable.", 503) from None
    return binding


def _read(settings: Settings, project_id: str, binding: UploadBinding) -> bytes:
    try:
        path = _path(_folder(settings, project_id), binding)
        info = _check_path(path)
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_nlink != 1
            or not 0 < info.st_size <= _limit(settings)
        ):
            raise ValueError
        if info.st_size > _MAX_BYTES:
            raise _error("table_limit", "Preview supports tables up to 8 MiB.", 413)
        with path.open("rb") as stream:
            if not os.path.samestat(info, os.fstat(stream.fileno())):
                raise ValueError
            data = stream.read(info.st_size + 1)
        if (
            len(data) != info.st_size
            or not os.path.samestat(info, _check_path(path))
            or hashlib.sha256(data).hexdigest() != binding.sha256
        ):
            raise ValueError
        return data
    except (OSError, ValueError):
        raise _error(
            "table_unavailable", "Upload the missing or changed table again.", 409
        ) from None


def _records(data: bytes, delimiter: str) -> Iterator[list[str]]:
    # Bound logical records, including quoted cells spanning physical lines.
    stream = io.TextIOWrapper(io.BytesIO(data), encoding="utf-8-sig", newline="")
    size = 0

    def lines() -> Iterator[str]:
        nonlocal size
        while line := stream.readline(_MAX_RECORD + 1):
            size += len(line)
            if size > _MAX_RECORD:
                raise _error("table_limit", "Preview supports 65,536 characters per row.", 413)
            if "\x00" in line:
                raise _error("table_format", "Choose a UTF-8 text table without null bytes.")
            yield line

    try:
        for record in csv.reader(lines(), delimiter=delimiter, strict=True):
            size = 0
            if record:
                yield record
    except (UnicodeError, csv.Error):
        raise _error("table_format", "Check UTF-8 encoding and quoted fields.") from None


def _preview(data: bytes, body: TableRequest) -> TablePreview:
    delimiter = "\t" if body.binding.name.lower().endswith(".tsv") else ","
    records = _records(data, delimiter)
    header = next(records, [])
    if len(header) > _MAX_COLUMNS or any(len(key) > _CELL for key in header):
        raise _error("table_limit", "Preview supports 256 columns and 256-character names.", 413)
    if not header or not all(key.strip() for key in header) or len(set(header)) != len(header):
        raise _error("table_header", "Choose a table with unique, nonempty column names.")
    if (set(body.columns) | set(body.numeric_columns)).difference(header):
        raise _error("table_column", "A selected column is missing. Review the table header.")
    columns = [TableColumn(name=key, numeric=True, missing=0) for key in header]
    rows: list[list[str]] = []
    total = 0
    clipped = False
    for total, row in enumerate(records, 1):
        if total > _MAX_ROWS:
            raise _error("table_limit", "Preview supports up to 20,000 data rows.", 413)
        if len(row) != len(header):
            raise _error("table_row", f"Data row {total} has the wrong number of columns.")
        if total <= _PREVIEW:
            clipped |= any(len(value) > _CELL for value in row)
            rows.append([value[:_CELL] for value in row])
        for column, value in zip(columns, row, strict=True):
            if not value.strip():
                column.missing += 1
            elif column.numeric:
                try:
                    column.numeric = "_" not in value and math.isfinite(float(value))
                except ValueError:
                    column.numeric = False
    if not total:
        raise _error("table_row", "Choose a table with at least one data row.")
    for column in columns:
        if column.missing == total:
            column.numeric = False
        if column.name in body.numeric_columns and not column.numeric:
            raise _error("table_numeric", "A selected column lacks usable finite numeric data.")
    warnings = []
    if clipped:
        warnings.append("Preview cells are limited to 256 characters. Input values are unchanged.")
    if any(column.missing for column in columns):
        warnings.append("Blank cells are present. The selected tool determines how to handle them.")
    return TablePreview(columns=columns, rows=rows, total=total, warnings=warnings)


def csv_router(settings: Settings, session_dependency: Callable[..., object]) -> APIRouter:
    router = APIRouter(prefix="/api/v1/projects/{project_id}/host/tables")

    @router.post("/export", status_code=201)
    def export(
        project_id: str, body: TableExport, session: Session = Depends(session_dependency)
    ) -> UploadBinding:
        _project(session, project_id)
        data = _properties(session, project_id, body)
        session.rollback()
        return _publish(settings, project_id, body.expected_revision, data)

    @router.post("/preview")
    def preview(
        project_id: str, body: TableRequest, session: Session = Depends(session_dependency)
    ) -> TablePreview:
        _project(session, project_id)
        session.rollback()
        return _preview(_read(settings, project_id, body.binding), body)

    return router
