"""Invoke the current property observer adapter with captured process and snapshot I/O."""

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
const fsp = require('node:fs/promises');
const cp = require('node:child_process');
const Module = require('node:module');
const {EventEmitter} = require('node:events');
const {dirname, join} = require('node:path');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const names = ['NEISTRA_E2E_DATA_DIR','MOLWEAVE_E2E_DATA_DIR','NEISTRA_DATA_DIR',
  'MOLWEAVE_DATA_DIR','NEISTRA_DATABASE_URL','MOLWEAVE_DATABASE_URL','DATABASE_URL',
  'NEISTRA_ORDINARY_WINDOW','NEISTRA_QUALIFICATION_CANDIDATE',
  'NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE','NEISTRA_PROPERTY_WORKER_TRACE',
  'NEISTRA_PROFILE_REQUIRE_COLD','NEISTRA_ENTRY_FILTER_WORKER_STAGING'];
const selected = env => Object.fromEntries(names.filter(name=>Object.hasOwn(env,name))
  .map(name=>[name,env[name]]));
const originals = {spawn:cp.spawn,readFile:fsp.readFile,mkdir:fsp.mkdir,load:Module._load};
const calls=[],directories=[],reads=[],registered=[];
let before=JSON.stringify(process.env);
(async () => {
  try {
    const playwrightTest = require('@playwright/test');
    const mockTest = (title,body) => {
      if (typeof title!=='string'||typeof body!=='function')
        throw new Error('Unexpected registration');
      registered.push(title);
    };
    Module._load = function(name,parent,main) {
      if(name==='@playwright/test') return {...playwrightTest,test:mockTest};
      return originals.load.call(this,name,parent,main);
    };
    cp.spawn = (command,args,options) => {
      calls.push({command,args,cwd:options.cwd,environment:selected(options.env),stdio:options.stdio,
        same_environment_object:options.env===process.env,
        other_parent_fields_preserved:Object.entries(process.env).every(([name,value])=>
          name==='NEISTRA_DATA_DIR'||options.env[name]===value)});
      const child = new EventEmitter();
      child.stdout=new EventEmitter(); child.stderr=new EventEmitter();
      child.exitCode=null; child.signalCode=null;
      child.kill=()=>{throw new Error('Captured adapter must not run finish or cleanup');};
      return child;
    };
    fsp.mkdir=async (path,options)=>{directories.push({path,options});};
    fsp.readFile=async (path,encoding)=>{
      reads.push({path,encoding});
      if(!String(path).endsWith('/worker-observation.json'))
        throw new Error('Unexpected adapter read');
      return JSON.stringify({complete:false,samples:1,jobs:{},retained:{},
        max_running_property_jobs:0});
    };
    const test = dirname(require.resolve('@playwright/test/package.json'));
    const playwright=dirname(require.resolve('playwright/package.json',{paths:[test]}));
    const {requireOrImport}=require(join(playwright,'lib/transform/transform.js'));
    const native=await requireOrImport(
      join(input.root,'tests/e2e/ligand-properties-performance.spec.ts'));
    before=JSON.stringify(process.env);
    const info={project:{name:input.runner}};
    const result=input.omit_optional_args ? await native.startObserver(info) :
      await native.startObserver(info,input.project_id,input.require_work_order);
    console.log(JSON.stringify({ok:true,calls,directories,reads,registered,directory:result.directory,
      parent_environment:selected(process.env),parent_unchanged:JSON.stringify(process.env)===before}));
  } catch(error) {
    console.log(JSON.stringify({ok:false,error:String(error),calls,directories,reads,registered,
      parent_environment:selected(process.env),parent_unchanged:JSON.stringify(process.env)===before}));
  } finally {
    cp.spawn=originals.spawn;fsp.readFile=originals.readFile;fsp.mkdir=originals.mkdir;
    Module._load=originals.load;
  }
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


def capture(
    env: dict[str, str],
    *,
    runner="chromium",
    project_id=None,
    require_work_order=False,
    omit_optional_args=False,
):
    result = subprocess.run(
        ["node", "-e", CAPTURE],
        cwd=ROOT,
        env=env,
        input=json.dumps(
            {
                "root": str(ROOT),
                "runner": runner,
                "project_id": project_id,
                "require_work_order": require_work_order,
                "omit_optional_args": omit_optional_args,
            }
        ),
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    return json.loads(result.stdout.strip().splitlines()[-1])


def assert_child(result, env, store, *, project_id, legacy=False):
    assert result["ok"], result
    assert len(result["calls"]) == 1
    child = result["calls"][0]
    assert child["command"] == str(ROOT / ".venv/bin/python")
    assert child["cwd"] == str(ROOT)
    directory = Path(result["directory"])
    assert directory.parent == ROOT / ".issue-11-evidence/issue159-performance"
    args = [
        "-m",
        "tests.support.ligand_property_performance_qualification",
        "observe",
        "--database",
        str(store / ("molweave.db" if legacy else "neistra.db")),
        "--output",
        str(directory / "worker-observation.json"),
        "--stop-file",
        str(directory / "observer.stop"),
    ]
    if project_id:
        args.extend(["--project-id", project_id])
    if "NEISTRA_PROPERTY_WORKER_TRACE" in env:
        args.extend(["--turn-trace", env["NEISTRA_PROPERTY_WORKER_TRACE"]])
    assert child["args"] == args
    assert child["stdio"] == ["ignore", "pipe", "pipe"]
    assert child["other_parent_fields_preserved"] is True
    assert result["parent_unchanged"] is True
    assert result["directories"] == [{"path": str(directory), "options": {"recursive": True}}]
    assert result["reads"] == [
        {"path": str(directory / "worker-observation.json"), "encoding": "utf8"}
    ]
    assert len(result["registered"]) == 6
    assert not store.exists() and not directory.exists()
    return child


@pytest.mark.parametrize("runner", ["chromium", "mobile-chromium"])
@pytest.mark.parametrize("canonical_data", [False, True])
@pytest.mark.parametrize("project_id", [None, "fresh-synthetic-project", ""])
def test_ordinary_start_observer_uses_selected_trace_and_canonical_child_environment(
    tmp_path, runner, canonical_data, project_id
):
    store = tmp_path / "never-opened-store"
    env = environment(store, runner)
    if canonical_data:
        env["NEISTRA_DATA_DIR"] = str(store)
    result = capture(env, runner=runner, project_id=project_id, require_work_order=True)
    child = assert_child(result, env, store, project_id=project_id)
    assert child["environment"]["NEISTRA_DATA_DIR"] == str(store)
    assert child["same_environment_object"] is False
    for name in (
        "NEISTRA_E2E_DATA_DIR",
        "NEISTRA_ORDINARY_WINDOW",
        "NEISTRA_QUALIFICATION_CANDIDATE",
        NONCE,
        "NEISTRA_PROPERTY_WORKER_TRACE",
    ):
        assert child["environment"][name] == env[name]
    if not canonical_data:
        assert "NEISTRA_DATA_DIR" not in result["parent_environment"]


@pytest.mark.parametrize("runner", ["chromium", "mobile-chromium"])
def test_ordinary_start_observer_default_arguments_keep_project_unfiltered(tmp_path, runner):
    store = tmp_path / "never-opened-store"
    env = environment(store, runner)
    result = capture(env, runner=runner, omit_optional_args=True)
    child = assert_child(result, env, store, project_id=None)
    assert child["environment"]["NEISTRA_DATA_DIR"] == str(store)
    assert "--project-id" not in child["args"]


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
def test_ordinary_start_observer_refuses_conflicting_authority_before_spawn(tmp_path, name):
    store = tmp_path / "never-opened-store"
    env = environment(store)
    env[name] = (
        f"sqlite:///{store / 'neistra.db'}"
        if "DATABASE_URL" in name
        else str(tmp_path / "conflicting")
    )
    result = capture(env)
    assert result["ok"] is False
    assert result["calls"] == []
    assert result["parent_unchanged"] is True
    assert not store.exists()


@pytest.mark.parametrize("legacy", [False, True])
@pytest.mark.parametrize(
    "mode", ["default-untraced", "default-traced", "cold-traced", "staging-traced"]
)
def test_default_cold_legacy_and_staging_observer_paths_remain_exact(tmp_path, legacy, mode):
    store = tmp_path / "never-opened-store"
    env = environment(store, None)
    if legacy:
        env["MOLWEAVE_E2E_DATA_DIR"] = env.pop("NEISTRA_E2E_DATA_DIR")
    if mode == "default-untraced":
        env.pop("NEISTRA_PROPERTY_WORKER_TRACE")
    if mode != "cold-traced":
        env["NEISTRA_PROFILE_REQUIRE_COLD"] = "0"
    if mode == "staging-traced":
        env["NEISTRA_ENTRY_FILTER_WORKER_STAGING"] = "first-bulk-turn-v1"
    project = "fresh-synthetic-project"
    result = capture(env, project_id=project, require_work_order=mode == "staging-traced")
    child = assert_child(result, env, store, project_id=project, legacy=legacy)
    assert child["same_environment_object"] is True
    assert "NEISTRA_DATA_DIR" not in child["environment"]
    for name in ("NEISTRA_PROFILE_REQUIRE_COLD", "NEISTRA_ENTRY_FILTER_WORKER_STAGING"):
        assert child["environment"].get(name) == env.get(name)


@pytest.mark.parametrize("runner", [None, "chromium", "mobile-chromium"])
def test_required_work_order_trace_cannot_be_omitted(tmp_path, runner):
    env = environment(tmp_path / "never-opened-store", runner)
    env.pop("NEISTRA_PROPERTY_WORKER_TRACE")
    result = capture(env, runner=runner or "chromium", require_work_order=True)
    assert not result["ok"]
    assert "toBeTruthy" in result["error"] and "undefined" in result["error"]
    assert result["calls"] == []
