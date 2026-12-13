"""Bounded lookup in the packaged, reproducible chemical component dictionary."""

from __future__ import annotations

import json
import re
import zlib
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from importlib.resources import files

CATALOG_SHA256 = "af9cee289d16a0e3b44c81e908c8004422cf25bf3180db8c8e2dbc771438a967"
CCD_MATCH_POLICY = "ccd-exact-instance-v1"
CATALOG_RELEASE = "2026-12-05"
_FORMAT = "wwpdb-ccd-nonpolymer-v1"
_MAX_COMPRESSED_RECORD = 64 * 1024
_MAX_EXPANDED_RECORD = 512 * 1024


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
def _catalog_index() -> tuple[dict[str, tuple[int, int]], int]:
    directory = files(__package__).joinpath("reference_data")
    try:
        raw = directory.joinpath("ccd-index.json").read_bytes()
        if sha256(raw).hexdigest() != CATALOG_SHA256:
            raise CcdCatalogError("The installed CCD index does not match its release checksum")
        index = json.loads(raw)
        if index["format"] != _FORMAT:
            raise CcdCatalogError("The installed CCD catalog format is unsupported")
        digest = sha256()
        with directory.joinpath("ccd-data.bin").open("rb") as payload:
            while chunk := payload.read(1024 * 1024):
                digest.update(chunk)
        if digest.hexdigest() != index["data_sha256"]:
            raise CcdCatalogError("The installed CCD data does not match its release checksum")
        entries = {code: (offset, size) for code, (offset, size) in index["entries"].items()}
        return entries, int(index["data_bytes"])
    except (OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        raise CcdCatalogError("The local CCD catalog is unavailable") from error


@lru_cache(maxsize=256)
def load_component(code: str) -> CcdComponent | None:
    """Read one released component without a network request."""
    if not re.fullmatch(r"[A-Z0-9]{1,5}", code):
        return None
    index, data_bytes = _catalog_index()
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
