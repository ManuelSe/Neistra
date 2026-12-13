"""Bind explicit zero occupancy in a deposited model to current atom identities."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator

import gemmi

from neistra_core.molecular import NormalizedStructureV1

_ModelSite = tuple[str, str, str, int | None, str, str, str, str]


def pdb_zero_occupancy_serials(original: bytes, ordinal: int) -> set[int]:
    """Distinguish blank PDB occupancy fields from recorded zeroes."""
    model = 1
    model_count = 0
    zero_rows = []
    for row in original.splitlines():
        tag = row[:6]
        if tag == b"MODEL ":
            model_count += 1
            model = model_count
        elif tag == b"ENDMDL":
            if model == ordinal:
                break
            model = 0
        elif model == ordinal and tag in {b"ATOM  ", b"HETATM"}:
            try:
                if float(row[54:60]) == 0:
                    zero_rows.append(row)
            except ValueError:
                continue
    if not zero_rows:
        return set()
    try:
        # Use the adapter's parser for serials, including hybrid-36 records.
        records = gemmi.read_pdb_string(b"\n".join(zero_rows).decode("utf-8") + "\nEND\n")
        return {atom.serial for chain in records[0] for residue in chain for atom in residue}
    except (IndexError, RuntimeError, ValueError):
        return set()


def mmcif_zero_occupancy_serials(block: gemmi.cif.Block, model: int) -> set[int]:
    rows = block.find("_atom_site.", ["id", "occupancy", "?pdbx_PDB_model_num"])
    # Gemmi numbers a missing model column as 1 and an explicit null as 0.
    implicit_model = "0" if len(block.find_values("_atom_site.pdbx_PDB_model_num")) else "1"
    zero = set()
    for row in rows:
        if gemmi.cif.as_number(row[1]) != 0:
            continue
        try:
            number = gemmi.cif.as_string(row[2]) if row.has(2) else ""
            if int(number or implicit_model) == model:
                zero.add(int(gemmi.cif.as_string(row[0])))
        except ValueError:
            continue
    return zero


def active_model_zero_occupancy(
    structure: NormalizedStructureV1, native: gemmi.Structure, zero_serials: set[int],
) -> frozenset[int]:
    ordinal = structure.active_conformer_id
    if (not zero_serials or not 1 <= ordinal <= len(native)
        or len(native) != len(structure.conformers)):
        return frozenset()

    def sites(model: gemmi.Model) -> Iterator[tuple[_ModelSite, gemmi.Atom]]:
        for chain in model:
            for residue in chain:
                for atom in residue:
                    yield (
                        chain.name, residue.name, residue.subchain, residue.seqid.num,
                        str(residue.seqid.icode).strip("\x00 "), atom.name.strip(),
                        str(atom.altloc).strip("\x00 "), atom.element.name,
                    ), atom

    absent: dict[_ModelSite, int] = {}
    later: Counter[_ModelSite] = Counter()
    serial_counts: Counter[int] = Counter()
    for key, site in sites(native[ordinal - 1]):
        later[key] += 1
        if site.serial in zero_serials:
            serial_counts[site.serial] += 1
            if site.occ == 0:
                absent[key] = site.serial
    if not absent:
        return frozenset()
    original: Counter[_ModelSite] = Counter()
    matches = []
    current = {atom.id: atom for atom in structure.atoms}
    for atom_id, (key, site) in enumerate(sites(native[0]), 1):
        if key not in absent or later[key] != 1 or serial_counts[absent[key]] != 1:
            continue
        original[key] += 1
        atom = current.get(atom_id)
        source_index = site.serial - 1 if site.serial > 0 else atom_id - 1
        if (atom is not None and atom.source_index == source_index and atom.element == key[-1]
            and (atom.alternate_location or "") == key[-2]):
            matches.append((atom_id, key))
    return frozenset(atom_id for atom_id, key in matches if original[key] == 1)
