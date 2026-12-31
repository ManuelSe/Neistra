"""Read declared columns from a retained table against its original review."""

from __future__ import annotations

import csv
import io
import re
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Literal
from uuid import UUID

from neistra_core.artifacts import ArtifactRecord
from pydantic import BaseModel, ConfigDict, Field

from .host_adapter import HostError, Payload
from .host_api import _public
from .host_catalog import _fingerprint
from .host_incorporation import _content
from .host_runs import Run
from .settings import Settings

# A preview is optional. Oversized artifacts remain available via verified download.
_MAX_BYTES = 8 * 1024**2
_MAX_ROWS = 20_000
_MAX_COLUMNS = 64
_MAX_VALUE = 4096
_MAX_PAGE = 100
_DELIMITERS = {"csv": ",", "tsv": "\t"}
_RECORD_SUFFIX = ":one_based_record"
_SOURCE_POSITION = "one-based source record"
_IDENTITY = {
    _SOURCE_POSITION,
    "source_id",
    "reference_id",
    "coordinate_frame",
    "status",
    "derived_id",
}


class _Column(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    name: str = Field(min_length=1, max_length=256)
    role: str = Field(min_length=1, max_length=256)
    unit: str | None = Field(default=None, max_length=128)
    ranking: Literal["ascending", "descending"] | None = None


def _output(run: Run, index: int, fmt: str, representation: str) -> Payload | None:
    if not run.complete or not 0 <= index < len(run.rows):
        return None
    row = run.rows[index]
    if (
        row.get("kind") != "artifact"
        or row.get("suffix") != "." + fmt
        or row.get("available") is not True
        or not row.get("record")
    ):
        return None
    outputs: list[Payload] = run.snapshot.get("descriptor", {}).get("outputs", [])
    key = row.get("name")
    # Only projected table members share their parent's column declaration.
    # Keep single-structure import checks bound to the exact manifest key.
    if representation == "table" and "member" in row:
        member = row["member"]
        if not isinstance(member, dict) or not isinstance(member.get("port"), str):
            return None
        key = member["port"]
    ports = [p for p in outputs if p.get("result_path_key") == key]
    if len(ports) != 1:
        return None
    spec = ports[0].get("semantics")
    if (
        not isinstance(spec, dict)
        or spec.get("format") != fmt
        or spec.get("representation") != representation
    ):
        return None
    return ports[0]


def _table(run: Run, index: int) -> Payload | None:
    for fmt in _DELIMITERS:
        if port := _output(run, index, fmt, "table"):
            return port
    return None


def has_table(run: Run, index: int) -> bool:
    """Offer previews only for producer-declared, retained table schemas."""
    port = _table(run, index)
    return port is not None and bool(port["semantics"].get("columns"))


def _read(settings: Settings, row: Payload) -> bytes:
    try:
        record = ArtifactRecord(**row["record"])
        if record.size > _MAX_BYTES:
            raise HostError("table_preview_limit")
        return _content(settings, record)
    except (KeyError, TypeError, ValueError):
        raise HostError("invalid_result_artifact") from None


def _links(run: Run) -> dict[str, Payload | None]:
    """Match opaque evidence IDs. A title, identical hash or row order is insufficient."""
    result: dict[str, Payload | None] = {}
    bindings = run.snapshot["bindings"] if run.archived else run.draft["inputs"]
    occurrences = Counter(
        identity
        for items in run.snapshot["inputs"].values()
        for item in items
        for identity in item["item"]["records"]
    )
    for source in run.sources:
        name, ordinal = source["input"], source["ordinal"]
        evidence = run.snapshot["inputs"][name][ordinal]
        binding = bindings[name][ordinal]
        records = evidence["item"]["records"]
        valid = ordinal >= 0 and records == source["records"]
        if "asset" in evidence:
            valid = valid and source["sha256"] == evidence["asset"]["sha256"]
        if run.archived and binding is None:
            # A portable receipt can identify the producer record after its
            # workspace entry has gone away. Never resurrect a stale entry ID.
            source = {}
        elif "entry_id" in source:
            valid = (
                valid
                and len(records) == 1
                and binding
                == {"entry_id": source["entry_id"], "artifact_id": source["artifact_id"]}
            )
        elif "upload_id" in source or "run_id" in source:
            keys = (
                ("upload_id", "name", "sha256")
                if "upload_id" in source
                else ("run_id", "index", "name", "sha256", "format")
            )
            valid = valid and "asset" in evidence and binding == {k: source[k] for k in keys}
        else:
            valid = valid and evidence.get("value") == binding
        for identity in records:
            if not valid or identity in result or occurrences[identity] != 1:
                result[identity] = None
            else:
                result[identity] = {
                    "id": identity,
                    "input": name,
                    "ordinal": ordinal,
                    "entry_id": source.get("entry_id"),
                    "artifact_id": source.get("artifact_id"),
                }
    return result


def _seed_sources(run: Run) -> set[tuple[str, int]]:
    ports = run.snapshot["descriptor"].get("inputs", [])
    counts = Counter(port["name"] for port in ports)
    seeds = {
        port["name"]
        for port in ports
        if (port.get("semantics") or {}).get("role") == "seed" and counts[port["name"]] == 1
    }
    return {
        (source["input"], source["ordinal"])
        for source in run.sources
        if source.get("role") == "seed" and source["input"] in seeds
    }


def _structure(settings: Settings, run: Run, port_name: str) -> tuple[int, int] | None:
    matches = [
        i
        for i in range(len(run.rows))
        if (port := _output(run, i, "sdf", "structure")) and port["name"] == port_name
    ]
    if len(matches) != 1:
        return None
    index = matches[0]
    data = _read(settings, run.rows[index])
    # These are record positions only. Native import independently parses chemistry.
    count = 0
    pending = False
    for line in io.BytesIO(data):
        if line.rstrip(b"\r\n") == b"$$$$":
            if not pending:
                return None
            count += 1
            if count > _MAX_ROWS:
                return None
            pending = False
        elif line.strip():
            pending = True
    return None if pending or not count else (index, count)


# A complete set of declared roles distinguishes typed long-form diagnostics from
# unrelated measurement tables. Keep allocation bounded even for a sparse matrix.
_GROUP = ("protocol", "leg", "repeat_id", "kind", "label", "x_axis", "y_axis", "unit")
_COORDINATES = ("x", "y", "value", "lower", "upper")
_UNITS = {"kcal/mol", "kJ/mol", "J/mol", "kilocalorie / mole", "kilojoule / mole"}
_PRIVATE_VALUE = re.compile(r"[/\\]|[0-9a-fA-F]{32}|[\x00-\x08\x0b-\x1f]")


def _decimal_repeat(text: str) -> bool:
    # Some producers serialize UUIDv4 repeat IDs as unsigned decimal integers.
    # Keep exact strings for identity, excluding 32-character opaque handles.
    if not re.fullmatch(r"[1-9][0-9]{32,38}", text):
        return False
    value = int(text)
    return value < 2**128 and UUID(int=value).version == 4


def _diagnostic_schema(columns: list[_Column]) -> bool:
    return {c.name for c in columns} == set(_GROUP + _COORDINATES) and all(
        c.role == c.name.replace("_", " ") and not c.ranking and not c.unit for c in columns
    )


class _Diagnostic:
    """Index groups in producer order and retain only one requested diagnostic."""

    def __init__(self, index: int) -> None:
        self.index = index
        self.groups: dict[tuple[str, ...], int] = {}
        self.points: list[Payload] = []
        self.issue: str | None = None

    def add(self, ordinal: int, row: dict[str, str]) -> None:
        key = tuple(row[k] for k in _GROUP)
        for field, text in zip(_GROUP, key, strict=True):
            if field == "repeat_id" and _decimal_repeat(text):
                continue
            if field == "unit" and text in _UNITS:
                continue
            if len(text) > 128 or not text.isprintable() or _PRIVATE_VALUE.search(text):
                raise HostError("invalid_diagnostic_label")
        position = self.groups.setdefault(key, len(self.groups))
        if len(self.groups) > 256:
            raise HostError("diagnostic_group_limit")
        if position != self.index or self.issue:
            return
        kind = row["kind"]
        if row["label"] == "unavailable":
            self.issue = "The producer marked this diagnostic unavailable."
        elif kind not in ("series", "matrices") or not all(
            row[k].strip() for k in _GROUP if k != "unit"
        ):
            self.issue = "Incomplete or unsupported diagnostic."
        elif len(self.points) >= (4096 if kind == "series" else 128**2):
            self.issue = "This diagnostic exceeds the preview limit."
        elif any(
            row[k]
            and (
                not re.fullmatch(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", row[k])
                or len(row[k]) > 64
                or _PRIVATE_VALUE.search(row[k])
            )
            for k in _COORDINATES
        ):
            self.issue = "Invalid diagnostic value."
        else:
            self.points.append({"ordinal": ordinal, **{k: row[k] for k in _COORDINATES}})

    def result(self) -> Payload:
        if self.index not in range(len(self.groups)):
            raise HostError("invalid_diagnostic_selection")
        return {
            "groups": [dict(zip(_GROUP, k, strict=True)) for k in self.groups],
            "points": [] if self.issue else self.points,
            "issue": self.issue,
        }


@dataclass
class _Page:
    total: int
    values: list[tuple[int, dict[str, str]]]
    duplicates: set[tuple[str, str]]
    positions: Counter[str]


def _lines(data: bytes) -> Iterator[str]:
    # Bound allocation by the CSV reader even if a row consists entirely of delimiters.
    stream = io.BytesIO(data)
    while line := stream.readline(65537):
        if len(line) > 65536:
            raise HostError("table_preview_limit")
        yield line.decode("utf-8")


def _page(
    data: bytes,
    columns: list[_Column],
    offset: int,
    limit: int,
    rank: _Column | None,
    selected: frozenset[int] | None,
    delimiter: str,
    view: _Diagnostic | None,
) -> _Page:
    # Scan all rows even on the first page. Duplicates on other pages invalidate joins.
    data = data.removeprefix(b"\xef\xbb\xbf")
    reader = csv.reader(_lines(data), delimiter=delimiter, strict=True)
    header = next(reader, [])
    if not header or len(header) > 256 or len(set(header)) != len(header):
        raise HostError("invalid_table_header")
    if not all(c.name in header for c in columns):
        raise HostError("missing_table_column")
    positions = [(c, header.index(c.name)) for c in columns]
    counts: Counter[tuple[str, str]] = Counter()
    result = _Page(0, [], set(), Counter())
    status = next((c.name for c in columns if c.role == "status"), None)
    requested = selected if selected is not None else range(offset + 1, offset + limit + 1)
    scored: list[tuple[int, Decimal]] = []
    unavailable: list[int] = []
    for ordinal, row in enumerate(reader, 1):
        if ordinal > _MAX_ROWS:
            raise HostError("table_preview_limit")
        if len(row) != len(header):
            raise HostError("invalid_table_row")
        result.total = ordinal
        values = {}
        for column, position in positions:
            value = row[position]
            if len(value) > _MAX_VALUE:
                raise HostError("table_preview_limit")
            if value and column.role in ("derived_id", "source_id", _SOURCE_POSITION):
                counts[column.role, value] += 1
            if value and column.role.endswith(_RECORD_SUFFIX):
                result.positions[value] += 1
            values[column.name] = value
        if view is not None:
            view.add(ordinal, values)
        if rank:
            score = _decimal(values[rank.name])
            if score is None or (status is not None and values[status] != "succeeded"):
                unavailable.append(ordinal)
            else:
                scored.append((ordinal, score))
        elif ordinal in requested:
            result.values.append((ordinal, values))
    if selected is not None and len(result.values) != len(selected):
        raise HostError("invalid_table_selection")
    if rank:
        # Stable descending sort avoids negation, which rounds to Decimal context precision.
        scored.sort(key=lambda item: item[1], reverse=rank.ranking == "descending")
        order = ([ordinal for ordinal, _ in scored] + unavailable)[offset : offset + limit]
        if order:
            # Re-read the same verified bytes. Retain at most a page of full rows.
            wanted = set(order)
            matched = {}
            reader = csv.reader(_lines(data), delimiter=delimiter, strict=True)
            next(reader)
            for ordinal, row in enumerate(reader, 1):
                if ordinal in wanted:
                    matched[ordinal] = {c.name: row[i] for c, i in positions}
                    if len(matched) == len(wanted):
                        break
            result.values = [(ordinal, matched[ordinal]) for ordinal in order]
    result.duplicates = {identity for identity, count in counts.items() if count > 1}
    return result


def _decimal(value: str) -> Decimal | None:
    if not value or "_" in value:
        return None
    try:
        number = Decimal(value)
        return number if number.is_finite() else None
    except InvalidOperation:
        return None


def _finite(value: str) -> bool:
    return _decimal(value) is not None


def result_table(
    settings: Settings,
    run: Run,
    index: int,
    *,
    offset: int = 0,
    limit: int = 50,
    rank_by: str | None = None,
    selected: frozenset[int] | None = None,
    diagnostic: int | None = None,
) -> Payload:
    """Keep serialized precision, producer order and declared one-based record numbering."""
    if offset < 0 or not 1 <= limit <= _MAX_PAGE:
        raise HostError("invalid_table_page")
    if selected is not None and (
        rank_by is not None
        or offset != 0
        or not isinstance(selected, frozenset)
        or not 1 <= len(selected) <= 50
        or any(type(ordinal) is not int or ordinal < 1 for ordinal in selected)
    ):
        raise HostError("invalid_table_selection")
    if not has_table(run, index):
        raise HostError("unsupported_table")
    if _fingerprint(run.snapshot) != run.fingerprint:
        raise HostError("result_snapshot_mismatch")
    try:
        port = _table(run, index)
        assert port is not None
        specs = port["semantics"]["columns"]
        if len(specs) > _MAX_COLUMNS:
            raise HostError("table_preview_limit")
        columns = [_Column.model_validate(spec) for spec in specs]
        public = [c.model_dump() for c in columns]
        _public(public)
        if len({c.name for c in columns}) != len(columns):
            raise HostError("ambiguous_table_columns")
        identities = {c.role: c.name for c in columns if c.role in _IDENTITY}
        records = [c for c in columns if c.role.endswith(_RECORD_SUFFIX)]
        if len(identities) != sum(c.role in _IDENTITY for c in columns) or len(records) > 1:
            raise HostError("ambiguous_table_roles")
        rank = next((c for c in columns if c.name == rank_by and c.ranking), None)
        if rank_by is not None and not rank:
            raise HostError("invalid_table_rank")
        delimiter = _DELIMITERS[port["semantics"]["format"]]
        diagnostics = _diagnostic_schema(columns)
        view = None
        if diagnostic is not None:
            if (
                not diagnostics
                or selected is not None
                or offset
                or type(diagnostic) is not int
                or not 0 <= diagnostic < 256
            ):
                raise HostError("invalid_diagnostic_selection")
            view = _Diagnostic(diagnostic)
        page = _page(
            _read(settings, run.rows[index]),
            columns,
            offset,
            limit,
            rank,
            selected,
            delimiter,
            view,
        )
        if view is not None:
            return view.result()
        # A repeated seed ID identifies the reviewed parent, never a generated
        # record. Neither output order nor within-seed rank is a structure index.
        roles = {column.role for column in columns}
        seed_report = "source_id" in identities and (
            {"product SMILES", "one-based rank within seed"} <= roles
            or {"raw candidate", "rejection reason"} <= roles
        )
        seed_sources = _seed_sources(run) if seed_report else set()
        links = (
            _links(run)
            if {_SOURCE_POSITION, "source_id", "reference_id"} & identities.keys()
            else {}
        )
    except (csv.Error, KeyError, IndexError, TypeError, ValueError):
        raise HostError("invalid_result_table") from None
    # Distinct producer IDs can still identify one project entry, even across pages.
    entry_counts = Counter(link["entry_id"] for link in links.values() if link and link["entry_id"])
    reference_ports = {
        port["name"]
        for port in run.snapshot["descriptor"].get("inputs", [])
        if (port.get("semantics") or {}).get("role") == "reference"
    }
    warnings = []
    positional = _SOURCE_POSITION in identities and "source_id" not in identities
    if not positional and "source_id" not in identities and not diagnostics:
        warnings.append("No source identity column. Workspace links are unavailable.")
    # A seed can produce multiple conformers. Its position identifies the
    # parent only. The verified SDF position identifies each child separately.
    # A coordinate-free variant has a separate product identity. Its parent
    # can repeat for inspection, never for adopting a property or structure.
    variants = (
        not records
        and {"source_id", "derived_id", "status"} <= identities.keys()
        and any(c.role == "SMILES without coordinates" for c in columns)
    )
    parent_roles = {_SOURCE_POSITION}
    if variants or seed_report:
        parent_roles.add("source_id")
    if any(role not in parent_roles for role, _ in page.duplicates):
        warnings.append("Repeated row identities. Ambiguous links are unavailable.")
    target = None
    if records and page.positions and not seed_report:
        try:
            target = _structure(settings, run, records[0].role.removesuffix(_RECORD_SUFFIX))
        except HostError:
            target = None
        if target is None or page.positions != Counter(map(str, range(1, target[1] + 1))):
            warnings.append("Structure record positions could not be verified.")
            target = None
    declared_frame = None
    invalid_frame = False
    if target:
        structure = _output(run, target[0], "sdf", "structure")
        if structure:
            declared_frame = structure["semantics"].get("coordinate_frame")
            if declared_frame is not None and (
                not isinstance(declared_frame, str)
                or not re.fullmatch(r"[\w.-]{1,128}", declared_frame)
            ):
                invalid_frame = True
                declared_frame = None
    rows = []
    for ordinal, values in page.values:
        issues = []
        omitted_product = False
        for c in columns:
            value = values[c.name]
            if c.ranking and value and _finite(value):
                continue
            if (
                c.name == "repeat_id"
                and (diagnostics or c.role == "native repeat ID")
                and _decimal_repeat(value)
            ):
                continue
            if diagnostics and c.name == "unit" and value in _UNITS:
                continue
            if _PRIVATE_VALUE.search(value):
                values[c.name] = ""
                if seed_report and c.role in ("product SMILES", "raw candidate"):
                    omitted_product = True
                else:
                    issues.append("Private value omitted.")
            elif value and c.ranking:
                issues.append("Invalid ranked value.")
        ids = {role: values[name] for role, name in identities.items()}
        if any(
            (role, value) in page.duplicates
            for role, value in ids.items()
            if role not in parent_roles
        ):
            issues.append("Repeated row identity.")
        source = links.get(ids.get("source_id", ""))
        position = ids.get(_SOURCE_POSITION, "")
        repeated = (_SOURCE_POSITION, position) in page.duplicates
        if positional:
            # Only a declared canonical position matching an exact, unique
            # reviewed record token is usable. Do not index the input array.
            if len(run.snapshot["inputs"]) == 1 and re.fullmatch(r"[1-9][0-9]*", position):
                source = links.get(position)
            if not source:
                issues.append("Source position missing or ambiguous.")
        reference = links.get(ids.get("reference_id", ""))
        if seed_report and source and (source["input"], source["ordinal"]) not in seed_sources:
            issues.append("Source identity conflicts with the seed role.")
        if "source_id" in ids and not source:
            issues.append("Source identity missing or ambiguous.")
        if "reference_id" in ids and not reference:
            issues.append("Reference identity missing or ambiguous.")
        if reference_ports and reference and reference["input"] not in reference_ports:
            issues.append("Reference identity conflicts with the input role.")
        if source and reference and source["id"] == reference["id"]:
            issues.append("Source and reference IDs conflict.")
        failed_variant = variants and ids.get("status") == "failed"
        if "derived_id" in ids and not ids["derived_id"] and not failed_variant:
            issues.append("Missing derived identity.")
        if issues:
            source = reference = None
        if omitted_product:
            issues.append("Private value omitted.")
        frame = ids.get("coordinate_frame") or declared_frame
        record = None
        if ids.get("status", "succeeded") != "succeeded" and not (
            variants and ids.get("status") == "ok"
        ):
            issues.append("Row did not report success.")
        elif rank_by and not values[rank_by]:
            issues.append("Ranked value unavailable.")
        elif "coordinate_frame" in ids and not ids["coordinate_frame"]:
            issues.append("Missing coordinate frame.")
        elif target and (
            invalid_frame
            or (positional and not declared_frame)
            or (declared_frame is not None and frame != declared_frame)
        ):
            issues.append("Unverified output coordinate frame.")
        elif target and source and not issues:
            value = values[records[0].name]
            if value:
                record = {"index": target[0], "one_based_record": int(value)}
            else:
                issues.append("Missing structure record.")
        # Regenerated structures may be explicitly added as new entries.
        # They never participate in automatic adoption or property joins by position.
        derived = bool(
            positional
            and record
            and source
            and not issues
            and frame == "regenerated"
            and not run.archived
            and (
                source["entry_id"]
                or any(
                    (evidence.get("upload_id") or evidence.get("run_id"))
                    and evidence["input"] == source["input"]
                    and evidence["ordinal"] == source["ordinal"]
                    for evidence in run.sources
                )
            )
        )
        rows.append(
            {
                "ordinal": ordinal,
                "derived": derived,
                "joinable": bool(
                    source
                    and source["entry_id"]
                    and source["artifact_id"]
                    and not variants
                    and not seed_report
                    and not repeated
                    and entry_counts[source["entry_id"]] == 1
                    and not issues
                ),
                "values": values,
                "source": source,
                "reference": reference,
                "frame": frame,
                "record": record,
                "warnings": issues,
            }
        )
    return {
        **({"diagnostics": True} if diagnostics and page.total else {}),
        "columns": public,
        "rows": rows,
        "offset": offset,
        "total": page.total,
        "warnings": warnings,
    }
