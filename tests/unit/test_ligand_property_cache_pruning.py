"""Real-store eviction controls; fixture rows model metadata, not chemical reports."""

from __future__ import annotations

import hashlib
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from neistra_api.database import Base, create_database_engine, create_session_factory
from neistra_api.ligand_property_cache import LigandPropertyCache, PropertyCacheError
from neistra_api.models import (
    LigandPropertyBinding,
    LigandPropertyConsumer,
    LigandPropertyContent,
    Project,
    StructureEntry,
)
from sqlalchemy import select

FIXED = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[LigandPropertyCache]:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "utc_now", lambda: FIXED)
    engine = create_database_engine(f"sqlite:///{tmp_path}/pruning.db")
    Base.metadata.create_all(engine)
    try:
        with create_session_factory(engine)() as session:
            yield LigandPropertyCache(session, tmp_path)
    finally:
        engine.dispose()


def seed(
    cache: LigandPropertyCache, sizes: list[int], prefix: str = "row", start: int = 0
) -> list[LigandPropertyContent]:
    rows = []
    for index, size in enumerate(sizes):
        label = f"{prefix}-{index}".encode()
        assert size >= len(label)
        artifact = cache.store.put_bytes(label + b" " * (size - len(label)))
        row = LigandPropertyContent(
            input_hash=hashlib.sha256(b"pruning-input:" + label).hexdigest(),
            sha256=artifact.sha256,
            size=artifact.size,
            relative_path=artifact.relative_path,
            coverage=[],
            created_at=FIXED,
            used_at=FIXED + timedelta(seconds=start + index),
        )
        cache.session.add(row)
        rows.append(row)
    cache.session.commit()
    return rows


def remaining(cache: LigandPropertyCache) -> set[str]:
    return set(cache.session.scalars(select(LigandPropertyContent.input_hash)))


def budgets(monkeypatch: pytest.MonkeyPatch, records: int = 10, size: int = 100) -> None:
    import neistra_api.ligand_property_cache as module

    monkeypatch.setattr(module, "MAX_CONTENT_RECORDS", records)
    monkeypatch.setattr(module, "MAX_CONTENT_BYTES", size)


@pytest.mark.parametrize("sizes,required", [([], 0), ([], 100), ([20, 30], 49), ([20, 30], 50)])
def test_no_eviction_does_not_query_pins(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch, sizes: list[int], required: int
) -> None:
    budgets(monkeypatch)
    rows = seed(cache, sizes)

    def unused() -> set[str]:
        pytest.fail("No victim is required; pin lookup must not be a dependency.")

    monkeypatch.setattr(cache, "_pinned_inputs", unused)
    cache.prune(required_bytes=required)
    assert remaining(cache) == {row.input_hash for row in rows}
    assert not cache._retired


def test_replacement_is_excluded_before_deciding_to_query_pins(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    budgets(monkeypatch, records=1)
    row = seed(cache, [100])[0]
    monkeypatch.setattr(
        cache, "_pinned_inputs", lambda: pytest.fail("Replacement fits without eviction")
    )
    cache.prune(required_bytes=100, replacing=row.input_hash)
    assert remaining(cache) == {row.input_hash}
    assert not cache._retired


def test_empty_oversized_request_refuses_without_querying_pins(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    budgets(monkeypatch)
    monkeypatch.setattr(cache, "_pinned_inputs", lambda: pytest.fail("No retained victim can help"))
    with pytest.raises(PropertyCacheError, match="capacity unavailable"):
        cache.prune(required_bytes=101)
    assert not remaining(cache) and not cache._retired


@pytest.mark.parametrize(
    "kind", ["count_equality", "byte_excess", "multiple_victims", "skip_pinned"]
)
def test_pressure_looks_up_once_and_keeps_victim_order(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    sizes = [20, 30, 40, 10] if kind in {"multiple_victims", "skip_pinned"} else [20, 30]
    rows = seed(cache, sizes)
    budgets(monkeypatch, records=2 if kind == "count_equality" else 10)
    required = 0 if kind == "count_equality" else 51 if kind == "byte_excess" else 60
    pinned = {rows[0].input_hash} if kind == "skip_pinned" else set()
    calls: list[bool] = []

    def lookup() -> set[str]:
        calls.append(True)
        return pinned

    victims: list[str] = []
    original = cache._defer_retired

    def retire(digest: str, relative_path: str) -> None:
        victims.append(digest)
        original(digest, relative_path)

    monkeypatch.setattr(cache, "_pinned_inputs", lookup)
    monkeypatch.setattr(cache, "_defer_retired", retire)
    cache.prune(required_bytes=required)
    expected = (
        rows[1:3] if kind == "skip_pinned" else rows[:3] if kind == "multiple_victims" else rows[:1]
    )
    assert calls == [True]
    assert victims == [row.sha256 for row in expected]
    assert remaining(cache) == {row.input_hash for row in rows if row not in expected}
    # Removal is deferred; pruning alone cannot unlink a committed blob.
    assert all((cache.store.root / row.relative_path).exists() for row in rows)


def test_fully_pinned_pressure_refuses_without_selecting_victims(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    rows = seed(cache, [20, 30])
    budgets(monkeypatch, records=2)
    monkeypatch.setattr(cache, "_pinned_inputs", lambda: {row.input_hash for row in rows})
    with pytest.raises(PropertyCacheError, match="currently requested content"):
        cache.prune(required_bytes=1)
    assert remaining(cache) == {row.input_hash for row in rows}
    assert not cache._retired


def test_pin_hints_absent_from_loaded_rows_do_not_count_as_victims(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    first, second = seed(cache, [20, 30])
    budgets(monkeypatch, records=2)
    monkeypatch.setattr(cache, "_pinned_inputs", lambda: {first.input_hash, "f" * 64})
    cache.prune()
    assert remaining(cache) == {first.input_hash}
    assert (second.sha256, second.relative_path) in cache._retired


def test_pressure_lookup_exception_is_exact_and_does_not_delete(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    rows = seed(cache, [20, 30])
    budgets(monkeypatch, records=2)
    failure = RuntimeError("Actual lookup failed")

    def lookup() -> set[str]:
        raise failure

    monkeypatch.setattr(cache, "_pinned_inputs", lookup)
    with pytest.raises(RuntimeError) as captured:
        cache.prune(required_bytes=1)
    assert captured.value is failure
    assert remaining(cache) == {row.input_hash for row in rows}
    assert not cache._retired


def test_pin_hint_is_not_reused_across_prune_calls(
    cache: LigandPropertyCache, monkeypatch: pytest.MonkeyPatch
) -> None:
    first, second = seed(cache, [20, 30])
    budgets(monkeypatch, records=2)
    hints = iter([{first.input_hash}, set()])
    calls: list[bool] = []

    def lookup() -> set[str]:
        calls.append(True)
        return next(hints)

    monkeypatch.setattr(cache, "_pinned_inputs", lookup)
    cache.prune()
    assert remaining(cache) == {first.input_hash}
    tail = seed(cache, [20], prefix="tail", start=100)[0]
    cache.prune()
    assert calls == [True, True]
    assert remaining(cache) == {tail.input_hash}
    assert second.input_hash not in remaining(cache)


@pytest.mark.parametrize(
    "status,expected",
    [
        ("live", True),
        ("released", False),
        ("expired", False),
        ("expires_now", False),
        ("mismatch", False),
        ("duplicate", True),
    ],
)
def test_pin_lookup_uses_live_exact_source_and_deduplicates(
    cache: LigandPropertyCache, status: str, expected: bool
) -> None:
    row = seed(cache, [20])[0]
    source = {
        "entry_id": "entry",
        "source_artifact_id": "source",
        "instance_id": "ligand",
        "atom_ids": [1],
    }
    cache.session.add(Project(id="project", name="Pruning metadata fixture"))
    cache.session.flush()
    cache.session.add(StructureEntry(id="entry", project_id="project", name="Entry"))
    cache.session.flush()
    cache.session.add(
        LigandPropertyBinding(
            entry_id="entry",
            incarnation="incarnation",
            source_key="a" * 64,
            input_hash=row.input_hash,
            source=source,
        )
    )
    for index in range(2 if status == "duplicate" else 1):
        requested = {**source, "atom_ids": [2]} if status == "mismatch" else source
        cache.session.add(
            LigandPropertyConsumer(
                id=f"owner-{index}",
                project_id="project",
                sequence=1,
                entries_json=[requested],
                descriptor_ids=[],
                released=status == "released",
                expires_at=FIXED
                + timedelta(
                    seconds=-1 if status == "expired" else 0 if status == "expires_now" else 100
                ),
            )
        )
    cache.session.commit()
    assert cache._pinned_inputs() == ({row.input_hash} if expected else set())
