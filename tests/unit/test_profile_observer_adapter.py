"""Capture the real profile observer spawn without launching Python or opening a store."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CANDIDATE = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
NONCE = "NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE"
CAPTURE = r"""
const fs = require('node:fs');
const cp = require('node:child_process');
const {EventEmitter} = require('node:events');
const {dirname, join} = require('node:path');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const names = ['NEISTRA_E2E_DATA_DIR','MOLWEAVE_E2E_DATA_DIR','NEISTRA_DATA_DIR',
  'MOLWEAVE_DATA_DIR','NEISTRA_DATABASE_URL','MOLWEAVE_DATABASE_URL','DATABASE_URL',
  'NEISTRA_ORDINARY_WINDOW','NEISTRA_QUALIFICATION_CANDIDATE',
  'NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE','NEISTRA_PROPERTY_WORKER_TRACE',
  'NEISTRA_PROFILE_REQUIRE_COLD'];
const selected = environment => Object.fromEntries(names.filter(name =>
  Object.hasOwn(environment,name)).map(name => [name,environment[name]]));
let before = JSON.stringify(process.env);
const original = cp.spawn, calls = [];
cp.spawn = (command, args, options) => {
  calls.push({command,args,environment:selected(options.env),stdio:options.stdio,
    same_environment_object:options.env===process.env,
    other_parent_fields_preserved:Object.entries(process.env).every(([name,value]) =>
      name==='NEISTRA_DATA_DIR' || options.env[name]===value)});
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.kill = () => { throw new Error('Capture must not run observer finish'); };
  return child;
};
(async () => {
  try {
    const test = dirname(require.resolve('@playwright/test/package.json'));
    const playwright = dirname(require.resolve('playwright/package.json', {paths:[test]}));
    const {requireOrImport} = require(join(playwright,'lib/transform/transform.js'));
    const helper = await requireOrImport(
      join(input.root,'tests/e2e/support/profile-performance.ts'));
    // Measure the adapter call after the installed loader's own initialization.
    before = JSON.stringify(process.env);
    const result = helper.observer(input.directory);
    console.log(JSON.stringify({ok:true,calls,output:result.output,
      parent_environment:selected(process.env),parent_unchanged:JSON.stringify(process.env)===before}));
  } catch(error) {
    console.log(JSON.stringify({ok:false,error:String(error),calls,
      parent_environment:selected(process.env),parent_unchanged:JSON.stringify(process.env)===before}));
  } finally { cp.spawn=original; }
})();
"""


def environment(store: Path, runner: str | None = "chromium") -> dict[str, str]:
    result = {
        name: value
        for name, value in os.environ.items()
        if not name.startswith(("NEISTRA_", "MOLWEAVE_")) and name != "DATABASE_URL"
    }
    result["NEISTRA_E2E_DATA_DIR"] = str(store)
    result["NEISTRA_PROFILE_REQUIRE_COLD"] = "0" if runner else "1"
    result["NEISTRA_PROPERTY_WORKER_TRACE"] = str(
        store / "qualification" / f"ordinary-{runner}" / "worker-turns.jsonl"
        if runner
        else store / "qualification/worker-turns.jsonl"
    )
    if runner:
        result.update(
            {
                "NEISTRA_ORDINARY_WINDOW": runner,
                "NEISTRA_QUALIFICATION_CANDIDATE": CANDIDATE,
                NONCE: "b" * 64,
            }
        )
    return result


def capture(env: dict[str, str], directory: Path) -> dict:
    result = subprocess.run(
        ["node", "-e", CAPTURE],
        cwd=ROOT,
        env=env,
        input=json.dumps({"root": str(ROOT), "directory": str(directory)}),
        capture_output=True,
        text=True,
        timeout=15,
        check=True,
    )
    return json.loads(result.stdout.strip().splitlines()[-1])


@pytest.mark.parametrize("runner", ["chromium", "mobile-chromium"])
@pytest.mark.parametrize("data_binding", ["absent", "canonical", "matching-legacy-alias"])
def test_ordinary_observer_child_uses_canonical_validated_data_context(
    tmp_path, runner, data_binding
):
    store, directory = tmp_path / "unopened-store", tmp_path / "uncreated-observer-output"
    env = environment(store, runner)
    if data_binding == "canonical":
        env["NEISTRA_DATA_DIR"] = str(store)
    elif data_binding == "matching-legacy-alias":
        env["MOLWEAVE_DATA_DIR"] = str(store)
    result = capture(env, directory)
    assert result["ok"], result
    assert len(result["calls"]) == 1
    child = result["calls"][0]
    assert child["command"] == str(ROOT / ".venv/bin/python")
    assert child["args"] == [
        "-m",
        "tests.support.ligand_property_performance_qualification",
        "observe",
        "--database",
        str(store / "neistra.db"),
        "--output",
        str(directory / "worker-observation.json"),
        "--stop-file",
        str(directory / "observer.stop"),
        "--turn-trace",
        env["NEISTRA_PROPERTY_WORKER_TRACE"],
    ]
    assert child["environment"]["NEISTRA_DATA_DIR"] == str(store)
    assert child["same_environment_object"] is False
    assert child["other_parent_fields_preserved"] is True
    assert child["stdio"] == ["ignore", "pipe", "pipe"]
    for name in (
        "NEISTRA_E2E_DATA_DIR",
        "NEISTRA_ORDINARY_WINDOW",
        "NEISTRA_QUALIFICATION_CANDIDATE",
        NONCE,
        "NEISTRA_PROPERTY_WORKER_TRACE",
    ):
        assert child["environment"][name] == env[name]
    assert result["parent_unchanged"] is True
    if data_binding != "canonical":
        assert "NEISTRA_DATA_DIR" not in result["parent_environment"]
    assert not store.exists() and not directory.exists()


@pytest.mark.parametrize(
    "name",
    [
        "NEISTRA_DATA_DIR",
        "MOLWEAVE_DATA_DIR",
        "MOLWEAVE_E2E_DATA_DIR",
        "NEISTRA_DATABASE_URL",
        "MOLWEAVE_DATABASE_URL",
        "DATABASE_URL",
        "NEISTRA_PROPERTY_WORKER_TRACE",
    ],
)
def test_conflicting_store_and_explicit_database_overrides_refuse_before_spawn(tmp_path, name):
    store, directory = tmp_path / "unopened-store", tmp_path / "uncreated-output"
    env = environment(store)
    if name.endswith("DATABASE_URL") or name == "DATABASE_URL":
        # Even a URL to the intended database remains an explicit forbidden override.
        env[name] = f"sqlite:///{store / 'neistra.db'}"
    else:
        env[name] = str(tmp_path / "conflicting-owned-context")
    result = capture(env, directory)
    assert result["ok"] is False
    assert result["calls"] == []
    assert result["parent_unchanged"] is True
    assert not store.exists() and not directory.exists()


@pytest.mark.parametrize("legacy", [False, True])
@pytest.mark.parametrize("traced", [False, True])
def test_absent_window_preserves_cold_and_legacy_child_environment_and_arguments(
    tmp_path, legacy, traced
):
    store, directory = tmp_path / "unopened-store", tmp_path / "uncreated-output"
    env = environment(store, None)
    if legacy:
        env["MOLWEAVE_E2E_DATA_DIR"] = env.pop("NEISTRA_E2E_DATA_DIR")
    if not traced:
        env.pop("NEISTRA_PROPERTY_WORKER_TRACE")
    result = capture(env, directory)
    assert result["ok"], result
    assert len(result["calls"]) == 1
    child = result["calls"][0]
    assert child["same_environment_object"] is True
    assert child["other_parent_fields_preserved"] is True
    assert "NEISTRA_DATA_DIR" not in child["environment"]
    assert child["args"][child["args"].index("--database") + 1] == str(
        store / ("molweave.db" if legacy else "neistra.db")
    )
    assert ("--turn-trace" in child["args"]) is traced
    assert child["environment"]["NEISTRA_PROFILE_REQUIRE_COLD"] == "1"
    assert result["parent_unchanged"] is True
    assert not store.exists() and not directory.exists()
