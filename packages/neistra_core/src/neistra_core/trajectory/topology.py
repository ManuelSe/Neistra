"""Read topology slots before any structure importer can reorder or merge them."""

from __future__ import annotations

import itertools
import math
import re
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from dataclasses import dataclass, replace
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Any

import gemmi
import numpy as np
from numpy.typing import NDArray

from neistra_core.adapters.macromolecular import ION_ELEMENTS, WATER_NAMES
from neistra_core.molecular import (
    Atom,
    Bond,
    Chain,
    ComponentType,
    Conformer,
    MolecularWarning,
    NormalizedStructureV1,
    Residue,
    SourceFacts,
    StructureType,
)

_MAX_ATOMS = 1_000_000
_MAX_BYTES = 512 * 1024**2
_ORDER = "Matching particle counts cannot confirm order. Verify the simulation topology."
_EXPLICIT = "Only explicit PDB CONECT bonds are available. Periodic imaging may be limited."
_BONDS = "Connectivity may be incomplete. Simulation bonds do not establish bond orders."


def _lines(path: Path) -> Iterator[str]:
    size = 0
    with path.open("rb") as source:
        while line := source.readline(4097):
            size += len(line)
            if len(line) > 4096 or size > _MAX_BYTES:
                raise ValueError("Topology exceeds the 512 MiB or 4096-byte line limit.")
            yield line.rstrip(b"\r\n").decode("ascii")


@dataclass(frozen=True, slots=True)
class _Site:
    name: str
    element: str
    residue_id: int
    alternate: str | None = None
    occupancy: float | None = None
    b_factor: float | None = None
    charge: int | None = None


# Match the pinned, local templates only. PDB writers may keep just the
# first three letters, which are too ambiguous to use alone.
_LIPID_PREFIXES = {"DLP", "DMP", "DPP", "DSP", "DOP", "POP", "SDP", "DAP", "CHL"}
_HeavyAtoms = tuple[tuple[str, str], ...]


@cache
def _lipid_templates() -> set[tuple[str, _HeavyAtoms]]:
    result: set[tuple[str, _HeavyAtoms]] = set()
    data = files("openmm.app").joinpath("data")
    for directory, filename in [("amber14", "lipid17.xml"), ("amber19", "lipid21.xml")]:
        root = ET.fromstring(data.joinpath(directory, filename).read_bytes())
        elements = {t.attrib["name"]: t.attrib["element"] for t in root.findall("AtomTypes/Type")}
        for template in root.findall("Residues/Residue"):
            label = template.attrib["name"]
            atoms = tuple(
                sorted(
                    (a.attrib["name"], elements[a.attrib["type"]])
                    for a in template.findall("Atom")
                    if elements[a.attrib["type"]] != "H"
                )
            )
            result.update(((label, atoms), (label[:3], atoms)))
    return result


def _display_group(residue: Residue, sites: Iterator[_Site]) -> str:
    if residue.component_type in ("water", "ion"):
        return residue.component_type
    label = residue.name.upper()
    info = gemmi.find_tabulated_residue(label)
    if info.is_amino_acid():
        return "protein"
    if info.is_nucleic_acid():
        return "nucleic"
    if label[:3] in _LIPID_PREFIXES:
        atoms = tuple(
            sorted((s.name.upper(), s.element) for s in sites if s.element not in ("H", "D"))
        )
        if (label, atoms) in _lipid_templates():
            return "lipid"
    elif re.fullmatch(r"(?:D[ACGTI]|[ACGUI])[35]", label):
        names = {(s.name.upper().replace("*", "'"), s.element) for s in sites}
        if {("C1'", "C"), ("C3'", "C"), ("O4'", "O"), ("C5'", "C")} <= names:
            return "nucleic"
    elif label in {"HID", "HIE", "HIP", "ASH", "GLH", "LYN", "CYX", "CYM"}:
        if {("N", "N"), ("CA", "C"), ("C", "C"), ("O", "O")} <= {
            (s.name.upper(), s.element) for s in sites
        }:
            return "protein"
    return "ligand"


@dataclass(frozen=True, slots=True)
class TrajectoryTopology:
    filename: str
    sites: tuple[_Site, ...]
    chains: tuple[Chain, ...]
    residues: tuple[Residue, ...]
    edges: tuple[tuple[int, int], ...]
    warnings: tuple[str, ...]
    water_constraints: tuple[tuple[int, int], ...] = ()
    annotation_gaps: tuple[int, ...] = ()
    connectivity: dict[str, Any] | None = None

    @property
    def unresolved(self) -> bool:
        return bool(self.annotation_gaps) or (
            self.connectivity is not None and bool(self.connectivity["unresolved"])
        )

    @property
    def atom_count(self) -> int:
        return len(self.sites)

    def display_residues(self) -> Iterator[tuple[int, str]]:
        """Use the same display groups for visibility, centering and fitting."""
        # Residues are contiguous by construction in both source formats.
        for rid, sites in itertools.groupby(self.sites, key=lambda s: s.residue_id):
            yield rid, _display_group(self.residues[rid - 1], sites)

    def structure(self, xyz: NDArray[np.float32]) -> NormalizedStructureV1:
        """Materialize one independent structure from Cartesian Å in source order."""
        if (
            xyz.shape != (self.atom_count, 3)
            or xyz.dtype != np.float32
            or not np.isfinite(xyz).all()
        ):
            raise ValueError(f"Expected {self.atom_count} finite float32 XYZ positions in Å.")
        kinds = {r.component_type for r in self.residues}
        kind: StructureType
        if "polymer" in kinds:
            kind = "complex" if "ligand" in kinds else "protein"
        else:
            kind = "ligand" if "ligand" in kinds else "solvent"
        atoms = [
            Atom(
                id=i + 1,
                source_index=i,
                name=s.name,
                element=s.element,
                residue_id=s.residue_id,
                coordinates=(float(row[0]), float(row[1]), float(row[2])),
                alternate_location=s.alternate,
                occupancy=s.occupancy,
                b_factor=s.b_factor,
                formal_charge=s.charge,
            )
            for i, (s, row) in enumerate(zip(self.sites, xyz, strict=True))
        ]
        groups: dict[str, list[int]] = {
            key: [] for key in ("protein", "nucleic", "water", "ion", "ligand", "lipid")
        }
        for rid, group in self.display_residues():
            groups[group].append(rid)
        metadata: dict[str, Any] = {"trajectory_groups": groups}
        if self.annotation_gaps:
            metadata["trajectory_annotation_gaps"] = len(self.annotation_gaps)
        explicit = len(self.edges)
        if self.connectivity is not None:
            metadata["trajectory_connectivity"] = self.connectivity
            explicit = self.connectivity["counts"]["explicit"]
        return NormalizedStructureV1(
            metadata=metadata,
            title=Path(self.filename).stem,
            structure_type=kind,
            source=SourceFacts(
                filename=self.filename,
                format=Path(self.filename).suffix[1:].lower(),
                facts={
                    "particle_order": "simulation",
                    "water_hh_constraints": [list(pair) for pair in self.water_constraints],
                },
            ),
            chains=list(self.chains),
            residues=list(self.residues),
            atoms=atoms,
            conformers=[
                Conformer(id=1, name="Recorded frame", coordinates=[a.coordinates for a in atoms])
            ],
            bonds=[
                Bond(id=i, atom_1_id=a, atom_2_id=b, inferred=i > explicit)
                for i, (a, b) in enumerate(self.edges, 1)
            ],
            warnings=[
                MolecularWarning(
                    code="trajectory_topology", message=message, operation="trajectory.import"
                )
                for message in self.warnings
            ],
        )


def _residue(
    index: int,
    chain: int,
    name: str,
    number: int | None,
    insertion: str | None,
    single_element: str | None,
) -> Residue:
    info = gemmi.find_tabulated_residue(name.upper())
    category: ComponentType
    if name.upper() in WATER_NAMES or info.is_water():
        category = "water"
    elif info.is_amino_acid() or info.is_nucleic_acid():
        category = "polymer"
    elif single_element and single_element.upper() in ION_ELEMENTS:
        category = "ion"
    else:
        category = "ligand"
    return Residue(
        id=index,
        chain_id=chain,
        name=name,
        author_number=number,
        label_number=index,
        insertion_code=insertion,
        component_type=category,
    )


def _optional_number(value: str) -> float | None:
    if not value.strip():
        return None
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Non-finite PDB occupancy or temperature factor.")
    return result


def _annotation_gaps(
    records: list[str],
    sites: list[_Site],
    chains: list[Chain],
    residues: list[Residue],
    pairs: set[tuple[int, int]],
) -> tuple[int, ...]:
    """A LINK/SSBOND is a caution, never itself a source of inferred bonds."""
    if not records:
        return ()
    # PDB v3.3 connectivity fields. Only a unique, direct CONECT match clears
    # the caution. Symmetry mates and unlocatable sites need a supplied topology.
    targets = []
    for line in records:
        if line.startswith("SSBOND"):
            keys = tuple(
                (
                    "SG",
                    "",
                    line[i : i + 3].strip(),
                    line[i + 4 : i + 5].strip(),
                    line[i + 6 : i + 10].strip(),
                    line[i + 10 : i + 11].strip(),
                )
                for i in (11, 25)
            )
        else:
            keys = tuple(
                (
                    line[i : i + 4].strip(),
                    line[i + 4 : i + 5].strip(),
                    line[i + 5 : i + 8].strip(),
                    line[i + 9 : i + 10].strip(),
                    line[i + 10 : i + 14].strip(),
                    line[i + 14 : i + 15].strip(),
                )
                for i in (12, 42)
            )
        identity = all(line[i : i + 6].strip() in {"", "1555"} for i in (59, 66))
        targets.append((keys, identity))

    wanted = {key for keys, _ in targets for key in keys}
    mapped: dict[tuple[str, ...], int | None] = {}
    for i, site in enumerate(sites, 1):
        r = residues[site.residue_id - 1]
        key = (
            site.name,
            site.alternate or "",
            r.name,
            chains[r.chain_id - 1].name,
            str(r.author_number),
            r.insertion_code or "",
        )
        if key in wanted:
            mapped[key] = None if key in mapped else i
    missing: set[int] = set()
    for keys, identity in targets:
        a, b = (mapped.get(key) for key in keys)
        if not a or not b:
            return tuple(range(1, len(residues) + 1))
        if not identity or (min(a, b), max(a, b)) not in pairs:
            missing.update((sites[a - 1].residue_id, sites[b - 1].residue_id))
    return tuple(sorted(missing))


def _pdb(path: Path) -> TrajectoryTopology:
    sites: list[_Site] = []
    chains: list[Chain] = []
    residues: list[Residue] = []
    serials: dict[str, int | None] = {}
    links: set[tuple[str, str]] = set()
    last_key = None
    last_chain = None
    annotations: list[str] = []
    model = ended = openmm = False
    for line in _lines(path):
        record = line[:6].strip()
        if line.startswith("REMARK   1 CREATED WITH OPENMM "):
            openmm = True
        elif record in {"SSBOND", "LINK"}:
            if len(annotations) <= 4096:
                annotations.append(line[:72])
        elif record == "MODEL":
            if model or sites or ended:
                raise ValueError("Use a single-model PDB topology.")
            model = True
        elif record in {"ENDMDL", "END"}:
            ended = True
        elif record == "TER":
            last_chain = None
        elif record == "CONECT":
            serial = line[6:11].strip()
            targets = [line[i : i + 5].strip() for i in range(11, 31, 5)]
            for other in targets:
                if other:
                    links.add((serial, other))
            if len(links) > 8 * _MAX_ATOMS:
                raise ValueError("Too many PDB connectivity records.")
        elif record in {"ATOM", "HETATM"}:
            if ended or len(sites) >= _MAX_ATOMS:
                raise ValueError("Expected a single PDB model with at most 1,000,000 atoms.")
            serial, name, label = line[6:11].strip(), line[12:16].strip(), line[17:20].strip()
            symbol = line[76:78].strip()
            if not serial or not name or not label or not symbol:
                raise ValueError(
                    f"PDB particle {len(sites) + 1} needs a serial, name, residue and element."
                )
            element = gemmi.Element(symbol)
            if not element.atomic_number or element.name.upper() != symbol.upper():
                raise ValueError(f"Unsupported PDB element or extra particle {symbol!r}.")
            raw_charge = line[78:80].strip()
            if raw_charge and not re.fullmatch(r"[0-9][+-]", raw_charge):
                raise ValueError(f"Invalid PDB formal charge {raw_charge!r}.")
            charge = int(raw_charge[::-1]) if raw_charge else None
            chain = line[21].strip()
            if last_chain != chain:
                chains.append(Chain(id=len(chains) + 1, name=chain))
                last_chain = chain
            raw_number = line[22:26]
            if openmm and re.fullmatch("[A-F][0-9A-F]{3}", raw_number):
                # OpenMM PDBFile._formatIndex switches to shifted hex after 9999.
                number = int(raw_number, 16) - 0xA000 + 10000
            else:
                number = int(raw_number)
            insertion = line[26].strip() or None
            key = (len(chains), number, insertion, label)
            if last_key != key:
                residues.append(
                    _residue(len(residues) + 1, len(chains), label, number, insertion, element.name)
                )
                last_key = key
            elif residues[-1].component_type == "ion":
                residues[-1] = _residue(len(residues), len(chains), label, number, insertion, None)
            sites.append(
                _Site(
                    name,
                    element.name,
                    len(residues),
                    line[16].strip() or None,
                    _optional_number(line[54:60]),
                    _optional_number(line[60:66]),
                    charge,
                )
            )
            serials[serial] = None if serial in serials else len(sites)
    if not sites:
        raise ValueError("PDB topology has no particle records.")
    pairs = set()
    for first, second in links:
        a, b = serials.get(first), serials.get(second)
        if a is None or b is None or a == b:
            raise ValueError("PDB CONECT references a missing, duplicate or identical serial.")
        pairs.add((min(a, b), max(a, b)))
    warnings = [
        _ORDER,
        _BONDS,
        _EXPLICIT,
    ]
    if annotations:
        warnings.append("LINK and SSBOND annotations were not converted to bonds.")
    if any(s.alternate for s in sites):
        warnings.append("Alternate locations are separate particles in file order.")
    if None in serials.values():
        warnings.append("Repeated PDB serials use distinct simulation indices.")
    return TrajectoryTopology(
        path.name,
        tuple(sites),
        tuple(chains),
        tuple(residues),
        tuple(sorted(pairs)),
        tuple(warnings),
        annotation_gaps=(
            _annotation_gaps(annotations, sites, chains, residues, pairs)
            if len(annotations) <= 4096
            else tuple(range(1, len(residues) + 1))
        ),
    )


# Read only topology fields. Loading a complete force-field parser here can
# rename atoms, infer elements or allocate large unrelated parameter tables.
_COLUMNS = {
    "POINTERS": "I",
    "ATOM_NAME": "A",
    "ATOMIC_NUMBER": "I",
    "RESIDUE_LABEL": "A",
    "RESIDUE_POINTER": "I",
    "BONDS_INC_HYDROGEN": "I",
    "BONDS_WITHOUT_HYDROGEN": "I",
    "RESIDUE_CHAINID": "A",
    "RESIDUE_NUMBER": "I",
}


def _columns(path: Path) -> dict[str, list[str]]:
    fields: dict[str, list[str]] = {}
    active = ""
    width = 0
    for line in _lines(path):
        if line.startswith("%FLAG"):
            active = line[5:].strip()
            width = 0
            if active in _COLUMNS:
                if active in fields:
                    raise ValueError(f"Duplicate PRMTOP field {active}.")
                fields[active] = []
        elif active not in _COLUMNS or line.startswith("%COMMENT"):
            continue
        elif line.startswith("%FORMAT"):
            spec = re.fullmatch(r"%FORMAT\(\s*\d+([AI])(\d+)\s*\)", line.strip().upper())
            if not spec or spec[1] != _COLUMNS[active] or not 1 <= int(spec[2]) <= 32:
                raise ValueError(f"Unsupported PRMTOP format for {active}.")
            width = int(spec[2])
        elif line:
            if not width:
                raise ValueError(f"Missing PRMTOP format for {active}.")
            if active != "RESIDUE_CHAINID":
                line = line.rstrip()
            for i in range(0, len(line), width):
                token = line[i : i + width].strip()
                if not token and active != "RESIDUE_CHAINID":
                    raise ValueError(f"Empty PRMTOP value in {active}.")
                fields[active].append(token)
            limit = 12 * _MAX_ATOMS if active.startswith("BONDS_") else _MAX_ATOMS
            if len(fields[active]) > limit:
                raise ValueError(f"Excessive PRMTOP field {active}.")
    return fields


def _amber(path: Path) -> TrajectoryTopology:
    fields = _columns(path)

    def column(name: str, size: int) -> list[str]:
        values = fields.get(name, [])
        if len(values) != size:
            raise ValueError(f"PRMTOP {name} needs {size} values, found {len(values)}.")
        return values

    pointers = list(map(int, fields.get("POINTERS", [])))
    if len(pointers) < 30:
        raise ValueError("Missing or truncated PRMTOP POINTERS.")
    count, total = pointers[0], pointers[11]
    if not 1 <= total <= count <= _MAX_ATOMS:
        raise ValueError("Unsupported PRMTOP atom or residue count.")
    names = column("ATOM_NAME", count)
    numbers = list(map(int, column("ATOMIC_NUMBER", count)))
    labels = column("RESIDUE_LABEL", total)
    starts = [*list(map(int, column("RESIDUE_POINTER", total))), count + 1]
    if starts[0] != 1 or any(a >= b for a, b in itertools.pairwise(starts)):
        raise ValueError("Invalid PRMTOP residue boundaries.")
    if any(not 1 <= n <= 118 for n in numbers):
        raise ValueError("Unsupported virtual site or unknown atomic number in PRMTOP.")
    warnings = [_ORDER, _BONDS]
    if "RESIDUE_CHAINID" in fields:
        chain_names = column("RESIDUE_CHAINID", total)
    else:
        chain_names = [""] * total
        warnings.append("PRMTOP has no chain IDs. Residues share an unnamed chain.")
    author = column("RESIDUE_NUMBER", total) if "RESIDUE_NUMBER" in fields else None
    chains: list[Chain] = []
    residues: list[Residue] = []
    sites: list[_Site] = []
    for i, label in enumerate(labels):
        chain = chain_names[i]
        if not chains or chains[-1].name != chain:
            chains.append(Chain(id=len(chains) + 1, name=chain))
        first, last = starts[i] - 1, starts[i + 1] - 1
        residues.append(
            _residue(
                i + 1,
                len(chains),
                label,
                int(author[i]) if author else None,
                None,
                gemmi.Element(numbers[first]).name if last - first == 1 else None,
            )
        )
        sites.extend(
            _Site(names[j], gemmi.Element(numbers[j]).name, i + 1) for j in range(first, last)
        )
    pairs = set()
    constraints = set()
    for key, size in [
        ("BONDS_INC_HYDROGEN", pointers[2]),
        ("BONDS_WITHOUT_HYDROGEN", pointers[12]),
    ]:
        raw = column(key, 3 * size)
        for idx in range(0, len(raw), 3):
            x, y, parameter = map(int, raw[idx : idx + 3])
            if (
                x % 3
                or y % 3
                or x == y
                or not 0 <= min(x, y) <= max(x, y) < 3 * count
                or not 1 <= parameter <= pointers[15]
            ):
                raise ValueError(f"Invalid PRMTOP bond pointers in {key}.")
            a, b = min(x, y) // 3, max(x, y) // 3
            if (
                numbers[a] == numbers[b] == 1
                and sites[a].residue_id == sites[b].residue_id
                and residues[sites[a].residue_id - 1].component_type == "water"
            ):
                constraints.add((a + 1, b + 1))
            else:
                pairs.add((a + 1, b + 1))
    if constraints:
        warnings.append("Water H-H constraint pairs are recorded separately from covalent bonds.")
    return TrajectoryTopology(
        path.name,
        tuple(sites),
        tuple(chains),
        tuple(residues),
        tuple(sorted(pairs)),
        tuple(warnings),
        tuple(sorted(constraints)),
    )


def _check_annotations(topology: TrajectoryTopology) -> TrajectoryTopology:
    """Require source evidence for cystine bridges even in explicit-only mode."""
    gaps = set(topology.annotation_gaps)
    warnings = list(topology.warnings)
    if gaps:
        warnings.append("Unresolved LINK or SSBOND. Supply matching CONECT records or PRMTOP.")
    cystines = {r.id for r in topology.residues if r.name.upper() in {"CYX", "NCYX", "CCYX"}}
    if cystines:
        sulfurs: dict[int, list[int]] = {rid: [] for rid in cystines}
        for i, site in enumerate(topology.sites, 1):
            if (
                site.residue_id in cystines
                and site.element == "S"
                and site.name.upper() in {"SG", "SG1"}
                and not site.alternate
            ):
                sulfurs[site.residue_id].append(i)
        # Only the supplied graph can name a partner, regardless of distance.
        partners: dict[int, int] = {}
        for a, b in topology.edges:
            left, right = topology.sites[a - 1], topology.sites[b - 1]
            if left.residue_id != right.residue_id and left.element == right.element == "S":
                partners[a] = partners.get(a, 0) + 1
                partners[b] = partners.get(b, 0) + 1
        missing = {
            rid for rid, ids in sulfurs.items() if len(ids) != 1 or partners.get(ids[0]) != 1
        }
        if missing:
            gaps.update(missing)
            warnings.append(
                "Unresolved CYX disulfide. Supply an explicit SG bond between residues."
            )
    if not gaps:
        return topology
    return replace(topology, annotation_gaps=tuple(sorted(gaps)), warnings=tuple(warnings))


def read_topology(path: Path) -> TrajectoryTopology:
    suffix = path.suffix.lower()
    try:
        if suffix == ".pdb":
            return _check_annotations(_pdb(path))
        if suffix == ".prmtop":
            return _check_annotations(_amber(path))
    except ValueError as error:
        raise ValueError(f"Invalid {suffix[1:].upper()} topology: {error}") from error
    raise ValueError("Choose a PDB or PRMTOP topology.")
