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
            {
                "path": "rate",
                "unit": "1 / other",
                "value": "1.0 1 / other",
                "schema": {"type": "number"},
            },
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


def test_review_quantity_authorization(client: ApiClient, registry: Registry) -> None:  # noqa: F811
    from neistra_api.host_runs import path_for, read, save

    registry.tool["workbench"]["settings"] = [{"config_field": "options", "title": "Protocol"}]
    unit = "kilojoule_per_mole / nanometer ** 2"
    path = "protocol.force"
    field = {"path": path, "schema": {"type": "number"}, "unit": unit, "default": "1.0 " + unit}
    catalog = {"version": 1, "engine_version": "1.0", "fields": [field]}

    def inject(snapshot: Payload) -> None:
        snapshot["workbench"] = {"settings": {"options": catalog}}

    registry.hook = inject
    project = create_project(client)["id"]
    url = f"/api/v1/projects/{project}/host/reviews"
    draft = _draft({}).model_dump()
    original = client.post(url, json=draft)
    assert original.status_code == 201, original.text
    receipt = original.json()
    assert receipt["producer_settings"][0]["fields"][0]["unit"] == unit
    quantity = "-1.25e+01 " + unit
    draft["settings"] = {"options": {path: quantity}}
    assert client.post(url, json=draft).status_code == 409
    draft["settings_review_id"] = receipt["id"]
    result = client.post(url, json=draft)
    assert result.status_code == 201, result.text
    assert result.json()["effective"] == draft["settings"]
    assert client.post(url, json={**draft, "settings_review_id": "0" * 32}).status_code == 409
    other = create_project(client, "Other")["id"]
    assert client.post(url.replace(project, other), json=draft).status_code == 409
    for mapping in [
        {path: "1.2 1 / picosecond"},
        {path: "1.2 /tmp/abc"},
        {path: "1e999 " + unit},
        {path: "nan " + unit},
        {path: quantity + "\n"},
        {path: quantity + "; extra"},
        {path: quantity + " / second"},
        {path: "1.0"},
        {path: [quantity]},
        {"elsewhere": quantity},
        {"protocol": {"force": quantity}},
        {path: quantity, "other": "/private/file"},
    ]:
        response = client.post(url, json={**draft, "settings": {"options": mapping}})
        assert response.status_code == 409, mapping
    catalog["engine_version"] = "2.0"
    assert client.post(url, json=draft).status_code == 409
    catalog["engine_version"] = "1.0"
    journal = path_for(client.app.state.settings, project, receipt["id"])
    source = read(journal)
    for key, value in (
        ("catalog_digest", "1" * 64),
        ("descriptor_fingerprint", "1" * 64),
        ("expected_revision", 1),
    ):
        altered = source.model_copy(deep=True)
        altered.draft[key] = value
        save(journal, altered)
        assert client.post(url, json=draft).status_code == 409
    for key, value in (("archived", True), ("environment", "1" * 64), ("fingerprint", "1" * 64)):
        save(journal, source.model_copy(update={key: value}))
        assert client.post(url, json=draft).status_code == 409


def test_producer_summary() -> None:
    from neistra_api.host_adapter import HostError
    from neistra_api.host_settings import producer_review

    assert producer_review({}) == ({}, [])
    review: Payload = dict(
        rows={"Repeats": 2, "Seed": 2**54, "Quick": False},
        warnings=["Check repeats"],
        internal="hidden",
    )
    snapshot = {"workbench": {"review": review}}
    assert producer_review(snapshot) == (
        {"Repeats": 2, "Seed": str(2**54), "Quick": False},
        [{"message": "Check repeats", "blocking": False}],
    )
    review.update(
        rows={
            "a": "/tmp/data",
            "API key": "private",
            "b": {"extra": 42},
            "c": "d" * 32,
            "d": float("nan"),
        },
        warnings=[],
    )
    rows, notices = producer_review(snapshot)
    assert not rows and notices[0]["blocking"]
    for warning in ["Authorization: private", "input at /tmp/scratch", {"hidden": True}]:
        review["warnings"] = [warning]
        with pytest.raises(HostError):
            producer_review(snapshot)


@pytest.mark.parametrize("malformed", [[], ["details"], "", False, 0])
def test_invalid_producer_review_containers(malformed: object) -> None:
    from neistra_api.host_adapter import HostError
    from neistra_api.host_settings import producer_review

    for value in [malformed, {"review": malformed}, {"review": {"rows": malformed}}]:
        with pytest.raises(HostError) as caught:
            producer_review({"workbench": value})
        assert caught.value.code == "invalid_producer_review"


def test_optional_and_flat_producer_review() -> None:
    from neistra_api.host_settings import producer_review

    for value in [None, {}, {"review": None}, {"review": {"warnings": [], "internal": "private"}}]:
        assert producer_review({"workbench": value}) == ({}, [])
    assert producer_review({"settings": {"copies": 2}, "workbench": {"review": {"copies": 2}}}) == (
        {"copies": 2},
        [],
    )
    rows, notices = producer_review({"workbench": {"review": {"extra": "hidden"}}})
    assert not rows and notices[0]["blocking"]
