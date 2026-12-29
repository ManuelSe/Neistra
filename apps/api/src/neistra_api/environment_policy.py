"""Operator-owned policy and offline release locks for isolated environments."""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import stat
from collections.abc import Iterator
from contextlib import contextmanager
from ipaddress import ip_address
from pathlib import Path
from typing import Annotated, BinaryIO, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
PackageId = Annotated[str, Field(max_length=128, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
PythonVersion = Annotated[str, Field(pattern=r"^3\.[1-9][0-9]?$")]
Permission = Literal["manage", "schedule"]


class _Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)


class EnvironmentPolicy(_Record):
    schema_version: int = Field(ge=1, le=1)
    mode: Literal["local", "personal_remote", "disabled"]
    permissions: tuple[Permission, ...] = ()
    token_sha256: Digest = Field(repr=False, exclude=True)
    catalog_sha256: Digest

    def authorize(
        self,
        *,
        token: str | None,
        peer: str | None,
        secure: bool,
        action: Permission = "manage",
    ) -> None:
        """Use the actual socket peer and transport, never browser assertions."""
        try:
            loopback = ip_address(peer or "").is_loopback
        except ValueError:
            raise PermissionError("Unknown management peer.") from None
        if (
            action not in self.permissions
            or self.mode == "disabled"
            or (self.mode == "local" and not loopback)
            or (self.mode == "personal_remote" and not secure)
            or not token
            or not re.fullmatch("[a-f0-9]{64}", token)
            or not secrets.compare_digest(
                hashlib.sha256(token.encode("ascii")).hexdigest(), self.token_sha256
            )
        ):
            raise PermissionError("Operator authorization required.")


class PackageSelection(_Record):
    """The only package selection fields accepted from the client."""

    catalog_sha256: Digest
    package_ids: tuple[PackageId, ...] = Field(min_length=1, max_length=256, strict=False)


def _minor(version: str) -> int:
    if not re.fullmatch(r"3\.[1-9][0-9]?", version):
        raise ValueError("Expected a Python 3 major.minor version.")
    return int(version.split(".")[1])


def _package_name(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name.lower().strip("_"))


# Conda aliases can depend on a distinct package with an underscore in its name.
LockedId = (
    PackageId | Annotated[str, Field(max_length=128, pattern=r"^conda-[a-z0-9]+([-_][a-z0-9]+)*$")]
)


class LockedPackage(_Record):
    package_id: LockedId
    kind: Literal["core", "plugin", "engine", "gui", "dependency"]
    version: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._+!]*$", max_length=96)
    revision: str | None = Field(default=None, pattern=r"^[0-9a-f]{40}$")
    artifact_type: Literal["wheel", "conda"]
    filename: str = Field(pattern=r"^[A-Za-z0-9_][A-Za-z0-9_.+!-]*$", max_length=240)
    sha256: Digest
    size: int = Field(gt=0, le=16 * 1024**3)
    python_min: PythonVersion
    python_max: PythonVersion
    qualification: Literal["tested", "unknown"]
    requires: tuple[LockedId, ...] = ()
    conflicts: tuple[LockedId, ...] = ()

    @model_validator(mode="after")
    def _check_identity(self) -> Self:
        if _minor(self.python_min) > _minor(self.python_max):
            raise ValueError("Invalid Python range.")
        if self.kind in {"core", "plugin", "gui"} and self.revision is None:
            raise ValueError("Expected an immutable producer revision.")
        if self.artifact_type == "wheel":
            pattern = r"([A-Za-z0-9_]+)-([^-]+)-(?:[0-9]\w*-)?[\w.]+-[\w.]+-[\w.]+\.whl"
        else:
            pattern = r"([A-Za-z0-9_.-]+)-([^-]+)-[\w.]+\.(?:conda|tar\.bz2)"
        match = re.fullmatch(pattern, self.filename)
        # Conda data packages and Python distributions may share a name.
        names: set[str] = set()
        if match:
            if "." in match[1] and not re.fullmatch(
                r"[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*", match[1]
            ):
                raise ValueError("Invalid dotted Conda name.")
            name = _package_name(match[1])
            names.add(name)
            if self.artifact_type == "conda" and self.kind == "dependency":
                names.add(f"conda-{name}")
                names.add(f"conda-{match[1]}")
        if (
            not match
            or self.package_id not in names
            or match[2] != self.version
            or ".." in self.filename
        ):
            raise ValueError("Artifact filename does not match the locked package.")
        return self


class EngineProfile(_Record):
    """An operator-reviewed preset, scoped to this catalog's platform and lock."""

    id: PackageId
    title: str = Field(max_length=96, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._()+-]*$")
    package_ids: tuple[PackageId, ...] = Field(min_length=1, max_length=256)
    tested_python: tuple[PythonVersion, ...] = Field(default=(), max_length=32)


class _Manifest(_Record):
    schema_version: int = Field(ge=1, le=1)
    platform: str = Field(pattern=r"^[a-z0-9]+-[a-z0-9_]+$", max_length=40)
    host_api_min: int = Field(ge=1)
    host_api_max: int = Field(ge=1)
    packages: tuple[LockedPackage, ...] = Field(min_length=1, max_length=4096)
    profiles: tuple[EngineProfile, ...] = Field(default=(), max_length=64)

    @model_validator(mode="after")
    def _check_lock(self) -> Self:
        ids = {p.package_id for p in self.packages}
        native_names: set[str] = set()
        identities: set[str] = set()
        for package in self.packages:
            if package.artifact_type != "conda":
                continue
            native = package.filename.rsplit("-", 2)[0].lower()
            identity = native if "_" in package.package_id else _package_name(native)
            if native in native_names or identity in identities:
                raise ValueError("Repeated Conda package.")
            native_names.add(native)
            identities.add(identity)
        if len(ids) != len(self.packages) or self.host_api_min > self.host_api_max:
            raise ValueError("Ambiguous package lock or invalid Host API range.")
        if sum(p.kind == "core" for p in self.packages) != 1:
            raise ValueError("A release must lock exactly one Core package.")
        for package in self.packages:
            if not ids.issuperset(package.requires) or not ids.issuperset(package.conflicts):
                raise ValueError("Unknown package reference in release lock.")
        if len({p.id for p in self.profiles}) != len(self.profiles):
            raise ValueError("Repeated engine profile.")
        for profile in self.profiles:
            packages = self._closure(profile.package_ids)
            if not any(p.kind == "engine" for p in packages):
                raise ValueError("An engine profile must include an engine.")
            lower = max(_minor(p.python_min) for p in packages)
            upper = min(_minor(p.python_max) for p in packages)
            if (
                lower > upper
                or len(set(profile.tested_python)) != len(profile.tested_python)
                or any(not lower <= _minor(v) <= upper for v in profile.tested_python)
            ):
                raise ValueError("Inconsistent Python qualification for engine profile.")
        return self

    def _closure(self, package_ids: tuple[str, ...]) -> tuple[LockedPackage, ...]:
        index = {p.package_id: p for p in self.packages}
        selected = set(package_ids)
        if len(selected) != len(package_ids) or not selected.issubset(index):
            raise ValueError("Duplicate or unknown package ID.")
        if any(index[key].kind == "dependency" for key in selected):
            raise ValueError("Dependencies cannot be selected directly.")
        selected.update(p.package_id for p in self.packages if p.kind == "core")
        pending = list(selected)
        while pending:
            package = index[pending.pop()]
            for dependency in package.requires:
                if dependency not in selected:
                    selected.add(dependency)
                    pending.append(dependency)
        result = tuple(p for p in self.packages if p.package_id in selected)
        for package in result:
            if not selected.isdisjoint(package.conflicts):
                raise ValueError(f"Conflicting package selection for {package.package_id}.")
        return result


class ReleaseCatalog(_Manifest):
    catalog_sha256: Digest

    def select(
        self, selection: PackageSelection, *, platform: str, python: str, host_api: int
    ) -> tuple[LockedPackage, ...]:
        if selection.catalog_sha256 != self.catalog_sha256:
            raise ValueError("Catalog changed. Review packages again.")
        if platform != self.platform or not self.host_api_min <= host_api <= self.host_api_max:
            raise ValueError("Unsupported release platform or Host API.")
        minor = _minor(python)
        result = self._closure(selection.package_ids)
        for package in result:
            if not _minor(package.python_min) <= minor <= _minor(package.python_max):
                raise ValueError(f"Unsupported Python version for {package.package_id}.")
        return result


def _trusted_directory(directory: Path) -> None:
    if not directory.is_absolute() or directory.resolve(strict=True) != directory:
        raise ValueError("Expected an absolute directory without redirects.")
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or directory.is_junction():
        raise ValueError("Expected a directory.")
    _check_owner(info)


def _check_owner(info: os.stat_result) -> None:
    if os.name == "posix" and (info.st_uid not in {0, os.geteuid()} or info.st_mode & 0o022):
        raise PermissionError("Expected operator-controlled storage.")


@contextmanager
def _source(path: Path) -> Iterator[BinaryIO]:
    info = path.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_nlink != 1
        or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise ValueError("Expected a regular, unlinked release file.")
    _check_owner(info)
    with path.open("rb") as stream:
        if not os.path.samestat(info, os.fstat(stream.fileno())):
            raise ValueError("Release file changed.")
        yield stream


def _read(path: Path, limit: int) -> bytes:
    _trusted_directory(path.parent)
    with _source(path) as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Release configuration exceeds size limit.")
    return data


def _unique(items: list[tuple[str, object]]) -> dict[str, object]:
    record = dict(items)
    if len(record) != len(items):
        raise ValueError("Duplicate release configuration field.")
    return record


def _parse[T: _Record](model: type[T], data: bytes) -> T:
    try:
        # Pydantic accepts repeated JSON keys by default.
        json.loads(data, object_pairs_hook=_unique)
        return model.model_validate_json(data)
    except (ValueError, RecursionError):
        raise ValueError(f"Invalid {model.__name__.lstrip('_')} configuration.") from None


def load_policy(directory: Path) -> EnvironmentPolicy:
    return _parse(EnvironmentPolicy, _read(directory / "policy.json", 8192))


def load_catalog(directory: Path, policy: EnvironmentPolicy) -> ReleaseCatalog:
    data = _read(directory / "catalog.json", 4 * 1024**2)
    digest = hashlib.sha256(data).hexdigest()
    if digest != policy.catalog_sha256:
        raise ValueError("Release catalog integrity check failed.")
    manifest = _parse(_Manifest, data)
    return ReleaseCatalog(catalog_sha256=digest, **manifest.model_dump())


def stage_artifact(directory: Path, package: LockedPackage, destination: Path) -> Path:
    """Copy a selected lock into a private unpublished transaction directory."""
    _trusted_directory(directory)
    _trusted_directory(directory / "artifacts")
    _trusted_directory(destination)
    target = destination / package.filename
    digest = hashlib.sha256()
    remaining = package.size
    with _source(directory / "artifacts" / package.filename) as source:
        if os.fstat(source.fileno()).st_size != remaining:
            raise ValueError("Artifact size check failed.")
        output = target.open("xb")
        try:
            with output:
                while chunk := source.read(min(1024**2, remaining + 1)):
                    remaining -= len(chunk)
                    if remaining < 0:
                        raise ValueError("Artifact grew during verification.")
                    output.write(chunk)
                    digest.update(chunk)
                if remaining or digest.hexdigest() != package.sha256:
                    raise ValueError("Artifact integrity check failed.")
        except BaseException:
            target.unlink(missing_ok=True)
            raise
    return target
