"""Project versioned controls from verified producer reviews."""

from __future__ import annotations

from .host_adapter import HostError, Payload
from .host_api import _public, _schema


def _names(value: object) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(k, str) and k.strip() for k in value):
        raise ValueError
    return value


def _control(field: Payload) -> Payload:
    keys = ("path", "label", "unit", "value", "default", "description", "common")
    result = {k: field[k] for k in keys if k in field}
    # Each field may carry the full model schema. Keep only its own dependencies.
    raw = dict(field["schema"])
    definitions = raw.pop("$defs", {})
    root = _schema({"properties": {"field": raw}, "$defs": definitions}, {"field"})
    if root["$defs"]:
        raw["$defs"] = root["$defs"]
    result["schema"] = raw
    try:
        _public(result.get("description"))
    except ValueError:
        del result["description"]
    return result


def _project(spec: Payload, catalog: Payload) -> Payload:
    if type(catalog["version"]) is not int or catalog["version"] != 1:
        raise ValueError
    engine = catalog["engine_version"]
    if not isinstance(engine, str) or not engine.strip():
        raise ValueError
    fields = catalog["fields"]
    if not isinstance(fields, list) or not 1 <= len(fields) <= 512:
        raise ValueError
    paths = _names([field["path"] for field in fields])
    if len(paths) != len(set(paths)) or any(not isinstance(f["schema"], dict) for f in fields):
        raise ValueError
    warnings = list(_names(catalog.get("warnings", [])))
    controls = []
    for field in fields:
        # Compound unit strings cannot be entered through path-free settings.
        # Leave the producer in control of those defaults.
        unit = field.get("unit")
        if isinstance(unit, str) and ("/" in unit or "\\" in unit):
            warnings.append(f"{field['path']} uses an unsupported unit. Its value is unchanged.")
            continue
        controls.append(_control(field))
    if not controls:
        raise ValueError
    paths = [field["path"] for field in controls]
    schedules = []
    used: set[str] = set()
    for schedule in catalog.get("schedules", []):
        names = _names(schedule["fields"])
        count = _names([schedule["count_field"]])[0]
        keys = {count, *names}
        if not names or len(keys) != len(names) + 1 or keys & used or keys - set(paths):
            raise ValueError
        used.update(keys)
        schedules.append({"fields": names, "count_field": count, "title": schedule["title"]})
    result = {
        "config_field": spec["config_field"],
        "title": spec["title"],
        "managed_fields": _names(spec.get("managed_fields", [])),
        "version": 1,
        "engine_name": catalog.get("engine_name"),
        "engine_version": engine,
        "source": catalog.get("source"),
        "warnings": warnings,
        "fields": controls,
        "schedules": schedules,
    }
    _public(result)
    return result


def reviewed_settings(snapshot: Payload) -> list[Payload]:
    """Only expose declared, client-editable providers. Keep full receipts private."""
    try:
        descriptor = snapshot["descriptor"]
        specs = descriptor.get("workbench", {}).get("settings", [])
        if not specs:
            return []
        names = _names([spec["config_field"] for spec in specs])
        catalogs = snapshot["workbench"]["settings"]
        if (
            len(set(names)) != len(names)
            or not isinstance(catalogs, dict)
            or set(names) != catalogs.keys()
            or any(
                name not in descriptor["spec"]["editable"]
                or descriptor["ownership"].get(name) != "client"
                for name in names
            )
        ):
            raise ValueError
        return [_project(spec, catalogs[spec["config_field"]]) for spec in specs]
    except (KeyError, ValueError, TypeError, AttributeError, RecursionError):
        raise HostError("invalid_review") from None
