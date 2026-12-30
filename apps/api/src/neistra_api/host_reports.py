"""Read bounded diagnostic fields without running a producer's report UI."""

from __future__ import annotations

import json
import math
import re

from .environment_policy import _unique
from .host_adapter import HostError, Payload
from .host_api import _public
from .host_catalog import _fingerprint
from .host_result_mapping import result_mapping
from .host_runs import Run
from .host_settings import _review_text
from .host_tables import _output, _read
from .settings import Settings


def has_report(run: Run, index: int) -> bool:
    if run.archived and run.complete and 0 <= index < len(run.rows):
        # Schema 8 retains verified bytes and file names without JSON semantics.
        row = run.rows[index]
        return bool(
            row.get("kind") == "artifact"
            and row.get("suffix") == ".json"
            and row.get("available")
            and row.get("record")
        )
    return _output(run, index, "json", "artifact") is not None


def numeric_report(settings: Settings, run: Run, index: int) -> Payload:
    port = _output(run, index, "json", "artifact")
    if not has_report(run, index) or _fingerprint(run.snapshot) != run.fingerprint:
        raise HostError("unsupported_report")
    try:
        row = run.rows[index]
        if row["record"]["size"] > 1024**2:
            raise HostError("report_too_large")

        raw = _read(settings, row)
        mapping = result_mapping(settings, run, raw)

        # Preserve numeric precision. Show only bounded diagnostic labels.
        class Numeric(str):
            pass

        data = json.loads(raw, object_pairs_hook=_unique, parse_float=Numeric, parse_int=Numeric)
        values: list[Payload] = []
        skipped = False

        def visit(obj: object, path: tuple[str, ...]) -> None:
            nonlocal skipped
            if len(path) > 8 or len(values) >= 200:
                skipped = True
                return
            if isinstance(obj, dict):
                for key, child in obj.items():
                    try:
                        _review_text(key)
                        if not re.fullmatch(r"[\w .()+%-]{1,80}", key):
                            raise ValueError
                    except ValueError:
                        skipped = True
                        continue
                    visit(child, (*path, key))
            elif (
                isinstance(obj, list)
                and path
                and path[-1]
                in (
                    "aliases",
                    "links",
                    "quality_flags",
                    "warnings",
                    "forcefields",
                    "bonds",
                    "retained_water_residue_indices",
                    "ligand_atom_indices",
                    "center_raw_nm",
                )
            ):
                if not obj:
                    values.append({"field": [*path, "count"], "value": "0"})
                for i, item in enumerate(obj[:200]):
                    visit(item, (*path, str(i)))
                skipped |= len(obj) > 200
            elif type(obj) is bool and path:
                values.append({"field": list(path), "value": str(obj).lower()})
            elif (
                type(obj) is str
                and path
                and (
                    path[-1]
                    in {
                        "stage",
                        "status",
                        "role",
                        "mode",
                        "unit",
                        "coordinate_units",
                        "protonation_policy",
                        "input_atom",
                        "output_atom",
                        "residue",
                        "element",
                        "ligand_resname",
                        "kind",
                        "source",
                        "pose_id",
                        "reason",
                    }
                    or (len(path) > 1 and path[-2] in {"quality_flags", "warnings", "forcefields"})
                )
            ):
                try:
                    _review_text(obj)
                    if (
                        not 0 < len(obj) <= 256
                        or "\\" in obj
                        or ("/" in obj and path[-1] != "unit")
                    ):
                        raise ValueError
                except ValueError:
                    skipped = True
                else:
                    values.append({"field": list(path), "value": obj})
            elif isinstance(obj, Numeric) and math.isfinite(float(obj)) and len(obj) <= 96 and path:
                values.append({"field": list(path), "value": str(obj)})
            else:
                skipped = True

        # Do not repeat raw producer assertions alongside checked matches.
        if mapping:
            if mapping["status"] == "matched":
                for key in (
                    "pose_id",
                    "pdb_coordinate_precision_angstrom",
                    "sdf_coordinate_precision_angstrom",
                    "receptor_included_connected_environment",
                ):
                    if key in data:
                        visit(data[key], (key,))
            skipped = True
        else:
            visit(data, ())
        spec = port["semantics"] if port else {"role": "Archived JSON"}
        context = {
            "role": spec["role"],
            "unit": spec.get("unit"),
            "description": port.get("description") if port else None,
        }
        _public(context)
        if mapping:
            context["mapping"] = mapping
        if not values and not mapping:
            raise HostError("no_numeric_fields")
        return {**context, "values": values, "omitted": skipped}
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError):
        raise HostError("invalid_report") from None
