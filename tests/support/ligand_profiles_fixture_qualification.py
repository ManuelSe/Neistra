"""Requalify unchanged benchmark originals with explicit current source provenance.

Generation records remain immutable. The reviewed observer transitions add atomic
publication, opt-in cache/staging and finite ordinary-window ownership. The modeled
coordinate-availability correction has its own exact current qualification identity.
The attributed CCD descriptor path adds two reviewed descriptor source identities.
Project-service qualification preserves local presentation history and now checks
workspace eligibility and publication guards during ordinary editing.
This is not native performance evidence.
"""

from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
from typing import Any

from tests.support import ligand_property_performance_fixtures as frozen

GENERATION_MANIFEST_SHA256 = "7826731f86f04fe9b22a56fa35a5755885da041979cfc9938c315b1777a01421"
OBSERVER = "tests/support/ligand_property_performance_qualification.py"
GENERATION_OBSERVER_SHA256 = "dac492eb8a681f31acca9067bdd7b5711fe0d982002a9b2b52ebbd35c69fcb4a"
ATOMIC_PUBLICATION_OBSERVER_SHA256 = (
    "f5d416101faa4a9bd91307f765d8ccb54db770e9223eeee7e7aa3eaf4b80f4fb"
)
PREVIOUS_QUALIFICATION_OBSERVER_SHA256 = (
    "3dee9a5e330d02949ecb1d8e6a19badc626c3f9c5ae4d9e73fab13dca48e851e"
)
QUALIFICATION_OBSERVER_SHA256 = "312c0c591b031fe678ddf42f0a6183d0523646006e31e4bf7487d30e36eefaf6"
MODEL_EDITOR = "packages/neistra_core/src/neistra_core/editing/model.py"
GENERATION_MODEL_EDITOR_SHA256 = "0c926ad8a182df8d61afacdfca0df3b59ba923b8c7acdd041a9b15e0cb2f5f20"
QUALIFICATION_MODEL_EDITOR_SHA256 = (
    "a7259acdd461d46a0f5970e5224333e7f3d25d4feca28ad11132eebd0dfdd763"
)
LIGAND_EDITOR = "packages/neistra_core/src/neistra_core/editing/ligand.py"
QUALIFICATION_LIGAND_EDITOR_SHA256 = (
    "702de75d1c530a4fa136ff7912013ad1f8a07c840e1f10de35d765315ee30d06"
)
PROJECT_SERVICE = "apps/api/src/neistra_api/project_service.py"
GENERATION_PROJECT_SERVICE_SHA256 = (
    "fdc799f27504f6c1ed497080ecb3cee8725b9fc32b36d34172e504f3e160fefd"
)
APPEARANCE_PROJECT_SERVICE_SHA256 = (
    "ebc244bd65cac2de04482183ec70a0aac45a8613ceab14564ac8ad775429c86d"
)
PREVIOUS_PROJECT_SERVICE_SHA256 = (
    "f416c88ad712ad58dabe7b53b6b03774d99e9de49c0a9847c7e071e31796193f"
)
QUALIFICATION_PROJECT_SERVICE_SHA256 = (
    "7812d1f9bbbfc2de268a53e334e8cfb19036d5792b8b0f737cf04c5e9287f04e"
)
ALIGNMENT_PROJECT_SERVICE_SHA256 = (
    "0aebc4d977bab18111c5cc9091e2af5463ad178345fb94bb0f95aaac871e8a45"
)
TRAJECTORY_PROJECT_SERVICE_SHA256 = (
    "2123dd7bfeaa313677aa28d99da6e1f96e86a2bc229f97312ae5191c092bbc9a"
)
ASSIGNMENT_PROJECT_SERVICE_SHA256 = (
    "2be28c521d053e05133514cbaeb9963cd057a593007e152714ee4d1ef0bdd08e"
)
LIST_PROJECT_SERVICE_SHA256 = (
    "db4dcb52cc409d373453616de30e7401b7888902be9c57f6391ec88e0705370e"
)
EDIT_SERVICE = "apps/api/src/neistra_api/model_edit_service.py"
GENERATION_EDIT_SERVICE_SHA256 = "a8bb79ec0de7680c81736205e7100c18e87b3faa9c5b7ccf32f37f1fbef5a97c"
QUALIFICATION_EDIT_SERVICE_SHA256 = (
    "0c843ad45dde96a3029d5c31fc526c5183e4ce646ef96f8e8ffc6d2b3c9d9007"
)
DESCRIPTOR_TRANSITIONS = {
    "packages/neistra_core/src/neistra_core/ligand_properties/input.py": (
        "d67db6eb51ff9754cecc7f0338a658ff3c7ead00532b706feda099f5e08cf99c",
        "57ea65201b6f4b12add9ffbad4145547b889750ed3cba607da6a3c17faccd9cb",
    ),
    "packages/neistra_core/src/neistra_core/ligand_properties/calculate.py": (
        "696b4f634db97ab0bbb11ab04c4ccd3cd405a950d0150712d5c11824a636d432",
        "d2849c298a21139f461c657edd4112c999226542356fbb1a48b7e4d227e17a45",
    ),
}
HERE = Path(__file__).resolve()


def current_source_identities() -> dict[str, Any]:
    sources = frozen.source_identities()
    sources["repository_sources"][LIGAND_EDITOR] = frozen.sha(
        (frozen.ROOT / LIGAND_EDITOR).read_bytes()
    )
    return sources


def qualification_provenance(
    directory: Path,
    *,
    current_sources: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Validate every original before any adapter, editor or history operation."""
    manifest_path = directory / "manifest.json"
    assert not manifest_path.is_symlink()
    body = manifest_path.read_bytes()
    assert frozen.sha(body) == GENERATION_MANIFEST_SHA256, "Frozen generation manifest changed"
    manifest = json.loads(body)
    assert manifest["settings"] == frozen.SETTINGS
    generation = manifest["source_identities"]
    assert generation["repository_sources"][OBSERVER] == GENERATION_OBSERVER_SHA256
    assert generation["repository_sources"][MODEL_EDITOR] == GENERATION_MODEL_EDITOR_SHA256
    assert generation["repository_sources"][PROJECT_SERVICE] == GENERATION_PROJECT_SERVICE_SHA256
    assert LIGAND_EDITOR not in generation["repository_sources"]
    assert generation["repository_sources"][EDIT_SERVICE] == GENERATION_EDIT_SERVICE_SHA256
    expected_current = copy.deepcopy(generation)
    expected_current["repository_sources"][EDIT_SERVICE] = QUALIFICATION_EDIT_SERVICE_SHA256
    expected_current["repository_sources"][OBSERVER] = QUALIFICATION_OBSERVER_SHA256
    expected_current["repository_sources"][MODEL_EDITOR] = QUALIFICATION_MODEL_EDITOR_SHA256
    expected_current["repository_sources"][LIGAND_EDITOR] = QUALIFICATION_LIGAND_EDITOR_SHA256
    expected_current["repository_sources"][PROJECT_SERVICE] = QUALIFICATION_PROJECT_SERVICE_SHA256
    for path, (original, reviewed) in DESCRIPTOR_TRANSITIONS.items():
        assert generation["repository_sources"][path] == original
        expected_current["repository_sources"][path] = reviewed
    current = current_source_identities() if current_sources is None else current_sources
    assert current == expected_current, "Unapproved scientific, observer or library source drift"
    records = manifest["fixtures"]
    assert len(records) == 44 and len({row["id"] for row in records}) == 44
    assert {row["id"] for row in records} == {row.id for row in frozen.specifications()}
    artifacts = {}
    for row in records:
        path = directory / row["filename"]
        assert path.parent == directory and path.is_file() and not path.is_symlink()
        payload = path.read_bytes()
        assert len(payload) == row["bytes"] and frozen.sha(payload) == row["sha256"], (
            "Frozen fixture bytes changed",
            row["id"],
        )
        artifacts[row["id"]] = {"bytes": len(payload), "sha256": frozen.sha(payload)}
    return {
        "schema": "profile-fixture-qualification-source-v1",
        "scope": "Current source-bound offline requalification, separate from original generation",
        "generation_manifest_sha256": GENERATION_MANIFEST_SHA256,
        "generation_source_identities": generation,
        "current_qualification_source_identities": current,
        "reviewed_observer_evolution": {
            "path": OBSERVER,
            "generation_sha256": GENERATION_OBSERVER_SHA256,
            "previous_qualification_sha256": PREVIOUS_QUALIFICATION_OBSERVER_SHA256,
            "current_sha256": QUALIFICATION_OBSERVER_SHA256,
            "scope": "Explicit qualification-only observer evolution; fixture methods unchanged",
            "transitions": [
                {
                    "from_sha256": GENERATION_OBSERVER_SHA256,
                    "to_sha256": ATOMIC_PUBLICATION_OBSERVER_SHA256,
                    "scope": "Atomic observer publication; scientific fixture functions unchanged",
                    "decision": "D-194 #160 generation/current qualification clarification",
                },
                {
                    "from_sha256": ATOMIC_PUBLICATION_OBSERVER_SHA256,
                    "to_sha256": PREVIOUS_QUALIFICATION_OBSERVER_SHA256,
                    "scope": (
                        "Opt-in cache observation and controlled staging; fixture methods unchanged"
                    ),
                    "basis": "Reviewed bounded observer-provenance evolution",
                },
                {
                    "from_sha256": PREVIOUS_QUALIFICATION_OBSERVER_SHA256,
                    "to_sha256": QUALIFICATION_OBSERVER_SHA256,
                    "scope": (
                        "Finite ordinary-window ownership and source-bound observation; "
                        "fixture methods unchanged"
                    ),
                    "decision": "D-220 fixed ordinary runner qualification lifetimes",
                },
            ],
        },
        "reviewed_model_editor_evolution": {
            "path": MODEL_EDITOR,
            "generation_sha256": GENERATION_MODEL_EDITOR_SHA256,
            "current_sha256": QUALIFICATION_MODEL_EDITOR_SHA256,
            "previous_sha256": "1dc496849d277c9f749e2d35300dbc6709027d205769360dbe54e0820b755729",
            "previous_decision": "D-264 #163 observed-coordinate originals",
            "scope": "Working choices and local automatic hydrogen maintenance",
            "decision": "D-295 #225 current offline qualification of explicit graphs",
        },
        "qualification_coordinate_availability_source": {
            "path": LIGAND_EDITOR,
            "sha256": QUALIFICATION_LIGAND_EDITOR_SHA256,
            "coordinate_sha256": "d3624c8a36f7d5c2cf69e8876ccbd902cc75966ef5ef379d04e73e014785ccd6",
            "coordinate_decision": "D-265 #163 coordinate availability",
            "previous_sha256": "253b293c81363dd4ae88f9d9c1ea63209d779d6e8073972d4de4c6828234990d",
            "previous_decision": "D-295 #225 retain chemical choices and H intent",
            "decision": "D-269-ALIGN #278 share the qualified graph projection",
        },
        "reviewed_edit_service_evolution": {
            "path": EDIT_SERVICE,
            "generation_sha256": GENERATION_EDIT_SERVICE_SHA256,
            "current_sha256": QUALIFICATION_EDIT_SERVICE_SHA256,
            "decision": "D-295 #225 bounded evidence recovery for molecular edits",
        },
        "reviewed_descriptor_evolution": {
            "decision": "D-295 #225 working chemistry for incomplete graphs",
            "previous_input_sha256": (
                "0d8a06cfa511dec1a43b7a384f30cd916ea7af165d3b7d5c90fbf431cc0236fb"
            ),
            "previous_decision": "D-290 #205 prepared phosphate chemistry",
            "reference_input_sha256": (
                "fce1d3e1860c215d0b19237711199e5eb38097215f3352d35e1ac40904ff9493"
            ),
            "reference_decision": "D-273 #197 attributed CCD reference descriptors",
            "scope": "Current ligand interpretation with explicit graph controls",
            "transitions": [
                {"path": path, "from_sha256": original, "to_sha256": reviewed}
                for path, (original, reviewed) in DESCRIPTOR_TRANSITIONS.items()
            ],
        },
        "reviewed_project_service_evolution": {
            "path": PROJECT_SERVICE,
            "generation_sha256": GENERATION_PROJECT_SERVICE_SHA256,
            "current_sha256": QUALIFICATION_PROJECT_SERVICE_SHA256,
            "previous_qualification_sha256": PREVIOUS_PROJECT_SERVICE_SHA256,
            "appearance_qualification_sha256": APPEARANCE_PROJECT_SERVICE_SHA256,
            "appearance_decision": "D-277 #141 local appearance and viewer-setting reconciliation",
            "previous_decision": "D-278 #203 workspace eligibility during fixture edits and undo",
            "list_qualification_sha256": LIST_PROJECT_SERVICE_SHA256,
            "list_decision": "D-283 #202 exact project list checkpoint comparison",
            "assignment_qualification_sha256": ASSIGNMENT_PROJECT_SERVICE_SHA256,
            "assignment_decision": "D-285 #206 persistent ligand assignments and active choice",
            "trajectory_qualification_sha256": TRAJECTORY_PROJECT_SERVICE_SHA256,
            "trajectory_decision": "D-314 #242 trajectory bindings and protected project history",
            "scope": "Preserve static fixture edits and undo across copy and receipt changes",
            "alignment_qualification_sha256": ALIGNMENT_PROJECT_SERVICE_SHA256,
            "alignment_decision": "D-268-ALIGN #272 reversible alignment publication",
            "decision": "D-290-GROUP #314 optional grouped import with one inverse",
        },
        "qualification_driver": {"path": str(HERE), "sha256": frozen.sha(HERE.read_bytes())},
        "fixtures": artifacts,
        "fixture_count": 44,
        "original_generation_manifest_and_artifacts_unchanged": True,
        "native_performance_qualification": False,
    }


def qualify(directory: Path, output: Path, selected: set[str] | None = None) -> dict[str, Any]:
    assert not output.exists(), "Preserve prior qualification attempts"
    provenance = qualification_provenance(directory)
    assert selected is None or (selected and selected <= set(provenance["fixtures"]))
    from neistra_core.editing.ligand import has_observed_coordinates

    from tests.support.ligand_property_performance_qualification import fixture_trial

    output.mkdir(parents=True)
    manifest = json.loads((directory / "manifest.json").read_bytes())
    cases = []
    for row in manifest["fixtures"]:
        if selected is not None and row["id"] not in selected:
            continue
        print("START", row["id"], flush=True)
        record, payload = frozen.load_fixture(row["id"], directory)
        before = frozen.verify_original(payload, record["intended_smiles"], record["filename"])
        assert has_observed_coordinates(before), ("Expected observed coordinates", row["id"])
        trial = fixture_trial(
            before, payload, record["filename"], intended_smiles=record["intended_smiles"]
        )
        history = frozen.history_control(payload, record["filename"], output / row["id"])
        cases.append(
            {"id": row["id"], "sha256": frozen.sha(payload), "trial": trial, "history": history}
        )
        (output / "results.json").write_text(
            json.dumps(
                {
                    "scope": "Current offline adapter/editor/kernel/H/history controls only",
                    "complete": False,
                    "provenance": provenance,
                    "cases": cases,
                },
                indent=2,
                allow_nan=False,
            )
            + "\n"
        )
        print("PASS", row["id"], flush=True)
    assert len(cases) == (len(selected) if selected is not None else 44)
    assert qualification_provenance(directory) == provenance, "Qualification inputs drifted"
    result = {
        "scope": "Current offline original reparse/editor/kernel/H/history; no native timing claim",
        "complete": True,
        "count": len(cases),
        "provenance": provenance,
        "cases": cases,
    }
    (output / "results.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--fixtures", type=Path, default=frozen.FIXTURES)
    parser.add_argument("--ids", nargs="+")
    args = parser.parse_args()
    qualify(args.fixtures, args.output, set(args.ids) if args.ids else None)


if __name__ == "__main__":
    main()
