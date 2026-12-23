"""Schema 7 wraps a bounded project archive and streams only managed sources."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import struct
import zipfile
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from typing import IO, BinaryIO, Literal, cast

from neistra_core.molecular import NormalizedStructureV1
from pydantic import Field, model_validator
from uuid6 import uuid7

from neistra_api.archive_service import (
    ArchiveBuildInput,
    ArchiveLimits,
    ArchiveValidationError,
    ManifestModel,
    PreparedArchive,
    _validate_member,
    build_project_archive,
    read_project_archive,
)
from neistra_api.settings import Settings
from neistra_api.trajectory_presentation import PlaybackSettings
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_types import TrajectoryDescriptor, TrajectorySource, recording_receipt

_MARKER = "trajectory/manifest.json"
_PROJECT = "project.zip"
_RECEIPT = "application/vnd.neistra.trajectory+json"
_MAX_ARCHIVE = 1024**4
_CHUNK = 1024**2
Cancel = Callable[[], bool] | None
Descriptors = dict[str, TrajectoryDescriptor]


class TrajectoryManifest(ManifestModel):
    schema_version: Literal[7] = 7
    project_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    entries: Descriptors = Field(min_length=1)
    presentations: dict[str, PlaybackSettings] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_presentations(self) -> TrajectoryManifest:
        for entry, playback in self.presentations.items():
            if entry not in self.entries:
                raise ValueError("Unknown trajectory in playback settings")
            playback.validate_for(self.entries[entry])
        return self


def _invalid(message: str) -> ArchiveValidationError:
    return ArchiveValidationError("invalid_trajectory_archive", message)


def check_cancelled(cancelled: Cancel) -> None:
    if cancelled and cancelled():
        raise ArchiveValidationError(
            "archive_cancelled", "Archive transfer cancelled.", status_code=499
        )


@contextmanager
def _input(path: Path | IO[bytes]) -> Iterator[IO[bytes]]:
    if isinstance(path, Path):
        with path.open("rb") as stream:
            yield stream
    else:
        position = path.tell()
        try:
            path.seek(0)
            yield path
        finally:
            path.seek(position)


def is_trajectory_archive(path: Path | IO[bytes]) -> bool:
    # Inspect the marker without loading a potentially huge ZIP directory.
    with _input(path) as stream:
        header = stream.read(30)
        return (
            header.startswith(b"PK\x03\x04")
            and len(header) == 30
            and int.from_bytes(header[26:28], "little") == len(_MARKER)
            and stream.read(len(_MARKER)) == _MARKER.encode()
        )


def validate_entries(project: PreparedArchive | ArchiveBuildInput, entries: Descriptors) -> None:
    receipts = {f.path for f in project.manifest.files if f.media_type == _RECEIPT}
    bound = {e.id for e in project.manifest.entries if e.original_file in receipts}
    if bound != entries.keys():
        raise _invalid("Trajectory entries must match their original recording receipts.")
    for entry in project.manifest.entries:
        descriptor = entries.get(entry.id)
        if descriptor is None:
            continue
        if (
            not entry.locked
            or not entry.current_file
            or not entry.original_file
            or entry.source_format is not None
            or entry.atom_count != descriptor.atom_count
            or any(i != atom for i, atom in enumerate(entry.atom_ids, 1))
        ):
            raise _invalid("Trajectory atom identity or read-only state is inconsistent.")
        expected = recording_receipt(descriptor)
        payload = project.contents[entry.original_file]
        if len(payload) > _CHUNK or json.loads(payload) != expected:
            raise _invalid("Recording receipt does not match the declared trajectory.")


def _validate_copies(
    project: PreparedArchive,
    entries: Descriptors,
    store: TrajectoryStore,
    cancelled: Cancel,
) -> None:
    from neistra_api.trajectory_publication import inspect_pair, validate_recording

    for entry in project.manifest.entries:
        descriptor = entries.get(entry.id)
        if descriptor is None:
            continue
        if len(descriptor.segments) != 1:
            raise _invalid("Multiple segments require a validated timeline.")
        if any(source.mode == "link" for source in descriptor.sources):
            # No grant survives transport. Verify against the first frame on relink.
            continue
        if not entry.current_file:
            raise _invalid("Missing trajectory reference frame.")
        observed, structure = inspect_pair(
            store,
            descriptor.topology,
            descriptor.segments[0],
            lambda done, total: check_cancelled(cancelled),
        )
        if not descriptor.same_recording(observed):
            raise _invalid("Recording metadata differs from managed sources.")
        existing = NormalizedStructureV1.from_bytes(project.contents[entry.current_file])
        validate_recording(existing, structure)


def _sources(entries: Descriptors) -> dict[str, TrajectorySource]:
    sources: dict[str, TrajectorySource] = {}
    for descriptor in entries.values():
        for source in descriptor.sources:
            if sources.setdefault(source.id, source) != source:
                raise _invalid("Conflicting source identities.")
    return sources


def _member(source: TrajectorySource) -> str:
    return "sources/" + source.id


def _check_space(folder: Path, required: int) -> None:
    if shutil.disk_usage(folder).free < required:
        raise ArchiveValidationError("archive_space", "Insufficient free space.", status_code=507)


def _copy(src: IO[bytes], dst: IO[bytes], source: TrajectorySource, cancelled: Cancel) -> None:
    digest = hashlib.sha256()
    remaining = source.size
    while remaining:
        check_cancelled(cancelled)
        chunk = src.read(min(_CHUNK, remaining))
        if not chunk:
            raise _invalid("Truncated managed source.")
        digest.update(chunk)
        dst.write(chunk)
        remaining -= len(chunk)
    if src.read(1) or digest.hexdigest() != source.sha256:
        raise _invalid("Managed source content failed verification.")


def write_archive(
    path: Path,
    project: ArchiveBuildInput,
    entries: Descriptors,
    settings: Settings,
    cancelled: Cancel = None,
    presentations: dict[str, PlaybackSettings] | None = None,
) -> None:
    check_cancelled(cancelled)
    validate_entries(project, entries)
    limits = ArchiveLimits.from_settings(settings)
    copies = [s for s in _sources(entries).values() if s.mode == "copy"]
    if len(copies) + 2 > limits.max_members:
        raise _invalid("Too many managed source members.")
    inner = build_project_archive(project)
    if len(inner) > limits.max_archive_bytes:
        raise _invalid("The ordinary project data exceeds the project archive limit.")
    envelope = (
        TrajectoryManifest(
            project_sha256=hashlib.sha256(inner).hexdigest(),
            entries=entries,
            presentations=presentations or {},
        )
        .model_dump_json()
        .encode()
    )
    if len(envelope) > limits.max_manifest_bytes:
        raise _invalid("Trajectory manifest exceeds the metadata limit.")
    estimated = len(inner) + len(envelope) + sum(s.size for s in copies) + 512 * (3 + len(copies))
    if estimated > _MAX_ARCHIVE:
        raise _invalid("Trajectory archive exceeds 1 TiB.")
    _check_space(path.parent, estimated)
    with ExitStack() as cleanup:
        stream = path.open("xb")
        cleanup.callback(path.unlink, missing_ok=True)
        with stream, zipfile.ZipFile(stream, "w", allowZip64=True) as archive:
            archive.writestr(_MARKER, envelope)
            archive.writestr(_PROJECT, inner)
            for source in copies:
                try:
                    original = TrajectoryStore(settings).resolve(source)
                except ValueError as exc:
                    raise _invalid(
                        "Managed source missing or changed. Locate the file and retry."
                    ) from exc
                with (
                    original.open("rb") as src,
                    archive.open(_member(source), "w", force_zip64=True) as dst,
                ):
                    _copy(src, dst, source, cancelled)
        check_cancelled(cancelled)
        cleanup.pop_all()


def _check_directory(path: Path | IO[bytes], limits: ArchiveLimits) -> None:
    # ZipFile materializes its central directory before infolist() is available.
    # Require the comment-free, single-disk layout written by this application.
    with _input(path) as stream:
        size = stream.seek(0, os.SEEK_END)
        if not 98 <= size <= _MAX_ARCHIVE or not is_trajectory_archive(stream):
            raise _invalid("Invalid trajectory ZIP size or marker.")
        stream.seek(-98, os.SEEK_END)
        tail = stream.read()
    if tail[-22:-18] != b"PK\x05\x06" or tail[-2:] != b"\0\0":
        raise _invalid("Missing trajectory ZIP footer.")
    count, length = struct.unpack_from("<HI", tail, 86)
    if tail[-42:-38] == b"PK\x06\x07":
        if tail[:4] != b"PK\x06\x06":
            raise _invalid("Invalid ZIP64 footer.")
        count, length = struct.unpack_from("<QQ", tail, 32)
    if not 2 <= count <= limits.max_members or length > 512 * limits.max_members:
        raise _invalid("Trajectory ZIP directory exceeds limits.")


@contextmanager
def restore_archive(
    path: Path | IO[bytes],
    settings: Settings,
    cancelled: Cancel = None,
) -> Iterator[tuple[PreparedArchive, Descriptors, dict[str, PlaybackSettings], Callable[[], None]]]:
    """Keep newly allocated copies only after the importing transaction commits."""
    limits = ArchiveLimits.from_settings(settings)
    check_cancelled(cancelled)
    _check_directory(path, limits)
    store = TrajectoryStore(settings)
    with ExitStack() as staged:
        try:
            with _input(path) as stream, zipfile.ZipFile(stream) as archive:
                infos = archive.infolist()
                names = {item.filename for item in infos}
                if len(names) != len(infos) or len(infos) > limits.max_members:
                    raise _invalid("Duplicate or excessive trajectory members.")
                for item in infos:
                    _validate_member(item, limits)
                    if (
                        item.compress_type != zipfile.ZIP_STORED
                        or item.file_size != item.compress_size
                        or item.orig_filename != item.filename
                    ):
                        raise _invalid("Expected stored regular trajectory members.")
                if (
                    archive.getinfo(_MARKER).file_size > limits.max_manifest_bytes
                    or archive.getinfo(_PROJECT).file_size > limits.max_archive_bytes
                ):
                    raise _invalid("Project or manifest exceeds its ordinary size limit.")
                manifest = TrajectoryManifest.model_validate_json(archive.read(_MARKER))
                sources = _sources(manifest.entries)
                copies = [s for s in sources.values() if s.mode == "copy"]
                if names != {_PROJECT, _MARKER, *map(_member, copies)}:
                    raise _invalid("Missing or undeclared trajectory members.")
                inner = archive.read(_PROJECT)
                if hashlib.sha256(inner).hexdigest() != manifest.project_sha256:
                    raise _invalid("Project checksum mismatch.")
                project = read_project_archive(inner, limits)
                validate_entries(project, manifest.entries)
                _check_space(settings.data_dir, sum(s.size for s in copies) + len(inner))
                # Never import an existing local grant or follow an archived path.
                fresh = {
                    key: source.model_copy(update={"id": str(uuid7())})
                    for key, source in sources.items()
                }
                for source in copies:
                    if archive.getinfo(_member(source)).file_size != source.size:
                        raise _invalid("Managed source size mismatch.")
                    with archive.open(_member(source)) as src:
                        restored = store.copy(
                            cast(BinaryIO, src),
                            source.name,
                            source.size,
                            lambda done, total: check_cancelled(cancelled),
                        )
                        staged.callback(store.discard, restored)
                        if restored.sha256 != source.sha256:
                            raise _invalid("Managed source content failed verification.")
                        fresh[source.id] = restored
                entries = {
                    key: item.model_copy(
                        update={
                            "topology": fresh[item.topology.id],
                            "segments": tuple(fresh[s.id] for s in item.segments),
                        }
                    )
                    for key, item in manifest.entries.items()
                }
                _validate_copies(project, entries, store, cancelled)
        except ArchiveValidationError:
            raise
        except (KeyError, ValueError, zipfile.BadZipFile, NotImplementedError, EOFError) as exc:
            raise _invalid("Invalid trajectory ZIP, descriptor or checksum.") from exc
        check_cancelled(cancelled)

        def committed() -> None:
            staged.pop_all()
            for item in copies:
                store.publish(fresh[item.id])

        yield project, entries, manifest.presentations, committed
