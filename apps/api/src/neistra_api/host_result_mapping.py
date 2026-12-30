"""Check producer-supplied atom correspondences against retained result bytes."""

from __future__ import annotations

import io
import json
import math
import re
from typing import Any

from rdkit import Chem

from .environment_policy import _unique
from .host_adapter import HostError, Payload
from .host_atom_map import _serials
from .host_catalog import _fingerprint
from .host_runs import Run
from .host_tables import _output, _read
from .settings import Settings


def _index(value: object) -> int:
    if type(value) is not int or not 0 <= value < 2**31:
        raise ValueError
    return value


def _pairs(raw: object) -> dict[int, int]:
    if not isinstance(raw, dict) or not raw or len(raw) > 100000:
        raise ValueError
    if any(not re.fullmatch(r"0|[1-9][0-9]{0,8}", k) for k in raw):
        raise ValueError
    result = {int(k): _index(v) for k, v in raw.items()}
    if len(set(result.values())) != len(result):
        raise ValueError
    return result


def _resolve(
    settings: Settings, run: Run, digest: str, fmt: str, *, name: str | None = None
) -> tuple[str, bytes]:
    matches = [
        (i, row)
        for i, row in enumerate(run.rows)
        if row.get("kind") == "artifact"
        and row.get("available")
        and row.get("suffix") == "." + fmt
        and row["record"]["sha256"] == digest
        and (name is None or name == row["name"])
    ]
    ((index, row),) = matches
    if fmt != "json" and not _output(run, index, fmt, "structure"):
        raise ValueError
    return row["name"], _read(settings, row)


def _check_ligand(
    pdb: bytes, sdf: bytes, serials: dict[int, int], ligand: dict[int, int], *, pocket: bool
) -> dict[int, str]:
    elements = _serials(pdb)
    if set(elements) != set(serials.values()) or not set(ligand) <= set(serials):
        raise ValueError
    coordinates = {}
    for line in pdb.splitlines():
        if line.startswith((b"ATOM  ", b"HETATM")):
            values = tuple(float(line[i : i + 8]) for i in (30, 38, 46))
            if line[16:17].strip() or not all(map(math.isfinite, values)):
                raise ValueError
            coordinates[int(line[6:11])] = values
    (mol,) = Chem.ForwardSDMolSupplier(
        io.BytesIO(sdf), sanitize=False, removeHs=False, strictParsing=True
    )
    if (
        mol is None
        or not mol.GetConformer().Is3D()
        or set(ligand.values()) != set(range(mol.GetNumAtoms()))
    ):
        raise ValueError
    conformer = mol.GetConformer()
    for source, target in ligand.items():
        serial = serials[source]
        if elements[serial] != mol.GetAtomWithIdx(target).GetSymbol():
            raise ValueError
        a = coordinates[serial]
        b = tuple(conformer.GetAtomPosition(target))
        if not all(map(math.isfinite, b)):
            raise ValueError
        # Pocket records use the producer's 0.002 Å Euclidean check. For an
        # export of the same coordinates, bound rounding on each axis.
        if pocket:
            if math.dist(a, b) > 0.002:
                raise ValueError
        elif any(abs(x - y) > 0.00055 + 1e-10 for x, y in zip(a, b, strict=True)):
            raise ValueError
    return elements


def _version(data: Payload, key: str, expected: int = 1) -> None:
    if _index(data[key]) != expected:
        raise ValueError


def _pocket(
    settings: Settings, run: Run, data: Payload
) -> tuple[dict[int, int], dict[int, int], str, str, Payload]:
    _version(data, "version")
    record = data["selection"]
    _version(record, "schema_version", 2)
    selection = record["selection"]
    if data["unit"] != "angstrom" or record["role"] != "pocket_hydrated":
        raise ValueError
    if not run.archived:
        inputs = {
            name: [entry["asset"]["sha256"] for entry in entries]
            for name, entries in run.snapshot["inputs"].items()
            if entries and "asset" in entries[0]
        }
        if (
            data["job"] != run.job
            or not run.job
            or inputs != data["inputs"]
            or _fingerprint(data["review"]) != _fingerprint(run.snapshot["readiness"]["producer"])
        ):
            raise ValueError
    files = data["files"]
    if not isinstance(files, dict) or len(files) != 3:
        raise ValueError
    complex_digest = record["complex_sha256"]
    ligand_digest = record["ligand_sha256"]
    if complex_digest not in files.values() or ligand_digest not in files.values():
        raise ValueError
    (key,) = [k for k, v in files.items() if v not in (complex_digest, ligand_digest)]
    _, raw = _resolve(settings, run, files[key], "json", name=key)
    if _fingerprint(json.loads(raw, object_pairs_hook=_unique)) != _fingerprint(record):
        raise ValueError
    structure = record["structure"]
    serials = _pairs(structure["export_atoms"])
    ligand = _pairs(record["ligand_atom_mapping"])
    for indices, expected in [
        (selection["ligand_atom_indices"], ligand),
        (selection["selected_atom_indices"], serials),
    ]:
        if (
            not isinstance(indices, list)
            or len(indices) != len(expected)
            or set(map(_index, indices)) != set(expected)
        ):
            raise ValueError
    radius = selection["sphere"]["radius_angstrom"]
    if type(radius) not in (float, int) or not math.isfinite(radius) or radius <= 0:
        raise ValueError
    details = dict(frame=_index(structure["source_frame"]), radius=radius)
    return serials, ligand, complex_digest, ligand_digest, details


def _export(
    settings: Settings, run: Run, data: Payload, pdb: bytes
) -> tuple[dict[int, int], dict[int, int], list[int | None], int | None]:
    _version(data, "schema_version")
    if (
        data["pdb_coordinate_precision_angstrom"] != 0.001
        or data["sdf_coordinate_precision_angstrom"] != 0.0001
    ):
        raise ValueError
    serials = _pairs(data["prepared_to_pdb_serial"])
    ligand = _pairs(data["ligand_atom_mapping"])
    indices = data["input_atom_indices"]
    if not isinstance(indices, list) or set(serials) != set(range(len(indices))):
        raise ValueError
    retained = [_index(i) for i in indices if i is not None]
    if len(set(retained)) != len(retained):
        raise ValueError
    missing = None
    related = [
        row
        for row in run.rows
        if row.get("name") == "atom_mapping"
        and row.get("kind") == "artifact"
        and row.get("available")
    ]
    if related:
        (row,) = related
        identity = json.loads(_read(settings, row), object_pairs_hook=_unique)
        _version(identity, "schema_version")
        if (
            _fingerprint(identity["input_atom_indices"]) != _fingerprint(indices)
            or _pairs(identity["ligand_atom_mapping"]) != ligand
        ):
            raise ValueError
        original = identity["input_identity"]["atoms"]
        if not isinstance(original, list) or any(i >= len(original) for i in retained):
            raise ValueError
        prepared = identity["prepared_identity"]["atoms"]
        if not isinstance(prepared, list) or len(prepared) != len(indices):
            raise ValueError
        elements = _serials(pdb)
        for i, source in enumerate(indices):
            element = elements[serials[i]]
            if _index(prepared[i]["index"]) != i or prepared[i]["element"] != element:
                raise ValueError
            if source is not None and (
                _index(original[source]["index"]) != source
                or original[source]["element"] != element
            ):
                raise ValueError
        missing = len(original) - len(retained)
    return serials, ligand, indices, missing


def result_mapping(settings: Settings, run: Run, raw: bytes) -> Payload | None:
    """Only report output correspondence. Never infer a live replacement target."""
    try:
        data: Any = json.loads(raw, object_pairs_hook=_unique)
        if not isinstance(data, dict):
            return None
        pocket = {"selection", "files", "status", "job"} <= data.keys()
        if not pocket and "prepared_to_pdb_serial" not in data:
            return None
        if pocket and data["status"] == "partial":
            return {"status": "partial"}
        if run.status != "COMPLETED" or run.error or run.cancel:
            raise ValueError
        details: Payload = {}
        if pocket:
            if data["status"] != "verified":
                raise ValueError
            serials, ligand, complex_digest, ligand_digest, details = _pocket(settings, run, data)
        else:
            complex_digest, ligand_digest = data["complex_sha256"], data["ligand_sha256"]
        structure, pdb = _resolve(settings, run, complex_digest, "pdb")
        # Short TER records omit the separator after the serial. Pad it while
        # retaining the strict parser's duplicate-serial checks.
        pdb = re.sub(rb"^TER   ([ 0-9]{5})(?=\r?$)", rb"TER   \1 ", pdb, flags=re.M)
        indices = None
        if not pocket:
            serials, ligand, indices, missing = _export(settings, run, data, pdb)
            details.update(
                added=indices.count(None),
                missing=missing,
                retained=len(indices) - indices.count(None),
            )
        name, sdf = _resolve(settings, run, ligand_digest, "sdf")
        if pocket and (
            data["files"].get(structure) != complex_digest
            or data["files"].get(name) != ligand_digest
        ):
            raise ValueError
        elements = _check_ligand(pdb, sdf, serials, ligand, pocket=pocket)
        return dict(
            status="matched",
            structure=structure,
            ligand=name,
            count=len(serials),
            ligand_count=len(ligand),
            **details,
            pairs=[
                dict(
                    serial=serials[i],
                    element=elements[serials[i]],
                    ligand=ligand[i],
                    source=indices[i] if indices is not None else i,
                )
                for i in sorted(ligand, key=ligand.__getitem__)[:100]
            ],
        )
    except (
        HostError,
        IndexError,
        TypeError,
        KeyError,
        AttributeError,
        ValueError,
        RuntimeError,
        RecursionError,
        OverflowError,
    ):
        return {"status": "unconfirmed"}
