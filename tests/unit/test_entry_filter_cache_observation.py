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
from typing import Any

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
from sqlalchemy import event, select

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


@pytest.fixture
def fixed_clock(monkeypatch: pytest.MonkeyPatch) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "utc_now", lambda: FIXED)
    # Freeze actual SQL parameter values, including ORM-owned insert defaults.
    # Do not normalize away statement/parameter differences in the oracle.
    for table in Base.metadata.tables.values():
        for column in table.columns:
            for default in (column.default, column.onupdate):
                if default is not None and default.is_callable:
                    if column.name.endswith("_at"):
                        monkeypatch.setattr(default, "arg", lambda context: FIXED)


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
        table = model.__table__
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
        results.append(cache.read(candidate.input_hash).model_dump(mode="json"))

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
                results.append(cache.read(full.input_hash).model_dump(mode="json"))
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
        assert refused[0]["loaded_pinned_observed_bytes"] > 0
        assert refused[0]["selected_uncommitted_victims_count"] == 0


def test_nested_exact_calls_restore_profile_and_delay_emission(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observer = CacheObservation()
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        row = cache.publish(genuine_report())
        assert row is cache.session.get(LigandPropertyContent, row.input_hash)
        assert [sample["operation"] for sample in observer.records] == [
            "_pinned_inputs",
            "prune",
            "publish",
        ]
        assert sys.getprofile() is None and observer.active == []
        events: list[Snapshot] = []
        cache.session.commit()
        cache.cleanup_retired()
        observer.finish(lambda event, **fields: events.append(fields), pytest.fail)
        assert len(events) == 3 and observer.records == []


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
        while cursor.tb_next is not None:
            cursor = cursor.tb_next
        assert cursor is traceback_at_origin[0]
        assert observer.incomplete_reason is None
        assert observer.records[0]["schema"] == "partial_exception"
        assert "count" in observer.records[0]["missing_locals"]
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


@pytest.mark.parametrize("failure", ["capture", "overflow", "write"])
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
    with disposable_cache(tmp_path / "cache") as cache, observed_methods(monkeypatch, observer):
        original_report = genuine_report()
        row = cache.publish(original_report)
        cache.session.commit()
        cleanup = cache.cleanup_retired()
        marked = []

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
    results = []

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
        worker = SimpleNamespace(_property_streak=0, _active_property_streak=0)
        if original_raises:
            with pytest.raises(RuntimeError) as caught:
                JobWorker.run_once(worker)
            assert caught.value is error
            cursor = error.__traceback__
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
