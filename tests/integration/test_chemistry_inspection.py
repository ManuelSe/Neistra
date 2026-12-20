from typing import Any

from tests.integration.test_ligand_property_lifecycle import assigned_pn0, source
from tests.integration.test_model_edits import edit
from tests.integration.test_selection_edits import project_with_ligand
from tests.support.api_client import ApiClient


def inspect(client: ApiClient, project: dict[str, Any], ids: list[int]) -> Any:
    entry = project["entries"][0]
    return client.post(
        f"/api/v1/projects/{project['id']}/entries/{entry['id']}/chemistry",
        json={
            "expected_revision": project["revision"],
            "expected_artifact_id": entry["current_artifact_id"],
            "instance_id": None if ids else entry["ligand_designation"]["instance_id"],
            "atom_ids": ids,
        },
    )


def test_inspection_is_bound_to_decision_revision_and_real_endpoints(client: ApiClient) -> None:
    before, entry = project_with_ligand(client)
    assert inspect(client, before, [2, 2]).status_code == 422
    explicit = edit(client, before, entry, [1, 2], {"operation": "bond.set", "order": None})
    assert explicit.status_code == 200, explicit.text
    current = explicit.json()["project"]
    assert inspect(client, before, [1, 2]).status_code == 409
    sites = inspect(client, current, [2, 1]).json()["sites"]
    order = next(s for s in sites if s["field"] == "order")
    assert order["overridden"] and order["editable"] and order["value"] is None
    assert order["source"] == "explicit"
    assert len(sites) == 3
    reset = edit(
        client, current, entry, [1, 2], {"operation": "bond.set", "order": None, "automatic": True}
    )
    sites = inspect(client, reset.json()["project"], [1, 2]).json()["sites"]
    assert all(not s["overridden"] for s in sites)


def test_inspect_real_pn0_sites_before_and_after_substitution(client: ApiClient) -> None:
    initial = assigned_pn0(client)
    report = inspect(client, initial, []).json()
    assert report["atom_ids"] == source(initial)["atom_ids"]
    assert any(s["label"] == "H181" and s["editable"] for s in report["sites"])
    entry = source(initial)["entry_id"]
    changed = edit(
        client,
        initial,
        entry,
        [7494],
        {"operation": "atom.element", "element": "C"},
        hydrogen_policy="automatic",
    ).json()["project"]
    current = inspect(client, changed, []).json()
    assert len(current["atom_ids"]) == 52
    assert current["total"] == len(current["sites"])
    assert {s["source"] for s in current["sites"]} >= {"retained", "coordination", "valence"}
    metal = next(s for s in current["sites"] if s["source"] == "coordination")
    assert set(metal["atom_ids"]) == {7470, 7417} and not metal["editable"]
    assert all(
        set(s["atom_ids"]) <= set(current["atom_ids"]) for s in current["sites"] if s["editable"]
    )
    methyl = {s["field"]: s for s in current["sites"] if s["atom_ids"] == [7494]}
    assert methyl["formal_charge"]["value"] == 0
    assert methyl["hydrogen_count"]["value"] == 3
