"""Bounded lookup in the packaged, reproducible chemical component dictionary."""

from __future__ import annotations

import json
import re
import zlib
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from importlib.resources import files
from pathlib import Path
from threading import Lock

CATALOG_SHA256 = "af9cee289d16a0e3b44c81e908c8004422cf25bf3180db8c8e2dbc771438a967"
CCD_MATCH_POLICY = "ccd-exact-instance-v1"
PREPARED_POLICY = "prepared-phosphate-instance-v2"
CCD_CATALOG_UNAVAILABLE = "ccd_catalog_unavailable"
CATALOG_RELEASE = "2026-12-05"
_FORMAT = "wwpdb-ccd-nonpolymer-v1"
_MAX_INDEX_BYTES = 2 * 1024 * 1024
_MAX_COMPRESSED_RECORD = 64 * 1024
_MAX_EXPANDED_RECORD = 512 * 1024
_INDEX_LOCK = Lock()


class CcdCatalogError(ValueError):
    """The installed catalog could not provide verified reference chemistry."""


@dataclass(frozen=True)
class CcdAtom:
    name: str
    element: str
    charge: int
    aromatic: bool
    stereo: str
    alternate_name: str | None


@dataclass(frozen=True)
class CcdBond:
    first: str
    second: str
    order: float
    aromatic: bool
    stereo: str


@dataclass(frozen=True)
class CcdComponent:
    code: str
    revision: str
    atoms: tuple[CcdAtom, ...]
    bonds: tuple[CcdBond, ...]


@lru_cache(maxsize=1)
def _catalog_index() -> tuple[dict[str, tuple[int, int]], int] | str:
    # The packaged input is immutable for a worker. Retain the failure as well
    # so a damaged catalog is checked once even in a many-ligand analysis.
    try:
        directory = files(__package__).joinpath("reference_data")
        with directory.joinpath("ccd-index.json").open("rb") as manifest:
            raw = manifest.read(_MAX_INDEX_BYTES + 1)
        if len(raw) > _MAX_INDEX_BYTES or sha256(raw).hexdigest() != CATALOG_SHA256:
            return "The installed CCD index does not match its release checksum"
        index = json.loads(raw)
        if index["format"] != _FORMAT:
            return "The installed CCD catalog format is unsupported"
        path = directory.joinpath("ccd-data.bin")
        expected_size = int(index["data_bytes"])
        if isinstance(path, Path) and path.stat().st_size != expected_size:
            return "The installed CCD payload does not match its release size"
        digest = sha256()
        with path.open("rb") as payload:
            remaining = expected_size
            while remaining:
                chunk = payload.read(min(remaining, 1024 * 1024))
                if not chunk:
                    return "The installed CCD payload does not match its release size"
                digest.update(chunk)
                remaining -= len(chunk)
            if payload.read(1):
                return "The installed CCD payload does not match its release size"
        if digest.hexdigest() != index["data_sha256"]:
            return "The installed CCD data does not match its release checksum"
        entries = {code: (offset, size) for code, (offset, size) in index["entries"].items()}
        return entries, expected_size
    except (OSError, KeyError, TypeError, ValueError):
        return "The local CCD catalog is unavailable"


@lru_cache(maxsize=256)
def load_component(code: str) -> CcdComponent | None:
    """Read one released component without a network request."""
    if not re.fullmatch(r"[A-Z0-9]{1,5}", code):
        return None
    with _INDEX_LOCK:
        verified = _catalog_index()
    if isinstance(verified, str):
        raise CcdCatalogError(verified)
    index, data_bytes = verified
    address = index.get(code)
    if address is None:
        return None
    offset, size = address
    if not (offset >= 0 and 0 < size <= _MAX_COMPRESSED_RECORD and offset + size <= data_bytes):
        raise CcdCatalogError("The installed CCD record exceeds its lookup bounds")
    path = files(__package__).joinpath("reference_data", "ccd-data.bin")
    try:
        with path.open("rb") as source:
            source.seek(offset)
            raw = source.read(size)
        inflater = zlib.decompressobj()
        payload = inflater.decompress(raw, _MAX_EXPANDED_RECORD + 1)
        if not inflater.eof or inflater.unused_data or len(payload) > _MAX_EXPANDED_RECORD:
            raise CcdCatalogError("The installed CCD record could not be read in bounds")
        component, revision, atoms, bonds = json.loads(payload)
        if component != code:
            raise CcdCatalogError("The installed CCD record has a mismatched identity")
        return CcdComponent(
            code, revision or CATALOG_RELEASE, tuple(CcdAtom(*row) for row in atoms),
            tuple(CcdBond(*row) for row in bonds),
        )
    except (OSError, TypeError, zlib.error, json.JSONDecodeError) as error:
        raise CcdCatalogError("The installed CCD component is unavailable") from error
