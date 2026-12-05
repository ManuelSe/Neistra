"""Disposable real-store controls for optional worker cache observation.

These controls establish observational equivalence, not latency or peak-memory
qualification. Each side gets its own SQLite file and artifact directories.
"""

from __future__ import annotations

import json
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import FrameType, SimpleNamespace
from typing import Any, cast

import pytest
from neistra_api.database import Base, create_database_engine, create_session_factory
from neistra_api.ligand_property_cache import LigandPropertyCache, PropertyCacheError
from neistra_api.models import (
    LigandPropertyBinding,
    LigandPropertyConsumer,
    LigandPropertyContent,
    LigandPropertyProof,
    Project,
    StructureEntry,
)
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.artifacts import LocalArtifactStore
from neistra_core.ligand_properties import calculate_properties
from neistra_core.ligand_properties.models import DescriptorReport
from rdkit import Chem
from sqlalchemy import Table, event, select

from tests.support.entry_filter_cache_observation import (
    CacheObservation,
    CacheObservationRefused,
    Snapshot,
)

FIXED = datetime(2026, 1, 1, tzinfo=UTC)


def genuine_report(smiles: str = "CCO") -> DescriptorReport:
    structure = mol_to_normalized(
        Chem.MolFromSmiles(smiles), filename="source.smi", format_name="smiles"
    )
    return calculate_properties(
        structure, [atom.id for atom in structure.atoms], original_bytes=f"{smiles}\n".encode()
    )


@contextmanager
def disposable_cache(path: Path) -> Iterator[LigandPropertyCache]:
    path.mkdir()
    engine = create_database_engine(f"sqlite:///{path}/cache.db")
    Base.metadata.create_all(engine)
    try:
        with create_session_factory(engine)() as session:
            yield LigandPropertyCache(session, path)
    finally:
        engine.dispose()


@contextmanager
def observed_methods(monkeypatch: pytest.MonkeyPatch, observer: CacheObservation) -> Iterator[None]:
    with monkeypatch.context() as scoped:
        for name, original in observer.originals.items():
            scoped.setattr(LigandPropertyCache, name, observer.wrap(name, original))
        yield


@contextmanager
def fixed_clock_state(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    import neistra_api.ligand_property_cache as module

    with monkeypatch.context() as scoped:
        scoped.setattr(module, "utc_now", lambda: FIXED)
        # Freeze actual SQL parameter values, including ORM-owned insert defaults.
        # Do not normalize away statement/parameter differences in the oracle.
        for table in Base.metadata.tables.values():
            for column in table.columns:
                for name, default in (
                    ("_default_description_tuple", column.default),
                    ("_onupdate_description_tuple", column.onupdate),
                ):
                    if default is not None and default.is_callable:
                        if column.name.endswith("_at"):
                            scoped.setattr(default, "arg", lambda context: FIXED)
                            # SQL execution reads these memoized descriptions,
                            # not default.arg. Derive from the patched callable
                            # without evaluating the memoized getter, then retain
                            # its prior value or absence for exact scope teardown.
                            description = getattr(type(column), name).fget(column)
                            scoped.setitem(vars(column), name, description)
        yield


@pytest.fixture
def fixed_clock(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    with fixed_clock_state(monkeypatch):
        yield


@pytest.mark.parametrize("prewarmed", [False, True])
@pytest.mark.parametrize("raise_after", [False, True])
def test_fixed_clock_restores_cold_and_prewarmed_insert_and_update_defaults(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    prewarmed: bool,
    raise_after: bool,
) -> None:
    import neistra_api.ligand_property_cache as module

    table = cast(Table, Project.__table__)
    column = table.c.modified_at
    defaults = (column.default, column.onupdate)
    assert all(default is not None and default.is_callable for default in defaults)
    slots = ("_default_description_tuple", "_onupdate_description_tuple")
    absent = object()
    failure = RuntimeError("Fixture body failure")
    original_clock = vars(module)["utc_now"]
    with monkeypatch.context() as initial:
        for name in slots:
            if prewarmed:
                getattr(column, name)
            else:
                initial.delitem(vars(column), name, raising=False)
        descriptions = {name: vars(column).get(name, absent) for name in slots}
        arguments = [cast(Any, default).arg for default in defaults]
        raised = False
        try:
            with fixed_clock_state(monkeypatch):
                for name, default in zip(slots, defaults, strict=True):
                    argument = cast(Any, default).arg
                    description = getattr(column, name)
                    assert description.arg is argument
                    assert description.arg(None) == FIXED
                with disposable_cache(tmp_path / "clock") as cache:
                    project = Project(id="clock-project", name="Before")
                    cache.session.add(project)
                    cache.session.flush()
                    assert project.created_at == project.modified_at == FIXED
                    project.name = "After"
                    cache.session.flush()
                    assert project.modified_at == FIXED
                    cache.session.commit()
                if raise_after:
                    raise failure
        except RuntimeError as caught:
            assert caught is failure
            raised = True
        assert raised is raise_after
        assert vars(module)["utc_now"] is original_clock
        for name, default, argument in zip(slots, defaults, arguments, strict=True):
            assert cast(Any, default).arg is argument
            assert vars(column).get(name, absent) is descriptions[name]


def pin_loaded_content(cache: LigandPropertyCache, input_hash: str) -> None:
    source = {"entry_id": "entry", "source_artifact_id": "source", "instance_id": "ligand"}
    cache.session.add(Project(id="project", name="Disposable"))
    cache.session.flush()
    cache.session.add(StructureEntry(id="entry", project_id="project", name="Ligand"))
    cache.session.flush()
    cache.session.add_all(
        [
            LigandPropertyBinding(
                entry_id="entry",
                incarnation="incarnation",
                source_key="a" * 64,
                input_hash=input_hash,
                source=source,
            ),
            LigandPropertyConsumer(
                id="consumer",
                project_id="project",
                sequence=1,
                entries_json=[source],
                descriptor_ids=[],
                expires_at=FIXED + timedelta(days=1),
                released=False,
            ),
        ]
    )
    cache.session.commit()


def store_state(cache: LigandPropertyCache) -> dict[str, Any]:
    tables = {}
    for model in (
        LigandPropertyContent,
        LigandPropertyProof,
        LigandPropertyBinding,
        LigandPropertyConsumer,
    ):
        table = cast(Table, model.__table__)
        tables[table.name] = [
            tuple(row) for row in cache.session.execute(select(table).order_by(*table.primary_key))
        ]
    files = {
        str(path.relative_to(cache.store.root)): path.read_bytes()
        for path in sorted(cache.store.artifact_root.glob("*/*"))
    }
    return {"tables": tables, "sealed_files": files, "retired": sorted(cache._retired)}


def exercise(cache: LigandPropertyCache, scenario: str, reports: list[DescriptorReport]) -> Any:
    full, second, third = reports
    results: list[Any] = []

    def publish(candidate: DescriptorReport, proof: str = "a") -> None:
        row = cache.publish(candidate, semantic_fingerprints=(proof * 64,))
        results.append((row.input_hash, row.sha256, row.size, tuple(row.coverage)))
        current = cache.read(candidate.input_hash)
        assert current is not None
        results.append(current.model_dump(mode="json"))

    if scenario == "merge":
        publish(full.model_copy(update={"coverage": full.coverage[:1], "values": full.values[:1]}))
        publish(
            full.model_copy(update={"coverage": full.coverage[1:], "values": full.values[1:]}), "b"
        )
    else:
        publish(full)
        cache.session.commit()
        if scenario == "replacement":
            publish(full, "b")
        elif scenario == "pinned_refusal":
            pin_loaded_content(cache, full.input_hash)
            try:
                publish(second, "b")
            except PropertyCacheError as error:
                results.append((type(error).__name__, str(error)))
                cache.session.rollback()
            else:
                pytest.fail("A genuine live pin must refuse this capacity-limited publication")
        else:
            publish(second, "b")
            if scenario == "proof_trim":
                publish(third, "c")
            if scenario == "rollback":
                cache.session.rollback()
                current = cache.read(full.input_hash)
                assert current is not None
                results.append(current.model_dump(mode="json"))
                assert not cache._retired
    cache.session.commit()
    if scenario in {"retired_cleanup", "replacement", "eviction", "rollback"}:
        results.append(cache.cleanup_retired())
    return results


@pytest.mark.parametrize(
    "scenario",
    [
        "merge",
        "replacement",
        "eviction",
        "pinned_refusal",
        "proof_trim",
        "rollback",
        "retired_cleanup",
    ],
)
def test_real_sqlite_original_and_observed_operations_are_equivalent(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    fixed_clock: None,
    scenario: str,
) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_RECORDS", 4 if scenario == "proof_trim" else 1)
    monkeypatch.setattr(module, "MAX_PROOF_RECORDS", 2)
    reports = [genuine_report(smiles) for smiles in ("CCO", "CC", "CCC")]
    original_reports = [report.model_dump(mode="json") for report in reports]
    outputs = []
    observer = CacheObservation()
    for instrumented in (False, True):
        with disposable_cache(tmp_path / str(instrumented)) as cache:
            originals = LocalArtifactStore(cache.store.root.parents[1])
            original = originals.put_bytes(b"CCO\nCC\nCCC\n")
            statements: list[Any] = []

            def sql(
                connection: Any,
                cursor: Any,
                statement: str,
                parameters: Any,
                context: Any,
                executemany: bool,
                captured: list[Any] = statements,
            ) -> None:
                captured.append((statement, deepcopy(parameters), executemany))

            event.listen(cache.session.bind, "before_cursor_execute", sql)
            if instrumented:
                observer.preflight()
                with observed_methods(monkeypatch, observer):
                    returned = exercise(cache, scenario, reports)
            else:
                returned = exercise(cache, scenario, reports)
            outputs.append(
                (
                    returned,
                    store_state(cache),
                    statements,
                    originals.read_bytes(original.relative_path),
                )
            )
    # Exact SQL sequence/count/parameters and full sealed bytes, not just row totals.
    assert outputs[0] == outputs[1]
    assert [report.model_dump(mode="json") for report in reports] == original_reports
    assert observer.incomplete_reason is None
    assert observer.active == [] and sys.getprofile() is None
    assert observer.records
    assert all(row["scope"] == "worker_process_sample_precommit" for row in observer.records)
    assert all(
        row["schema"] == ("partial_exception" if row["outcome"] == "raised" else "complete")
        for row in observer.records
    )
    json.dumps(observer.records, allow_nan=False)
    if scenario == "proof_trim":
        trimmed = [row for row in observer.records if row.get("observed_proof_excess") == 1]
        assert len(trimmed) == 1
        assert trimmed[0]["observed_proof_count_before_trim"] == 3
        assert trimmed[0]["selected_uncommitted_proof_victims"] == 1
        assert trimmed[0]["derived_proof_count_after_selected_trim"] == 2
    if scenario == "pinned_refusal":
        refused = [
            row
            for row in observer.records
            if row["operation"] == "prune" and row["outcome"] == "raised"
        ]
        assert len(refused) == 1
        assert refused[0]["actual_pin_count"] == refused[0]["loaded_pinned_count"] == 1
        loaded_bytes = refused[0]["loaded_pinned_observed_bytes"]
        assert type(loaded_bytes) is int and loaded_bytes > 0
        assert refused[0]["selected_uncommitted_victims_count"] == 0


@pytest.mark.parametrize("pressure", [False, True])
def test_nested_exact_calls_restore_profile_and_delay_emission(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    pressure: bool,
) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_RECORDS", 1)
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache:
        if pressure:
            cache.publish(genuine_report("CC"))
            cache.session.commit()
        with observed_methods(monkeypatch, observer):
            row = cache.publish(genuine_report())
            assert row is cache.session.get(LigandPropertyContent, row.input_hash)
            expected = ["_pinned_inputs", "prune", "publish"] if pressure else ["prune", "publish"]
            assert [sample["operation"] for sample in observer.records] == expected
            prune = next(sample for sample in observer.records if sample["operation"] == "prune")
            assert prune["pin_lookup"] == ("observed" if pressure else "not_observed")
            assert prune["actual_pin_count"] == (0 if pressure else None)
            assert sys.getprofile() is None and observer.active == []
            events: list[Snapshot] = []
            cache.session.commit()
            cache.cleanup_retired()
            observer.finish(lambda event, **fields: events.append(fields), pytest.fail)
            assert len(events) == len(expected) and observer.records == []


def test_early_exception_is_partial_and_keeps_exact_exception_and_traceback(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    error = RuntimeError("original failure")
    traceback_at_origin = []

    def fail_write_lock(input_hash: str) -> None:
        try:
            raise error
        except RuntimeError:
            traceback_at_origin.append(error.__traceback__)
            raise

    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        monkeypatch.setattr(cache, "_write_lock", fail_write_lock)
        with pytest.raises(RuntimeError) as caught:
            cache.publish(genuine_report())
        assert caught.value is error
        cursor = caught.value.__traceback__
        assert cursor is not None
        while cursor.tb_next is not None:
            cursor = cursor.tb_next
        assert cursor is traceback_at_origin[0]
        assert observer.incomplete_reason is None
        assert observer.records[0]["schema"] == "partial_exception"
        missing = observer.records[0]["missing_locals"]
        assert isinstance(missing, list) and "count" in missing
        assert sys.getprofile() is None


def foreign_profile(frame: FrameType, event: str, arg: Any) -> None:
    pass


def test_foreign_profile_preflight_refuses_before_ordinary_work() -> None:
    observer = CacheObservation()
    sys.setprofile(foreign_profile)
    try:
        with pytest.raises(CacheObservationRefused, match="foreign profiler"):
            observer.preflight()
        assert sys.getprofile() is foreign_profile
        assert observer.records == []
    finally:
        sys.setprofile(None)


def test_mid_turn_foreign_profile_preserves_cache_result(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    observer.preflight()
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        sys.setprofile(foreign_profile)
        try:
            row = cache.publish(genuine_report())
            cache.session.commit()
            assert row.input_hash == genuine_report().input_hash
            assert sys.getprofile() is foreign_profile
            assert observer.incomplete_reason is not None
        finally:
            sys.setprofile(None)


def test_profile_replacement_inside_original_call_is_preserved(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        original = cache._write_lock

        def replace(input_hash: str) -> None:
            original(input_hash)
            sys.setprofile(foreign_profile)

        monkeypatch.setattr(cache, "_write_lock", replace)
        try:
            row = cache.publish(genuine_report())
            cache.session.commit()
            assert row.size > 0 and observer.incomplete_reason is not None
            assert sys.getprofile() is foreign_profile
            assert observer.active == []
        finally:
            sys.setprofile(None)


def test_expired_fields_are_never_lazy_loaded_and_normal_return_is_incomplete(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache:
        row = cache.publish(genuine_report())
        cache.session.commit()
        cache.session.expire(row, ["size"])
        statements = []
        event.listen(
            cache.session.bind, "before_cursor_execute", lambda *args: statements.append(1)
        )
        with pytest.raises(KeyError):
            observer._rows([row])
        assert statements == []
        original_capture = observer._capture

        def missing(operation: str, local: dict[str, Any]) -> Snapshot:
            return original_capture(
                operation, {key: value for key, value in local.items() if key != "count"}
            )

        monkeypatch.setattr(observer, "_capture", missing)
        with observed_methods(monkeypatch, observer):
            cache.publish(genuine_report())
        cache.session.commit()
        assert observer.incomplete_reason is not None
        assert observer.records[-1]["schema"] == "incomplete"


def test_missing_pin_content_has_zero_observed_bytes() -> None:
    observer = CacheObservation()
    snapshot = observer._capture(
        "prune",
        {
            "rows": [],
            "retained": [],
            "size": 0,
            "pinned": {"a" * 64},
            "victims": [],
            "required_bytes": 1,
            "replacing": None,
        },
    )
    assert snapshot["actual_pin_count"] == 1
    assert snapshot["loaded_pinned_count"] == snapshot["loaded_pinned_observed_bytes"] == 0
    assert snapshot["pin_lookup"] == "observed"


def prune_locals(pinned: object = None, replacing: object = None) -> dict[str, Any]:
    # Loaded ORM metadata only; these controls never qualify a molecular report.
    row = LigandPropertyContent(input_hash="a" * 64, size=7)
    return {
        "rows": [row],
        "retained": [row],
        "size": 7,
        "pinned": pinned,
        "victims": [],
        "required_bytes": 1,
        "replacing": replacing,
    }


@pytest.mark.parametrize("pinned", [None, set(), {"a" * 64}])
def test_uncomputed_pins_are_distinct_from_observed_empty_or_loaded(pinned: object) -> None:
    observer = CacheObservation()
    snapshot = observer._capture("prune", prune_locals(pinned))
    if pinned is None:
        assert snapshot["pin_lookup"] == "not_observed"
        assert snapshot["actual_pin_count"] is None
        assert snapshot["loaded_pinned_count"] is None
        assert snapshot["loaded_pinned_observed_bytes"] is None
        assert observer._unobserved_prune_fits(snapshot)
    else:
        assert snapshot["pin_lookup"] == "observed"
        count = 1 if pinned else 0
        assert snapshot["actual_pin_count"] == snapshot["loaded_pinned_count"] == count
        assert snapshot["loaded_pinned_observed_bytes"] == 7 * count
    assert snapshot["missing_locals"] == []


@pytest.mark.parametrize("replacing", [None, "b" * 64])
def test_replacement_identity_comes_from_the_loaded_local(replacing: object) -> None:
    snapshot = CacheObservation()._capture("prune", prune_locals(replacing=replacing))
    assert snapshot["replacement_input_hash"] == replacing
    assert snapshot["has_replacement"] == (replacing is not None)


@pytest.mark.parametrize("replacing", [True, 12, [], {}, "", "a" * 63, "g" * 64, "A" * 64])
def test_malformed_replacement_identity_is_rejected(replacing: object) -> None:
    with pytest.raises(ValueError, match="replacement input identity"):
        CacheObservation()._capture("prune", prune_locals(replacing=replacing))


@pytest.mark.parametrize(
    "fault", ["missing", "list", "frozen", "boolean", "bad_hash", "replacement"]
)
def test_bad_pin_or_replacement_locals_do_not_change_original_result(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    fault: str,
) -> None:
    observer = CacheObservation()
    capture = observer._capture

    def corrupt(operation: str, local: dict[str, Any]) -> Snapshot:
        if operation == "prune":
            local = dict(local)
            if fault == "missing":
                del local["pinned"]
            elif fault == "replacement":
                local["replacing"] = True
            else:
                local["pinned"] = {
                    "list": [],
                    "frozen": frozenset(),
                    "boolean": False,
                    "bad_hash": {"bad"},
                }[fault]
        return capture(operation, local)

    monkeypatch.setattr(observer, "_capture", corrupt)
    with disposable_cache(tmp_path / "cache") as cache:
        report = genuine_report()
        with observed_methods(monkeypatch, observer):
            record = cache.publish(report)
            cache.session.commit()
        assert cache.read(record.input_hash) == report
        assert observer.incomplete_reason is not None
        assert sys.getprofile() is None and observer.active == []
        with pytest.raises(CacheObservationRefused):
            observer.preflight()


@pytest.mark.parametrize(
    "fault", ["count", "bytes", "victims", "missing_retained", "missing_bound"]
)
def test_normal_uncomputed_return_requires_actual_retained_capacity_predicate(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    fault: str,
) -> None:
    observer = CacheObservation()
    capture = observer._capture

    def corrupt(operation: str, local: dict[str, Any]) -> Snapshot:
        snapshot = capture(operation, local)
        if operation == "prune":
            if fault == "count":
                snapshot["planned_remaining_excluding_replacement_and_victims_count"] = snapshot[
                    "content_record_limit"
                ]
            elif fault == "bytes":
                snapshot["observed_planned_remaining_bytes"] = snapshot["content_byte_limit"]
                snapshot["required_bytes"] = 1
            elif fault == "victims":
                snapshot["selected_uncommitted_victims_count"] = 1
            elif fault == "missing_retained":
                del snapshot["planned_remaining_excluding_replacement_and_victims_count"]
            else:
                del snapshot["content_record_limit"]
        return snapshot

    monkeypatch.setattr(observer, "_capture", corrupt)
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        report = genuine_report()
        record = cache.publish(report)
        cache.session.commit()
        prune = next(sample for sample in observer.records if sample["operation"] == "prune")
        assert prune["schema"] == "incomplete"
        assert observer.incomplete_reason is not None
        assert cache.read(record.input_hash) == report
        assert sys.getprofile() is None and observer.active == []


def test_normal_uncomputed_replacement_excludes_the_old_record(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_RECORDS", 1)
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache:
        report = genuine_report()
        cache.publish(report)
        cache.session.commit()
        with observed_methods(monkeypatch, observer):
            cache.publish(report)
        prune = next(sample for sample in observer.records if sample["operation"] == "prune")
        assert prune["schema"] == "complete" and observer.incomplete_reason is None
        assert prune["loaded_before_count"] == prune["content_record_limit"] == 1
        assert prune["planned_remaining_excluding_replacement_and_victims_count"] == 0
        assert prune["pin_lookup"] == "not_observed" and prune["actual_pin_count"] is None
        assert prune["replacement_input_hash"] == report.input_hash


def test_raised_lookup_keeps_exact_exception_and_unobserved_pin_metrics(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_RECORDS", 1)
    observer = CacheObservation()
    failure = RuntimeError("Actual pin lookup failed")
    origins = []

    def lookup() -> set[str]:
        try:
            raise failure
        except RuntimeError:
            origins.append(failure.__traceback__)
            raise

    with disposable_cache(tmp_path / "cache") as cache:
        first = genuine_report()
        stored = cache.publish(first)
        cache.session.commit()
        before = (cache.store.root / stored.relative_path).read_bytes()
        monkeypatch.setattr(cache, "_pinned_inputs", lookup)
        with observed_methods(monkeypatch, observer), pytest.raises(RuntimeError) as caught:
            cache.publish(genuine_report("CC"))
        assert caught.value is failure
        cursor = failure.__traceback__
        assert cursor is not None
        while cursor.tb_next is not None:
            cursor = cursor.tb_next
        assert cursor is origins[0]
        prune = next(sample for sample in observer.records if sample["operation"] == "prune")
        assert prune["schema"] == "partial_exception" and prune["exception"] == "RuntimeError"
        assert prune["pin_lookup"] == "not_observed"
        assert prune["actual_pin_count"] is prune["loaded_pinned_count"] is None
        assert prune["loaded_pinned_observed_bytes"] is None
        assert not observer._unobserved_prune_fits(prune)
        assert observer.incomplete_reason is None
        cache.session.rollback()
        assert cache.read(first.input_hash) == first
        assert (cache.store.root / stored.relative_path).read_bytes() == before
        assert sys.getprofile() is None and observer.active == []


def test_empty_oversized_request_keeps_uncomputed_partial_exception(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_BYTES", 10)
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        with pytest.raises(ValueError, match="capacity unavailable"):
            cache.prune(required_bytes=11)
        assert len(observer.records) == 1
        prune = observer.records[0]
        assert prune["schema"] == "partial_exception" and prune["exception"] == "PropertyCacheError"
        assert prune["pin_lookup"] == "not_observed" and prune["actual_pin_count"] is None
        assert not observer._unobserved_prune_fits(prune)
        assert observer.incomplete_reason is None


@pytest.mark.parametrize("failure", ["capture", "predicate", "overflow", "write"])
def test_observer_failure_never_changes_cache_commit_or_boundary_return(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    observer = CacheObservation()
    if failure == "overflow":
        monkeypatch.setattr(observer, "MAX_RECORDS", 1)
    if failure == "capture":

        def broken_capture(*args: Any) -> Snapshot:
            raise RuntimeError("observer only")

        monkeypatch.setattr(observer, "_capture", broken_capture)
    if failure == "predicate":

        def broken_predicate(snapshot: Snapshot) -> bool:
            raise RuntimeError("observer validation only")

        monkeypatch.setattr(observer, "_unobserved_prune_fits", broken_predicate)
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        original_report = genuine_report()
        row = cache.publish(original_report)
        cache.session.commit()
        cleanup = cache.cleanup_retired()
        marked: list[str] = []

        def emit(event: str, **fields: Any) -> None:
            assert not cache.session.in_transaction()
            if failure == "write":
                raise OSError("trace sink is unavailable")

        observer.finish(emit, marked.append)
        assert marked and observer.incomplete_reason is not None
        assert cache.read(row.input_hash) == original_report and cleanup == 0
        assert len(observer.records) == 0 and sys.getprofile() is None
        with pytest.raises(CacheObservationRefused):
            observer.preflight()


def test_non_owner_thread_is_unobserved_and_does_not_install_profile(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    results: list[Any] = []

    def work() -> None:
        with disposable_cache(tmp_path / "thread") as cache:
            results.append(cache.publish(genuine_report()).size)
            results.append(sys.getprofile())

    with observed_methods(monkeypatch, observer):
        thread = threading.Thread(target=work)
        thread.start()
        thread.join()
    assert results[0] > 0 and results[1] is None
    assert observer.records == [] and observer.incomplete_reason is not None


def test_disabled_default_does_not_import_or_patch_optional_cache_observer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from neistra_api.job_service import JobService
    from neistra_api.job_worker import JobWorker
    from neistra_api.ligand_property_service import LigandPropertyService

    from tests.support.ligand_property_performance_qualification import QualificationWorkerTrace

    monkeypatch.delenv("NEISTRA_ENTRY_FILTER_CACHE_TRACE", raising=False)
    before = {name: getattr(LigandPropertyCache, name) for name in CacheObservation.OPERATIONS}
    recorder = object.__new__(QualificationWorkerTrace)
    # Preserve the ordinary hook identities outside this disposable installation.
    with monkeypatch.context() as scoped:
        for owner, names in (
            (JobWorker, ("run_once",)),
            (JobService, ("claim_next",)),
            (LigandPropertyService, ("materialize", "_live_consumers", "_target_live", "_bind")),
        ):
            for name in names:
                scoped.setattr(owner, name, getattr(owner, name))
        scoped.setitem(sys.modules, "tests.support.entry_filter_cache_observation", None)
        recorder.install()
        assert {name: getattr(LigandPropertyCache, name) for name in before} == before


@pytest.mark.parametrize("original_raises", [False, True])
@pytest.mark.parametrize("failing_event", ["cache_observation", "turn_end", "turn_error"])
@pytest.mark.parametrize("marker_stat_fails", [False, True])
def test_worker_boundary_write_failure_preserves_original_result_or_exception(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    original_raises: bool,
    failing_event: str,
    marker_stat_fails: bool,
) -> None:
    from neistra_api.job_service import JobService
    from neistra_api.job_worker import JobWorker
    from neistra_api.ligand_property_service import LigandPropertyService

    from tests.support.ligand_property_performance_qualification import QualificationWorkerTrace

    phases: list[str] = []
    error = RuntimeError("original worker failure")
    origin_tracebacks = []
    sentinel = object()

    def original_run(worker: Any) -> object:
        try:
            with disposable_cache(tmp_path / "boundary") as cache:
                cache.publish(genuine_report())
                cache.session.commit()
                cache.cleanup_retired()
                phases.append("ordinary_commit_cleanup")
            if original_raises:
                try:
                    raise error
                except RuntimeError:
                    origin_tracebacks.append(error.__traceback__)
                    raise
            return sentinel
        finally:
            phases.append("ordinary_exit")

    recorder = object.__new__(QualificationWorkerTrace)
    recorder.context = None
    recorder.turn = 0
    recorder.seen_targets = set()
    recorder.materializing = False
    recorder.failed = False
    recorder.incomplete_path = tmp_path / "incomplete.json"
    stat_failures: list[Path] = []
    original_exists = Path.exists

    def exists(path: Path) -> bool:
        if marker_stat_fails and path == recorder.incomplete_path:
            assert phases == ["ordinary_commit_cleanup", "ordinary_exit"]
            stat_failures.append(path)
            raise PermissionError("simulated incomplete marker stat failure")
        return original_exists(path)

    def emit(event: str, **fields: Any) -> None:
        if event == "turn_begin":
            assert not phases
            return
        assert phases == ["ordinary_commit_cleanup", "ordinary_exit"]
        if event == failing_event:
            raise OSError("simulated boundary trace write failure")

    monkeypatch.setattr(recorder, "emit", emit)
    monkeypatch.setenv("NEISTRA_ENTRY_FILTER_CACHE_TRACE", "1")
    with monkeypatch.context() as scoped:
        scoped.setattr(Path, "exists", exists)
        scoped.setattr(JobWorker, "run_once", original_run)
        for owner, names in (
            (JobService, ("claim_next",)),
            (LigandPropertyService, ("materialize", "_live_consumers", "_target_live", "_bind")),
            (LigandPropertyCache, CacheObservation.OPERATIONS),
        ):
            for name in names:
                scoped.setattr(owner, name, getattr(owner, name))
        recorder.install()
        worker = cast(JobWorker, SimpleNamespace(_property_streak=0, _active_property_streak=0))
        if original_raises:
            with pytest.raises(RuntimeError) as caught:
                JobWorker.run_once(worker)
            assert caught.value is error
            cursor = error.__traceback__
            assert cursor is not None
            while cursor.tb_next is not None:
                cursor = cursor.tb_next
            assert cursor is origin_tracebacks[0]
        else:
            assert JobWorker.run_once(worker) is sentinel
    assert recorder.context is None and sys.getprofile() is None
    triggered = failing_event == "cache_observation" or (
        failing_event == ("turn_error" if original_raises else "turn_end")
    )
    assert recorder.failed == triggered
    assert recorder.incomplete_path.exists() == (triggered and not marker_stat_fails)
    assert bool(stat_failures) == (triggered and marker_stat_fails)
