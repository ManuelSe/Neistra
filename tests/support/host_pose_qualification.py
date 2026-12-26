"""Installed producer and retained pose checks with synthetic commands or opt-in native Java."""

import argparse
import base64
import hashlib
import math
import subprocess
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from unittest.mock import patch
from uuid import uuid4

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from neistra_api.host_monitor import poll
from neistra_api.host_poses import page, preview, resolve
from neistra_api.host_runs import Run
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy.orm import Session

from tests.support.host_classifier_qualification import _deny, _submit
from tests.support.host_qualification_run import reject

_FIXTURES = Path(__file__).parents[1] / "fixtures"
_PDB = (_FIXTURES / "formats/ligand_conect.pdb").read_bytes()
_MOL = "a\n" + (_FIXTURES / "editing/ethanol-3d.mol").read_text().split("\n", 1)[1].rstrip()
_SDF = (_MOL + "\n$$$$\n").encode()


def _fixtures(folder: Path) -> None:
    poses = "".join(f"{_MOL}\n> <minimizedAffinity>\n{score}\n\n$$$$\n" for score in (-4, -7))
    script = f"""
import sys
from pathlib import Path
args = sys.argv
if "--version" in args:
    sys.exit(0)
assert "--no_gpu" in args
Path(args[args.index("--log")+1]).write_text("synthetic")
if "--score_only" in args:
    print("Affinity: -5.7 (kcal/mol)")
else:
    Path(args[args.index("-o")+1]).write_text({poses!r})
"""
    for key, body in {
        "gnina": script,
        "java": """print('version "21"')""",
        "unidock": 'print("UniDock")',
        "unidocktools": 'print("unidocktools")',
        "nvidia-smi": 'print("0")',
    }.items():
        path = folder / key
        path.write_text(f"#!{sys.executable} -I\n{body}\n")
        path.chmod(0o700)


def _check(
    host: HostSession, env: HostEnvironment, draft: Payload, native: dict[str, bytes] | None = None
) -> None:
    review = host.request("review", draft)
    snapshot = review["snapshot"]
    roles = {p["name"]: p["semantics"]["role"] for p in snapshot["descriptor"]["inputs"]}
    bindings = {}
    sources = []
    inputs = native or {"ligand": _SDF, "autobox_ligand": _SDF, "receptor": _PDB}
    for name, content in inputs.items():
        (item,) = snapshot["inputs"][name]
        digest = hashlib.sha256(content).hexdigest()
        assert item["asset"]["sha256"] == digest
        binding = dict(upload_id=uuid4().hex, sha256=digest, name=name + item["asset"]["suffix"])
        bindings[name] = [binding]
        sources.append(
            dict(
                input=name, ordinal=0, role=roles[name], records=item["item"]["records"], **binding
            )
        )
    job = _submit(host, review)
    settings = Settings(data_dir=env.root.parent / "results", database_url="sqlite://")
    store = LocalArtifactStore(settings.data_dir / "host-results")
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        state = poll(host, job, snapshot, store, remaining_bytes=16 * 1024**2)
        if state["status"] not in {"PENDING", "RUNNING"}:
            break
        time.sleep(0.25)
    else:
        host.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert state["status"] == "COMPLETED" and state["complete"] and not state["error"], state
    run = Run(
        project_id=uuid4().hex,
        environment=env.digest,
        draft={**draft, "inputs": bindings},
        review=review["review"],
        fingerprint=review["fingerprint"],
        snapshot=snapshot,
        sources=sources,
        warnings=[],
        job=job,
        **state,
    )
    (index,) = [i for i, row in enumerate(run.rows) if row["name"] == "pose_records"]
    collection = resolve(settings, run, index)
    rows = page(collection, 0, 100, False, None)["rows"]
    print("Resolved pose records", rows, collection.warnings)
    if native:
        digest = hashlib.sha256(native["receptor"]).hexdigest()
        assert collection.receptors == {digest + ".sdf": native["receptor"]}
        assert not collection.warnings and len(collection.poses["static_poses"]) == 2
        assert [r["source"] for r in rows] == ["first", "second"]
        assert [r["record"] for r in rows] == [1, 2] and len({r["pose"] for r in rows}) == 2
        assert all(r["available"] and r["rank"] == 1 and r["receptor"] == digest for r in rows)
        metric = next(c for c in collection.columns if c.name == "pose_score")
        assert metric.unit is None and metric.ranking == "ascending"
        for row in rows:
            values = row["values"]
            assert math.isfinite(float(values["pose_score"]))
            assert float(values["pose_score"]) == float(values["best_score"])
        assert page(collection, 0, 100, True, None)["rows"] == rows
        with Session() as db:
            for ordinal in (1, 2):
                scene = preview(db, settings, collection, ordinal)
                assert scene["ligand_start"] == 2272 and len(scene["atoms"]) > 2272
                print("Paired scene", ordinal, len(scene["atoms"]), scene["warnings"])
        return
    assert all(r["source"] == "a" for r in rows)
    if draft["settings"]["score_only"]:
        (row,) = rows
        assert not row["available"] and row["warnings"] == ["Score only"]
        assert float(row["values"]["best_score"]) == -5.7 and row["pose"] is None
        assert not collection.poses and not collection.receptors
        return
    columns = {c.name: c for c in collection.columns}
    assert columns["pose_score"].unit == "kcal/mol" and columns["pose_score"].ranking == "ascending"
    assert columns["CNNaffinity"].ranking == columns["CNNscore"].ranking == "descending"
    for block, score in zip(collection.poses["static_poses"], [b"-4", b"-7"], strict=True):
        assert b"<minimizedAffinity>\n" + score + b"\n" in block
    assert not collection.warnings and all(r["available"] for r in rows)
    assert [r["rank"] for r in rows] == [1, 2] and [r["record"] for r in rows] == [1, 2]
    assert len({r["pose"] for r in rows}) == 2
    assert [float(r["values"]["pose_score"]) for r in rows] == [-4, -7]
    assert all(r["policy"] == "static" and r["frame"] == "docking_coordinates" for r in rows)
    digest = hashlib.sha256(_PDB).hexdigest()
    assert all(r["receptor"] == digest for r in rows)
    assert collection.receptors == {digest + ".pdb": _PDB}
    assert page(collection, 0, 100, True, None)["rows"] == rows[:1]
    assert page(collection, 0, 100, False, "pose_score")["rows"] == rows[::-1]


def qualify(env: HostEnvironment) -> None:
    commands = env.root.parent / "commands"
    commands.mkdir()
    spawn = subprocess.Popen

    def isolated(*args: Any, **kwargs: Any) -> subprocess.Popen[bytes]:
        kwargs["env"]["PATH"] = str(commands)
        return spawn(*args, **kwargs)

    with patch("subprocess.Popen", isolated), HostSession(env, timeout=60) as host:
        tools = {t["id"]: t for t in HostCatalogCache().discover(env).tools}

        def upload(content: bytes, suffix: str) -> list[str]:
            data = base64.b64encode(content).decode()
            return [
                host.request(
                    "upload",
                    dict(suffix=suffix, data=data, sha256=hashlib.sha256(content).hexdigest()),
                )["handle"]
            ]

        ligand = upload(_SDF, ".sdf")
        duplicate = upload(_SDF * 2, ".sdf")
        drafts = {}
        for name, inputs, options in [
            (
                "gnina",
                dict(ligand=ligand, autobox_ligand=ligand, receptor=upload(_PDB, ".pdb")),
                dict(no_gpu=True, score_only=False),
            ),
            ("idockya", dict(ligand=ligand, native_ligand=ligand, receptor=ligand), {}),
            (
                "unidock",
                dict(
                    ligand_multisdf=ligand, reference_ligand=ligand, receptor=upload(_PDB, ".pdbqt")
                ),
                dict(batch_size=32),
            ),
        ]:
            tool = tools["docking/" + name]
            _tool(tool)
            draft: Payload = dict(
                tool=tool["id"],
                descriptor=tool["descriptor_fingerprint"],
                inputs=inputs,
                settings=options,
            )
            drafts[name] = draft
            report = host.request("readiness", {"tool": tool["id"], "target": "local"})
            checks = {c["requirement"]["name"]: c["status"] for c in report["checks"]}
            print(name, checks)
            missing = {
                "gnina": ["gnina"],
                "idockya": ["java"],
                "unidock": ["unidock", "unidocktools", "nvidia-smi"],
            }
            assert report["status"] == "blocked" and all(
                checks[k] == "missing" for k in missing[name]
            )
            host.request("validate", draft)
            _deny(host, draft, "local_not_ready")
            port = "ligand_multisdf" if name == "unidock" else "ligand"
            reject(host, {**draft, "inputs": {**inputs, port: duplicate}})
        _fixtures(commands)
        for name, draft in drafts.items():
            report = host.request("readiness", {"tool": draft["tool"], "target": "local"})
            print(name, report["status"])
            if name == "gnina":
                _check(host, env, draft)
                _check(host, env, {**draft, "settings": dict(no_gpu=True, score_only=True)})
            elif name == "unidock" and report["status"] != "ready":
                failures = {
                    c["requirement"]["name"]: c["status"]
                    for c in report["checks"]
                    if c["status"] != "ready"
                }
                assert failures == {"caddforge-unidock-tools": "missing"}, failures
                _deny(host, draft, "local_not_ready")
            else:
                host.request("review", draft)


def native_idockya(env: HostEnvironment) -> None:
    """Exercise binding and publication only. Do not interpret scores as affinity."""
    from rdkit import Chem

    folder = _FIXTURES / "minimization"
    receptor = Chem.MolFromPDBFile(
        str(folder / "1stp-protein-prepared.pdb"), removeHs=False, proximityBonding=False
    )
    native = Chem.MolFromMolFile(str(folder / "1stp-biotin-prepared.mol"), removeHs=False)
    assert receptor.GetNumAtoms() == 2272 and native.GetNumAtoms() == 32

    def entry(mol: Chem.Mol, name: str) -> bytes:
        candidate = Chem.Mol(mol)
        candidate.SetProp("_Name", name)
        return (Chem.MolToMolBlock(candidate) + "$$$$\n").encode()

    raw = {
        "receptor": entry(receptor, "site"),
        "native_ligand": entry(native, "native"),
        "ligand": entry(native, "first") + entry(native, "second"),
    }
    tool = next(t for t in HostCatalogCache().discover(env).tools if t["id"] == "docking/idockya")
    with HostSession(env, timeout=60) as host:

        def upload(content: bytes) -> list[str]:
            return [
                host.request(
                    "upload",
                    dict(
                        data=base64.b64encode(content).decode(),
                        sha256=hashlib.sha256(content).hexdigest(),
                        suffix=".sdf",
                    ),
                )["handle"]
            ]

        inputs = {k: upload(v) for k, v in raw.items()}
        draft: Payload = dict(
            tool=tool["id"],
            descriptor=tool["descriptor_fingerprint"],
            inputs=inputs,
            settings={"num_workers": 1},
        )
        missing = {k: v for k, v in inputs.items() if k != "native_ligand"}
        _deny(host, dict(draft, inputs=missing), "invalid_binding")
        duplicate = upload(entry(native, "first") * 2)
        reject(host, dict(draft, inputs={**inputs, "ligand": duplicate}))
        report = host.request("readiness", {"tool": tool["id"], "target": "local"})
        assert report["status"] == "ready", report
        print(tool["provider"], env.digest, "Java and pyocl ready")
        _check(host, env, draft, raw)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    parser.add_argument("--native-idockya", action="store_true")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        check = native_idockya if args.native_idockya else qualify
        check(HostEnvironment(args.python, Path(root) / "host", args.digest, threads=2))
