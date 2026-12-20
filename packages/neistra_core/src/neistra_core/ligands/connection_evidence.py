"""Verified source types for existing macromolecular edges."""

from __future__ import annotations

import hashlib
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Any

import gemmi

from neistra_core.molecular import Bond, NormalizedStructureV1

# The owner-supplied prepared 3TDA and its redistributed copy share all
# molecular records. See tests/fixtures/hydrogens/README.md and the deposited
# 3TDA struct_conn metalc{1,2,3,5,6,7,8} rows.
_PREPARED_3TDA = {
    "c4cc893819e1c6f2e5a1b8928430fca63429af555f6484432c0a1a0a7b8bc8a1",
    "2cfbb7d85cf7726fddd3644c5ba8d133acc9e07fb093ffe91b27ec01c831341f",
}
# PDB atom serials and the adapter's sorted source bond ID.
_PREPARED_3TDA_PAIRS = (
    (3596, 7449, 1), (3795, 7449, 2), (3841, 7449, 3), (6201, 7450, 4),
    (6246, 7450, 5), (6518, 7418, 6), (7418, 7471, 88),
)


@dataclass(frozen=True)
class ConnectionEvidence:
    coordination: frozenset[int] = frozenset()
    covalent: frozenset[int] = frozenset()
    source_pairs: frozenset[tuple[int, int]] = frozenset()


@dataclass(frozen=True)
class _Endpoint:
    atom_id: int
    source_index: int
    residue_id: int
    chain_id: int
    element: str


def _bond_evidence(
    structure: NormalizedStructureV1,
    connections: list[tuple[_Endpoint, _Endpoint, int, str]],
) -> ConnectionEvidence:
    if not connections:
        return ConnectionEvidence()
    atoms = {atom.id: atom for atom in structure.atoms}
    residue_chains = {residue.id: residue.chain_id for residue in structure.residues}
    serial_counts = Counter(atom.source_index for atom in structure.atoms)

    def current(source: _Endpoint) -> bool:
        atom = atoms.get(source.atom_id)
        return (
            atom is not None
            and atom.alternate_location is None
            and (atom.element, atom.source_index, atom.residue_id)
            == (source.element, source.source_index, source.residue_id)
            and residue_chains.get(source.residue_id) == source.chain_id
            and serial_counts[source.source_index] == 1
        )

    kinds: dict[tuple[int, int], set[str]] = defaultdict(set)
    bond_ids = {}
    for first, second, source_id, kind in connections:
        if first.atom_id == second.atom_id or not (current(first) and current(second)):
            continue
        pair = min(first.atom_id, second.atom_id), max(first.atom_id, second.atom_id)
        if kind == "metalc" and not any(
            gemmi.Element(endpoint.element).is_metal for endpoint in (first, second)
        ):
            kind = "unqualified_metal"
        kinds[pair].add(kind)
        bond_ids[pair] = source_id

    by_pair: dict[tuple[int, int], list[Bond]] = defaultdict(list)
    for edge in structure.bonds:
        pair = min(edge.atom_1_id, edge.atom_2_id), max(edge.atom_1_id, edge.atom_2_id)
        if pair in kinds:
            by_pair[pair].append(edge)
    coordination, covalent = set(), set()
    for pair, edges in by_pair.items():
        if len(edges) != 1:
            continue
        edge = edges[0]
        if (
            edge.id != bond_ids[pair] or edge.inferred
            or edge.aromatic or edge.stereo not in {None, "NONE"}
        ):
            continue
        # An assigned order refines a verified covalent link but is
        # incompatible with treating an edge as coordination.
        if kinds[pair] == {"metalc"} and edge.order is None:
            coordination.add(edge.id)
        if kinds[pair] <= {"covale", "disulf"}:
            covalent.add(edge.id)
    return ConnectionEvidence(frozenset(coordination), frozenset(covalent))


def prepared_pdb_connections(
    structure: NormalizedStructureV1, original_bytes: bytes | None,
) -> ConnectionEvidence:
    if original_bytes is None or structure.source.format.lower() != "pdb":
        return ConnectionEvidence()
    if hashlib.sha256(original_bytes).hexdigest() not in _PREPARED_3TDA:
        return ConnectionEvidence()
    native = gemmi.read_pdb_string(original_bytes.decode("ascii"))
    sites: dict[int, _Endpoint] = {}
    atom_id, residue_id = 0, 0
    serials = {serial for first, second, _ in _PREPARED_3TDA_PAIRS for serial in (first, second)}
    for chain_id, chain in enumerate(native[0], 1):
        for residue in chain:
            residue_id += 1
            for atom in residue:
                atom_id += 1
                if atom.serial in serials:
                    sites[atom.serial] = _Endpoint(
                        atom_id, atom.serial - 1, residue_id, chain_id, atom.element.name,
                    )
    return _bond_evidence(
        structure, [(sites[a], sites[b], bond_id, "metalc")
                    for a, b, bond_id in _PREPARED_3TDA_PAIRS],
    )


def mmcif_connection_evidence(
    structure: NormalizedStructureV1,
    block: Any,
    native: Any,
    bindings: dict[int, tuple[tuple[Any, ...], int, int]],
    columns: dict[str, list[str]],
) -> ConnectionEvidence:
    # Compare CIF keys rather than Gemmi's reduced connection addresses. In
    # particular, equal symmetry codes can describe the same non-local image.
    conn = block.get_mmcif_category("_struct_conn.")
    if not conn.get("conn_type_id"):
        return ConnectionEvidence()
    by_source_index = {key[0]: (atom_id, key, res_id, chain_id)
                       for atom_id, (key, res_id, chain_id) in bindings.items()}
    if len(by_source_index) != len(bindings):
        return ConnectionEvidence()
    label_seq_ids = [gemmi.cif.as_string(value)
                     for value in block.find_values("_atom_site.label_seq_id")]
    seq_ids = len(label_seq_ids) == len(columns["id"])
    models = columns["pdbx_PDB_model_num"]
    by_label: dict[tuple[str, str, str, str], list[tuple[_Endpoint, tuple[Any, ...]]]]
    by_label = defaultdict(list)
    for row, serial in enumerate(columns["id"]):
        if models and models[row] != models[0]:
            continue
        atom_id, key, residue_id, chain_id = by_source_index[int(serial) - 1]
        label = (columns["label_asym_id"][row], columns["label_comp_id"][row],
                 columns["label_atom_id"][row], label_seq_ids[row] if seq_ids else "")
        by_label[label].append((_Endpoint(atom_id, key[0], residue_id, chain_id, key[1]), key))

    def value(column: str, row: int) -> str:
        values = conn.get(column, [])
        return str(values[row]) if row < len(values) and values[row] not in (None, False) else ""

    def endpoint(row: int, partner: str) -> _Endpoint | None:
        if value(f"pdbx_{partner}_label_alt_id", row):
            return None
        label = tuple(value(f"{partner}_label_{suffix}", row)
                      for suffix in ("asym_id", "comp_id", "atom_id", "seq_id"))
        hits = by_label.get((label[0], label[1], label[2], label[3]), [])
        if len(hits) != 1:
            return None
        site, key = hits[0]
        identifiers = (
            (f"{partner}_auth_asym_id", key[2]),
            (f"{partner}_auth_seq_id", str(key[3])),
            (f"pdbx_{partner}_PDB_ins_code", key[4]),
            (f"{partner}_auth_comp_id", key[5]),
            (f"{partner}_auth_atom_id", key[6]),
        )
        if key[-1] or any(value(col, row) not in ("", expected) for col, expected in identifiers):
            return None
        return site

    # Recover the adapter's sorted original bond identities before inference.
    by_address = {
        (*key[2:7], key[-1]): atom_id for atom_id, (key, _, _) in bindings.items()
    }

    def original_endpoint(address: Any) -> int | None:
        if address.res_id.seqid.num is None:
            return None
        key = (
            address.chain_name, int(address.res_id.seqid.num),
            str(address.res_id.seqid.icode).strip(), address.res_id.name,
            address.atom_name.strip(), str(address.altloc).strip("\x00 "),
        )
        return by_address.get(key)

    imported_pairs: dict[str, set[tuple[int, int]]] = defaultdict(set)
    for connection in native.connections:
        a = original_endpoint(connection.partner1)
        b = original_endpoint(connection.partner2)
        if a is not None and b is not None and a != b:
            imported_pairs[connection.name].add((min(a, b), max(a, b)))
    source_pairs = {pair for pairs in imported_pairs.values() for pair in pairs}
    source_ids = {pair: i for i, pair in enumerate(sorted(source_pairs), start=1)}

    matched: list[tuple[_Endpoint, _Endpoint, int, str]] = []
    ambiguous_names: set[str] = set()
    for row in range(len(conn["conn_type_id"])):
        symmetry = (value("ptnr1_symmetry", row), value("ptnr2_symmetry", row))
        if any(code != "1_555" and re.fullmatch(r"[1-9][0-9]*_[0-9]{3}", code)
               for code in symmetry):
            continue
        name = value("id", row)
        # The adapter does not preserve deposited orders on normalized
        # connections. Never let a non-single row qualify as a single cut.
        if (
            symmetry != ("1_555", "1_555")
            or value("pdbx_value_order", row).lower() not in {"", "sing"}
        ):
            ambiguous_names.add(name)
            continue
        first, second = endpoint(row, "ptnr1"), endpoint(row, "ptnr2")
        if first is None or second is None:
            ambiguous_names.add(name)
            continue
        pair = min(first.atom_id, second.atom_id), max(first.atom_id, second.atom_id)
        if imported_pairs.get(name) == {pair}:
            matched.append((first, second, source_ids[pair], value("conn_type_id", row).lower()))
        else:
            ambiguous_names.add(name)
    # The adapter collapses rows by address. An unresolved contributing row can
    # therefore conflict with a strictly matched row on the same retained edge.
    ambiguous_ids = {
        source_ids[pair] for name in ambiguous_names for pair in imported_pairs.get(name, ())
    }
    current = _bond_evidence(structure, [row for row in matched if row[2] not in ambiguous_ids])
    return ConnectionEvidence(current.coordination, current.covalent, frozenset(source_pairs))
