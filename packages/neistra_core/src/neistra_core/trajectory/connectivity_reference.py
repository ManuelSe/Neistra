"""Translate a user-specified ligand correspondence into particle pairs only."""

from __future__ import annotations

from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator
from rdkit import Chem, rdBase

from .topology import TrajectoryTopology


class ConnectivityReference(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    format: Literal["smiles", "sdf", "mol2"]
    text: str = Field(min_length=1, max_length=65536)
    atom_ids: tuple[Annotated[int, Field(strict=True, ge=1, le=1_000_000)], ...] = Field(
        min_length=2, max_length=256
    )

    @model_validator(mode="after")
    def check_payload(self) -> Self:
        if not self.text.isascii() or "\0" in self.text or not self.text.strip():
            raise ValueError("Provide one ASCII ligand reference.")
        if self.format == "smiles" and len(self.text) > 2048:
            raise ValueError("SMILES references are limited to 2,048 characters.")
        if len(set(self.atom_ids)) != len(self.atom_ids):
            raise ValueError("Map each reference atom to a distinct particle.")
        return self


class ConnectivityOptions(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    infer: StrictBool = True
    references: tuple[ConnectivityReference, ...] = Field(default=(), max_length=16)

    @model_validator(mode="after")
    def check_references(self) -> Self:
        if self.references and not self.infer:
            raise ValueError("Enable connectivity recovery to apply references.")
        if sum(len(r.text) for r in self.references) > 65536:
            raise ValueError("Combined ligand references are limited to 64 KiB.")
        return self


def _parse(reference: ConnectivityReference) -> Any:
    text = reference.text
    if reference.format == "smiles":
        if len(text.split()) != 1:
            return None
        params: Any = Chem.SmilesParserParams()
        params.removeHs = False
        params.parseName = params.allowCXSMILES = False
        return Chem.MolFromSmiles(text.strip(), params)
    if reference.format == "sdf":
        block, _, rest = text.partition("$$$$")
        if rest.strip() or block.count("M  END") != 1:
            return None
        lines = block.splitlines()
        if len(lines) < 4:
            return None
        if "V3000" in lines[3]:
            counts = [line.split()[3:5] for line in lines if line.startswith("M  V30 COUNTS ")]
            if len(counts) != 1 or len(counts[0]) != 2:
                return None
            atoms, bonds = map(int, counts[0])
        else:
            atoms, bonds = int(lines[3][:3]), int(lines[3][3:6])
        if atoms != len(reference.atom_ids) or not atoms - 1 <= bonds <= 2 * atoms:
            return None
        return Chem.MolFromMolBlock(block, sanitize=True, removeHs=False, strictParsing=True)
    if text.count("@<TRIPOS>MOLECULE") != 1:
        return None
    lines = text.partition("@<TRIPOS>MOLECULE")[2].splitlines()
    if len(lines) < 3:
        return None
    atoms, bonds = map(int, lines[2].split()[:2])
    if atoms != len(reference.atom_ids) or not atoms - 1 <= bonds <= 2 * atoms:
        return None
    return Chem.MolFromMol2Block(text, sanitize=True, removeHs=False)


def reference_edges(
    topology: TrajectoryTopology, reference: ConnectivityReference
) -> set[tuple[int, int]]:
    ids = reference.atom_ids
    try:
        with rdBase.BlockLogs():
            molecule = _parse(reference)
    except (ValueError, RuntimeError, OverflowError):
        molecule = None
    # RDKit also reports 1.0 for dative bonds. Coordination cannot stand
    # in for covalent adjacency during molecular reconstruction.
    covalent = {
        Chem.BondType.SINGLE,
        Chem.BondType.DOUBLE,
        Chem.BondType.TRIPLE,
        Chem.BondType.AROMATIC,
    }
    if (
        molecule is None
        or molecule.GetNumAtoms() != len(ids)
        or molecule.HasQuery()
        or len(Chem.GetMolFrags(molecule)) != 1
        or any(b.GetBondType() not in covalent for b in molecule.GetBonds())
    ):
        raise ValueError("Provide one connected ligand and map every explicit reference atom.")
    for atom, particle in zip(molecule.GetAtoms(), ids, strict=True):
        site = topology.sites[particle - 1]
        if site.element != atom.GetSymbol() or (
            site.charge is not None and site.charge != atom.GetFormalCharge()
        ):
            raise ValueError("Reference elements or charges disagree with the particle map.")
    edges = set()
    for bond in molecule.GetBonds():
        a, b = ids[bond.GetBeginAtomIdx()], ids[bond.GetEndAtomIdx()]
        edges.add((min(a, b), max(a, b)))
    return edges
