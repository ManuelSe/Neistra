"""Read bounded numeric diagnostics without running a producer's report UI."""

from __future__ import annotations

import json
import math
import re

from .environment_policy import _unique
from .host_adapter import HostError, Payload
from .host_api import _public
from .host_catalog import _fingerprint
from .host_runs import Run
from .host_tables import _output, _read
from .settings import Settings


def has_report(run: Run, index: int) -> bool:
    return _output(run, index, "json", "artifact") is not None


def numeric_report(settings: Settings, run: Run, index: int) -> Payload:
    port = _output(run, index, "json", "artifact")
    if not port or _fingerprint(run.snapshot) != run.fingerprint:
        raise HostError("unsupported_report")
    try:
        row = run.rows[index]
        if row["record"]["size"] > 1024**2:
            raise HostError("report_too_large")

        # Parse numeric lexemes as tagged strings, keeping precision and omitting free text.
        class Numeric(str):
            pass

        data = json.loads(
            _read(settings, row), object_pairs_hook=_unique, parse_float=Numeric, parse_int=Numeric
        )
        values: list[Payload] = []
        skipped = False

        def visit(obj: object, path: tuple[str, ...]) -> None:
            nonlocal skipped
            if len(path) > 8 or len(values) >= 200:
                skipped = True
                return
            if isinstance(obj, dict):
                for key, child in obj.items():
                    if not re.fullmatch(r"[\w .()+%-]{1,80}", key) or re.search(
                        "secret|password|token|credential|api.key|[a-f0-9]{32}", key, re.I
                    ):
                        skipped = True
                        continue
                    visit(child, (*path, key))
            elif isinstance(obj, Numeric) and math.isfinite(float(obj)) and len(obj) <= 96 and path:
                values.append({"field": list(path), "value": str(obj)})
            else:
                skipped = True

        visit(data, ())
        spec = port["semantics"]
        context = {
            "role": spec["role"],
            "unit": spec.get("unit"),
            "description": port.get("description"),
        }
        _public(context)
        if not values:
            raise HostError("no_numeric_fields")
        return {**context, "values": values, "omitted": skipped}
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError):
        raise HostError("invalid_report") from None
