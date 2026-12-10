"""Regression controls for the ligand release reader workspace boundary."""

from __future__ import annotations

import hashlib
import runpy
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
RECIPE = ROOT / "docs/assets/ligand-workflow/release-recipe.py.txt"
LABEL = "reader-workspace-test"


def recipe_inputs(
    tmp_path: Path, tools: dict[str, Any]
) -> tuple[dict[str, str], dict[str, str]]:
    proof = tmp_path / "host-proof.json"
    proof.write_text("{}")
    return (
        {
            "tag": tools["PREVIOUS_TAG"],
            "version": tools["PREVIOUS_VERSION"],
            "commit": tools["PREVIOUS_COMMIT"],
            "schema_head": tools["SCHEMA_HEAD"],
            "root": str(tmp_path / "preceding"),
            "receipt": str(tmp_path / "preceding-receipt.json"),
        },
        {"path": str(proof), "sha256": hashlib.sha256(proof.read_bytes()).hexdigest()},
    )


def test_reader_commands_use_distinct_workspaces_outside_both_source_trees(tmp_path: Path) -> None:
    tools = runpy.run_path(str(RECIPE))
    old, proof = recipe_inputs(tmp_path, tools)
    run = ROOT / ".issue-11-evidence" / LABEL
    recipe = tools["build_recipe"](ROOT, LABEL, run, old, proof, candidate_commit="a" * 40)
    reader_root = Path(recipe["reader_workspace_root"])
    assert reader_root.parent == ROOT.parent
    assert not reader_root.is_relative_to(ROOT)
    assert not reader_root.is_relative_to(Path(old["root"]))
    assert not Path(old["root"]).is_relative_to(reader_root)
    workspaces = {}
    for step in recipe["steps"]:
        if step["label"] in {"editing-readers", "property-readers"}:
            command = step["command"]
            workspaces[step["label"]] = Path(command[command.index("--workspace") + 1])
    assert workspaces == {
        "editing-readers": reader_root / "editing-readers",
        "property-readers": reader_root / "property-readers",
    }


def test_recipe_rejects_predecessor_inside_reader_workspace(tmp_path: Path) -> None:
    tools = runpy.run_path(str(RECIPE))
    old, proof = recipe_inputs(tmp_path, tools)
    old["root"] = str(tools["reader_workspace_root"](ROOT, LABEL) / "preceding")
    with pytest.raises(ValueError, match="independent custody"):
        tools["build_recipe"](
            ROOT, LABEL, ROOT / ".issue-11-evidence" / LABEL, old, proof, candidate_commit="a" * 40
        )


def test_reader_workspace_rejects_symlink_alias(tmp_path: Path) -> None:
    tools = runpy.run_path(str(RECIPE))
    current = tmp_path / "candidate"
    current.mkdir()
    reader_root = tools["reader_workspace_root"](current, LABEL)
    reader_root.symlink_to(current, target_is_directory=True)
    with pytest.raises(ValueError, match="canonical path required"):
        tools["reader_workspace_root"](current, LABEL)
