"""Actual-source profile readers and private derived-state qualification.

The coordinator uses only the standard library. Application imports occur inside
actors whose cwd and module search path identify the selected implementation.
No actor can substitute a current implementation for the tagged predecessor.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib
import json
import math
import os
import re
import runpy
import shutil
import signal
import sqlite3
import subprocess
import sys
import time
from importlib.metadata import distributions
from importlib.metadata import version as distribution_version
from pathlib import Path
from typing import Any, cast

PROTOCOL = "private-derived-same-schema-v2"
VIEWER_PROTOCOL = "private-derived-viewer-schema-v1"
PREVIOUS_HEAD = "0017"
VIEWER_HEAD = "0018"
VIEWER_MIGRATION = "0018_local_channel_appearance.py"
SCHEMA_HEADS = {
    PROTOCOL: {"current": PREVIOUS_HEAD, "previous": PREVIOUS_HEAD},
    VIEWER_PROTOCOL: {"current": VIEWER_HEAD, "previous": PREVIOUS_HEAD},
}
PROJECT_TABLES = {PREVIOUS_HEAD: "project_documents_v3", VIEWER_HEAD: "project_documents_v4"}
PHASES = ("produce-current", "old-write", "reopen-current")
CASES = (
    "pending",
    "captured",
    "started",
    "completed",
    "cancelled",
    "corrupt",
    "stale",
    "forged",
    "project-deleted",
)
SUFFIXES = ("neistra", "molweave")
HERE = Path(__file__).resolve()

ORIGINS = ("current", "previous")
LIVE_PROCESS_STATES = frozenset("RSDTtPI")
DESCRIPTOR_IDS = (
    "molecular_weight",
    "heavy_atom_count",
    "heteroatom_count",
    "carbon_count",
    "formal_charge",
    "hbd",
    "hba",
    "tpsa",
    "calculated_logp",
    "rotatable_bond_count",
)
ETHANOL_GOLDENS = {
    "molecular_weight": 46.069,
    "heavy_atom_count": 3,
    "heteroatom_count": 1,
    "carbon_count": 2,
    "formal_charge": 0,
    "hbd": 1,
    "hba": 1,
    "tpsa": 20.23,
    "calculated_logp": -0.0014,
    "rotatable_bond_count": 0,
}
METHOD = {
    "implementation_version": "ligand-properties-v1",
    "library_version": "2026.03.4",
    "policy_version": "strict-current-graph-terminal-h-cip-v2",
}
WORKER_MODULES = {
    "neistra_api.job_worker": "apps/api/src/neistra_api/job_worker.py",
    "neistra_api.ligand_property_process": "apps/api/src/neistra_api/ligand_property_process.py",
    "neistra_api.ligand_property_plugin": "apps/api/src/neistra_api/ligand_property_plugin.py",
    "neistra_core.ligand_properties.input": (
        "packages/neistra_core/src/neistra_core/ligand_properties/input.py"
    ),
    "neistra_core.ligand_properties.calculate": (
        "packages/neistra_core/src/neistra_core/ligand_properties/calculate.py"
    ),
    "neistra_core.ligand_properties.registry": (
        "packages/neistra_core/src/neistra_core/ligand_properties/registry.py"
    ),
}


def validate_method(report: dict[str, Any]) -> None:
    assert type(report["schema_version"]) is int and report["schema_version"] == 1
    assert {name: report[name] for name in METHOD} == METHOD, "Unqualified scientific method"


def schema_definitions(data: Path) -> list[list[Any]]:
    with sqlite3.connect(f"{database(data).as_uri()}?mode=ro", uri=True) as connection:
        return [
            list(row)
            for row in connection.execute(
                "SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name"
            )
        ]


def validate_schema_upgrade(
    exit_code: int,
    before: dict[str, Any],
    after: dict[str, Any],
    schema_before: list[list[Any]],
    schema_after: list[list[Any]],
) -> None:
    assert exit_code == 0, "Same-schema predecessor upgrade must succeed"
    assert before == after, "Same-schema upgrade changed logical rows, artifacts or originals"
    assert schema_before == schema_after, "Same-schema upgrade changed schema definitions"
    assert before["tables"]["alembic_version"]["rows"] == 1


def omitted_purpose_control(client: Any, project_id: str) -> str:
    """Exercise the physical server default separately from the purpose-aware API.

    A nested transaction is always rolled back; this control adds no user job or
    output to the retained fixture and does not mislabel the predecessor ORM.
    """
    from neistra_api.models import Job
    from sqlalchemy import select, text
    from uuid6 import uuid7

    with client.app.state.session_factory() as session:
        original = session.scalar(
            select(Job).where(
                Job.project_id == project_id,
                Job.purpose == "user",
                Job.job_type != "ligand.properties",
            )
        )
        assert original is not None
        columns = [
            column.name for column in Job.__table__.columns if column.name not in {"id", "purpose"}
        ]
        quoted = ",".join('"' + name.replace('"', '""') + '"' for name in columns)
        identifier = str(uuid7())
        transaction = session.begin_nested()
        try:
            session.execute(
                text(
                    f"INSERT INTO jobs (id,{quoted}) SELECT :target,{quoted} "
                    "FROM jobs WHERE id=:source"
                ),
                {"target": identifier, "source": original.id},
            )
            purpose = session.execute(
                text("SELECT purpose FROM jobs WHERE id=:id"), {"id": identifier}
            ).scalar_one()
            assert purpose == "user"
        finally:
            transaction.rollback()
        assert session.get(Job, identifier) is None
    return str(purpose)


def installed_rdkit_files(root: Path) -> dict[str, Any]:
    sites = sorted((root / ".venv/lib").glob("python*/site-packages"))
    matches = [
        (site, dist)
        for site in sites
        for dist in distributions(path=[str(site)])
        if dist.metadata["Name"].lower() == "rdkit"
    ]
    assert len(matches) == 1, "Exactly one selected-venv RDKit distribution required"
    site, dist = matches[0]
    native = list((site / "rdkit").glob("rdBase*.so"))
    assert len(native) == 1
    module = site / "rdkit/__init__.py"
    return {
        "distribution": "rdkit",
        "distribution_version": dist.version,
        "native_version": METHOD["library_version"],
        "module_path": str(module.resolve()),
        "module_sha256": digest(module.read_bytes()),
        "native_module_path": str(native[0].resolve()),
        "native_module_sha256": digest(native[0].read_bytes()),
    }


def validate_installed_library(record: dict[str, Any], root: Path, native_version: str) -> None:
    assert record["distribution"] == "rdkit"
    assert record["native_version"] == native_version
    assert tuple(map(int, record["distribution_version"].split("."))) == tuple(
        map(int, native_version.split("."))
    )
    for field in ("module", "native_module"):
        assert Path(record[f"{field}_path"]).is_relative_to(root / ".venv")
        assert re.fullmatch(r"[0-9a-f]{64}", record[f"{field}_sha256"])


def validate_proof_source(proof: dict[str, Any], identity: dict[str, Any]) -> None:
    assert proof["before_worker_run_once"] is True
    root = Path(identity["root"])
    assert proof["root"] == str(root)
    assert set(identity["versions"].values()) == {proof["version"]}
    assert proof["python_executable"] == identity["python_executable"]
    assert proof["python_prefix"] == identity["python_prefix"] == str(root / ".venv")
    validate_module_proof(proof["module_paths"], root)
    for name, relative in WORKER_MODULES.items():
        assert proof["module_paths"][name]["sha256"] == identity["source_files"][relative], (
            "Scientific worker module differs from qualified source"
        )
    receipt = identity["previous_receipt"]
    assert proof["receipt_sha256"] == (receipt["receipt_sha256"] if receipt else None)
    validate_installed_library(proof["installed_library"], root, proof["method"]["library_version"])
    assert tuple(map(int, identity["installed_versions"]["rdkit"].split("."))) == tuple(
        map(int, proof["installed_library"]["distribution_version"].split("."))
    )


def slot_authority(root: Path, version: str, receipt: Path | None) -> dict[str, Any]:
    return {
        "root": str(root),
        "version": version,
        "python": str(root / ".venv/bin/python"),
        "receipt": str(receipt) if receipt else None,
        "receipt_sha256": digest(receipt.read_bytes()) if receipt else None,
        "worker_modules": {
            name: {"path": str(root / relative), "sha256": digest((root / relative).read_bytes())}
            for name, relative in WORKER_MODULES.items()
        },
        "method": dict(METHOD),
        "installed_library": installed_rdkit_files(root),
    }


def verify_migration_sources(
    current: Path, previous: Path, protocol: str = PROTOCOL,
) -> dict[str, str]:
    def migration_map(root: Path) -> dict[str, str]:
        return {
            p.name: digest(p.read_bytes())
            for p in sorted((root / "apps/api/migrations/versions").glob("*.py"))
        }

    current_map, previous_map = migration_map(current), migration_map(previous)
    assert protocol in SCHEMA_HEADS
    expected_new = {VIEWER_MIGRATION} if protocol == VIEWER_PROTOCOL else set()
    assert len(previous_map) == 17 and current_map.keys() - previous_map.keys() == expected_new
    assert all(current_map.get(name) == sha for name, sha in previous_map.items()), (
        "All 17 historical migrations must remain unchanged"
    )
    return current_map


def validate_module_proof(paths: dict[str, Any], root: Path) -> None:
    assert set(paths) == set(WORKER_MODULES), "Incomplete worker/scientific module proof"
    for name, relative in WORKER_MODULES.items():
        assert paths[name]["path"] == str(root / relative)
        assert re.fullmatch(r"[0-9a-f]{64}", paths[name]["sha256"])


def validate_worker_proof(proof: dict[str, Any], authority: dict[str, Any], slot: str) -> None:
    assert authority["protocol"] == proof["protocol"] and authority["protocol"] in SCHEMA_HEADS
    assert slot in ORIGINS and proof["worker_slot"] == slot
    selected = authority["worker_slots"][slot]
    assert proof["root"] == selected["root"]
    assert proof["version"] == selected["version"]
    assert proof["python_executable"] == selected["python"]
    assert proof["python_prefix"] == str(Path(selected["root"]) / ".venv")
    assert proof["receipt"] == selected["receipt"]
    assert proof["receipt_sha256"] == selected["receipt_sha256"]
    assert proof["module_paths"] == selected["worker_modules"]
    validate_module_proof(proof["module_paths"], Path(selected["root"]))
    assert proof["method"] == selected["method"] == METHOD
    assert proof["installed_library"] == selected["installed_library"]
    validate_installed_library(
        proof["installed_library"], Path(selected["root"]), proof["method"]["library_version"]
    )
    assert proof["before_worker_run_once"] is True


def worker_provenance(
    root: Path, version: str, authority: dict[str, Any], slot: str
) -> dict[str, Any]:
    selected = authority["worker_slots"][slot]
    paths = {}
    for name, relative in WORKER_MODULES.items():
        module = importlib.import_module(name)
        assert module.__file__ is not None
        path = Path(module.__file__).resolve()
        assert path == root / relative
        paths[name] = {"path": str(path), "sha256": digest(path.read_bytes())}
    registry = importlib.import_module("neistra_core.ligand_properties.registry")
    rdkit = importlib.import_module("rdkit")
    native = importlib.import_module("rdkit.rdBase")
    assert rdkit.__file__ is not None and native.__file__ is not None
    installed = {
        "distribution": "rdkit",
        "distribution_version": distribution_version("rdkit"),
        "native_version": native.rdkitVersion,
        "module_path": str(Path(rdkit.__file__).resolve()),
        "module_sha256": digest(Path(rdkit.__file__).read_bytes()),
        "native_module_path": str(Path(native.__file__).resolve()),
        "native_module_sha256": digest(Path(native.__file__).read_bytes()),
    }
    assert native.rdkitVersion == registry.LIBRARY_VERSION
    proof = {
        "protocol": authority["protocol"],
        "worker_slot": slot,
        "root": str(root),
        "version": version,
        "python_executable": sys.executable,
        "python_prefix": sys.prefix,
        "receipt": selected["receipt"],
        "receipt_sha256": selected["receipt_sha256"],
        "module_paths": paths,
        "method": {
            "implementation_version": registry.IMPLEMENTATION_VERSION,
            "library_version": registry.LIBRARY_VERSION,
            "policy_version": registry.POLICY_VERSION,
        },
        "installed_library": installed,
        "before_worker_run_once": True,
    }
    if selected["receipt"] is not None:
        assert digest(Path(selected["receipt"]).read_bytes()) == selected["receipt_sha256"]
    validate_worker_proof(proof, authority, slot)
    return proof


def producer_comparison(
    report: dict[str, Any], fixture: dict[str, Any], completed: dict[str, Any]
) -> dict[str, Any]:
    """Only compare actual vectors with exactly matching scientific identities."""
    fields = ("input_hash", "coverage", *METHOD)
    for basis, producer in (
        ("same-case-producer", fixture.get("producer_report")),
        ("same-origin-completed-control", completed.get("producer_report")),
    ):
        if producer is None or any(producer[k] != report[k] for k in fields):
            continue
        expected = fixture_property_outcome(producer, "completed")
        actual = fixture_property_outcome(report, "completed")
        assert actual == expected, "Reconstruction differs from the actual qualified producer"
        return {
            "compared": True,
            "basis": basis,
            "producer_origin": fixture["producer_origin"],
            "producer_version": fixture["producer_version"],
            "input_hash": report["input_hash"],
        }
    assert fixture.get("producer_report") is None or report["model_status"] != "qualified", (
        "Qualified reconstruction failed to match its actual producer scientific identity"
    )
    return {
        "compared": False,
        "reason": "No genuinely matching qualified producer vector",
        "producer_origin": fixture["producer_origin"],
    }


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def dump(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + "\n")


def load(path: Path) -> Any:
    return json.loads(path.read_bytes())


def database(data: Path) -> Path:
    matches = [data / name for name in ("molweave.db", "neistra.db") if (data / name).is_file()]
    assert len(matches) == 1, "One unambiguous owned database is required"
    return matches[0]


def heads(data: Path) -> list[str]:
    with sqlite3.connect(f"{database(data).as_uri()}?mode=ro", uri=True) as connection:
        return sorted(
            row[0] for row in connection.execute("SELECT version_num FROM alembic_version")
        )


def process_identity(pid: int) -> tuple[str, int, str] | None:
    try:
        text = Path(f"/proc/{pid}/stat").read_text()
        fields = text[text.rindex(")") + 2 :].split()
        return fields[19], int(fields[2]), fields[0]
    except (OSError, ValueError, IndexError):
        return None


def live_group_members(group: int) -> list[str]:
    return [
        path.parent.name
        for path in Path("/proc").glob("[0-9]*/stat")
        if (identity := process_identity(int(path.parent.name))) is not None
        and identity[1] == group
        and identity[2] != "Z"
    ]


def assert_no_live_captures(data: Path) -> None:
    """A closed copy must never inherit authority over a living source child."""
    with sqlite3.connect(f"{database(data).as_uri()}?mode=ro", uri=True) as connection:
        exists = connection.execute(
            "SELECT 1 FROM sqlite_master WHERE name='ligand_property_executions'"
        ).fetchone()
        if not exists:
            return
        for pid, token in connection.execute(
            "SELECT child_pid, child_start_token FROM ligand_property_executions WHERE reaped=0"
        ):
            identity = process_identity(pid) if pid is not None else None
            if pid is not None and identity is None:
                assert not live_group_members(pid), "Never copy an unreaped orphan process group"
            assert identity is None or identity[0] != token or identity[2] == "Z", (
                "Never copy a live positively identified capture",
                pid,
            )


def closed_copy(source: Path, target: Path) -> None:
    assert source.is_dir() and not target.exists()
    assert not source.is_symlink() and not target.resolve().is_relative_to(source.resolve())
    assert_no_live_captures(source)
    assert not any(path.is_symlink() for path in source.rglob("*"))
    shutil.copytree(source, target)


def actor_schema_head(args: argparse.Namespace) -> str:
    return SCHEMA_HEADS[args.compatibility_protocol][args.worker_slot]


def environment(root: Path, data: Path) -> dict[str, str]:
    result = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("NEISTRA_", "MOLWEAVE_"))
        and key not in {"PYTHONPATH", "PYTHONOPTIMIZE", "DATABASE_URL"}
    }
    result.update(
        PYTHONPATH=os.pathsep.join(
            str(root / part)
            for part in (
                "apps/api/src",
                "packages/neistra_core/src",
                "packages/neistra_demo_plugin/src",
                ".",
            )
        ),
        PYTHONDONTWRITEBYTECODE="1",
        NEISTRA_DATA_DIR=str(data),
        NEISTRA_DATABASE_URL=f"sqlite:///{data / 'molweave.db'}",
        OPENBLAS_NUM_THREADS="1",
        OMP_NUM_THREADS="1",
    )
    return result


def verify_predecessor(
    current: Path,
    previous: Path,
    receipt: Path,
    version: str,
    tag: str,
    commit: str,
) -> dict[str, Any]:
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
    assert tag == f"v{version}" and re.fullmatch(r"[0-9a-f]{40}", commit)
    kind = subprocess.check_output(["git", "cat-file", "-t", tag], cwd=current, text=True).strip()
    assert kind == "tag", "An actual annotated predecessor tag is mandatory"
    actual = subprocess.check_output(
        ["git", "rev-parse", f"{tag}^{{}}"],
        cwd=current,
        text=True,
    ).strip()
    assert actual == commit, "Preceding tag identifies a different runtime"
    subprocess.run(
        ["git", "merge-base", "--is-ancestor", commit, "HEAD"],
        cwd=current,
        check=True,
        capture_output=True,
    )
    record = load(receipt)
    assert record["commit"] == commit and record["tag"] == tag and record["files"]
    # Catalogue helpers use Git in the coordinator root, never in the extracted tree.
    assert Path.cwd().resolve() == current
    if version == "0.40.0":
        runner = runpy.run_path(str(current / "tests/support/ligand_workflow_predecessor.py"))
        preceding = {"root": str(previous), "version": version, "tag": tag, "commit": commit}
        baseline = runner["load_released040_baseline"](current, preceding)
        expected = runner["verify_released040_catalogue"](current, preceding, receipt, baseline)
    elif version == "0.39.0":
        runner = runpy.run_path(str(current / "docs/assets/entry-filters/qualification.py.txt"))
        preceding = {"root": str(previous), "version": version, "tag": tag, "commit": commit}
        baseline = runner["preceding_browser_baseline"](current, preceding)
        expected = runner["verify_predecessor_catalogue"](current, preceding, receipt, baseline)
    else:
        runner = runpy.run_path(str(current / "docs/assets/ligand-profiles/qualification.py.txt"))
        expected = runner["tagged_identities"](tag)
    assert record["files"] == expected
    assert runner["extracted_identities"](previous, expected) == expected
    return {
        "tag": tag,
        "commit": commit,
        "files": len(expected),
        "receipt_sha256": digest(receipt.read_bytes()),
        "annotated_tag": True,
    }


def editing_tools() -> dict[str, Any]:
    return runpy.run_path(str(HERE.with_name("structure_editing_reader_qualification.py")))


def snapshot(data: Path) -> dict[str, Any]:
    helper = runpy.run_path(str(HERE.with_name("schema_boundary_refusal.py")))
    return cast(dict[str, Any], helper["snapshot"](data))


def validate_viewer_transition(
    before: dict[str, Any],
    after: dict[str, Any],
    schema_before: list[list[Any]],
    schema_after: list[list[Any]],
    from_head: str,
    to_head: str,
) -> None:
    assert {from_head, to_head} == {PREVIOUS_HEAD, VIEWER_HEAD}

    def normalize_identifier(name: str, root_table: str) -> str:
        if name == root_table:
            return "project_documents_qualification"
        return re.sub(
            rf"^sqlite_autoindex_{root_table}_(\d+)$",
            r"sqlite_autoindex_project_documents_qualification_\1",
            name,
        )

    def normalize_sql(sql: str | None, root_table: str) -> str | None:
        return None if sql is None else re.sub(
            rf'(?<!\w)(?:"{root_table}"|{root_table})(?!\w)',
            "project_documents_qualification",
            sql,
        )

    def normalize_tables(record: dict[str, Any], head: str) -> dict[str, Any]:
        tables = record["tables"]
        root_table = PROJECT_TABLES[head]
        assert set(PROJECT_TABLES.values()) & tables.keys() == {root_table}
        assert tables["alembic_version"]["rows"] == 1
        normalized = {
            normalize_identifier(name, root_table): {
                **table, "sql": normalize_sql(table["sql"], root_table),
            }
            for name, table in tables.items()
        }
        del normalized["alembic_version"]["rows_sha256"]
        return normalized

    def normalize_schema(schema: list[list[Any]], head: str) -> list[tuple[Any, ...]]:
        root_table = PROJECT_TABLES[head]
        return sorted(
            (
                kind, normalize_identifier(name, root_table),
                normalize_identifier(table, root_table), normalize_sql(sql, root_table),
            )
            for kind, name, table, sql in schema
        )

    assert before["database"] == after["database"]
    assert before["files"] == after["files"], "Viewer migration changed retained file bytes"
    assert normalize_tables(before, from_head) == normalize_tables(after, to_head), (
        "Viewer migration changed retained rows or table definitions"
    )
    assert normalize_schema(schema_before, from_head) == normalize_schema(schema_after, to_head), (
        "Viewer migration changed schema objects outside the expected project-root rename"
    )


def bridge_viewer_store(
    root: Path, work: Path, source: Path, target: Path, from_head: str, to_head: str,
) -> dict[str, Any]:
    assert source.resolve().is_relative_to(work) and target.resolve().is_relative_to(work)
    assert Path.cwd().resolve() == root and Path(sys.executable) == root / ".venv/bin/python"
    assert_no_live_captures(source)
    before = snapshot(source)
    schema_before = schema_definitions(source)
    assert heads(source) == [from_head]
    if source != target:
        closed_copy(source, target)
        assert snapshot(target) == before and schema_definitions(target) == schema_before
    operation = "downgrade" if from_head == VIEWER_HEAD else "upgrade"
    command = [sys.executable, "-B", "-m", "alembic", operation, to_head]
    process = subprocess.run(
        command, cwd=root, capture_output=True, text=True,
        env={**environment(root, target), "NEISTRA_DATABASE_URL": f"sqlite:///{database(target)}"},
    )
    assert process.returncode == 0, process.stdout + process.stderr
    after = snapshot(target)
    schema_after = schema_definitions(target)
    assert heads(target) == [to_head]
    validate_viewer_transition(before, after, schema_before, schema_after, from_head, to_head)
    if source != target:
        assert snapshot(source) == before and schema_definitions(source) == schema_before
    return {
        "source": str(source), "store": str(target), "cwd": str(root), "argv": command,
        "exit": process.returncode, "stdout": process.stdout, "stderr": process.stderr,
        "from_head": from_head, "to_head": to_head, "before": before, "after": after,
        "schema_before": schema_before, "schema_after": schema_after,
    }


def prepare_viewer_reader_phase(
    root: Path, work: Path, phase: str, suite: str,
) -> list[dict[str, Any]]:
    stores: list[tuple[Path, Path, str, str]] = []
    if phase == "produce-current":
        return []
    if suite == "editing":
        if phase == "old-write":
            stores.append((work / "current-produced", work / "previous-retained",
                           VIEWER_HEAD, PREVIOUS_HEAD))
        else:
            stores.extend((work / source, work / target, PREVIOUS_HEAD, VIEWER_HEAD)
                          for source, target in (
                              ("previous-produced", "current-read-previous"),
                              ("previous-retained", "current-read-old-reexports"),
                          ))
    else:
        for origin in (("current",) if phase == "old-write" else ORIGINS):
            directory = work / "origins" / origin
            for label in CASES:
                target = directory / "reader-cases" / label
                source = target if origin == "current" and phase == "reopen-current" else (
                    directory / "cases" / label
                )
                from_head, to_head = (VIEWER_HEAD, PREVIOUS_HEAD) if phase == "old-write" else (
                    PREVIOUS_HEAD, VIEWER_HEAD,
                )
                stores.append((source, target, from_head, to_head))
            (directory / "reader-cases").mkdir(exist_ok=True)
    return [
        {**bridge_viewer_store(root, work, *store), "actor_phase": phase}
        for store in stores
    ]


def property_reader_store(args: argparse.Namespace, label: str, case: dict[str, Any]) -> Path:
    produced = Path(case["data"])
    if args.compatibility_protocol != VIEWER_PROTOCOL:
        return produced
    work = Path(args.workspace)
    assert label in CASES and produced == work / "cases" / label
    return work / "reader-cases" / label


def migrate(root: Path, data: Path) -> None:
    process = subprocess.run(
        [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
        cwd=root,
        env=environment(root, data),
        capture_output=True,
    )
    assert process.returncode == 0, process.stdout.decode() + process.stderr.decode()


def client_for(root: Path, data: Path, version: str) -> Any:
    from neistra_api.main import create_app
    from neistra_api.settings import Settings

    from tests.support.api_client import ApiClient

    assert Path.cwd().resolve() == root
    app = create_app(Settings(data_dir=data, database_url=f"sqlite:///{database(data)}"))
    assert app.version == version
    app.state.editing_reader_data = str(data)
    return ApiClient(app)


def source(project: dict[str, Any], entry_id: str) -> dict[str, Any]:
    matches = [entry for entry in project["entries"] if entry["id"] == entry_id]
    assert len(matches) == 1, "The exact fixture target must still exist"
    entry = matches[0]
    intent = entry["ligand_designation"]
    assert intent["status"] == "resolved"
    return {
        "entry_id": entry["id"],
        "source_artifact_id": entry["current_artifact_id"],
        "instance_id": intent["instance_id"],
        "atom_ids": intent["atom_ids"],
    }


def response_ok(response: Any, status: int) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def worker(client: Any) -> Any:
    from neistra_api.job_worker import JobWorker

    return JobWorker(
        client.app.state.settings,
        client.app.state.session_factory,
        client.app.state.job_registry,
        "actual-property-reader-worker",
    )


def read_properties(client: Any, project: dict[str, Any], entry_id: str) -> Any:
    return client.post(
        f"/api/v1/projects/{project['id']}/ligand-properties/read",
        json={"entries": [source(project, entry_id)], "descriptor_ids": list(DESCRIPTOR_IDS)},
    )


def demand(
    client: Any,
    project: dict[str, Any],
    entry_id: str,
    *,
    consumer: str | None = None,
    sequence: int = 1,
) -> str:
    base = f"/api/v1/projects/{project['id']}/ligand-properties/consumers"
    if consumer is None:
        consumer = response_ok(client.post(base), 200)["consumer_id"]
    response_ok(
        client.request(
            "PUT",
            f"{base}/{consumer}",
            json={
                "sequence": sequence,
                "entries": [source(project, entry_id)],
                "descriptor_ids": list(DESCRIPTOR_IDS),
                "active_entry_id": entry_id,
            },
        ),
        200,
    )
    return consumer


def import_ethanol(client: Any, label: str) -> dict[str, Any]:
    project = response_ok(client.post("/api/v1/projects", json={"name": label}), 201)
    payload = HERE.parents[1] / "fixtures/formats/ethanol.mol"
    response_ok(
        client.post(
            f"/api/v1/projects/{project['id']}/imports",
            data={
                "expected_revision": project["revision"],
                "generate_3d": "true",
            },
            files=[("files", ("ethanol.mol", payload.read_bytes(), "chemical/x-mdl-molfile"))],
        ),
        201,
    )
    return cast(dict[str, Any], response_ok(client.get(f"/api/v1/projects/{project['id']}"), 200))


def attach_anchor(client: Any, project: dict[str, Any]) -> tuple[dict[str, Any], str, str]:
    """Keep ordinary user-job inputs distinct from the descriptor deletion target."""
    assert len(project["entries"]) == 1
    target_id = project["entries"][0]["id"]
    project = response_ok(
        client.request(
            "PATCH",
            f"/api/v1/projects/{project['id']}/entries/{target_id}",
            json={"expected_revision": project["revision"], "name": "Descriptor target"},
        ),
        200,
    )
    duplicated = response_ok(
        client.post(
            f"/api/v1/projects/{project['id']}/entries/{target_id}/duplicate",
            json={"expected_revision": project["revision"]},
        ),
        200,
    )
    anchors = [entry for entry in duplicated["entries"] if entry["id"] != target_id]
    assert len(anchors) == 1
    anchor_id = anchors[0]["id"]
    project = response_ok(
        client.request(
            "PATCH",
            f"/api/v1/projects/{project['id']}/entries/{anchor_id}",
            json={"expected_revision": duplicated["revision"], "name": "Retained user-job anchor"},
        ),
        200,
    )
    assert target_id != anchor_id and len(project["entries"]) == 2
    return project, target_id, anchor_id


def ordinary_output(client: Any, project: dict[str, Any], anchor_id: str) -> dict[str, Any]:
    job = response_ok(
        client.post(
            f"/api/v1/projects/{project['id']}/jobs",
            json={
                "job_type": "molweave.demo.structure_statistics",
                "parameters": {"step_count": 1},
                "inputs": [{"role": "structure", "entry_id": anchor_id}],
            },
        ),
        201,
    )
    assert worker(client).run_once()
    result = response_ok(client.get(f"/api/v1/jobs/{job['id']}"), 200)
    assert result["status"] == "completed" and result["results"]
    return cast(dict[str, Any], result)


def output_sha(client: Any, artifact: dict[str, Any]) -> str:
    response = client.get(f"/api/v1/artifacts/{artifact['id']}")
    assert response.status_code == 200, response.text
    assert len(response.content) == artifact["size"]
    observed = digest(response.content)
    assert observed == artifact["sha256"]
    return observed


def job_state(client: Any, project_id: str) -> list[dict[str, Any]]:
    from neistra_api.models import Job
    from sqlalchemy import select

    with client.app.state.session_factory() as session:
        return [
            {
                "id": row.id,
                "status": row.status,
                "job_type": row.job_type,
                "inputs": len(row.inputs),
                "input_entry_ids": [item.entry_id for item in row.inputs],
                "results": len(row.results),
                "parameters": row.parameters,
            }
            for row in session.scalars(
                select(Job).where(Job.project_id == project_id).order_by(Job.id)
            ).all()
        ]


def assert_private_shells(rows: list[dict[str, Any]]) -> None:
    for row in rows:
        if row["job_type"] == "ligand.properties":
            assert row["inputs"] == row["results"] == 0, "Private capture became ordinary data"


def private_projection(client: Any, project_id: str) -> dict[str, Any]:
    from neistra_api.ligand_property_service import is_owned_property_job
    from neistra_api.models import Job
    from sqlalchemy import select

    with client.app.state.session_factory() as session:
        rows = session.scalars(select(Job).where(Job.project_id == project_id)).all()
        private = sorted(row.id for row in rows if is_owned_property_job(session, row))
        ordinary = sorted(row.id for row in rows if not is_owned_property_job(session, row))
    visible = response_ok(client.get(f"/api/v1/projects/{project_id}/jobs"), 200)
    assert sorted(row["id"] for row in visible) == ordinary
    for identifier in private:
        assert client.get(f"/api/v1/jobs/{identifier}").status_code == 404
    return {
        "private_ids": private,
        "ordinary_ids": ordinary,
        "ordinary_projection_exact": True,
        "private_detail_refused": True,
    }


def project_state(client: Any, project_id: str) -> dict[str, Any]:
    tools = editing_tools()
    project = response_ok(client.get(f"/api/v1/projects/{project_id}"), 200)
    return {
        "project": project,
        "molecular": tools["state"](client, project),
        "history": tools["history_rows"](client, project_id),
        "jobs": job_state(client, project_id),
    }


def assert_molecular(actual: dict[str, Any], expected: dict[str, Any]) -> None:
    editing_tools()["assert_state"](actual["molecular"], expected["molecular"], retained=True)


def archive_roundtrip(
    client: Any, project: dict[str, Any], output: Path, version: str
) -> list[dict[str, Any]]:
    tools = editing_tools()
    prefix = f"{output.parent.name}-{output.name}"
    payload = tools["export_bytes"](client, project, f"{prefix}-export", version)
    rows = []
    for suffix in SUFFIXES:
        destination = output / f"producer.{suffix}.zip"
        destination.write_bytes(payload)
        restored = tools["import_bytes"](client, payload, f".{suffix}.zip", f"{prefix}-{suffix}")
        tools["assert_state"](tools["state"](client, restored), tools["state"](client, project))
        assert restored["history"]["retained_commands"] == 0
        shells = job_state(client, restored["id"])
        assert_private_shells(shells)
        again = tools["export_bytes"](client, restored, f"{prefix}-reexport-{suffix}", version)
        (output / f"reader.{suffix}.zip").write_bytes(again)
        reread = tools["import_bytes"](client, again, f".{suffix}.zip", f"{prefix}-reread-{suffix}")
        tools["assert_state"](tools["state"](client, reread), tools["state"](client, restored))
        assert_private_shells(job_state(client, reread["id"]))
        rows.append(
            {
                "suffix": suffix,
                "imported_project": restored["id"],
                "reimported_project": reread["id"],
                "sha256": digest(payload),
                "reexport_sha256": digest(again),
                "canonical_originals_exact": True,
                "ordinary_private_inputs_results_absent": True,
            }
        )
    return rows


def post_delete_archive_control(
    client: Any,
    case: dict[str, Any],
    deleted: dict[str, Any],
    output: Path,
    version: str,
) -> dict[str, Any]:
    """Archive a missing target before Undo, retaining ordinary anchor inputs."""
    target_id, anchor_id = case["target_entry_id"], case["anchor_entry_id"]
    assert target_id != anchor_id
    assert [entry["id"] for entry in deleted["entries"]] == [anchor_id]
    before = project_state(client, case["project_id"])
    assert before["project"]["id"] == deleted["id"] == case["project_id"]
    assert before["project"]["revision"] == deleted["revision"]
    assert [entry["id"] for entry in before["project"]["entries"]] == [anchor_id], (
        "The target must still be deleted before export"
    )
    ordinary = [row for row in before["jobs"] if row["job_type"] != "ligand.properties"]
    assert ordinary and all(row["input_entry_ids"] == [anchor_id] for row in ordinary)
    assert any(row["id"] == case["user_job_id"] and row["results"] > 0 for row in ordinary)
    output.mkdir(parents=True)
    archives = archive_roundtrip(client, deleted, output, version)
    assert len(archives) == len(SUFFIXES)
    assert {row["suffix"] for row in archives} == set(SUFFIXES)
    after = project_state(client, case["project_id"])
    assert after == before, "The original target must remain absent through portable roundtrips"
    return {
        "target_id": target_id,
        "anchor_id": anchor_id,
        "target_absent_during_all_roundtrips": True,
        "anchor_and_user_jobs_preserved": True,
        "before_undo": True,
        "original_project_unchanged_during_roundtrips": True,
        "state": before,
        "both_suffixes": archives,
    }


def actual_started(
    root: Path, data: Path, version: str, authorization: Path, worker_slot: str
) -> dict[str, Any]:
    """Observe an owned spawned descriptor child, then terminate its coordinator.

    This is an interrupted-worker fixture, not a claim that a later database row
    still represents a living child. No live capture identity is ever copied.
    """
    authority = load(authorization)
    log = data / "interrupted-worker.log"
    command = [
        str(root / ".venv/bin/python"),
        "-B",
        str(HERE),
        "actor",
        "worker-once",
        "--compatibility-protocol",
        authority["protocol"],
        "--worker-slot",
        worker_slot,
        "--root",
        str(root),
        "--workspace",
        str(data.parent),
        "--data-dir",
        str(data),
        "--expected-version",
        version,
        "--suite",
        "properties",
        "--evidence",
        str(data / "worker-once.json"),
        "--authorization",
        str(authorization),
    ]
    command += [
        "--previous-version",
        authority["previous_version"],
        "--previous-tag",
        authority["tag"],
        "--previous-commit",
        authority["commit"],
    ]
    if worker_slot == "previous":
        command += ["--receipt", authority["previous_receipt"]]
    observed = None
    with log.open("wb") as stream:
        process = subprocess.Popen(
            command,
            cwd=root,
            env=environment(root, data),
            stdout=stream,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and process.poll() is None:
                with sqlite3.connect(f"{database(data).as_uri()}?mode=ro", uri=True) as connection:
                    rows = connection.execute(
                        "SELECT child_pid,child_start_token,group_confirmed FROM "
                        "ligand_property_executions WHERE reaped=0 AND child_pid IS NOT NULL"
                    ).fetchall()
                for pid, token, group in rows:
                    identity = process_identity(pid)
                    if (
                        group
                        and identity is not None
                        and identity[0] == token
                        and identity[1] == pid
                        and identity[2] in LIVE_PROCESS_STATES
                    ):
                        observed = {
                            "pid": pid,
                            "start_token": token,
                            "pgid": identity[1],
                            "state": identity[2],
                            "observed_alive": True,
                        }
                        break
                if observed is not None:
                    break
                time.sleep(0.005)
            assert observed is not None, (
                "Owned spawned descriptor child was not observed; do not invent calculation entry"
            )
        finally:
            if process.poll() is None:
                process.terminate()  # Exact Popen handle owns this coordinator only.
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
    assert observed is not None
    # The production child notices its lost parent. A remaining owned group is
    # reaped only after matching its durable start token and group identity.
    identity = process_identity(observed["pid"])
    if identity is not None and identity[0] == observed["start_token"] and identity[2] != "Z":
        assert identity[1] == observed["pid"]
        os.killpg(observed["pid"], signal.SIGKILL)
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        identity = process_identity(observed["pid"])
        if identity is None or identity[0] != observed["start_token"] or identity[2] == "Z":
            break
        time.sleep(0.01)
    else:
        raise AssertionError("Interrupted owned child did not exit")
    assert_no_live_captures(data)
    provenance = load(data / "worker-provenance.json")
    validate_worker_proof(provenance, load(authorization), worker_slot)
    return {
        "observed_stage": "owned_spawned_descriptor_child",
        "worker_provenance": provenance,
        "calculation_entry_observed": False,
        "actual_spawn_observation": observed,
        "coordinator_exit": process.returncode,
        "argv": command,
        "log_sha256": digest(log.read_bytes()),
        "live_child_after_fixture": False,
        "scope": (
            "Owned spawned descriptor child observed before any proven plugin entry; "
            "coordinator interrupted; "
            "retained restart metadata is not a living-child claim"
        ),
    }


def produce_properties(args: argparse.Namespace) -> dict[str, Any]:
    from neistra_api.job_service import JobService
    from neistra_api.ligand_property_service import LigandPropertyService, private_execution
    from neistra_api.models import Job, LigandPropertyContent, LigandPropertyExecution
    from sqlalchemy import select
    from uuid6 import uuid7

    cases = {}
    for label in CASES:
        data = args.workspace / "cases" / label
        data.mkdir(parents=True)
        migrate(args.root, data)
        assert heads(data) == [actor_schema_head(args)]
        client = client_for(args.root, data, args.expected_version)
        try:
            project = import_ethanol(client, f"Derived reader {label}")
            project, target_id, anchor_id = attach_anchor(client, project)
            response_ok(
                client.request(
                    "PUT",
                    "/api/v1/workspace/ligand-property-preferences",
                    json={
                        "expected_revision": 0,
                        "enabled_categories": ["composition", "polarity"],
                    },
                ),
                200,
            )
            user = ordinary_output(client, project, anchor_id)
            project = response_ok(client.get(f"/api/v1/projects/{project['id']}"), 200)
            consumer = demand(client, project, target_id)
            pre_edit_input_hash = None
            producer_report = None
            producer_result = None
            process_facts: dict[str, Any] = {"spawned_descriptor_child_observed": False}
            if label in {"captured", "cancelled", "project-deleted"}:
                with client.app.state.session_factory() as session:
                    service = LigandPropertyService(session, client.app.state.settings)
                    captured = service.materialize("claimed-reader-fixture")
                    assert isinstance(captured, Job)
                    assert not captured.inputs and not captured.results
                    if label == "cancelled":
                        JobService(
                            session, client.app.state.settings, client.app.state.job_registry
                        ).cancelled(captured.id)
                        service.reaped(captured.id)
                process_facts["scope"] = "Claimed immutable capture; calculation has not started"
            elif label == "started":
                process_facts = actual_started(
                    args.root, data, args.expected_version, args.authorization, args.worker_slot
                )
            elif label != "pending":
                assert worker(client).run_once()
                current = response_ok(read_properties(client, project, target_id), 200)["entries"][
                    0
                ]
                assert (
                    current["status"] == "ready"
                    and current["report"]["model_status"] == "qualified"
                )
                fixture_property_outcome(current["report"], "completed")
                producer_report = current["report"]
                producer_result = current
                if label == "corrupt":
                    with client.app.state.session_factory() as session:
                        content = session.scalar(select(LigandPropertyContent))
                        assert content is not None
                        path = data / "cache/ligand-properties-v1" / content.relative_path
                        path.write_bytes(b"Explicit derived-cache corruption control")
                    assert (
                        response_ok(read_properties(client, project, target_id), 200)["entries"][0][
                            "status"
                        ]
                        != "ready"
                    )
                elif label == "stale":
                    pre_edit_input_hash = current["report"]["input_hash"]
                    entry = next(entry for entry in project["entries"] if entry["id"] == target_id)
                    old_source = source(project, target_id)
                    project = response_ok(
                        client.post(
                            f"/api/v1/projects/{project['id']}/entries/{entry['id']}/model-edits",
                            json={
                                "expected_revision": project["revision"],
                                "expected_artifact_id": entry["current_artifact_id"],
                                "selection": {
                                    "atoms": [{"structure_id": entry["id"], "atom_id": 1}]
                                },
                                "hydrogen_policy": "preserve",
                                "action": {"operation": "atom.element", "element": "N"},
                            },
                        ),
                        200,
                    )["project"]
                    stale = client.post(
                        f"/api/v1/projects/{project['id']}/ligand-properties/read",
                        json={"entries": [old_source], "descriptor_ids": list(DESCRIPTOR_IDS)},
                    )
                    assert stale.status_code == 409
                    assert (
                        response_ok(read_properties(client, project, target_id), 200)["entries"][0][
                            "status"
                        ]
                        != "ready"
                    )
                elif label == "forged":
                    with client.app.state.session_factory() as session:
                        execution = session.scalar(select(LigandPropertyExecution))
                        assert execution is not None
                        forged = Job(
                            id=str(uuid7()),
                            project_id=project["id"],
                            purpose="user",
                            plugin_name="neistra.ligand_properties",
                            job_type="ligand.properties",
                            implementation_version="ligand-properties-v1",
                            status="completed",
                            progress=100,
                            parameters={"execution_id": execution.id},
                            provenance={"purpose": "ligand_properties"},
                            status_message="Historical marker is not private authority",
                        )
                        session.add(forged)
                        session.commit()
                        assert private_execution(session, forged) is None
            cases[label] = {
                "data": str(data),
                "producer_origin": args.origin,
                "producer_root": str(args.root),
                "producer_version": args.expected_version,
                "producer_report": producer_report,
                "producer_result": producer_result,
                "produced_current_state": response_ok(
                    read_properties(client, project, target_id), 200
                )["entries"][0],
                "project_id": project["id"],
                "target_entry_id": target_id,
                "anchor_entry_id": anchor_id,
                "target_name": "Descriptor target",
                "anchor_name": "Retained user-job anchor",
                "target_source": source(project, target_id),
                "pre_edit_input_hash": pre_edit_input_hash,
                "consumer_id": consumer,
                "user_job_id": user["id"],
                "user_job": user,
                "user_output_hashes": {
                    item["artifact"]["id"]: output_sha(client, item["artifact"])
                    for item in user["results"]
                },
                "process_facts": process_facts,
                "state": project_state(client, project["id"]),
                "private_projection": private_projection(client, project["id"]),
                "preferences": response_ok(
                    client.get("/api/v1/workspace/ligand-property-preferences"), 200
                ),
            }
            assert_private_shells(cases[label]["state"]["jobs"])
        finally:
            client.app.state.engine.dispose()
        assert_no_live_captures(data)
        cases[label]["snapshot"] = snapshot(data)
    dump(args.workspace / "property-cases.json", cases)
    return {
        "cases": cases,
        "case_labels": list(CASES),
        "case_stores_isolated": True,
        "all_live_children_reaped_before_actor_exit": True,
    }


def old_properties(args: argparse.Namespace) -> dict[str, Any]:
    from neistra_api.ligand_property_service import private_execution
    from neistra_api.models import Job, Project
    from sqlalchemy import delete, text

    produced = load(args.workspace / "property-cases.json")
    outcomes = {}
    for label, case in produced.items():
        data = property_reader_store(args, label, case)
        assert_no_live_captures(data)
        before = snapshot(data)
        schema_before = schema_definitions(data)
        heads_before = heads(data)
        assert heads_before == [actor_schema_head(args)]
        migration = subprocess.run(
            [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
            cwd=args.root,
            env=environment(args.root, data),
            capture_output=True,
        )
        after = snapshot(data)
        schema_after = schema_definitions(data)
        heads_after = heads(data)
        assert heads_after == heads_before
        validate_schema_upgrade(migration.returncode, before, after, schema_before, schema_after)
        client = client_for(args.root, data, args.expected_version)
        try:
            actual = project_state(client, case["project_id"])
            assert_molecular(actual, case["state"])
            assert actual["history"] == case["state"]["history"]
            response_ok(
                client.post(
                    f"/api/v1/projects/{case['project_id']}/save",
                    json={"expected_revision": actual["project"]["revision"]},
                ),
                200,
            )
            ordinary = response_ok(
                client.post(
                    f"/api/v1/projects/{case['project_id']}/jobs",
                    json={
                        "job_type": "molweave.demo.structure_statistics",
                        "parameters": {"step_count": 1},
                        "inputs": [{"role": "structure", "entry_id": case["anchor_entry_id"]}],
                    },
                ),
                201,
            )
            current = response_ok(client.get(f"/api/v1/projects/{case['project_id']}"), 200)
            deleted = response_ok(
                client.delete(
                    f"/api/v1/projects/{case['project_id']}/entries/{case['target_entry_id']}",
                    params={"expected_revision": current["revision"]},
                ),
                200,
            )
            post_delete = post_delete_archive_control(
                client,
                case,
                deleted,
                args.workspace / "old-post-delete-archives" / label,
                args.expected_version,
            )
            restored = response_ok(
                client.post(
                    f"/api/v1/projects/{case['project_id']}/history/undo",
                    json={"expected_revision": deleted["revision"]},
                ),
                200,
            )
            after_undo = project_state(client, case["project_id"])
            assert_molecular(after_undo, case["state"])
            output = args.workspace / "old-archives" / label
            output.mkdir(parents=True)
            archives = archive_roundtrip(client, restored, output, args.expected_version)
            with client.app.state.session_factory() as session:
                old_insert = session.get(Job, ordinary["id"])
                assert old_insert is not None
                columns = {column.name for column in Job.__table__.columns}
                assert "purpose" in columns and old_insert.purpose == "user"
                assert private_execution(session, old_insert) is None
                default_purpose = session.execute(
                    text("SELECT purpose FROM jobs WHERE id=:id"), {"id": ordinary["id"]}
                ).scalar_one()
                assert default_purpose == "user"
            state_after = project_state(client, case["project_id"])
            projection = private_projection(client, case["project_id"])
            # No public project-delete endpoint exists. One dedicated case deletes
            # the original claimed-capture project through the actual-old ORM.
            disposable = (
                case["project_id"]
                if label == "project-deleted"
                else archives[-1]["reimported_project"]
            )
            server_default = omitted_purpose_control(client, case["project_id"])
            with client.app.state.session_factory() as session:
                row = session.get(Project, disposable)
                assert row is not None
                session.execute(delete(Project).where(Project.id == disposable))
                session.commit()
                assert session.get(Project, disposable) is None
            outcomes[label] = {
                "same_schema_migration": {
                    "exit": migration.returncode,
                    "argv": [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
                    "cwd": str(args.root),
                    "stdout": migration.stdout.decode(),
                    "stderr": migration.stderr.decode(),
                    "before": before,
                    "after": after,
                    "schema_before": schema_before,
                    "schema_after": schema_after,
                    "heads_before": heads_before,
                    "heads_after": heads_after,
                    "unchanged": True,
                },
                "api_read_save_entry_delete_undo": True,
                "post_delete_archive": post_delete,
                "ordinary_job_id": ordinary["id"],
                "both_suffixes": archives,
                "project_delete_probe": {
                    "kind": "actual-selected purpose-aware ORM",
                    "implementation_root": str(args.root),
                    "implementation_version": args.expected_version,
                    "project_id": disposable,
                    "deleted": True,
                },
                "state_after_old_write": state_after if label != "project-deleted" else None,
                "old_insert_server_default": default_purpose,
                "ordinary_job_purpose_aware_api": True,
                "private_projection": projection,
                "omitted_purpose_server_default": server_default,
                "original_project_intentionally_deleted": label == "project-deleted",
            }
        finally:
            client.app.state.engine.dispose()
        outcomes[label]["snapshot_after"] = snapshot(data)
    dump(args.workspace / "old-property-outcomes.json", outcomes)
    return {
        "cases": outcomes,
        "case_labels": list(CASES),
        "same_original_stores": True,
        "consumer_slot": args.worker_slot,
        "consumer_root": str(args.root),
        "consumer_version": args.expected_version,
    }


def recovery_failure_control(client: Any) -> dict[str, Any]:
    """A synthetic wrong-group record must retain capture and signal nobody.

    The sleeping child is an explicitly owned guard specimen, never presented as
    a descriptor calculation. The separate interruption fixture observes an owned
    spawned descriptor child.
    """
    from neistra_api.ligand_property_process import recover_property_processes
    from neistra_api.models import LigandPropertyExecution
    from sqlalchemy import select

    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        identity = process_identity(child.pid)
        assert identity is not None and identity[1] != child.pid
        with client.app.state.session_factory() as session:
            execution = session.scalar(select(LigandPropertyExecution))
            assert execution is not None
            fields = ("reaped", "child_pid", "child_start_token", "group_confirmed")
            saved = {field: getattr(execution, field) for field in fields}
            captures = json.dumps(execution.captures, sort_keys=True)
            try:
                execution.reaped = False
                execution.child_pid = child.pid
                execution.child_start_token = identity[0]
                execution.group_confirmed = True
                session.commit()
                try:
                    recover_property_processes(session)
                except ValueError as error:
                    assert "process group identity changed" in str(error)
                else:
                    raise AssertionError("Unverifiable process group was accepted")
                session.refresh(execution)
                assert not execution.reaped and child.poll() is None
                assert json.dumps(execution.captures, sort_keys=True) == captures
            finally:
                for field, value in saved.items():
                    setattr(execution, field, value)
                session.commit()
        return {
            "kind": "owned non-calculation process guard",
            "explicit_failure": True,
            "capture_retained": True,
            "process_not_signalled": True,
        }
    finally:
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=3)


def fixture_property_outcome(
    report: dict[str, Any], label: str, pre_edit_input_hash: str | None = None
) -> dict[str, Any]:
    """Check fixture chemistry independently of terminal execution readiness."""
    descriptor_ids = set(DESCRIPTOR_IDS)
    assert label in CASES and re.fullmatch(r"[0-9a-f]{64}", report["input_hash"])
    assert report["coverage"] == list(DESCRIPTOR_IDS)
    validate_method(report)
    assert [value["descriptor_id"] for value in report["values"]] == report["coverage"]
    assert report["contains_formally_charged_atoms"] is False
    values = {value["descriptor_id"]: value for value in report["values"]}
    if label == "stale":
        assert pre_edit_input_hash and re.fullmatch(r"[0-9a-f]{64}", pre_edit_input_hash)
        assert report["input_hash"] != pre_edit_input_hash, "Edited graph reused ethanol hash"
        reason = "hydrogen_semantics_unavailable"
        assert report["model_status"] == "unavailable" and report["model_reason"] == reason
        known = {
            "heavy_atom_count": 3,
            "heteroatom_count": 2,
            "carbon_count": 1,
            "formal_charge": 0,
        }
        for name, expected in known.items():
            value = values[name]
            assert value["status"] == "ready" and value["reason"] is None
            assert type(value["value"]) is int and value["value"] == expected
        for name in descriptor_ids - known.keys():
            value = values[name]
            assert value["status"] == "unavailable" and value["value"] is None
            assert value["reason"] == reason
    else:
        assert report["model_status"] == "qualified" and report["model_reason"] is None
        for name, golden in ETHANOL_GOLDENS.items():
            value = values[name]
            assert value["status"] == "ready" and value["reason"] is None
            actual = value["value"]
            if type(golden) is int:
                assert type(actual) is int and actual == golden, name
            else:
                assert type(actual) in (int, float) and math.isfinite(actual)
                assert math.isclose(actual, golden, rel_tol=0, abs_tol=1e-10), name
    return {
        key: report[key]
        for key in (
            "schema_version",
            "input_hash",
            "implementation_version",
            "library_version",
            "policy_version",
            "model_status",
            "model_reason",
            "contains_formally_charged_atoms",
            "coverage",
            "values",
        )
    }


def reconstruct_archives(
    client: Any,
    directory: Path,
    label: str,
    target_name: str,
    expected_hash: str | None = None,
    pre_edit_input_hash: str | None = None,
) -> list[dict[str, Any]]:
    from neistra_api.ligand_property_service import private_execution
    from neistra_api.models import Job
    from sqlalchemy import select

    imported = []
    for suffix in SUFFIXES:
        payload = (directory / f"reader.{suffix}.zip").read_bytes()
        tools = editing_tools()
        restored = tools["import_bytes"](
            client, payload, f".{suffix}.zip", f"current-reconstruct-{label}-{suffix}"
        )
        with client.app.state.session_factory() as session:
            rows = session.scalars(select(Job).where(Job.project_id == restored["id"])).all()
            assert all(
                row.purpose == "user" and private_execution(session, row) is None for row in rows
            )
            assert all(row.status not in {"running", "queued"} for row in rows), (
                "Imported history became executable"
            )
        targets = [entry for entry in restored["entries"] if entry["name"] == target_name]
        assert len(targets) == 1
        target_id = targets[0]["id"]
        owner = demand(client, restored, target_id)
        for _ in range(8):
            row = response_ok(read_properties(client, restored, target_id), 200)["entries"][0]
            if row["status"] == "ready":
                break
            assert worker(client).run_once()
        assert row["status"] == "ready"
        assert row["source"] == source(restored, target_id)
        outcome = fixture_property_outcome(row["report"], label, pre_edit_input_hash)
        if expected_hash is None:
            expected_hash = row["report"]["input_hash"]
        assert row["report"]["input_hash"] == expected_hash
        imported.append(
            {
                "suffix": suffix,
                "project_id": restored["id"],
                "consumer_id": owner,
                "fresh_binding": row["source"],
                "requested_source": source(restored, target_id),
                "property_report": row["report"],
                "semantic_outcome": outcome,
                "input_hash": expected_hash,
                "imported_jobs_ordinary": True,
                "captured_ids_grant_no_authority": True,
            }
        )
    return imported


def verify_post_delete_archives(
    client: Any,
    directory: Path,
    case: dict[str, Any],
    evidence: dict[str, Any],
) -> list[dict[str, Any]]:
    """Reopen the old writer's missing-target archives without restoring authority."""
    from neistra_api.ligand_property_service import private_execution
    from neistra_api.models import Job
    from sqlalchemy import select

    tools = editing_tools()
    expected = evidence["state"]["molecular"]
    results = []
    for exported in evidence["both_suffixes"]:
        suffix = exported["suffix"]
        payload = (directory / f"reader.{suffix}.zip").read_bytes()
        assert digest(payload) == exported["reexport_sha256"]
        restored = tools["import_bytes"](
            client, payload, f".{suffix}.zip", f"current-post-delete-{suffix}"
        )
        assert [entry["name"] for entry in restored["entries"]] == [case["anchor_name"]]
        assert all(entry["id"] != case["target_entry_id"] for entry in restored["entries"])
        tools["assert_state"](tools["state"](client, restored), expected)
        with client.app.state.session_factory() as session:
            rows = session.scalars(select(Job).where(Job.project_id == restored["id"])).all()
            assert all(
                row.purpose == "user" and private_execution(session, row) is None for row in rows
            )
            assert all(row.status not in {"running", "queued"} for row in rows)
        before_jobs = job_state(client, restored["id"])
        refused = client.post(
            f"/api/v1/projects/{restored['id']}/ligand-properties/read",
            json={"entries": [case["target_source"]], "descriptor_ids": list(DESCRIPTOR_IDS)},
        )
        assert refused.status_code == 404
        assert refused.json()["detail"]["code"] == "entry_not_found"
        assert job_state(client, restored["id"]) == before_jobs
        results.append(
            {
                "suffix": suffix,
                "project_id": restored["id"],
                "target_absent": True,
                "anchor_canonical_and_original_exact": True,
                "imported_jobs_ordinary": True,
                "no_imported_executable_state": True,
                "missing_target_http": 404,
                "no_property_work_created": True,
            }
        )
    return results


def reopen_properties(args: argparse.Namespace) -> dict[str, Any]:
    from neistra_api.ligand_property_service import private_execution
    from neistra_api.models import Job, LigandPropertyExecution
    from sqlalchemy import func, select

    produced = load(args.workspace / "property-cases.json")
    old = load(args.workspace / "old-property-outcomes.json")
    results = {}
    for label, case in produced.items():
        data = property_reader_store(args, label, case)
        assert_no_live_captures(data)
        assert heads(data) == [actor_schema_head(args)]
        client = client_for(args.root, data, args.expected_version)
        try:
            deleted_archives = verify_post_delete_archives(
                client,
                args.workspace / "old-post-delete-archives" / label,
                case,
                old[label]["post_delete_archive"],
            )
            if label == "project-deleted":
                assert client.get(f"/api/v1/projects/{case['project_id']}").status_code == 404
                assert old[label]["original_project_intentionally_deleted"]
                assert old[label]["old_insert_server_default"] == "user"
                assert (
                    response_ok(client.get("/api/v1/workspace/ligand-property-preferences"), 200)
                    == case["preferences"]
                )
                recovered = worker(client).recover_abandoned()
                with client.app.state.session_factory() as session:
                    assert (
                        session.scalar(
                            select(func.count())
                            .select_from(LigandPropertyExecution)
                            .where(LigandPropertyExecution.project_id == case["project_id"])
                        )
                        == 0
                    )
                for relative, expected_file in case["snapshot"]["files"].items():
                    path = data / relative
                    assert path.is_file() and len(path.read_bytes()) == expected_file["bytes"]
                    assert digest(path.read_bytes()) == expected_file["sha256"]
                results[label] = {
                    "intentional_project_deletion": True,
                    "capture_reaped": True,
                    "originals_and_user_output_files_preserved": True,
                    "recovered_jobs": recovered,
                    "old_insert_defaults_to_user": True,
                    "post_delete_archive_rechecked": deleted_archives,
                    "both_suffixes_reconstructed": reconstruct_archives(
                        client, args.workspace / "old-archives" / label, label, case["target_name"]
                    ),
                }
                continue
            state = project_state(client, case["project_id"])
            assert_molecular(state, old[label]["state_after_old_write"])
            assert state["history"] == old[label]["state_after_old_write"]["history"]
            assert (
                response_ok(client.get("/api/v1/workspace/ligand-property-preferences"), 200)
                == case["preferences"]
            )
            with client.app.state.session_factory() as session:
                ordinary = session.get(Job, old[label]["ordinary_job_id"])
                assert ordinary is not None and ordinary.purpose == "user"
                assert private_execution(session, ordinary) is None
            guard = recovery_failure_control(client) if label == "started" else None
            recovered = worker(client).recover_abandoned()
            project = response_ok(client.get(f"/api/v1/projects/{case['project_id']}"), 200)
            # Explicit retry, rather than silently clearing a failed generation.
            consumer = demand(client, project, case["target_entry_id"])
            for _ in range(8):
                current = response_ok(
                    read_properties(client, project, case["target_entry_id"]), 200
                )["entries"][0]
                if current["status"] == "ready":
                    break
                assert worker(client).run_once()
            assert current["status"] == "ready", current
            assert current["source"] == source(project, case["target_entry_id"])
            outcome = fixture_property_outcome(
                current["report"], label, case["pre_edit_input_hash"]
            )
            imported = reconstruct_archives(
                client,
                args.workspace / "old-archives" / label,
                label,
                case["target_name"],
                current["report"]["input_hash"],
                case["pre_edit_input_hash"],
            )
            final = project_state(client, case["project_id"])
            assert_molecular(final, state)
            user = response_ok(client.get(f"/api/v1/jobs/{case['user_job_id']}"), 200)
            assert user == case["user_job"]
            for item in user["results"]:
                assert (
                    output_sha(client, item["artifact"])
                    == case["user_output_hashes"][item["artifact"]["id"]]
                )
            results[label] = {
                "recovered_jobs": recovered,
                "failed_recovery_guard": guard,
                "old_insert_defaults_to_user": True,
                "post_delete_archive_rechecked": deleted_archives,
                "consumer_id": consumer,
                "current_input_hash": current["report"]["input_hash"],
                "fresh_binding": current["source"],
                "property_report": current["report"],
                "semantic_outcome": outcome,
                "canonical_history_originals_user_outputs_retained": True,
                "both_suffixes_reconstructed": imported,
            }
        finally:
            client.app.state.engine.dispose()
            if label in results:
                results[label]["snapshot_after"] = snapshot(data)
    for label, final in results.items():
        fixture = produced[label]
        if "property_report" in final:
            final["producer_comparison"] = producer_comparison(
                final["property_report"], fixture, produced["completed"]
            )
        for row in final["both_suffixes_reconstructed"]:
            row["producer_comparison"] = producer_comparison(
                row["property_report"], fixture, produced["completed"]
            )
    return {"cases": results, "case_labels": list(CASES), "derived_reconstruction_exact": True}


def editing_actor(args: argparse.Namespace) -> dict[str, Any]:
    tools = editing_tools()
    work, phase = args.workspace, args.phase
    bridge = args.compatibility_protocol == VIEWER_PROTOCOL
    expected_head = actor_schema_head(args)
    if phase == "produce-current":
        data = work / "current-produced"
        data.mkdir()
        migrate(args.root, data)
        assert heads(data) == [expected_head]
        client = client_for(args.root, data, args.expected_version)
        try:
            editing = tools["produce"](
                client, args.root, work / "current-exchange", args.expected_version
            )
            designation = tools["produce_designations"](
                client, args.root, work / "current-exchange", args.expected_version
            )
            return {"editing": editing, "designation": designation, "database_heads": heads(data)}
        finally:
            client.app.state.engine.dispose()
    if phase == "old-write":
        retained = work / "previous-retained"
        if not bridge:
            closed_copy(work / "current-produced", retained)
        assert heads(retained) == [expected_head]
        client = client_for(args.root, retained, args.expected_version)
        try:
            controls = tools["consume"](
                client,
                work / "current-exchange",
                work / "previous-reexports",
                args.expected_version,
                retained=True,
            )
            reopen = tools["reopen_current"](
                client, work / "current-exchange", args.expected_version
            )
        finally:
            client.app.state.engine.dispose()
        previous = work / "previous-produced"
        previous.mkdir()
        migrate(args.root, previous)
        assert heads(previous) == [expected_head]
        client = client_for(args.root, previous, args.expected_version)
        try:
            produced = tools["produce"](
                client, args.root, work / "previous-exchange", args.expected_version
            )
            designation = tools["produce_designations"](
                client, args.root, work / "previous-exchange", args.expected_version
            )
            return {
                "current_retention": controls,
                "current_reopen": reopen,
                "editing": produced,
                "designation": designation,
                "retained_database_heads": heads(retained),
                "database_heads": heads(previous),
            }
        finally:
            client.app.state.engine.dispose()
    reverse = work / "current-read-previous"
    if not bridge:
        closed_copy(work / "previous-produced", reverse)
        migrate(args.root, reverse)
    assert heads(reverse) == [expected_head]
    client = client_for(args.root, reverse, args.expected_version)
    try:
        controls = tools["consume"](
            client,
            work / "previous-exchange",
            work / "current-reexports",
            args.expected_version,
            retained=True,
            producer_scope="previous",
        )
        reopen = tools["reopen_current"](client, work / "previous-exchange", args.expected_version)
    finally:
        client.app.state.engine.dispose()
    copied = work / "current-read-old-reexports"
    if not bridge:
        closed_copy(work / "previous-retained", copied)
    assert heads(copied) == [expected_head]
    client = client_for(args.root, copied, args.expected_version)
    try:
        reexports = tools["read_reexports"](
            client,
            work / "current-exchange",
            work / "previous-reexports",
            args.expected_version,
            args.previous_version,
        )
        original = tools["reopen_current"](client, work / "current-exchange", args.expected_version)
    finally:
        client.app.state.engine.dispose()
    return {
        "previous_retention": controls,
        "previous_reopen": reopen,
        "previous_reexports": reexports,
        "current_reopen": original,
        "database_heads": heads(reverse),
        "retained_database_heads": heads(copied),
    }


def validate_spawn_observation(fixture: dict[str, Any], protocol: str = PROTOCOL) -> None:
    """Check retained facts and their source relation, without recreating OS proof."""
    facts = fixture["process_facts"]
    assert facts["observed_stage"] == "owned_spawned_descriptor_child"
    assert facts["calculation_entry_observed"] is False
    observed = facts["actual_spawn_observation"]
    assert isinstance(observed, dict)
    assert type(observed["pid"]) is int and observed["pid"] > 0
    assert type(observed["pgid"]) is int and observed["pgid"] == observed["pid"]
    assert type(observed["start_token"]) is str and re.fullmatch(r"[0-9]+", observed["start_token"])
    assert type(observed["state"]) is str and observed["state"] in LIVE_PROCESS_STATES
    assert observed["observed_alive"] is True
    assert facts["live_child_after_fixture"] is False
    assert type(facts["coordinator_exit"]) is int
    assert -signal.NSIG < facts["coordinator_exit"] <= 255
    assert type(facts["log_sha256"]) is str and re.fullmatch(r"[0-9a-f]{64}", facts["log_sha256"])
    assert type(facts["scope"]) is str and facts["scope"]

    proof = facts["worker_provenance"]
    argv = facts["argv"]
    assert type(argv) is list and all(type(value) is str for value in argv)
    assert argv[:5] == [proof["python_executable"], "-B", str(HERE), "actor", "worker-once"]
    assert len(argv[5:]) % 2 == 0
    pairs = list(zip(argv[5::2], argv[6::2], strict=True))
    options = dict(pairs)
    assert len(options) == len(pairs), "Repeated worker command option"
    data = Path(fixture["data"])
    expected = {
        "--compatibility-protocol": protocol,
        "--worker-slot": proof["worker_slot"],
        "--root": proof["root"],
        "--workspace": str(data.parent),
        "--data-dir": str(data),
        "--expected-version": proof["version"],
        "--suite": "properties",
        "--evidence": str(data / "worker-once.json"),
    }
    if proof["worker_slot"] == "previous":
        expected["--receipt"] = proof["receipt"]
    assert set(options) == set(expected) | {
        "--authorization",
        "--previous-version",
        "--previous-tag",
        "--previous-commit",
    }
    assert all(options[name] == value for name, value in expected.items())
    assert Path(options["--authorization"]).is_absolute()
    assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", options["--previous-version"])
    assert options["--previous-tag"] == f"v{options['--previous-version']}"
    assert re.fullmatch(r"[0-9a-f]{40}", options["--previous-commit"])
    if proof["worker_slot"] == "previous":
        assert options["--previous-version"] == proof["version"]


def validate_origin_reports(
    reports: dict[str, dict[str, Any]],
    suite: str,
    protocol: str = PROTOCOL,
    consumer_head: str = PREVIOUS_HEAD,
) -> None:
    assert set(reports) == set(PHASES)
    for phase, report in reports.items():
        assert report["protocol"] == protocol and report["phase"] == phase
        assert report["suite"] == suite and report["source_unchanged"] is True
        assert report["identity"]["module_paths"] and report["identity"]["source_files"]
    produced, old, reopened = (reports[phase]["results"] for phase in PHASES)
    if suite == "properties":
        for report in (produced, old, reopened):
            assert report["case_labels"] == list(CASES) and set(report["cases"]) == set(CASES)
        assert produced["case_stores_isolated"] is True
        assert produced["all_live_children_reaped_before_actor_exit"] is True
        validate_spawn_observation(produced["cases"]["started"], protocol)
        assert old["same_original_stores"] and reopened["derived_reconstruction_exact"]
        guard = reopened["cases"]["started"]["failed_recovery_guard"]
        assert (
            guard["explicit_failure"]
            and guard["capture_retained"]
            and guard["process_not_signalled"]
        )
        for label in CASES:
            fixture = produced["cases"][label]
            earlier, final = old["cases"][label], reopened["cases"][label]
            target_id, anchor_id = fixture["target_entry_id"], fixture["anchor_entry_id"]
            assert target_id != anchor_id and fixture["target_source"]["entry_id"] == target_id
            missing_target = earlier["post_delete_archive"]
            assert missing_target["target_id"] == target_id
            assert missing_target["anchor_id"] == anchor_id
            assert missing_target["before_undo"] is True
            assert missing_target["target_absent_during_all_roundtrips"] is True
            assert missing_target["original_project_unchanged_during_roundtrips"] is True
            assert missing_target["anchor_and_user_jobs_preserved"] is True
            assert [entry["id"] for entry in missing_target["state"]["project"]["entries"]] == [
                anchor_id
            ]
            ordinary = [
                row
                for row in missing_target["state"]["jobs"]
                if row["job_type"] != "ligand.properties"
            ]
            assert ordinary and all(row["input_entry_ids"] == [anchor_id] for row in ordinary)
            assert any(
                row["id"] == fixture["user_job_id"] and row["results"] > 0 for row in ordinary
            )
            assert len(missing_target["both_suffixes"]) == len(SUFFIXES)
            assert {row["suffix"] for row in missing_target["both_suffixes"]} == set(SUFFIXES)
            assert all(
                row["canonical_originals_exact"] and row["ordinary_private_inputs_results_absent"]
                for row in missing_target["both_suffixes"]
            )
            rechecked = final["post_delete_archive_rechecked"]
            assert len(rechecked) == len(SUFFIXES)
            assert {row["suffix"] for row in rechecked} == set(SUFFIXES)
            assert all(
                row["target_absent"]
                and row["anchor_canonical_and_original_exact"]
                and row["imported_jobs_ordinary"]
                and row["no_imported_executable_state"]
                and row["missing_target_http"] == 404
                and row["no_property_work_created"]
                for row in rechecked
            )
            migration = earlier["same_schema_migration"]
            validate_schema_upgrade(
                migration["exit"],
                migration["before"],
                migration["after"],
                migration["schema_before"],
                migration["schema_after"],
            )
            assert migration["heads_before"] == migration["heads_after"] == [consumer_head]
            assert earlier["ordinary_job_purpose_aware_api"] is True
            for projection in (fixture["private_projection"], earlier["private_projection"]):
                assert (
                    projection["ordinary_projection_exact"] is True
                    and projection["private_detail_refused"] is True
                )
                assert set(projection["private_ids"]).isdisjoint(projection["ordinary_ids"])
            assert earlier["omitted_purpose_server_default"] == "user"
            assert earlier["api_read_save_entry_delete_undo"]
            assert len(earlier["both_suffixes"]) == len(SUFFIXES)
            assert {row["suffix"] for row in earlier["both_suffixes"]} == set(SUFFIXES)
            if label == "project-deleted":
                assert earlier["original_project_intentionally_deleted"]
                assert final["intentional_project_deletion"] and final["capture_reaped"]
                assert final["originals_and_user_output_files_preserved"]
            else:
                assert final["canonical_history_originals_user_outputs_retained"]
            assert final["old_insert_defaults_to_user"]
            assert len(final["both_suffixes_reconstructed"]) == len(SUFFIXES)
            assert {row["suffix"] for row in final["both_suffixes_reconstructed"]} == set(SUFFIXES)
            assert all(
                row["imported_jobs_ordinary"] and row["captured_ids_grant_no_authority"]
                for row in final["both_suffixes_reconstructed"]
            )
            origin_hash = fixture.get("pre_edit_input_hash")
            expected_outcome = None
            if label != "project-deleted":
                assert final["fresh_binding"] == fixture["target_source"]
                expected_outcome = fixture_property_outcome(
                    final["property_report"], label, origin_hash
                )
                assert final["semantic_outcome"] == expected_outcome
                assert final["current_input_hash"] == expected_outcome["input_hash"]
            for row in final["both_suffixes_reconstructed"]:
                assert row["fresh_binding"] == row["requested_source"]
                outcome = fixture_property_outcome(row["property_report"], label, origin_hash)
                assert (
                    row["semantic_outcome"] == outcome
                    and row["input_hash"] == outcome["input_hash"]
                )
                if expected_outcome is None:
                    expected_outcome = outcome
                assert outcome == expected_outcome, "Remapped archive changed scientific outcome"
    else:
        contracts = runpy.run_path(str(HERE.with_name("schema_boundary_evidence.py")))
        for producer in (produced, old):
            assert producer["editing"]["cases"] == 15 and producer["editing"]["transitions"] == 24
            assert producer["editing"]["case_labels"] == contracts["EDITING_CASES"]
            assert producer["designation"] == {
                "archives": 10,
                "cases": 5,
                "case_labels": contracts["DESIGNATION_CASES"],
            }
        current = [SCHEMA_HEADS[protocol]["current"]]
        previous = [SCHEMA_HEADS[protocol]["previous"]]
        assert produced["database_heads"] == reopened["database_heads"] == current
        assert old["database_heads"] == old["retained_database_heads"] == previous
        if protocol == VIEWER_PROTOCOL:
            assert reopened["retained_database_heads"] == current
        contracts["editing_controls"](old["current_retention"], retained_history=True)
        contracts["editing_controls"](reopened["previous_retention"], retained_history=True)
        for report in (
            old["current_reopen"],
            reopened["previous_reopen"],
            reopened["current_reopen"],
        ):
            assert (
                report["retained_editing_cases"] == 15 and report["retained_designation_cases"] == 5
            )
            assert report["archive_reads"] == report["reexport_reimports"] == 40
            assert report["designation_exact_provenance_membership_and_remaps"]
        assert reopened["previous_reexports"]["current_reads"] == 60
        assert reopened["previous_reexports"]["current_reexport_reimports"] == 60


def validate_reports(
    reports: dict[str, dict[str, Any]], suite: str, protocol: str = PROTOCOL,
) -> None:
    """Require both genuine source origins, not duplicated directional labels."""
    assert set(reports) == set(PHASES)
    for phase, report in reports.items():
        assert report["protocol"] == protocol and report["phase"] == phase
        assert report["suite"] == suite and report["source_unchanged"] is True
        proof = report["worker_provenance"]
        assert proof["protocol"] == protocol
        assert proof["worker_slot"] == ("previous" if phase == "old-write" else "current")
        assert proof["method"] == METHOD and proof["before_worker_run_once"] is True
        validate_proof_source(proof, report["identity"])

    if suite == "editing":
        validate_origin_reports(reports, suite, protocol)
        return
    current, old, reopened = (reports[phase]["results"]["origins"] for phase in PHASES)
    assert set(current) == {"current"} and set(old) == set(reopened) == set(ORIGINS)
    assert set(reopened["previous"]) == {"consumed", "reopened"}
    current_cases, previous_cases = current["current"]["cases"], old["previous"]["cases"]
    for field in ("project_id", "data"):
        first = {case[field] for case in current_cases.values()}
        second = {case[field] for case in previous_cases.values()}
        assert len(first) == len(second) == len(CASES) and first.isdisjoint(second), (
            "Origins must be independently produced in isolated stores"
        )
    for origin, produced, consumed, final in (
        ("current", current["current"], old["current"], reopened["current"]),
        (
            "previous",
            old["previous"],
            reopened["previous"]["consumed"],
            reopened["previous"]["reopened"],
        ),
    ):
        producer_phase = "produce-current" if origin == "current" else "old-write"
        expected_version = reports[producer_phase]["worker_provenance"]["version"]
        consumer_phase = "old-write" if origin == "current" else "reopen-current"
        consumer_proof = reports[consumer_phase]["worker_provenance"]
        assert consumed["consumer_slot"] == consumer_proof["worker_slot"]
        assert consumed["consumer_root"] == consumer_proof["root"]
        assert consumed["consumer_version"] == consumer_proof["version"]
        for label in CASES:
            fixture = produced["cases"][label]
            assert fixture["producer_root"] == reports[producer_phase]["worker_provenance"]["root"]
            assert (
                fixture["producer_origin"] == origin
                and fixture["producer_version"] == expected_version
            )
            assert (
                fixture["producer_report"] is None
                or fixture["producer_result"]["report"] == fixture["producer_report"]
            )
            if label in {"pending", "captured", "started", "cancelled", "project-deleted"}:
                assert fixture["producer_report"] is None and fixture["producer_result"] is None
                assert fixture["produced_current_state"]["status"] != "ready", (
                    "Nonready origin was prewarmed"
                )
            else:
                assert fixture["producer_result"]["status"] == "ready"
                assert (
                    fixture["producer_result"]["source"]["entry_id"] == fixture["target_entry_id"]
                )
                fixture_property_outcome(fixture["producer_report"], "completed")
            probe = consumed["cases"][label]["project_delete_probe"]
            assert probe["kind"] == "actual-selected purpose-aware ORM" and probe["deleted"] is True
            assert probe["implementation_root"] == consumer_proof["root"]
            assert probe["implementation_version"] == consumer_proof["version"]
            result = final["cases"][label]
            if "property_report" in result:
                assert result["producer_comparison"] == producer_comparison(
                    result["property_report"], fixture, produced["cases"]["completed"]
                )
            for row in result["both_suffixes_reconstructed"]:
                assert row["producer_comparison"] == producer_comparison(
                    row["property_report"], fixture, produced["cases"]["completed"]
                )
            if label == "started":
                facts = fixture["process_facts"]
                assert facts["observed_stage"] == "owned_spawned_descriptor_child"
                assert facts["calculation_entry_observed"] is False
                assert facts["worker_provenance"]["protocol"] == protocol
                assert facts["worker_provenance"]["worker_slot"] == origin
                assert facts["worker_provenance"]["method"] == METHOD
                assert facts["worker_provenance"]["root"] == fixture["producer_root"]
                validate_proof_source(
                    facts["worker_provenance"], reports[producer_phase]["identity"]
                )
        directional = {}
        for phase, result in zip(PHASES, (produced, consumed, final), strict=True):
            directional[phase] = {**reports[phase], "results": result}
        validate_origin_reports(
            directional, suite, protocol, SCHEMA_HEADS[protocol][consumer_proof["worker_slot"]],
        )


def origin_args(args: argparse.Namespace, origin: str) -> argparse.Namespace:
    assert origin in ORIGINS
    result = argparse.Namespace(**vars(args))
    result.workspace = args.workspace / "origins" / origin
    result.workspace.mkdir(parents=True, exist_ok=True)
    result.origin = origin
    return result


def property_actor(args: argparse.Namespace) -> dict[str, Any]:
    if args.phase == "produce-current":
        return {"origins": {"current": produce_properties(origin_args(args, "current"))}}
    if args.phase == "old-write":
        return {
            "origins": {
                "current": old_properties(origin_args(args, "current")),
                "previous": produce_properties(origin_args(args, "previous")),
            }
        }
    previous = origin_args(args, "previous")
    consumed = old_properties(previous)
    return {
        "origins": {
            "current": reopen_properties(origin_args(args, "current")),
            "previous": {"consumed": consumed, "reopened": reopen_properties(previous)},
        }
    }


def validate_authorized_actor(args: argparse.Namespace, authority: dict[str, Any]) -> str:
    assert args.compatibility_protocol == authority["protocol"]
    assert authority["protocol"] in SCHEMA_HEADS
    assert args.worker_slot in ORIGINS
    slot = cast(str, args.worker_slot)
    assert (
        slot == ("previous" if args.phase == "old-write" else "current")
        or args.phase == "worker-once"
    )
    selected = authority["worker_slots"][slot]
    assert args.root == Path(selected["root"])
    assert args.expected_version == selected["version"]
    assert args.previous_version == authority["previous_version"]
    assert args.previous_tag == authority["tag"] and args.previous_commit == authority["commit"]
    receipt = str(args.receipt.resolve()) if args.receipt else None
    assert receipt == selected["receipt"]
    if receipt is not None:
        assert digest(Path(receipt).read_bytes()) == selected["receipt_sha256"]
    assert authority["wrapper_sha256"] == digest(HERE.read_bytes())
    owned_workspace = Path(authority["workspace"])
    assert args.workspace == owned_workspace or (
        args.phase == "worker-once" and args.workspace.is_relative_to(owned_workspace)
    )
    return slot


def actor(args: argparse.Namespace) -> None:
    args.root, args.workspace = args.root.resolve(), args.workspace.resolve()
    authority = load(args.authorization.resolve())
    slot = validate_authorized_actor(args, authority)
    current, previous = Path(authority["current_root"]), Path(authority["previous_root"])
    original_cwd = Path.cwd()
    try:
        os.chdir(current)
        verified = verify_predecessor(
            current,
            previous,
            Path(authority["previous_receipt"]),
            authority["previous_version"],
            authority["tag"],
            authority["commit"],
        )
        assert verified == authority["verified"]
    finally:
        os.chdir(original_cwd)
    assert original_cwd.resolve() == args.root
    tools = editing_tools()
    identity = tools["identity"](
        args.root, args.expected_version, args.receipt, args.previous_tag, args.previous_commit
    )
    # This proof precedes both the early worker branch and any spawn observation.
    proof = worker_provenance(args.root, args.expected_version, authority, slot)
    if args.phase == "worker-once":
        assert args.data_dir is not None
        data = args.data_dir.resolve()
        assert data.is_relative_to(args.workspace) and data.is_dir()
        dump(data / "worker-provenance.json", proof)
        client = client_for(args.root, data, args.expected_version)
        try:
            assert worker(client).run_once()
            tools["verify_source"](identity)
            dump(
                args.evidence,
                {
                    "protocol": args.compatibility_protocol,
                    "worker_run_once": True,
                    "worker_provenance": proof,
                    "identity": identity,
                },
            )
        finally:
            client.app.state.engine.dispose()
        return
    results = editing_actor(args) if args.suite == "editing" else property_actor(args)
    tools["verify_source"](identity)
    dump(
        args.evidence,
        {
            "protocol": args.compatibility_protocol,
            "phase": args.phase,
            "suite": args.suite,
            "identity": identity,
            "source_unchanged": True,
            "worker_provenance": proof,
            "results": results,
            "wrapper_sha256": digest(HERE.read_bytes()),
        },
    )


def run(args: argparse.Namespace) -> None:
    protocol = args.compatibility_protocol
    assert protocol in SCHEMA_HEADS
    root, previous = args.current_root.resolve(), args.previous_root.resolve()
    assert args.python.absolute() == root / ".venv/bin/python"
    assert Path.cwd().resolve() == root and sys.flags.optimize == 0
    assert tuple(map(int, args.current_version.split("."))) > tuple(
        map(int, args.previous_version.split("."))
    )
    migrations = verify_migration_sources(root, previous, protocol)
    binding = verify_predecessor(
        root,
        previous,
        args.previous_receipt.resolve(),
        args.previous_version,
        args.previous_tag,
        args.previous_commit,
    )
    work = args.workspace.resolve()
    assert not work.exists() and not work.is_relative_to(root) and not work.is_relative_to(previous)
    work.mkdir(parents=True)
    authorization = work / "preceding-source.json"
    dump(
        authorization,
        {
            "protocol": protocol,
            "workspace": str(work),
            "migration_sources": migrations,
            "worker_slots": {
                "current": slot_authority(root, args.current_version, None),
                "previous": slot_authority(
                    previous, args.previous_version, args.previous_receipt.resolve()
                ),
            },
            "wrapper_sha256": digest(HERE.read_bytes()),
            "current_root": str(root),
            "previous_root": str(previous),
            "previous_receipt": str(args.previous_receipt.resolve()),
            "previous_version": args.previous_version,
            "current_version": args.current_version,
            "tag": args.previous_tag,
            "commit": args.previous_commit,
            "verified": binding,
        },
    )
    suite = "editing" if args.command == "editing-run" else "properties"
    if suite == "editing":
        for name in (
            "current-exchange",
            "previous-exchange",
            "previous-reexports",
            "current-reexports",
        ):
            (work / name).mkdir()
    phases, reports, schema_transitions = [], {}, []
    for phase, implementation, version in zip(
        PHASES,
        (root, previous, root),
        (args.current_version, args.previous_version, args.current_version),
        strict=True,
    ):
        if protocol == VIEWER_PROTOCOL:
            schema_transitions.extend(prepare_viewer_reader_phase(root, work, phase, suite))
        report, log = work / f"{phase}.json", work / f"{phase}.log"
        command = [
            # Resolving the executable symlink would bypass its virtual environment.
            str(implementation / ".venv/bin/python"),
            "-B",
            str(HERE),
            "actor",
            phase,
            "--compatibility-protocol",
            protocol,
            "--worker-slot",
            "previous" if phase == "old-write" else "current",
            "--suite",
            suite,
            "--authorization",
            str(authorization),
            "--root",
            str(implementation),
            "--workspace",
            str(work),
            "--expected-version",
            version,
            "--evidence",
            str(report),
            "--previous-version",
            args.previous_version,
            "--previous-tag",
            args.previous_tag,
            "--previous-commit",
            args.previous_commit,
        ]
        if phase == "old-write":
            command += ["--receipt", str(args.previous_receipt.resolve())]
        env = environment(implementation, work / "actor-default-store")
        with log.open("wb") as stream:
            process = subprocess.run(
                command,
                cwd=implementation,
                env=env,
                stdout=stream,
                stderr=subprocess.STDOUT,
                start_new_session=True,
                check=False,
            )
        phases.append(
            {
                "phase": phase,
                "version": version,
                "argv": command,
                "cwd": str(implementation),
                "exit_code": process.returncode,
                "log": str(log),
                "log_sha256": digest(log.read_bytes()),
                "report": str(report),
                "report_sha256": digest(report.read_bytes()) if report.exists() else None,
            }
        )
        dump(work / "phases.json", phases)
        assert process.returncode == 0, log.read_text()[-12000:]
        reports[phase] = load(report)
    validate_reports(reports, suite, protocol)
    dump(
        work / "summary.json",
        {
            "protocol": protocol,
            "suite": suite,
            "release_qualification": True,
            "schema_head": SCHEMA_HEADS[protocol]["current"],
            **({"previous_schema_head": PREVIOUS_HEAD, "schema_transitions": schema_transitions}
               if protocol == VIEWER_PROTOCOL else {}),
            "migration_sources": migrations,
            "origin_labels": list(ORIGINS) if suite == "properties" else [],
            "state_families": list(CASES) if suite == "properties" else [],
            "descriptor_coverage": list(DESCRIPTOR_IDS) if suite == "properties" else [],
            "current_version": args.current_version,
            "previous_version": args.previous_version,
            "previous_tag": args.previous_tag,
            "previous_commit": args.previous_commit,
            "preceding_source": binding,
            "phases": phases,
            "wrapper_sha256": digest(HERE.read_bytes()),
            "complete": True,
            "all_actor_reports_verified": True,
            "limitations": [
                "Archives omit live Undo history; owned live stores retain it.",
                (
                    "The interrupted-child fixture reports observed process facts "
                    "separately from retained database status."
                ),
                "Project deletion is an explicitly labelled actual-selected ORM probe.",
            ],
        },
    )
    print(f"COMPLETE {suite}: {work / 'summary.json'}", flush=True)


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    sub = result.add_subparsers(dest="command", required=True)
    for mode in ("run", "editing-run"):
        selected = sub.add_parser(mode)
        selected.add_argument("--compatibility-protocol", choices=SCHEMA_HEADS, required=True)
        for name in ("current-root", "previous-root", "previous-receipt", "python", "workspace"):
            selected.add_argument(f"--{name}", type=Path, required=True)
        for name in ("current-version", "previous-version", "previous-tag", "previous-commit"):
            selected.add_argument(f"--{name}", required=True)
    selected = sub.add_parser("actor")
    selected.add_argument("phase", choices=(*PHASES, "worker-once"))
    selected.add_argument("--compatibility-protocol", choices=SCHEMA_HEADS, required=True)
    selected.add_argument("--worker-slot", choices=ORIGINS, required=True)
    selected.add_argument("--suite", choices=("properties", "editing"), required=True)
    for name in ("root", "workspace", "evidence"):
        selected.add_argument(f"--{name}", type=Path, required=True)
    selected.add_argument("--authorization", type=Path, required=True)
    selected.add_argument("--expected-version", required=True)
    selected.add_argument("--receipt", type=Path)
    selected.add_argument("--data-dir", type=Path)
    selected.add_argument("--previous-version", required=True)
    selected.add_argument("--previous-tag", required=True)
    selected.add_argument("--previous-commit", required=True)
    return result


def main() -> None:
    args = parser().parse_args()
    actor(args) if args.command == "actor" else run(args)


if __name__ == "__main__":
    main()
