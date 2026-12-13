"""Compile the pinned wwPDB component dictionary into bounded lookup records."""

from __future__ import annotations

import argparse
import gzip
import json
import re
import zlib
from collections.abc import Iterator
from hashlib import file_digest
from pathlib import Path
from typing import Any

import gemmi

SOURCE_SHA256 = "157c746c966139b6458e2679e81a56e1e128f6dbdc247a4280bc328fcbc50238"
FORMAT = "wwpdb-ccd-nonpolymer-v1"
ORDERS = {"SING": 1.0, "DOUB": 2.0, "TRIP": 3.0, "AROM": 1.5}


def blocks(source: Path) -> Iterator[str]:
    with gzip.open(source, "rt", encoding="utf-8") as handle:
        active: list[str] = []
        text_field = False
        for line in handle:
            if not text_field and line.startswith("data_") and active:
                yield "".join(active)
                active = []
            if line.startswith(";"):
                text_field = not text_field
            if active or line.startswith("data_"):
                active.append(line)
        if active:
            yield "".join(active)


def component(block: Any) -> list[Any] | None:
    def value(tag: str) -> str:
        return str(gemmi.cif.as_string(block.find_value(f"_chem_comp.{tag}") or ""))

    code = value("id")
    if (
        not re.fullmatch(r"[A-Z0-9]{1,5}", code)
        or value("type").upper() != "NON-POLYMER"
        or value("pdbx_release_status") != "REL"
    ):
        return None
    atom_rows = block.find("_chem_comp_atom.", [
        "atom_id", "type_symbol", "charge", "pdbx_aromatic_flag", "pdbx_stereo_config",
        "alt_atom_id",
    ])
    bond_rows = block.find("_chem_comp_bond.", [
        "atom_id_1", "atom_id_2", "value_order", "pdbx_aromatic_flag", "pdbx_stereo_config",
    ])
    if not 2 <= len(atom_rows) <= 1024 or not 1 <= len(bond_rows) <= 4096:
        return None
    atoms = []
    for row in atom_rows:
        name, element, charge, aromatic, stereo, alternate = map(gemmi.cif.as_string, row)
        if not (
            name and len(name) <= 16 and re.fullmatch(r"[A-Za-z]{1,2}", element)
            and re.fullmatch(r"[+-]?\d{1,2}", charge)
            and aromatic in {"Y", "N"} and stereo in {"N", "R", "S"}
        ):
            return None
        alias = alternate if alternate and alternate != name and len(alternate) <= 16 else None
        atoms.append([name, element.capitalize(), int(charge), aromatic == "Y", stereo, alias])
    names = {a[0] for a in atoms}
    if len(names) != len(atoms) or sum(atom[1] != "H" for atom in atoms) < 2:
        return None
    bonds = []
    for row in bond_rows:
        first, second, order, aromatic, stereo = map(gemmi.cif.as_string, row)
        if not (first != second and first in names and second in names and order in ORDERS
                and aromatic in {"Y", "N"} and stereo in {"N", "E", "Z"}):
            return None
        first, second = sorted((first, second))
        bonds.append([first, second, ORDERS[order], aromatic == "Y", stereo])
    if len({tuple(row[:2]) for row in bonds}) != len(bonds):
        return None
    return [code, value("pdbx_modified_date"), sorted(atoms), sorted(bonds)]


def build(source: Path, destination: Path) -> None:
    with source.open("rb") as handle:
        if file_digest(handle, "sha256").hexdigest() != SOURCE_SHA256:
            raise ValueError("The compressed source must match the pinned CCD snapshot")
    destination.mkdir(parents=True, exist_ok=True)
    entries = {}
    payload_path = destination / "ccd-data.bin"
    with payload_path.open("xb") as payload:
        for raw in blocks(source):
            data = component(gemmi.cif.read_string(raw).sole_block())
            if data is None:
                continue
            code = data[0]
            if code in entries:
                raise ValueError(f"Duplicate CCD component {code}")
            record = zlib.compress(json.dumps(data, separators=(",", ":")).encode("ascii"), level=9)
            entries[code] = [payload.tell(), len(record)]
            payload.write(record)
    with payload_path.open("rb") as handle:
        data_sha = file_digest(handle, "sha256").hexdigest()
    manifest = {"format": FORMAT, "source_sha256": SOURCE_SHA256, "data_sha256": data_sha,
                "data_bytes": payload_path.stat().st_size, "entries": entries}
    encoded = (json.dumps(manifest, separators=(",", ":"), sort_keys=True) + "\n").encode("ascii")
    with (destination / "ccd-index.json").open("xb") as handle:
        handle.write(encoded)
    print(f"{len(entries):,} components, {payload_path.stat().st_size:,} data bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    build(args.source, args.destination)
