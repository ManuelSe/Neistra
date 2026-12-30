"""Project versioned controls from verified producer reviews."""

from __future__ import annotations

import math
import re

from .host_adapter import HostError, Payload
from .host_api import _public, _schema, private_editor_settings

# Deliberately small vocabulary. A field declaration must match literally,
# and neither paths nor expressions are evaluated.
_COMPOUND = re.compile(
    r"(?:1 / (?:second|millisecond|microsecond|nanosecond|picosecond|femtosecond|s|ms|us|ns|ps|fs)"
    r"|(?:kilojoule_per_mole|kilocalorie_per_mole) / (?:nanometer|angstrom|radian) [*][*] 2)"
)
_MAGNITUDE = re.compile(r"[+-]?(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)(?:[Ee][+-]?[0-9]+)?")


def _quantity(value: object, unit: str) -> bool:
    if not isinstance(value, str):
        return False
    magnitude, _, suffix = value.partition(" ")
    return (
        suffix == unit
        and len(magnitude) <= 64
        and bool(_MAGNITUDE.fullmatch(magnitude))
        and math.isfinite(float(magnitude))
    )


def _compound(field: Payload) -> bool:
    unit = field.get("unit")
    schema = field["schema"]
    return (
        isinstance(unit, str)
        and bool(_COMPOUND.fullmatch(unit))
        and bool(
            re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*(?:[.][A-Za-z_][A-Za-z_0-9]*)*", field["path"])
        )
        and schema.get("type") == "number"
        and not schema.get("readOnly")
        and not schema.get("format")
        and "const" not in schema
        and "enum" not in schema
        and ("value" in field or "default" in field)
        and all(_quantity(field[key], unit) for key in ("default", "value") if key in field)
    )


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
        unit = field.get("unit")
        if isinstance(unit, str) and ("/" in unit or "\\" in unit) and not _compound(field):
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
    _public({k: v for k, v in result.items() if k != "fields"})
    for control in controls:
        if _compound(control):
            _public({k: v for k, v in control.items() if k not in ("unit", "value", "default")})
        else:
            _public(control)
    return result


def reviewed_settings(snapshot: Payload) -> list[Payload]:
    """Only expose declared, client-editable providers. Keep full receipts private."""
    try:
        descriptor = snapshot["descriptor"]
        specs = descriptor.get("workbench", {}).get("settings", [])
        if not specs:
            return []
        names = _names([spec["config_field"] for spec in specs])
        if private_editor_settings(descriptor):
            return []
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


def checked_settings(values: Payload, receipt: Payload) -> Payload:
    """Return a validation copy with only exact attested quantities removed."""
    checked = dict(values)
    for provider in reviewed_settings(receipt):
        key = provider["config_field"]
        mapping = values.get(key)
        if not isinstance(mapping, dict):
            continue
        remaining = dict(mapping)
        for field in provider["fields"]:
            path = field["path"]
            if path in mapping and _compound(field):
                unit = field["unit"]
                if not _quantity(mapping[path], unit):
                    raise HostError("unmanaged_setting")
                _public(path)
                remaining.pop(path)
        checked[key] = remaining
    return checked


def public_effective(snapshot: Payload) -> None:
    """Validate public effective values without relaxing general path checks."""
    _public(checked_settings(snapshot["settings"], snapshot))


_PRIVATE_REVIEW = re.compile(
    r"^(?:private|internal)(?:$|[._-])|"
    r"secret|passwd|password|credential|api[._ -]?key|token|authorization|bearer|"
    r"\bhandle\b|[0-9a-f]{32}|[\x00-\x1f]",
    re.I,
)


def _review_text(text: str) -> None:
    _public(text)
    if _PRIVATE_REVIEW.search(text):
        raise ValueError("Private review text")


def _workbench_review(snapshot: Payload) -> tuple[Payload, list[Payload]]:
    """Project only flat review rows and warning text from a verified provider."""
    workbench = snapshot.get("workbench")
    if workbench is None:
        return {}, []
    if not isinstance(workbench, dict):
        raise HostError("invalid_producer_review")
    review = workbench.get("review")
    if review is None:
        return {}, []
    if not isinstance(review, dict):
        raise HostError("invalid_producer_review")
    # A flat legacy summary has no public field declaration. Only echo
    # exact scalar settings already present in the public effective values.
    flat = "rows" not in review and "warnings" not in review
    rows = review if flat else review.get("rows", {})
    effective = snapshot.get("settings", {})
    messages = review.get("warnings", [])
    if not isinstance(rows, dict) or not isinstance(messages, list):
        raise HostError("invalid_producer_review")
    if len(rows) > 512 or len(messages) > 256:
        raise HostError("invalid_producer_review")
    result = {}
    omitted = False
    for key, value in rows.items():
        if (
            not isinstance(key, str)
            or (
                flat
                and (
                    not isinstance(effective, dict)
                    or key not in effective
                    or type(effective[key]) is not type(value)
                    or effective[key] != value
                )
            )
            or not 0 < len(key) <= 256
            or not isinstance(value, str | int | float | type(None))
            or (isinstance(value, str) and len(value) > 4096)
            or (isinstance(value, float) and not math.isfinite(value))
        ):
            omitted = True
            continue
        try:
            _review_text(key)
            if isinstance(value, str):
                _review_text(value)
        except ValueError:
            omitted = True
            continue
        result[key] = str(value) if isinstance(value, int) and abs(value) >= 2**53 else value
    warnings: list[Payload] = []
    for message in messages:
        if not isinstance(message, str) or not 0 < len(message) <= 4096:
            raise HostError("invalid_producer_review")
        try:
            _review_text(message)
        except ValueError:
            raise HostError("nonportable_producer_warning") from None
        warnings.append({"message": message, "blocking": False})
    if omitted:
        warnings.append(
            {
                "message": "Some producer review details could not be displayed safely.",
                "blocking": True,
            }
        )
    return result, warnings


# Producer diagnostics can include opaque handles, internal paths and full
# topology maps. Only these descriptive fields enter the review summary.
_PREPARATION = frozenset(
    """engine engine_version protocol source coordinate_unit unit frame atoms
    receptor_atoms ligand_atoms charge formal_charge profile preparation protonation
    mode radius autobox_padding status role stage coordinate_source schema_version
    heavy_mapping_candidates inferred_connectivity candidate_assignments
    equivalent_chemical_interpretations preserved_hydrogens generated_hydrogens
    heavy_atom_max_displacement_angstrom order format clock time_unit title fields
    count_field replicas center size receptor_bounds forcefields sampling_semantics
    first_frame stop_frame first_time_ps interval_ps replica inputs""".split()
)
_SECTIONS = {"binding", "components", "ligand", "sources", "schedules", "source", "member"}
_MAPS = {"atom_mapping", "complex_atom_mapping", "original_template_atom_mapping"}


def producer_review(snapshot: Payload) -> tuple[Payload, list[Payload]]:
    """Combine legacy provider rows with the reviewed input preparation evidence."""
    result, notices = _workbench_review(snapshot)
    readiness = snapshot.get("readiness", {})
    if not isinstance(readiness, dict):
        raise HostError("invalid_producer_review")
    preparation = readiness.get("producer")
    if preparation is None:
        return result, notices
    if not isinstance(preparation, dict):
        raise HostError("invalid_producer_review")
    omitted = False
    count = 0

    def visit(value: object, path: tuple[str, ...], field: str) -> None:
        nonlocal omitted, count
        if len(path) > 8 or count >= 256:
            raise HostError("preparation_review_too_large")
        if field in _MAPS and isinstance(value, dict):
            path = (*path, "entries")
            value = len(value)
        if isinstance(value, dict):
            for name, item in value.items():
                if name == "warnings":
                    if not isinstance(item, list) or len(item) > 128:
                        raise HostError("invalid_producer_review")
                    _, warnings = _workbench_review({"workbench": {"review": {"warnings": item}}})
                    notices.extend(warnings)
                    if len(notices) > 512:
                        raise HostError("preparation_review_too_large")
                elif name in _PREPARATION | _SECTIONS | _MAPS or (
                    field == "components" and re.fullmatch(r"[0-9]{1,10}", name)
                ):
                    visit(item, (*path, name), name)
                else:
                    omitted = True
            return
        if isinstance(value, list):
            for index, child in enumerate(value):
                visit(child, (*path, str(index)), field)
            return
        label = " · ".join(path)
        if isinstance(value, str):
            # Preserve the component names of a fixed force-field profile.
            if field == "profile":
                value = value.replace(" / ", " · ")
            try:
                _review_text(value)
                if (
                    len(value) > 256
                    or "\\" in value
                    or ("/" in value and field not in ("forcefields", "preparation"))
                    or any(part in ("", ".", "..") for part in value.split("/"))
                ):
                    raise ValueError
            except ValueError:
                raise HostError("nonportable_preparation_review") from None
        elif isinstance(value, float) and not math.isfinite(value):
            raise HostError("invalid_producer_review")
        elif isinstance(value, int) and abs(value) >= 2**53:
            value = str(value)
        if label in result:
            raise HostError("invalid_producer_review")
        result[label] = value
        count += 1

    visit(preparation, ("Preparation",), "")
    if omitted:
        notices.append(
            {"message": "Private or unrecognized preparation fields omitted.", "blocking": False}
        )
    return result, notices
