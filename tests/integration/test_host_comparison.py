"""Only exact input evidence, scientific declarations and frames permit pairing."""

from __future__ import annotations

from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_comparison import browse_results, compare_tables
from neistra_api.host_runs import Run, folder, path_for, save
from neistra_api.settings import Settings

from tests.integration.test_host_tables import _FIRST, _HEADER, _LAST, _case


def _run(tmp_path: Path, text: str = _HEADER + _FIRST + _LAST) -> tuple[Settings, Run]:
    settings, run = _case(tmp_path, text)
    run.snapshot["descriptor"].update(
        id="fixture/measurement", provider={"distribution": "example", "version": "1.2"}
    )
    run.snapshot["settings"] = {"mode": "relative"}
    run.draft.update(tool_id="fixture/measurement", expected_revision=8)
    run.status = "COMPLETED"
    return settings, run


def _write(settings: Settings, run: Run) -> None:
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)


def test_project_filters_and_partial_restored_results(tmp_path: Path) -> None:
    settings, run = _run(tmp_path)
    assert browse_results(settings, "project")["total"] == 0
    run.status = "FAILED"
    run.created = 7
    _write(settings, run)
    _, archived = _run(tmp_path)
    archived.archived = True
    archived.snapshot["bindings"] = archived.draft.pop("inputs")
    archived.created = 8
    _write(settings, archived)
    assert browse_results(settings, "other")["total"] == 0
    page = browse_results(
        settings, "project", tool_id="fixture/measurement", entry_id="entry-third", limit=1
    )
    assert page["total"] == 2
    (first,) = page["items"]
    assert first["archived"] and first["tables"] == [{"index": 1, "name": "metrics"}]
    assert first["files"] == 2 and "entry-first" in first["inputs"]
    assert browse_results(settings, "project", offset=1)["items"][0]["id"] == run.id
    (match,) = browse_results(settings, "project", after=7, before=8)["items"]
    assert match["status"] == "FAILED"
    assert not browse_results(settings, "project", entry_id="third")["items"]
    assert not browse_results(settings, "project", tool_id="fixture")["items"]
    with pytest.raises(HostError, match="interval"):
        browse_results(settings, "project", after=float("nan"))


def test_browse_stable_pages_and_unreadable_receipt(tmp_path: Path) -> None:
    settings, run = _run(tmp_path)
    for i in range(105):
        run.id = f"{i:032x}"
        run.created = 7
        _write(settings, run)
    (folder(settings, "project") / "broken.json").write_text("corrupt")
    page = browse_results(settings, "project", offset=100)
    assert page["warnings"] and page["total"] == 105
    assert [int(item["id"], 16) for item in page["items"]] == [4, 3, 2, 1, 0]
    with pytest.raises(HostError, match="invalid_result_page"):
        browse_results(settings, "project", limit=101)


def test_comparison_matches_opaque_keys_across_reordered_results(tmp_path: Path) -> None:
    settings, left = _run(tmp_path)
    _, right = _run(tmp_path, _HEADER + _LAST + _FIRST.replace("0.80000000000000001", "0.9"))
    for run in (left, right):
        _write(settings, run)
    result = compare_tables(settings, "project", left.id, 1, right.id, 1, limit=1)
    assert result["total"] == 2 and not result["warnings"]
    assert result["method"]["settings"] == {"mode": "relative"}
    assert result["columns"][0]["unit"] == "kcal/mol"
    (row,) = result["rows"]
    assert row["product"] == "A"
    assert row["source"]["entry_id"] == "entry-third" and row["reference"]["id"] == "t"
    assert row["left"] == {
        "ordinal": 1,
        "values": {"score": "0.80000000000000001"},
        "status": "COMPLETED",
    }
    assert row["right"] == {"ordinal": 2, "values": {"score": "0.9"}, "status": "COMPLETED"}
    with pytest.raises(HostError, match="unknown_run"):
        compare_tables(settings, "other", left.id, 1, right.id, 1)


@pytest.mark.parametrize(
    "change,reason",
    [
        ("status", "completed_runs"),
        ("archive", "archived_method"),
        ("settings", "methods"),
        ("product", "product_identities"),
        ("frame", "frames"),
        ("units", "units"),
        ("method", "methods"),
        ("duplicate", "ambiguous"),
        ("entry", "identities"),
        ("bytes", "identities"),
        ("missing", "identities"),
        ("score", "ambiguous"),
    ],
)
def test_refuse_unsafe_comparison(tmp_path: Path, change: str, reason: str) -> None:
    settings, left = _run(tmp_path)
    first = _FIRST
    if change == "product":
        first = first.replace("A,", "X,")
    if change == "frame":
        first = first.replace("measured", "local")
    if change == "duplicate":
        first = first.replace("third", "first")
    if change == "score":
        first = first.replace("0.80000000000000001", "NaN")
    if change == "missing":
        first = first.replace("third", "second")
    _, right = _run(tmp_path, _HEADER + first + _LAST)
    if change == "units":
        right.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"][-1]["unit"] = "kJ/mol"
    if change == "method":
        right.snapshot["descriptor"]["provider"]["version"] = "2.0"
    if change == "status":
        right.status = "FAILED"
    if change == "archive":
        right.archived = True
    if change == "settings":
        right.snapshot["settings"]["mode"] = "absolute"
    if change == "entry":
        right.draft["inputs"]["test"][0]["entry_id"] = "other"
        right.sources[0]["entry_id"] = "other"
    if change == "bytes":
        right.sources[0]["sha256"] = "e" * 64
        right.snapshot["inputs"]["test"][0]["asset"]["sha256"] = "e" * 64
    for run in (left, right):
        _write(settings, run)
    with pytest.raises(HostError, match=reason):
        compare_tables(settings, "project", left.id, 1, right.id, 1)


def test_ranked_measurement_without_units_and_ephemeral_handle(tmp_path: Path) -> None:
    settings, left = _run(tmp_path)
    _, right = _run(tmp_path)
    for run in (left, right):
        run.snapshot["inputs"]["test"][0]["asset"]["handle"] = run.id
        run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"][-1]["unit"] = None
        _write(settings, run)
    result = compare_tables(settings, "project", left.id, 1, right.id, 1)
    assert result["columns"][0]["unit"] is None
    assert result["warnings"] and result["total"] == 2
