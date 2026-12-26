"""Validate the portable ligand atom-map envelope against staged role digests."""

import hashlib
import io
import json

from rdkit import Chem

from .environment_policy import _unique
from .host_adapter import HostError, Payload
from .host_uploads import UploadBinding, resolve_upload
from .settings import Settings


def _serials(data: bytes) -> dict[int, str]:
    result: dict[int, str] = {}
    models = 0
    seen: set[int] = set()
    ended = False
    for line in io.BytesIO(data):
        if line.startswith(b"MODEL "):
            models += 1
            if models > 1 or result or ended:
                raise ValueError
        if line.startswith(b"ENDMDL") or line.strip() == b"END":
            ended = True
        terminator = line[:6].strip() == b"TER"
        if not terminator and not line.startswith((b"ATOM  ", b"HETATM")):
            continue
        field = line[6:11].strip()
        if terminator and not field:
            continue
        if ended or line[11:12] != b" " or not field.isdigit() or int(field) in seen:
            raise ValueError
        seen.add(int(field))
        if terminator:
            continue
        result[int(field)] = line[76:78].decode("ascii").strip().capitalize()
    return result


def _elements(data: bytes) -> list[str]:
    # Preserve the exact submitted indices including explicit hydrogens.
    supplier = Chem.ForwardSDMolSupplier(
        io.BytesIO(data), sanitize=False, removeHs=False, strictParsing=True
    )
    (molecule,) = supplier
    if molecule is None:
        raise ValueError
    return [atom.GetSymbol() for atom in molecule.GetAtoms()]


def check_atom_map(
    settings: Settings,
    project: str,
    upload: UploadBinding,
    sources: list[Payload],
    staged: dict[str, bytes],
) -> None:
    """Check unambiguous references only. The producer owns molecular validation."""
    try:
        path = resolve_upload(settings, project, upload)
        with path.open("rb") as stream:
            data = stream.read(4 * 1024**2 + 1)
        if len(data) > 4 * 1024**2 or hashlib.sha256(data).hexdigest() != upload.sha256:
            raise ValueError
        doc = json.loads(data.decode("utf-8"), object_pairs_hook=_unique)
        if not isinstance(doc, dict) or set(doc) - {
            "schema_version",
            "complex_sha256",
            "template_sha256",
            "atom_pairs",
        }:
            raise ValueError
        version = doc.get("schema_version", 1)
        if type(version) is not int or version != 1:
            raise ValueError
        for key, roles in (
            ("complex_sha256", {"complex"}),
            ("template_sha256", {"ligand", "ligand_template"}),
        ):
            (digest,) = [s["sha256"] for s in sources if s["role"] in roles]
            if doc[key] != digest:
                raise ValueError
        atoms = _serials(staged[doc["complex_sha256"]])
        elements = _elements(staged[doc["template_sha256"]])
        pairs = doc["atom_pairs"]
        if not isinstance(pairs, list) or not pairs:
            raise ValueError
        serials: set[int] = set()
        indices: set[int] = set()
        for pair in pairs:
            if not isinstance(pair, dict) or set(pair) != {
                "complex_atom_serial",
                "template_atom_index",
            }:
                raise ValueError
            serial, index = pair["complex_atom_serial"], pair["template_atom_index"]
            if (
                type(serial) is not int
                or type(index) is not int
                or serial < 1
                or index < 0
                or serial not in atoms
                or index >= len(elements)
                or ("H" if atoms[serial] in {"D", "T"} else atoms[serial]) != elements[index]
                or serial in serials
                or index in indices
            ):
                raise ValueError
            serials.add(serial)
            indices.add(index)
    except (ValueError, KeyError, TypeError, RuntimeError, OSError):
        raise HostError("invalid_ligand_atom_map") from None
