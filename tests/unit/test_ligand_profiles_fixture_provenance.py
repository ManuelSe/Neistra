"""Independent refusal controls for current qualification of frozen originals."""

from __future__ import annotations

import copy
import json
import shutil
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from tests.support import ligand_profiles_fixture_qualification as current
from tests.support import ligand_property_performance_fixtures as frozen

REVIEWED_DESCRIPTORS = {
    "packages/neistra_core/src/neistra_core/ligand_properties/input.py": (
        "d67db6eb51ff9754cecc7f0338a658ff3c7ead00532b706feda099f5e08cf99c",
        "57ea65201b6f4b12add9ffbad4145547b889750ed3cba607da6a3c17faccd9cb",
    ),
    "packages/neistra_core/src/neistra_core/ligand_properties/calculate.py": (
        "696b4f634db97ab0bbb11ab04c4ccd3cd405a950d0150712d5c11824a636d432",
        "d2849c298a21139f461c657edd4112c999226542356fbb1a48b7e4d227e17a45",
    ),
}


def test_current_receipt_separates_generation_and_qualification_without_repinning() -> None:
    original = (frozen.FIXTURES / "manifest.json").read_bytes()
    provenance = current.qualification_provenance(frozen.FIXTURES)
    generation = provenance["generation_source_identities"]["repository_sources"]
    qualified = provenance["current_qualification_source_identities"]["repository_sources"]
    assert generation[current.OBSERVER] == (
        "dac492eb8a681f31acca9067bdd7b5711fe0d982002a9b2b52ebbd35c69fcb4a"
    )
    assert qualified[current.OBSERVER] == (
        "312c0c591b031fe678ddf42f0a6183d0523646006e31e4bf7487d30e36eefaf6"
    )
    assert {name for name in generation if generation[name] != qualified[name]} == {
        current.OBSERVER, current.MODEL_EDITOR, current.PROJECT_SERVICE,
        current.EDIT_SERVICE, *REVIEWED_DESCRIPTORS,
    }
    assert qualified[current.EDIT_SERVICE] == (
        "0c843ad45dde96a3029d5c31fc526c5183e4ce646ef96f8e8ffc6d2b3c9d9007"
    )
    assert generation[current.EDIT_SERVICE] == (
        "a8bb79ec0de7680c81736205e7100c18e87b3faa9c5b7ccf32f37f1fbef5a97c"
    )
    assert qualified.keys() - generation.keys() == {current.LIGAND_EDITOR}
    assert provenance["qualification_coordinate_availability_source"] == {
        "path": current.LIGAND_EDITOR,
        "sha256": qualified[current.LIGAND_EDITOR],
        "coordinate_sha256": "d3624c8a36f7d5c2cf69e8876ccbd902cc75966ef5ef379d04e73e014785ccd6",
        "coordinate_decision": "D-265 #163 coordinate availability",
        "previous_sha256": "253b293c81363dd4ae88f9d9c1ea63209d779d6e8073972d4de4c6828234990d",
        "previous_decision": "D-295 #225 retain chemical choices and H intent",
        "decision": "D-269-ALIGN #278 share the qualified graph projection",
    }
    assert provenance["fixture_count"] == len(provenance["fixtures"]) == 44
    assert provenance["qualification_driver"]["sha256"] == frozen.sha(current.HERE.read_bytes())
    assert not provenance["native_performance_qualification"]
    assert (frozen.FIXTURES / "manifest.json").read_bytes() == original


def test_receipt_appends_exact_reviewed_descriptor_sources() -> None:
    provenance = current.qualification_provenance(frozen.FIXTURES)
    evolution = provenance["reviewed_descriptor_evolution"]
    assert evolution["decision"].startswith("D-295 #225 ")
    previous = "fce1d3e1860c215d0b19237711199e5eb38097215f3352d35e1ac40904ff9493"
    assert evolution["reference_input_sha256"] == previous
    previous = "0d8a06cfa511dec1a43b7a384f30cd916ea7af165d3b7d5c90fbf431cc0236fb"
    assert evolution["previous_input_sha256"] == previous
    assert evolution["previous_decision"].startswith("D-290 #205 ")
    sources = current.current_source_identities()
    sources["repository_sources"][next(iter(REVIEWED_DESCRIPTORS))] = previous
    with pytest.raises(AssertionError, match="source drift"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)
    generation = provenance["generation_source_identities"]["repository_sources"]
    qualified = provenance["current_qualification_source_identities"]["repository_sources"]
    assert len(evolution["transitions"]) == len(REVIEWED_DESCRIPTORS)
    assert {
        row["path"]: (row["from_sha256"], row["to_sha256"])
        for row in evolution["transitions"]
    } == REVIEWED_DESCRIPTORS
    for path, (original, reviewed) in REVIEWED_DESCRIPTORS.items():
        assert generation[path] == original and qualified[path] == reviewed


@pytest.mark.parametrize("reverted_paths", [
    (next(iter(REVIEWED_DESCRIPTORS)),), (next(reversed(REVIEWED_DESCRIPTORS)),),
    tuple(REVIEWED_DESCRIPTORS),
])
def test_previous_or_mixed_descriptor_sources_refuse(reverted_paths: tuple[str, ...]) -> None:
    sources = current.current_source_identities()
    for path in reverted_paths:
        sources["repository_sources"][path] = REVIEWED_DESCRIPTORS[path][0]
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


def test_receipt_binds_only_the_reviewed_current_model_editor() -> None:
    provenance = current.qualification_provenance(frozen.FIXTURES)
    evolution = provenance["reviewed_model_editor_evolution"]
    path = "packages/neistra_core/src/neistra_core/editing/model.py"
    original = "0c926ad8a182df8d61afacdfca0df3b59ba923b8c7acdd041a9b15e0cb2f5f20"
    changed = "a7259acdd461d46a0f5970e5224333e7f3d25d4feca28ad11132eebd0dfdd763"
    assert evolution["path"] == path
    assert evolution["generation_sha256"] == original
    assert evolution["current_sha256"] == changed
    assert evolution["decision"].startswith("D-295 ")
    assert evolution["previous_sha256"] == (
        "1dc496849d277c9f749e2d35300dbc6709027d205769360dbe54e0820b755729"
    )
    assert provenance["generation_source_identities"]["repository_sources"][path] == original
    qualified = provenance["current_qualification_source_identities"]["repository_sources"]
    assert qualified[path] == changed

    stale = current.current_source_identities()
    stale["repository_sources"][path] = original
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=stale)


def test_receipt_binds_only_the_reviewed_current_project_service() -> None:
    provenance = current.qualification_provenance(frozen.FIXTURES)
    evolution = provenance["reviewed_project_service_evolution"]
    path = "apps/api/src/neistra_api/project_service.py"
    original = "fdc799f27504f6c1ed497080ecb3cee8725b9fc32b36d34172e504f3e160fefd"
    appearance = "ebc244bd65cac2de04482183ec70a0aac45a8613ceab14564ac8ad775429c86d"
    previous = "f416c88ad712ad58dabe7b53b6b03774d99e9de49c0a9847c7e071e31796193f"
    changed = "7812d1f9bbbfc2de268a53e334e8cfb19036d5792b8b0f737cf04c5e9287f04e"
    alignment = "0aebc4d977bab18111c5cc9091e2af5463ad178345fb94bb0f95aaac871e8a45"
    trajectory = "2123dd7bfeaa313677aa28d99da6e1f96e86a2bc229f97312ae5191c092bbc9a"
    assignment = "2be28c521d053e05133514cbaeb9963cd057a593007e152714ee4d1ef0bdd08e"
    project_list = "db4dcb52cc409d373453616de30e7401b7888902be9c57f6391ec88e0705370e"
    assert evolution["path"] == path
    assert evolution["generation_sha256"] == original
    assert evolution["current_sha256"] == changed
    assert evolution["appearance_qualification_sha256"] == appearance
    assert evolution["appearance_decision"].startswith("D-277 #141 ")
    assert evolution["previous_qualification_sha256"] == previous
    assert evolution["previous_decision"].startswith("D-278 #203 ")
    assert evolution["list_qualification_sha256"] == project_list
    assert evolution["list_decision"].startswith("D-283 #202 ")
    assert evolution["assignment_qualification_sha256"] == assignment
    assert evolution["assignment_decision"].startswith("D-285 #206 ")
    assert evolution["trajectory_qualification_sha256"] == trajectory
    assert evolution["trajectory_decision"].startswith("D-314 #242 ")
    assert evolution["alignment_qualification_sha256"] == alignment
    assert evolution["alignment_decision"].startswith("D-268-ALIGN #272 ")
    assert evolution["decision"].startswith("D-290-GROUP #314 ")
    assert provenance["generation_source_identities"]["repository_sources"][path] == original
    qualified = provenance["current_qualification_source_identities"]["repository_sources"]
    assert qualified[path] == changed

    for superseded in (
        original,
        appearance,
        previous,
        project_list,
        assignment,
        trajectory,
        alignment,
    ):
        stale = current.current_source_identities()
        stale["repository_sources"][path] = superseded
        with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
            current.qualification_provenance(frozen.FIXTURES, current_sources=stale)


SCIENTIFIC_SOURCES = (
    "tests/support/ligand_property_performance_fixtures.py",
    "packages/neistra_core/src/neistra_core/editing/geometry.py",
    "packages/neistra_core/src/neistra_core/adapters/ligand.py",
    "packages/neistra_core/src/neistra_core/adapters/rdkit_common.py",
    "packages/neistra_core/src/neistra_core/editing/model.py",
    "packages/neistra_core/src/neistra_core/editing/ligand.py",
    "apps/api/src/neistra_api/project_service.py",
    "apps/api/src/neistra_api/model_edit_service.py",
    "packages/neistra_core/src/neistra_core/ligand_properties/calculate.py",
    "packages/neistra_core/src/neistra_core/ligand_properties/input.py",
)
LIBRARY_IDENTITIES = ("rdkit_version", "rdkit_python_sha256", "rdmolops_binary_sha256")


def test_receipt_preserves_history_and_appends_exact_window_observer_transition() -> None:
    provenance = current.qualification_provenance(frozen.FIXTURES)
    evolution = provenance["reviewed_observer_evolution"]
    generation = "dac492eb8a681f31acca9067bdd7b5711fe0d982002a9b2b52ebbd35c69fcb4a"
    atomic = "f5d416101faa4a9bd91307f765d8ccb54db770e9223eeee7e7aa3eaf4b80f4fb"
    previous = "3dee9a5e330d02949ecb1d8e6a19badc626c3f9c5ae4d9e73fab13dca48e851e"
    actual = "312c0c591b031fe678ddf42f0a6183d0523646006e31e4bf7487d30e36eefaf6"
    assert evolution["path"] == current.OBSERVER
    assert evolution["generation_sha256"] == generation
    assert evolution["previous_qualification_sha256"] == previous
    assert evolution["current_sha256"] == actual
    first, second, third = evolution["transitions"]
    assert (first["from_sha256"], first["to_sha256"]) == (generation, atomic)
    assert first["decision"].startswith("D-194 ")
    assert "Atomic observer publication" in first["scope"]
    assert (second["from_sha256"], second["to_sha256"]) == (atomic, previous)
    assert "Opt-in cache observation and controlled staging" in second["scope"]
    assert (third["from_sha256"], third["to_sha256"]) == (previous, actual)
    assert "Finite ordinary-window ownership" in third["scope"]
    assert third["decision"].startswith("D-220 ")
    assert provenance["qualification_driver"]["sha256"] == frozen.sha(current.HERE.read_bytes())
    assert provenance["qualification_driver"]["sha256"] not in {
        generation,
        atomic,
        previous,
        actual,
    }
    sources = provenance["current_qualification_source_identities"]
    assert set(sources["repository_sources"]) == {*SCIENTIFIC_SOURCES, current.OBSERVER}
    assert set(sources) == {"repository_sources", *LIBRARY_IDENTITIES}


@pytest.mark.parametrize(
    "observer",
    [
        "0" * 64,
        "dac492eb8a681f31acca9067bdd7b5711fe0d982002a9b2b52ebbd35c69fcb4a",
        "f5d416101faa4a9bd91307f765d8ccb54db770e9223eeee7e7aa3eaf4b80f4fb",
        "3dee9a5e330d02949ecb1d8e6a19badc626c3f9c5ae4d9e73fab13dca48e851e",
    ],
)
def test_only_exact_reviewed_current_observer_is_admitted(observer: str) -> None:
    sources = current.current_source_identities()
    sources["repository_sources"][current.OBSERVER] = observer
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


@pytest.mark.parametrize("path", SCIENTIFIC_SOURCES)
def test_each_scientific_or_generator_source_drift_refuses(path: str) -> None:
    sources = current.current_source_identities()
    sources["repository_sources"][path] = "0" * 64
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


@pytest.mark.parametrize("identity", LIBRARY_IDENTITIES)
def test_each_library_identity_drift_refuses(identity: str) -> None:
    sources = current.current_source_identities()
    sources[identity] = "unapproved-version" if identity == "rdkit_version" else "0" * 64
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


@pytest.mark.parametrize("path", (*SCIENTIFIC_SOURCES, current.OBSERVER, "extra-source.py"))
def test_repository_identity_keys_are_exact(path: str) -> None:
    sources = current.current_source_identities()
    if path == "extra-source.py":
        sources["repository_sources"][path] = "0" * 64
    else:
        sources["repository_sources"].pop(path)
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


@pytest.mark.parametrize(
    "identity", (*LIBRARY_IDENTITIES, "repository_sources", "extra-library-identity")
)
def test_source_identity_top_level_keys_are_exact(identity: str) -> None:
    sources = current.current_source_identities()
    if identity == "extra-library-identity":
        sources[identity] = "0" * 64
    else:
        sources.pop(identity)
    with pytest.raises(AssertionError, match="Unapproved scientific, observer or library"):
        current.qualification_provenance(frozen.FIXTURES, current_sources=sources)


def test_altered_original_refuses_before_any_output_or_scientific_work(tmp_path: Path) -> None:
    copied = tmp_path / "fixtures"
    shutil.copytree(frozen.FIXTURES, copied)
    path = copied / "paired-chromium-10.sdf"
    path.write_bytes(path.read_bytes() + b"changed original")
    output = tmp_path / "qualification"
    with pytest.raises(AssertionError, match="Frozen fixture bytes changed"):
        current.qualify(copied, output, {"paired-chromium-10"})
    assert not output.exists()


def test_altered_generation_manifest_refuses_even_if_its_fixture_hash_is_updated(
    tmp_path: Path,
) -> None:
    copied = tmp_path / "fixtures"
    shutil.copytree(frozen.FIXTURES, copied)
    path = copied / "paired-chromium-10.sdf"
    path.write_bytes(path.read_bytes() + b"changed original")
    manifest_path = copied / "manifest.json"
    manifest = json.loads(manifest_path.read_bytes())
    row = next(row for row in manifest["fixtures"] if row["id"] == "paired-chromium-10")
    row.update(bytes=path.stat().st_size, sha256=frozen.sha(path.read_bytes()))
    manifest_path.write_text(json.dumps(manifest))
    with pytest.raises(AssertionError, match="Frozen generation manifest changed"):
        current.qualification_provenance(copied)


def test_legacy_qualifier_keeps_its_original_source_refusal(tmp_path: Path) -> None:
    with pytest.raises(AssertionError):
        frozen.qualify(frozen.FIXTURES, tmp_path / "legacy-qualification", {"paired-chromium-10"})


def install_protocol_only_trials(monkeypatch: pytest.MonkeyPatch) -> None:
    """Exercise receipt failure paths without chemistry or history database work."""
    from tests.support import ligand_property_performance_qualification as observer

    monkeypatch.setattr(frozen, "verify_original", lambda *args: SimpleNamespace(
        source=SimpleNamespace(facts={}), warnings=[],
    ))
    monkeypatch.setattr(
        observer, "fixture_trial", lambda *args, **kwargs: {"protocol_control": True}
    )
    monkeypatch.setattr(frozen, "history_control", lambda *args: {"protocol_control": True})


@pytest.mark.parametrize(
    "drift", ["source", "observer", "library", "fixture", "manifest", "driver"]
)
def test_postrun_provenance_drift_refuses_and_preserves_incomplete_receipt(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    drift: str,
) -> None:
    copied = tmp_path / "fixtures"
    shutil.copytree(frozen.FIXTURES, copied)
    original_sources = copy.deepcopy(frozen.source_identities())
    install_protocol_only_trials(monkeypatch)
    identity = "paired-chromium-10"
    output = tmp_path / "qualification"

    def history(*args: Any) -> dict[str, Any]:
        if drift in {"source", "observer", "library"}:
            changed = copy.deepcopy(original_sources)
            if drift == "source":
                changed["repository_sources"][SCIENTIFIC_SOURCES[0]] = "0" * 64
            elif drift == "observer":
                changed["repository_sources"][current.OBSERVER] = "0" * 64
            else:
                changed["rdmolops_binary_sha256"] = "0" * 64
            monkeypatch.setattr(frozen, "source_identities", lambda: changed)
        elif drift == "fixture":
            path = copied / (identity + ".sdf")
            path.write_bytes(path.read_bytes() + b"changed after trial")
        elif drift == "manifest":
            path = copied / "manifest.json"
            path.write_bytes(path.read_bytes() + b"\n")
        else:
            driver = tmp_path / "changed-driver.py"
            driver.write_bytes(current.HERE.read_bytes() + b"\n")
            monkeypatch.setattr(current, "HERE", driver)
        return {"protocol_control": True}

    monkeypatch.setattr(frozen, "history_control", history)
    with pytest.raises(AssertionError):
        current.qualify(copied, output, {identity})
    receipt_path = output / "results.json"
    receipt = json.loads(receipt_path.read_bytes())
    assert receipt["complete"] is False
    assert [case["id"] for case in receipt["cases"]] == [identity]
    assert receipt["provenance"]["generation_manifest_sha256"] == (
        "7826731f86f04fe9b22a56fa35a5755885da041979cfc9938c315b1777a01421"
    )
    before = receipt_path.read_bytes()
    with pytest.raises(AssertionError, match="Preserve prior qualification attempts"):
        current.qualify(copied, output, {identity})
    assert receipt_path.read_bytes() == before


def test_interrupted_trial_preserves_completed_prefix_without_claiming_completion(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from tests.support import ligand_property_performance_qualification as observer

    install_protocol_only_trials(monkeypatch)
    manifest = json.loads((frozen.FIXTURES / "manifest.json").read_bytes())
    identities = [row["id"] for row in manifest["fixtures"][:2]]
    calls = 0

    def trial(*args: Any, **kwargs: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        if calls == 2:
            raise RuntimeError("Synthetic interrupted trial")
        return {"protocol_control": True}

    monkeypatch.setattr(observer, "fixture_trial", trial)
    output = tmp_path / "qualification"
    with pytest.raises(RuntimeError, match="Synthetic interrupted trial"):
        current.qualify(frozen.FIXTURES, output, set(identities))
    receipt_path = output / "results.json"
    before = receipt_path.read_bytes()
    receipt = json.loads(before)
    assert receipt["complete"] is False
    assert [case["id"] for case in receipt["cases"]] == identities[:1]
    assert "count" not in receipt
    assert calls == 2
    with pytest.raises(AssertionError, match="Preserve prior qualification attempts"):
        current.qualify(frozen.FIXTURES, output, set(identities))
    assert receipt_path.read_bytes() == before
