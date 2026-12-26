"""Ranked pages and sparse selections preserve verified producer ordinals."""

from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_tables import result_table

from tests.integration.test_host_tables import _HEADER, _TABLE, _case


def _series(scores: list[str], failed: set[int] | None = None) -> str:
    return _HEADER + "".join(
        f"m{i},measured,{score},t,,id{i},{'failed' if failed and i in failed else 'succeeded'},\n"
        for i, score in enumerate(scores, 1)
    )


@pytest.mark.parametrize(
    ("direction", "expected"),
    [
        ("ascending", [5, 3, 4, 1, 6, 2]),
        ("descending", [2, 1, 6, 3, 4, 5]),
    ],
)
def test_exact_score_order_across_pages(
    tmp_path: Path, direction: str, expected: list[int]
) -> None:
    scores = [
        "1.000000000000000000000000000001",
        "1.000000000000000000000000000002",
        "-0",
        "0e3",
        "-1e-500",
        "1.000000000000000000000000000001",
    ]
    settings, run = _case(tmp_path, _series(scores))
    columns = run.snapshot["descriptor"]["outputs"][0]["semantics"]["columns"]
    columns[-1]["ranking"] = direction
    run.fingerprint = _fingerprint(run.snapshot)
    for start in range(0, 7, 2):
        page = result_table(settings, run, 1, offset=start, limit=2, rank_by="score")
        assert page["total"] == 6 and page["offset"] == start
        assert [r["ordinal"] for r in page["rows"]] == expected[start : start + 2]
        assert [r["values"]["score"] for r in page["rows"]] == [
            scores[n - 1] for n in expected[start : start + 2]
        ]
    assert [r["ordinal"] for r in result_table(settings, run, 1)["rows"]] == list(range(1, 7))


def test_unranked_tail_keeps_warnings_and_source_order(tmp_path: Path) -> None:
    scores = ["", "NaN", "Infinity", "-999", "1_0", "0", "-inf", "unavailable", "-1"]
    settings, run = _case(tmp_path, _series(scores, failed={4}))
    page = result_table(settings, run, 1, rank_by="score")
    assert [r["ordinal"] for r in page["rows"]] == [9, 6, 1, 2, 3, 4, 5, 7, 8]
    tail = page["rows"][2:]
    assert "Ranked value unavailable." in tail[0]["warnings"]
    assert "Row did not report success." in tail[3]["warnings"]
    assert all(
        "Invalid ranked value." in row["warnings"] for row in tail[1:] if row["ordinal"] != 4
    )


def test_ranked_records_do_not_follow_display_positions(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    page = result_table(settings, run, 1, rank_by="score")
    assert [r["ordinal"] for r in page["rows"]] == [3, 1, 2]
    assert [r["record"] for r in page["rows"]] == [
        {"index": 0, "one_based_record": 1},
        {"index": 0, "one_based_record": 2},
        None,
    ]
    assert page["rows"][0]["source"]["entry_id"] == "entry-first"
    assert page["rows"][2]["source"]["entry_id"] == "entry-second"
    matches = result_table(settings, run, 1, selected=frozenset({3, 1}))
    assert matches["rows"] == [page["rows"][1], page["rows"][0]]


def test_sparse_selection_and_late_rank_keep_global_identity_checks(tmp_path: Path) -> None:
    text = _series([str(255 - i) for i in range(255)]).replace(",id255,", ",id2,")
    settings, run = _case(tmp_path, text)
    page = result_table(settings, run, 1, rank_by="score", limit=1)
    assert page["rows"][0]["ordinal"] == 255
    assert "Repeated row identity." in page["rows"][0]["warnings"]
    chosen = result_table(settings, run, 1, selected=frozenset({255, 1, 130}))
    assert [r["ordinal"] for r in chosen["rows"]] == [1, 130, 255]
    assert chosen["rows"][-1] == page["rows"][0]
    assert chosen["total"] == 255 and chosen["warnings"] == page["warnings"]
    assert chosen["warnings"]


@pytest.mark.parametrize("rank", ["record", "Score", "missing", ""])
def test_only_declared_rank_columns(tmp_path: Path, rank: str) -> None:
    settings, run = _case(tmp_path)
    with pytest.raises(HostError, match="invalid_table_rank"):
        result_table(settings, run, 1, rank_by=rank)


def test_empty_and_invalid_selections(tmp_path: Path) -> None:
    settings, run = _case(tmp_path, _HEADER)
    assert result_table(settings, run, 1, rank_by="score")["rows"] == []
    settings, run = _case(tmp_path, _series(["0"] * 51))
    assert len(result_table(settings, run, 1, selected=frozenset(range(1, 51)))["rows"]) == 50
    invalid: list[list[int]] = [[], [0], [-1], [True], [52, 1], list(range(1, 52))]
    for ordinals in invalid:
        with pytest.raises(HostError, match="invalid_table_selection"):
            result_table(settings, run, 1, selected=frozenset(ordinals))
    with pytest.raises(HostError, match="invalid_table_selection"):
        result_table(settings, run, 1, selected=frozenset({1}), rank_by="score")


def test_malformed_late_row_invalidates_both_modes(tmp_path: Path) -> None:
    settings, run = _case(tmp_path, _TABLE + "bad,row\n")
    with pytest.raises(HostError, match="invalid_table_row"):
        result_table(settings, run, 1, selected=frozenset({1}))
    with pytest.raises(HostError, match="invalid_table_row"):
        result_table(settings, run, 1, rank_by="score", limit=1)
