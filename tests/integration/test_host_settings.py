import pytest
from neistra_api.host_adapter import Payload
from neistra_api.host_catalog import _fingerprint

from tests.integration.test_host_review import _draft
from tests.integration.test_host_runs import Registry, registry  # noqa: F401
from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient


@pytest.mark.parametrize("case", ["valid", "missing", "version", "path", "duplicate", "unknown"])
def test_versioned_review_settings(client: ApiClient, registry: Registry, case: str) -> None:  # noqa: F811
    registry.tool["workbench"]["settings"] = [
        {"config_field": "options", "title": "Protocol", "managed_fields": ["threshold"]}
    ]
    fields = [
        {
            "path": "a.x",
            "label": "X",
            "schema": {"type": "array", "items": {"type": "number"}},
            "value": [0.1],
            "internal": "hidden",
        },
        {"path": "count", "label": "Count", "schema": {"type": "integer"}, "value": 1},
    ]
    catalog = {
        "engine_version": "1.0",
        "version": 2 if case == "version" else 1,
        "warnings": ["/private/file" if case == "path" else "Review the defaults"],
        "fields": fields + ([fields[0]] if case == "duplicate" else []),
        "schedules": [
            {
                "title": "Series",
                "fields": ["a.x"],
                "count_field": "absent" if case == "unknown" else "count",
            }
        ],
    }

    def inject(snapshot: Payload) -> None:
        if case != "missing":
            snapshot["workbench"] = {
                "settings": {"options": catalog},
                "review": {"private": "hidden"},
            }

    registry.hook = inject
    project = create_project(client)["id"]
    response = client.post(f"/api/v1/projects/{project}/host/reviews", json=_draft({}).model_dump())
    assert "hidden" not in response.text and "/private" not in response.text
    if case == "valid":
        assert response.status_code == 201, response.text
        result = response.json()
        assert result["fingerprint"] == _fingerprint(registry.snapshot)
        (provider,) = result["producer_settings"]
        assert provider["fields"][0]["path"] == "a.x"
        assert provider["engine_version"] == "1.0"
        assert provider["managed_fields"] == ["threshold"]
        assert provider["schedules"] == catalog["schedules"]
    else:
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "invalid_review"


def test_provider_projection_keeps_only_portable_controls() -> None:
    from neistra_api.host_settings import reviewed_settings

    provider = {"config_field": "settings", "title": "Controls"}
    catalog = {
        "version": 1,
        "engine_version": "1",
        "fields": [
            {
                "path": "step",
                "schema": {"type": "number", "$defs": {"Other": {"description": "/private"}}},
                "description": "/private/help",
                "value": 2,
            },
            {"path": "rate", "unit": "1 / ps", "value": "1.0 1 / ps", "schema": {"type": "number"}},
        ],
    }
    snapshot = {
        "descriptor": {
            "workbench": {"settings": [provider]},
            "ownership": {"settings": "client"},
            "spec": {"editable": ["settings"]},
        },
        "workbench": {"settings": {"settings": catalog}},
    }
    (result,) = reviewed_settings(snapshot)
    assert result["fields"] == [{"path": "step", "schema": {"type": "number"}, "value": 2}]
    assert result["warnings"] and "rate" in result["warnings"][0]
