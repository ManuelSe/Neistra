"""Keep verified members distinct even when two frames export identical coordinates."""

import hashlib
import io
import json
from dataclasses import asdict
from pathlib import Path
from uuid import uuid4
from zipfile import ZipFile

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_receipts import portable_runs, restore_runs
from neistra_api.host_representatives import preview, resolve, supported
from neistra_api.host_runs import Run, path_for, read, save
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy.orm import Session

from tests.security.test_host_receipts import _saved

_PDB = b"ATOM      1  CA  ALA A   1      17.000  17.000  17.000  1.00  0.00           C  \nEND\n"


def _case(tmp_path: Path, fault: str = "") -> tuple[Settings, Run]:
    settings, run = _saved(tmp_path)
    store = LocalArtifactStore(tmp_path / "host-results")
    run.rows.clear()
    ports = run.snapshot["descriptor"]["outputs"]
    ports.clear()

    def add(name: str, fmt: str, role: str, data: bytes) -> None:
        spec: Payload = dict(format=fmt, representation="artifact", role=role)
        if fmt == "pdb":
            spec.update(
                representation="structure",
                unit="Å",
                coordinate_frame="workflow output",
                purpose="primary",
            )
        ports.append(dict(name=name, result_path_key=name, semantics=spec))
        run.rows.append(
            dict(
                name=name,
                kind="artifact",
                suffix="." + fmt,
                available=True,
                record=asdict(store.put_bytes(data)),
            )
        )

    archive = io.BytesIO()
    body = _PDB * 2 if fault == "atoms" else _PDB
    rows: list[Payload] = []
    with ZipFile(archive, "w") as bundle:
        for rank, frame in [(1, 4), (2, 1)]:
            member = f"representative-{rank}.pdb"
            rows.append(
                dict(
                    rank=rank,
                    population=2,
                    source_frame=frame,
                    time_ns=3.0 + frame,
                    step=frame + 20,
                    member=member,
                    sha256=hashlib.sha256(body).hexdigest(),
                )
            )
            if fault != "missing" or rank != 2:
                bundle.writestr(member, body)
        if fault == "extra":
            bundle.writestr("extra", body)
    invalid = {
        "rank": 1,
        "population": 3,
        "source_frame": 4,
        "time_ns": 10.0,
        "step": None,
        "member": "../outside.pdb",
        "sha256": "0" * 64,
    }
    if fault in invalid:
        rows[1][fault] = invalid[fault]
    if fault == "nan":
        rows[0]["time_ns"] = float("nan")
    mapping = dict(
        index_base=0,
        source_atoms=[1],
        cluster_atoms=[0, 1],
        representatives=rows,
        ligand_source_atoms=[],
        ligand_source_frame=None,
    )
    raw = json.dumps(mapping).encode()
    if fault == "duplicate":
        raw = b'{"index_base":1,' + raw[1:]
    add(
        "complex_structure", "pdb", "complex_structure", body + b" " if fault == "primary" else body
    )
    add("selection", "json", "representative mapping and population", raw)
    add("representative_files", "zip", "indexed representative structures", archive.getvalue())
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    return settings, run


def test_two_restores_preserve_ranks_and_reported_clocks(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    with Session() as session:
        for _ in range(2):
            assert supported(run, 0) and not supported(run, 1)
            receipt = portable_runs(settings, run.project_id)
            paths = restore_runs(settings, receipt, str(uuid4()), {}, {}, {})
            run = read(paths[0])
            rows, files = resolve(settings, run, 0)
            assert [r["source_frame"] for r in rows] == [4, 1]
            assert [r["time_ns"] for r in rows] == [7, 4]
            assert len(files) == 2 and set(files.values()) == {_PDB}
            assert preview(session, settings, run, 0, 2)["atoms"] == [[17, 17, 17, "C"]]
            with pytest.raises(HostError, match="unknown_representative"):
                preview(session, settings, run, 0, 0)


@pytest.mark.parametrize(
    "fault",
    [
        "primary",
        "rank",
        "population",
        "source_frame",
        "time_ns",
        "step",
        "member",
        "sha256",
        "missing",
        "extra",
        "nan",
        "atoms",
        "duplicate",
    ],
)
def test_refuse_inconsistent_bundle(tmp_path: Path, fault: str) -> None:
    settings, run = _case(tmp_path, fault)
    with pytest.raises(HostError):
        resolve(settings, run, 0)


@pytest.mark.parametrize("fault", ["", "frame", "time", "digest"])
def test_issued_representative_lineage(tmp_path: Path, fault: str) -> None:
    settings, run = _case(tmp_path)
    store = LocalArtifactStore(tmp_path / "host-results")
    record = run.rows[1]["record"]
    mapping = json.loads(store.read_bytes(record["relative_path"]))
    assets = {"trajectory": ["1" * 64]}
    member = dict(
        replica="rep0",
        sampling_semantics="biased",
        source_frame_map=[[0, 5, 10, 2]],
        frame_time_segments=[
            dict(first_frame=0, stop_frame=5, first_time_ps=3000, interval_ps=1000)
        ],
    )
    producer = dict(member=member, job="record", sha256="1" * 64)
    run.snapshot["inputs"] = {"trajectory": [{"asset": {"sha256": "1" * 64, "producer": producer}}]}
    run.fingerprint = _fingerprint(run.snapshot)
    mapping.update(
        source_assets=assets,
        source_producers={"trajectory": [producer]},
        lineage=dict(member, source_atom_map=[[0, 1, 1, 1]], root_job="record", root_inputs=assets),
    )
    for row in mapping["representatives"]:
        row["original_frame"] = 10 + row["source_frame"] * 2
    first = mapping["representatives"][0]
    if fault == "frame":
        first["original_frame"] = 17
    if fault == "time":
        first["time_ns"] = 7.5
    if fault == "digest":
        assets["trajectory"] = ["0" * 64]
    run.rows[1]["record"] = asdict(store.put_bytes(json.dumps(mapping).encode()))
    if fault:
        with pytest.raises(HostError, match="invalid_representative_bundle"):
            resolve(settings, run, 0)
    else:
        rows, _ = resolve(settings, run, 0)
        assert [item["original_frame"] for item in rows] == [18, 12]
