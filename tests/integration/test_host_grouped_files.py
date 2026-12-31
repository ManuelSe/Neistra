"""Grouped files keep their issued identities even when replicas share content."""

import json
from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_monitor import poll
from neistra_api.host_retention import _files
from neistra_api.host_reuse import pair_label, reusable
from neistra_api.host_review import DraftRequest, _capture, _check_pairs
from neistra_api.host_runs import Run, path_for, save
from neistra_api.host_trajectory_map import has_pair, resolve_pair
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy.orm import Session

from tests.scientific.test_trajectory_readers import _trajectory
from tests.support.trajectory_topology import write_topologies


def _case(root: Path, fmt: str = "xtc", fault: str = "") -> tuple[Settings, Run, Mock]:
    settings = Settings(root, "sqlite://")
    host = Mock(capabilities={"grouped-files.v1"})
    host.environment.digest = "e" * 64
    store = LocalArtifactStore(root / "host-results")
    job = uuid4().hex
    tool = "example/record"
    rows: list[Payload] = []
    members: Payload = {}
    status = "COMPLETED"
    top = write_topologies(root)[int(fmt == "dcd")]
    traj = root / ("frames." + fmt)
    _trajectory(traj)
    outputs: list[Payload] = []
    snapshot = dict(descriptor=dict(id=tool, outputs=outputs))

    def port(name: str, **spec: object) -> None:
        outputs.append(dict(name=name, result_path_key=name, semantics=spec, required=True))

    port(
        "topology",
        representation="structure",
        format=top.suffix[1:],
        reusable=True,
        items={"maximum": 2},
    )
    port(
        "trajectory",
        representation="trajectory",
        format=fmt,
        reusable=True,
        items={"maximum": 2},
        coordinate_frame="simulation",
        topology_port="topology",
    )
    port("manifest", role="Replica timing and segment boundaries", format="json")

    for n in range(2):
        for key, file in (("topology", top), ("trajectory", traj)):
            name = f"{key}.{n}"
            record = store.put_bytes(file.read_bytes())
            sha = record.sha256
            member = dict(
                port=key,
                replica=f"rep{n}",
                sha256=sha,
                trajectory_format=fmt,
                frame_origin=0,
                time_unit="ps",
                coordinate_unit="nm" if fmt == "xtc" else "angstrom",
                first_step=100,
                interval_steps=50,
                frame_time_segments=[
                    dict(
                        first_frame=0,
                        stop_frame=3,
                        first_time_ps=0.2,
                        interval_ps=0.11 if fault == "clock" else 0.1,
                    )
                ],
            )
            members[name] = member
            producer = dict(
                tool=tool,
                job=job,
                attempt=None,
                sha256=sha,
                result_path_key=name,
                member=member if fault != "producer" else {**member, "replica": "other"},
            )
            rows.append(
                dict(
                    name=name,
                    kind="artifact",
                    member=member,
                    available=True,
                    asset=dict(
                        handle=uuid4().hex,
                        suffix=file.suffix,
                        size=record.size,
                        sha256=sha,
                        producer=producer,
                    ),
                )
            )
    if fault == "proof":
        members["topology.0"] = {**members["topology.0"], "sha256": "1" * 64}
    proof = store.put_bytes(
        json.dumps(dict(version=1, job=job, status=status, members=members)).encode()
    )
    rows.append(
        dict(
            name="manifest",
            kind="artifact",
            available=True,
            asset=dict(handle=uuid4().hex, suffix=".json", size=proof.size, sha256=proof.sha256),
        )
    )

    def request(name: str, args: Payload) -> Payload:
        assert args["job"] == job
        if name == "status":
            return dict(job=job, status=status)
        if name == "results":
            return dict(status=status, snapshot=snapshot, rows=rows, total=len(rows))
        assert name == "logs"
        raise HostError("invalid_log")

    host.request.side_effect = request
    result = poll(host, job, snapshot, store, remaining_bytes=1024**2)
    run = Run(
        project_id=str(uuid4()),
        job=job,
        environment=host.environment.digest,
        review="test",
        snapshot=snapshot,
        fingerprint=_fingerprint(snapshot),
        draft=dict(inputs={}, tool_id=tool),
        sources=[],
        warnings=[],
        **result,
    )
    save(path_for(settings, run.project_id, run.id), run)
    return settings, run, host


@pytest.mark.parametrize("fmt", ["xtc", "dcd"])
def test_native_simulation_pair(tmp_path: Path, fmt: str) -> None:
    settings, run, _ = _case(tmp_path, fmt)
    assert run.complete and not run.error
    assert len(list(_files(run))) == 5
    assert not has_pair(run, 0) and has_pair(run, 1)
    pair = resolve_pair(settings, run, 1)
    assert pair.topology_suffix == (".pdb" if fmt == "xtc" else ".prmtop")
    assert pair.source_indices == tuple(range(15))
    assert pair.frames.times_ps == pytest.approx([0.2, 0.3, 0.4])
    assert pair.frames.steps is not None and list(pair.frames.steps) == [100, 150, 200]


@pytest.mark.parametrize("fault", ["clock", "proof"])
def test_mismatched_recording_evidence(tmp_path: Path, fault: str) -> None:
    settings, run, _ = _case(tmp_path, fault=fault)
    with pytest.raises(HostError, match="invalid_trajectory_pair"):
        resolve_pair(settings, run, 1)


def test_member_mismatch_refuses_entire_manifest(tmp_path: Path) -> None:
    _, run, _ = _case(tmp_path, fault="producer")
    assert not run.complete and not run.rows and run.error == "invalid_result_producer"


def test_matching_replica_per_ordinal(tmp_path: Path) -> None:
    settings, run, host = _case(tmp_path)
    assert pair_label(run, 0) == pair_label(run, 1) != pair_label(run, 3)
    top, first, other, second = (reusable(run, i) for i in range(4))
    assert top and first and other and second and top.sha256 == other.sha256
    ports: dict[str, Payload] = {
        key: dict(
            role=key,
            paired_group="replica",
            binding="files",
            ordered=True,
            formats=[fmt],
            items={"minimum": 1, "maximum": None},
            records_per_item={"minimum": 1, "maximum": 1},
        )
        for key, fmt in (("topology", "pdb"), ("trajectory", "xtc"))
    }
    draft = DraftRequest(
        tool_id="example/read",
        catalog_digest="d" * 64,
        descriptor_fingerprint="f" * 64,
        expected_revision=0,
        settings={},
        inputs={"topology": [top, other], "trajectory": [first, second]},
    )
    declared = [dict(name=k, semantics=v, required=True) for k, v in ports.items()]
    _check_pairs(declared, draft.inputs)
    with Session() as session:
        host.request.reset_mock()
        args, _, _, _ = _capture(
            session, settings, run.project_id, host, {"spec": {}}, draft, ports
        )
        assert host.request.call_count == 1 and host.request.call_args.args[0] == "results"
        assert len(set(args["inputs"]["trajectory"])) == 2
        draft.inputs["trajectory"] = [second, first]
        with pytest.raises(HostError, match="incompatible_retained_source"):
            _capture(session, settings, run.project_id, host, {"spec": {}}, draft, ports)
        for invalid in ([first], [first, first]):
            draft.inputs["trajectory"] = invalid
            with pytest.raises(HostError, match="invalid_binding"):
                _check_pairs(declared, draft.inputs)


def test_dynamic_table_columns_remain_portable(tmp_path: Path) -> None:
    from neistra_api.host_receipts import portable_runs, restore_runs
    from neistra_api.host_runs import read
    from neistra_api.host_tables import has_table

    from tests.security.test_host_receipts import _saved

    settings, run = _saved(tmp_path)
    row = run.rows[1]
    row.update(name="metrics.1", member={"port": "metrics", "replica": "private-replica"})
    save(path_for(settings, run.project_id, run.id), run)
    (receipt,) = portable_runs(settings, run.project_id)
    assert "private-replica" not in receipt.model_dump_json()
    copy = read(restore_runs(settings, [receipt], str(uuid4()), {}, {}, {})[0])
    assert copy.rows[1]["name"] == "metrics.1" and has_table(copy, 1)
