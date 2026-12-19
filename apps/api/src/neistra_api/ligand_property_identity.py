"""Conservative raw-source proof locators; no molecular interpretation occurs here."""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

from neistra_core.ligand_properties.registry import (
    CCD_DESCRIPTOR_POLICY,
    CCD_FORMATS,
    IMPLEMENTATION_VERSION,
    LIBRARY_VERSION,
    POLICY_VERSION,
)
from neistra_core.ligands.ccd_catalog import CATALOG_SHA256, CCD_MATCH_POLICY, PREPARED_POLICY

MAX_CAPTURE_ENVELOPE_BYTES = 96 * 1024 * 1024

RAW_PROOF_VERSION = "ligand-property-raw-source-proof-v2"


def _coordinate(value: Any) -> None:
    if not isinstance(value, list) or len(value) != 3:
        raise ValueError("A coordinate must contain exactly three finite numbers")
    try:
        if any(type(number) not in {int, float} or not math.isfinite(number) for number in value):
            raise ValueError("Coordinates must contain finite numbers")
    except OverflowError as error:
        raise ValueError("Coordinate magnitude is unsupported") from error


def raw_source_fingerprint(
    structure: dict[str, Any],
    atom_ids: list[int] | tuple[int, ...],
    original_identity: dict[str, Any] | None,
) -> str:
    """Locate a previously child-qualified proof for the relevant source evidence.

    Keep noncoordinate data for all sources and current ligand geometry where
    reference matching can depend on it. This digest cannot qualify chemistry.
    """
    if not isinstance(structure, dict) or structure.get("schema_version") != 1:
        raise ValueError("Unsupported normalized source for property proof")
    atoms, conformers = structure.get("atoms"), structure.get("conformers")
    if not isinstance(atoms, list) or not isinstance(conformers, list):
        raise ValueError("Property proof requires complete normalized arrays")
    if not atom_ids or any(type(value) is not int or value < 1 for value in atom_ids):
        raise ValueError("Property proof requires exact positive membership")
    if list(atom_ids) != sorted(set(atom_ids)):
        raise ValueError("Property proof membership must be canonical")
    stripped_atoms = []
    for atom in atoms:
        if not isinstance(atom, dict):
            raise ValueError("Malformed normalized atom")
        _coordinate(atom.get("coordinates"))
        stripped_atoms.append({key: value for key, value in atom.items() if key != "coordinates"})
    stripped_conformers = []
    for conformer in conformers:
        if not isinstance(conformer, dict):
            raise ValueError("Malformed normalized conformer")
        coordinates = conformer.get("coordinates")
        if not isinstance(coordinates, list) or len(coordinates) != len(atoms):
            raise ValueError("Conformer coordinates do not cover the normalized atoms")
        for coordinate in coordinates:
            _coordinate(coordinate)
        stripped_conformers.append(
            {key: value for key, value in conformer.items() if key != "coordinates"}
        )
    original = None
    if original_identity is not None:
        digest, size = original_identity.get("sha256"), original_identity.get("size")
        if (
            not isinstance(digest, str)
            or not re.fullmatch(r"[0-9a-f]{64}", digest)
            or type(size) is not int
            or size < 0
        ):
            raise ValueError("Original proof identity is malformed")
        original = {"sha256": digest, "size": size}
    retained = {**structure, "atoms": stripped_atoms, "conformers": stripped_conformers}
    payload: list[object] = [
        RAW_PROOF_VERSION,
        retained,
        list(atom_ids),
        original,
        IMPLEMENTATION_VERSION,
        POLICY_VERSION,
        LIBRARY_VERSION,
    ]
    source = structure.get("source")
    selected = set(atom_ids)
    # Explicit free graphs remain coordinate independent. Local inference,
    # changing stereo and attachment cuts additionally depend on geometry.
    bonds = structure.get("bonds", [])
    if not isinstance(bonds, list) or any(not isinstance(b, dict) for b in bonds):
        raise ValueError("Malformed bond inventory")
    endpoints = {
        i for b in bonds
        if b.get("atom_1_id") in selected or b.get("atom_2_id") in selected
        for i in (b.get("atom_1_id"), b.get("atom_2_id"))
    }
    if (
        (isinstance(source, dict) and str(source.get("format", "")).lower() in CCD_FORMATS)
        or endpoints - selected
        or any(a.get("formal_charge") is None for a in atoms if a.get("id") in selected)
        or any(b.get("order") is None for b in bonds if b.get("atom_1_id") in selected)
        or any("stereo" in a.get("inferred_fields", []) for a in atoms if a.get("id") in selected)
    ):
        selected.update(endpoints)
        indices = [index for index, atom in enumerate(atoms) if atom.get("id") in selected]
        payload.append([
            CCD_DESCRIPTOR_POLICY,
            CCD_MATCH_POLICY,
            PREPARED_POLICY,
            CATALOG_SHA256,
            [atoms[index]["coordinates"] for index in indices],
            [[item["coordinates"][index] for index in indices] for item in conformers],
        ])
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    ).hexdigest()
