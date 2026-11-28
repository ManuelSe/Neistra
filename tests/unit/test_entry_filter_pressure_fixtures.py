"""Independent graph, boundary and publication controls for pressure fixtures."""

from __future__ import annotations

import builtins
import hashlib
import json
import re
import subprocess
import sys
import textwrap
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from tests.support import entry_filter_pressure_fixtures as pressure


@pytest.fixture(scope="module")
def complete_manifest() -> pressure.PressureFixtureManifest:
    # One bounded construction covers every 1,000-row boundary and the entire
    # 2,049-content operational cohort without repeatedly building large fixtures.
    return pressure.generate_manifest(3000)


def test_module_discovery_does_not_import_science_or_generate_rows() -> None:
    script = textwrap.dedent(
        """
        import importlib.abc
        import sys
        class RefuseScientificImports(importlib.abc.MetaPathFinder):
            def find_spec(self, fullname, path=None, target=None):
                if fullname.split('.')[0] in {'rdkit', 'numpy', 'gemmi', 'neistra_api'}:
                    raise AssertionError('Scientific import during discovery: ' + fullname)
                return None
        sys.meta_path.insert(0, RefuseScientificImports())
        import tests.support.entry_filter_pressure_fixtures as fixtures
        assert fixtures.SCHEMA == 'entry-filter-pressure-fixtures-v1'
        assert 'rdkit' not in sys.modules
        """
    )
    result = subprocess.run(
        [sys.executable, "-B", "-c", script],
        cwd=Path(__file__).resolve().parents[2],
        capture_output=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr.decode()
    assert result.stdout == b""


@pytest.mark.parametrize("count", [0, -1, 3001, True, 1.0, "2049", None])
def test_invalid_count_refuses_before_loading_rdkit(
    count: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    original_import = builtins.__import__

    def no_science(name: str, *args: Any, **kwargs: Any) -> Any:
        if name.split(".")[0] == "rdkit":
            raise AssertionError("Invalid count must not load the scientific stack")
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", no_science)
    with pytest.raises(ValueError, match="integer from 1 through 3000"):
        pressure.generate_manifest(count)


@pytest.mark.parametrize(
    ("index", "smiles", "formula", "heavy", "hydrogens"),
    [
        (0, "O" + "C" * 20, "C20H42O", 21, 42),
        (1, "ON" + "C" * 19, "C19H41NO", 21, 41),
        (2, "OCN" + "C" * 18, "C19H41NO", 21, 41),
        (512, "O" + "C" * 9 + "N" + "C" * 10, "C19H41NO", 21, 41),
        (999, "ONNNCCNNNNN" + "C" * 10, "C12H34N8O", 21, 34),
        (1000, "O" + "C" * 21, "C21H44O", 22, 44),
        (1999, "ONNNCCNNNNN" + "C" * 11, "C13H36N8O", 22, 36),
        (2000, "O" + "C" * 22, "C22H46O", 23, 46),
        (2048, "OCCCCNN" + "C" * 16, "C20H44N2O", 23, 44),
        (2999, "ONNNCCNNNNN" + "C" * 12, "C14H38N8O", 23, 38),
    ],
)
def test_fixed_graph_and_formula_oracles_at_construction_boundaries(
    complete_manifest: pressure.PressureFixtureManifest,
    index: int,
    smiles: str,
    formula: str,
    heavy: int,
    hydrogens: int,
) -> None:
    row = complete_manifest["rows"][index]
    assert row["smiles"] == smiles
    assert row["checked_facts"]["molecular_formula"] == formula
    assert row["heavy_atoms"] == heavy
    assert row["hydrogen_count"] == hydrogens
    assert row["formal_charge"] == 0


def test_original_thousand_uploads_remain_byte_identical(
    complete_manifest: pressure.PressureFixtureManifest,
) -> None:
    from tests.support.ligand_property_performance_qualification import bulk_smiles

    rows = complete_manifest["rows"][:1000]
    assert len(rows) == 1000
    for index, row in enumerate(rows):
        original = bulk_smiles("distinct", index)
        upload = (original + " capacity\n").encode("utf-8")
        assert row["index"] == row["base_index"] == index
        assert row["extra_carbons"] == 0
        assert row["smiles"] == original
        assert row["upload_utf8"].encode("utf-8") == upload
        assert row["upload_bytes"] == len(upload)
        assert row["upload_sha256"] == hashlib.sha256(upload).hexdigest()


def test_every_graph_has_independent_valence_formula_and_canonical_identity(
    complete_manifest: pressure.PressureFixtureManifest,
) -> None:
    from rdkit import Chem
    from rdkit.Chem import rdMolDescriptors

    observed_canonical: set[str] = set()
    for index, row in enumerate(complete_manifest["rows"]):
        molecule = Chem.MolFromSmiles(row["smiles"])
        assert molecule is not None
        canonical_molecule = Chem.MolFromSmiles(row["canonical"])
        assert canonical_molecule is not None
        canonical = Chem.MolToSmiles(molecule, canonical=True, isomericSmiles=True)
        assert canonical == row["canonical"]
        assert canonical not in observed_canonical
        observed_canonical.add(canonical)
        formula = rdMolDescriptors.CalcMolFormula(molecule)
        assert formula == rdMolDescriptors.CalcMolFormula(canonical_molecule)
        elements = Counter(atom.GetSymbol() for atom in molecule.GetAtoms())
        parts = re.findall(r"([A-Z][a-z]?)(\d*)", formula)
        assert "".join(element + number for element, number in parts) == formula
        formula_counts = {element: int(number or "1") for element, number in parts}
        # Independent saturated, connected, acyclic valence identity: H = 2C + N + 2.
        hydrogen_from_valence = 2 * elements["C"] + elements["N"] + 2
        assert formula_counts["H"] == hydrogen_from_valence == row["hydrogen_count"]
        assert formula_counts["C"] == 20 - (index % 1000).bit_count() + index // 1000
        assert formula_counts.get("N", 0) == (index % 1000).bit_count()
        assert formula_counts["O"] == 1
        assert set(formula_counts) <= {"C", "H", "N", "O"}
        assert len(Chem.GetMolFrags(molecule)) == 1
        assert molecule.GetRingInfo().NumRings() == 0
        assert molecule.GetNumBonds() == molecule.GetNumHeavyAtoms() - 1
        assert sorted(
            atom.GetSymbol() for atom in molecule.GetAtoms() if atom.GetDegree() == 1
        ) == ["C", "O"]
        assert all(
            atom.GetFormalCharge() == atom.GetIsotope() == atom.GetNumRadicalElectrons() == 0
            and not atom.GetIsAromatic()
            and atom.GetChiralTag() == Chem.ChiralType.CHI_UNSPECIFIED
            for atom in molecule.GetAtoms()
        )
        assert all(
            bond.GetBondType() == Chem.BondType.SINGLE
            and not bond.GetIsAromatic()
            and bond.GetStereo() == Chem.BondStereo.STEREONONE
            and bond.GetBondDir() == Chem.BondDir.NONE
            for bond in molecule.GetBonds()
        )
        assert row["checked_facts"]["element_counts"] == dict(elements)
        assert row["checked_facts"]["molecular_formula"] == formula
        assert row["upload_utf8"] == row["smiles"] + " capacity\n"
        assert row["upload_sha256"] == hashlib.sha256(row["upload_utf8"].encode()).hexdigest()
        assert row["upload_bytes"] == len(row["upload_utf8"].encode())
    assert len(observed_canonical) == complete_manifest["count"] == 3000


@pytest.mark.parametrize(
    "smiles",
    [
        "not a molecular graph",
        "O" + "C" * 19,
        "O." + "C" * 20,
        "OC1" + "C" * 19 + "1",
        "OC=C" + "C" * 18,
        "Oc1ccccc1" + "C" * 14,
        "[O-]" + "C" * 20,
        "[O-]C[NH2+]" + "C" * 18,
        "[18OH]" + "C" * 20,
        "[O]" + "C" * 20,
        "OC[C@H](N)" + "C" * 18,
        "OC/C=C/" + "C" * 17,
        "O" + "C" * 19 + "B",
    ],
    ids=[
        "parse",
        "composition",
        "disconnected",
        "ring",
        "double-bond",
        "aromatic",
        "charged",
        "net-neutral-atom-charges",
        "isotope",
        "radical",
        "atom-stereo",
        "bond-stereo",
        "unsupported-element",
    ],
)
def test_scientific_failures_are_not_repaired_or_silently_skipped(
    smiles: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tests.support import ligand_property_performance_qualification as base

    monkeypatch.setattr(base, "bulk_smiles", lambda *_: smiles)
    with pytest.raises(pressure.FixtureValidationError, match="Pressure fixture 0"):
        pressure.generate_manifest(1)


def test_duplicate_canonical_output_is_a_failure_not_a_smaller_cohort(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from rdkit import Chem

    monkeypatch.setattr(Chem, "MolToSmiles", lambda *_, **__: "CO")
    with pytest.raises(pressure.FixtureValidationError, match="duplicate canonical graph"):
        pressure.generate_manifest(2)


def test_manifest_is_deterministic_source_bound_and_does_not_claim_producer_qualification() -> None:
    from rdkit import rdBase

    from tests.support import ligand_property_performance_qualification as base

    first = pressure.generate_manifest(2)
    second = pressure.generate_manifest(2)
    assert pressure.encoded_manifest(first) == pressure.encoded_manifest(second)
    assert first["schema"] == "entry-filter-pressure-fixtures-v1"
    assert first["construction_version"] == "distinct-cn-oxygen-tail-v1"
    assert first["library_version"] == rdBase.rdkitVersion
    assert (
        first["generator_sha256"]
        == hashlib.sha256(Path(pressure.__file__).read_bytes()).hexdigest()
    )
    assert (
        first["base_generator_sha256"]
        == hashlib.sha256(Path(base.__file__).read_bytes()).hexdigest()
    )
    assert "no experimental stability" in first["scope"]
    assert "not public import" in first["qualification_limit"]
    assert "retained cache-record count" in first["qualification_limit"]
    assert "created_at" not in first


def test_changed_source_identity_refuses_instead_of_misattributing_generated_rows(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    identities = iter(["a" * 64, "b" * 64, "c" * 64])
    monkeypatch.setattr(pressure, "_source_sha256", lambda _: next(identities))
    with pytest.raises(pressure.FixtureValidationError, match="source changed during generation"):
        pressure.generate_manifest(1)


def test_cli_writes_one_exclusive_file_and_only_small_stdout_metadata(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    output = tmp_path / "fixtures.json"
    assert pressure.main(["--count", "1", "--output", str(output)]) == 0
    captured = capsys.readouterr()
    receipt = json.loads(captured.out)
    body = output.read_bytes()
    manifest = json.loads(body)
    assert len(captured.out) < 1024
    assert captured.err == ""
    assert set(receipt) == {"output", "count", "bytes", "sha256"}
    assert receipt == {
        "output": str(output),
        "count": 1,
        "bytes": len(body),
        "sha256": hashlib.sha256(body).hexdigest(),
    }
    assert manifest["count"] == len(manifest["rows"]) == 1
    assert manifest["rows"][0]["smiles"] == "O" + "C" * 20


@pytest.mark.parametrize("symlink", [False, True])
def test_existing_or_symlink_output_refuses_before_generation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    symlink: bool,
) -> None:
    target = tmp_path / "original.json"
    target.write_bytes(b"existing bytes must stay exact")
    output = tmp_path / "fixtures.json"
    if symlink:
        output.symlink_to(target)
    else:
        output.write_bytes(target.read_bytes())

    def forbidden(_count: int) -> pressure.PressureFixtureManifest:
        raise AssertionError("A reused output must be refused before generation")

    monkeypatch.setattr(pressure, "generate_manifest", forbidden)
    assert pressure.main(["--count", "1", "--output", str(output)]) == 2
    assert output.read_bytes() == target.read_bytes() == b"existing bytes must stay exact"


def test_output_creation_race_does_not_overwrite_another_file(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    manifest = pressure.generate_manifest(1)
    output = tmp_path / "fixtures.json"

    def appeared(_count: int) -> pressure.PressureFixtureManifest:
        output.write_bytes(b"another writer appeared after preflight")
        return manifest

    monkeypatch.setattr(pressure, "generate_manifest", appeared)
    assert pressure.main(["--count", "1", "--output", str(output)]) == 2
    assert output.read_bytes() == b"another writer appeared after preflight"


def test_write_failure_retains_output_without_printing_success(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    output = tmp_path / "fixtures.json"

    def failed_sync(_descriptor: int) -> None:
        raise OSError("deliberate sync failure")

    monkeypatch.setattr(pressure.os, "fsync", failed_sync)
    assert pressure.main(["--count", "1", "--output", str(output)]) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "deliberate sync failure" in captured.err
    assert json.loads(output.read_bytes())["rows"]


def test_scientific_failure_creates_no_success_manifest(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    from tests.support import ligand_property_performance_qualification as base

    output = tmp_path / "fixtures.json"
    monkeypatch.setattr(base, "bulk_smiles", lambda *_: "invalid graph")
    assert pressure.main(["--count", "1", "--output", str(output)]) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert json.loads(captured.err.splitlines()[-1])["status"] == "failed"
    assert not output.exists()
