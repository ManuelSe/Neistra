"""Independent operational graph fixtures for real content-record pressure tests.

The original 1,000-graph benchmark is unchanged. This separate construction adds
zero, one or two terminal carbons, then checks every graph with the pinned library.
Parsing here proves neither producer qualification nor a retained cache record.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Literal, TypedDict

SCHEMA: Literal["entry-filter-pressure-fixtures-v1"] = "entry-filter-pressure-fixtures-v1"
CONSTRUCTION_VERSION = "distinct-cn-oxygen-tail-v1"
MAX_COUNT = 3000


class CheckedFacts(TypedDict):
    element_counts: dict[str, int]
    connected_components: int
    bond_count: int
    ring_count: int
    single_bond_count: int
    heavy_endpoints: list[str]
    max_heavy_degree: int
    nonzero_atom_charges: int
    isotopic_atoms: int
    radical_electrons: int
    aromatic_atoms: int
    aromatic_bonds: int
    marked_atom_stereo: int
    marked_bond_stereo: int
    hydrogen_count_from_implicit_valence: int
    hydrogen_count_after_add_hs: int
    molecular_formula: str


class PressureFixtureRow(TypedDict):
    index: int
    base_index: int
    extra_carbons: int
    smiles: str
    canonical: str
    heavy_atoms: int
    hydrogen_count: int
    formal_charge: int
    upload_utf8: str
    upload_sha256: str
    upload_bytes: int
    checked_facts: CheckedFacts


class PressureFixtureManifest(TypedDict):
    schema: Literal["entry-filter-pressure-fixtures-v1"]
    count: int
    construction_version: str
    library_version: str
    generator_sha256: str
    base_generator_sha256: str
    scope: str
    qualification_limit: str
    rows: list[PressureFixtureRow]


class FixtureValidationError(ValueError):
    """The accepted graph construction or an independent scientific check failed."""


def _require(condition: object, index: int, message: str) -> None:
    if not condition:
        raise FixtureValidationError(f"Pressure fixture {index}: {message}")


def _validate_count(count: int) -> None:
    if type(count) is not int or not 1 <= count <= MAX_COUNT:
        raise ValueError(f"Fixture count must be an integer from 1 through {MAX_COUNT}")


def _checked_row(
    index: int, smiles: str, chemistry: Any, formulae: Any, seen: set[str]
) -> PressureFixtureRow:
    molecule = chemistry.MolFromSmiles(smiles)
    _require(molecule is not None, index, f"library parsing failed for {smiles!r}")
    atoms = list(molecule.GetAtoms())
    bonds = list(molecule.GetBonds())
    elements = dict(Counter(atom.GetSymbol() for atom in atoms))
    charges = [int(atom.GetFormalCharge()) for atom in atoms]
    nonzero_charges = sum(charge != 0 for charge in charges)
    isotopes = sum(atom.GetIsotope() != 0 for atom in atoms)
    radicals = sum(int(atom.GetNumRadicalElectrons()) for atom in atoms)
    aromatic_atoms = sum(atom.GetIsAromatic() for atom in atoms)
    aromatic_bonds = sum(bond.GetIsAromatic() for bond in bonds)
    atom_stereo = sum(atom.GetChiralTag() != chemistry.ChiralType.CHI_UNSPECIFIED for atom in atoms)
    bond_stereo = sum(
        bond.GetStereo() != chemistry.BondStereo.STEREONONE
        or bond.GetBondDir() != chemistry.BondDir.NONE
        for bond in bonds
    )
    components = len(chemistry.GetMolFrags(molecule))
    rings = int(molecule.GetRingInfo().NumRings())
    single_bonds = sum(bond.GetBondType() == chemistry.BondType.SINGLE for bond in bonds)
    endpoints = sorted(atom.GetSymbol() for atom in atoms if atom.GetDegree() == 1)
    max_degree = max((int(atom.GetDegree()) for atom in atoms), default=0)
    _require(nonzero_charges == 0, index, "nonzero atom charge is unsupported")
    _require(isotopes == 0, index, "isotopic atom is unsupported")
    _require(radicals == 0, index, "radical electron is unsupported")
    _require(aromatic_atoms == aromatic_bonds == 0, index, "aromatic graph is unsupported")
    _require(atom_stereo == bond_stereo == 0, index, "marked stereochemistry is unsupported")
    _require(components == 1, index, "graph must have one connected component")
    _require(rings == 0, index, "graph must be acyclic")
    _require(single_bonds == len(bonds), index, "every bond must be single")
    _require(
        endpoints == ["C", "O"] and max_degree == 2,
        index,
        "graph must be a C/O-ended chain",
    )

    base_index, extra_carbons = index % 1000, index // 1000
    nitrogen = base_index.bit_count()
    expected_elements = {"C": 20 - nitrogen + extra_carbons, "O": 1}
    if nitrogen:
        expected_elements["N"] = nitrogen
    expected_heavy = 21 + extra_carbons
    expected_hydrogens = 42 - nitrogen + 2 * extra_carbons
    _require(elements == expected_elements, index, "element counts differ from the analytic graph")
    _require(int(molecule.GetNumHeavyAtoms()) == expected_heavy, index, "heavy-atom count differs")
    _require(
        len(atoms) == expected_heavy, index, "source graph unexpectedly contains explicit H atoms"
    )
    _require(len(bonds) == expected_heavy - 1, index, "bond count differs from the analytic chain")
    implicit_hydrogens = sum(int(atom.GetTotalNumHs()) for atom in atoms)
    # This disposable validation copy never changes the uploaded SMILES or adds coordinates.
    explicit = chemistry.AddHs(molecule)
    explicit_hydrogens = sum(atom.GetAtomicNum() == 1 for atom in explicit.GetAtoms())
    _require(
        implicit_hydrogens == explicit_hydrogens == expected_hydrogens,
        index,
        "hydrogen count differs from the analytic saturated graph",
    )
    nitrogen_formula = "N" if nitrogen == 1 else f"N{nitrogen}" if nitrogen else ""
    expected_formula = f"C{expected_elements['C']}H{expected_hydrogens}{nitrogen_formula}O"
    formula = formulae.CalcMolFormula(molecule)
    _require(isinstance(formula, str) and formula == expected_formula, index, "formula differs")
    canonical = chemistry.MolToSmiles(molecule, canonical=True, isomericSmiles=True)
    _require(isinstance(canonical, str) and bool(canonical), index, "canonical SMILES is missing")
    _require(canonical not in seen, index, "duplicate canonical graph")
    seen.add(canonical)
    upload = smiles + " capacity\n"
    upload_bytes = upload.encode("utf-8")
    facts: CheckedFacts = {
        "element_counts": elements,
        "connected_components": components,
        "bond_count": len(bonds),
        "ring_count": rings,
        "single_bond_count": single_bonds,
        "heavy_endpoints": endpoints,
        "max_heavy_degree": max_degree,
        "nonzero_atom_charges": nonzero_charges,
        "isotopic_atoms": isotopes,
        "radical_electrons": radicals,
        "aromatic_atoms": aromatic_atoms,
        "aromatic_bonds": aromatic_bonds,
        "marked_atom_stereo": atom_stereo,
        "marked_bond_stereo": bond_stereo,
        "hydrogen_count_from_implicit_valence": implicit_hydrogens,
        "hydrogen_count_after_add_hs": explicit_hydrogens,
        "molecular_formula": formula,
    }
    return {
        "index": index,
        "base_index": base_index,
        "extra_carbons": extra_carbons,
        "smiles": smiles,
        "canonical": canonical,
        "heavy_atoms": expected_heavy,
        "hydrogen_count": explicit_hydrogens,
        "formal_charge": sum(charges),
        "upload_utf8": upload,
        "upload_sha256": hashlib.sha256(upload_bytes).hexdigest(),
        "upload_bytes": len(upload_bytes),
        "checked_facts": facts,
    }


def generate_manifest(count: int) -> PressureFixtureManifest:
    """Construct and independently parse an explicit bounded fixture count."""
    _validate_count(count)
    # Discovery imports only the standard library. Scientific loading and all
    # graph work happen after an explicit generation call inside a selected case.
    from rdkit import Chem, rdBase
    from rdkit.Chem import rdMolDescriptors

    from tests.support import ligand_property_performance_qualification as base

    library_version = rdBase.rdkitVersion
    if not isinstance(library_version, str) or not library_version:
        raise FixtureValidationError("The scientific runtime did not provide its version")
    if not isinstance(base.__file__, str):
        raise FixtureValidationError("The unchanged base generator source cannot be identified")
    generator_path, base_path = Path(__file__), Path(base.__file__)
    generator_sha = _source_sha256(generator_path)
    base_sha = _source_sha256(base_path)
    seen: set[str] = set()
    rows: list[PressureFixtureRow] = []
    for index in range(count):
        smiles = base.bulk_smiles("distinct", index % 1000) + "C" * (index // 1000)
        rows.append(_checked_row(index, smiles, Chem, rdMolDescriptors, seen))
    if generator_sha != _source_sha256(generator_path) or base_sha != _source_sha256(base_path):
        raise FixtureValidationError("Fixture source changed during generation")
    return {
        "schema": SCHEMA,
        "count": count,
        "construction_version": CONSTRUCTION_VERSION,
        "library_version": library_version,
        "generator_sha256": generator_sha,
        "base_generator_sha256": base_sha,
        "scope": (
            "Synthetic operational graphs; no experimental stability or optimized geometry claim."
        ),
        "qualification_limit": (
            "Independent graph parsing is not public import, model-qualified producer output, "
            "distinct scientific input-hash qualification, or a retained cache-record count."
        ),
        "rows": rows,
    }


def _source_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def encoded_manifest(manifest: PressureFixtureManifest) -> bytes:
    text = json.dumps(manifest, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return (text + "\n").encode()


def write_manifest(output: Path, manifest: PressureFixtureManifest) -> dict[str, str | int]:
    """Create one new file, retaining any incomplete output if writing fails."""
    body = encoded_manifest(manifest)
    with output.open("xb") as handle:
        handle.write(body)
        handle.flush()
        os.fsync(handle.fileno())
    actual = output.read_bytes()
    if actual != body:
        raise OSError("Generated fixture file differs from the bytes written")
    return {
        "output": str(output),
        "count": manifest["count"],
        "bytes": len(actual),
        "sha256": hashlib.sha256(actual).hexdigest(),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", required=True, type=int)
    parser.add_argument("--output", required=True, type=Path)
    arguments = parser.parse_args(argv)
    try:
        _validate_count(arguments.count)
        if arguments.output.exists() or arguments.output.is_symlink():
            raise FileExistsError("Fixture output must be a never-used file")
        if not arguments.output.parent.is_dir():
            raise FileNotFoundError("Fixture output parent directory must already exist")
        manifest = generate_manifest(arguments.count)
        metadata = write_manifest(arguments.output, manifest)
    except (OSError, ValueError) as error:
        print(
            json.dumps({"status": "failed", "error": str(error), "count": arguments.count}),
            file=sys.stderr,
        )
        return 2
    print(json.dumps(metadata, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
