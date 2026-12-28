"""Single-segment attachment must agree with both retained and source evidence."""

import hashlib
import json
from dataclasses import asdict
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_reuse import reusable
from neistra_api.host_runs import Run, path_for, save
from neistra_api.host_trajectory_map import has_pair, resolve_pair
from neistra_api.host_uploads import UploadBinding, _folder, _path
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.scientific.test_trajectory_readers import _trajectory

_PDB = b"""ATOM      1  CA  ALA A   1     -10.000   0.000   0.000  1.00  0.00           C
ATOM      2  CB  ALA A   1       0.000   0.000   0.000  1.00  0.00           C
END
"""
_FRAMES = b"source_frame,output_frame,time_ps,step\r\n0,0,0.2,100\r\n1,1,0.3,150\r\n2,2,0.4,200\r\n"


def _case(tmp_path: Path, fmt: str = "xtc", issue: str = "") -> tuple[Settings, Run]:
    settings = Settings(data_dir=tmp_path, database_url="sqlite://")
    project = "project"
    store = LocalArtifactStore(tmp_path / "host-results")
    path = tmp_path / f"segment.{fmt}"
    _trajectory(path, particles=2, periodic=False)
    segment = path.read_bytes()
    source = _PDB.replace(b" CA ", b" XX ") if issue == "source_identity" else _PDB
    output = _PDB.replace(b" CA ", b" XX ") if issue == "output_identity" else _PDB
    if issue == "output_element":
        output = output.replace(b" C\n", b" O\n", 1)
        assert output != source
    if issue == "xyz":
        output = output.replace(b"-10.000", b"-11.000")
    frames = _FRAMES
    if issue == "time":
        frames = frames.replace(b"0.3", b"0.31")
    if issue == "adjacent":
        frames = frames.replace(b"0.3", b"0.30000005")
    if issue == "step":
        frames = frames.replace(b"150", b"151")
    if issue == "ordinal":
        frames = frames.replace(b"2,2", b"2,1")
    files = dict(
        topology=source,
        trajectory=segment,
        output_structure=output,
        output_trajectory=segment,
        frames=frames,
    )
    digests = {key: hashlib.sha256(value).hexdigest() for key, value in files.items()}
    sources, inputs = [], []
    evidence: Payload = {}
    bindings: Payload = {}
    for key, kind in (("topology", "pdb"), ("trajectory", fmt)):
        upload = UploadBinding(upload_id="f" * 32, name=f"input.{kind}", sha256=digests[key])
        _path(_folder(settings, project, create=True), upload).write_bytes(files[key])
        bindings[key] = [upload.model_dump()]
        inputs.append(
            dict(
                name=key,
                kind="file",
                required=True,
                semantics=dict(role=key, formats=[kind], paired_group="segment"),
            )
        )
        sources.append(
            dict(input=key, role=key, ordinal=0, format=kind, records=[key], **upload.model_dump())
        )
        evidence[key] = [
            dict(
                item=dict(format=kind, records=[key], pair_id="one", prepared=False),
                asset=dict(sha256=digests[key], suffix=f".{kind}", size=len(files[key])),
            )
        ]
    if issue == "digest":
        digests["frames"] = "f" * 64
    atoms = [
        dict(
            segment="A",
            chain="A",
            residue=1,
            insertion="",
            resname="ALA",
            atom=name,
            altloc="",
            output_chain="A",
            source_index=i,
            output_index=i,
        )
        for i, name in enumerate(("CA", "CB"))
    ]
    if issue == "index":
        atoms[0]["source_index"] = True
    clock = dict(istart=100, nsavc=50, dt=0.1 if issue != "clock" else 0.11) if fmt == "dcd" else {}
    mapping = dict(
        version=1,
        indices="zero-based",
        atoms=atoms,
        source_segment=0,
        source_order="user-supplied topology order; trajectory stores no atom identities",
        time_source="CHARMM DCD header" if clock else "XTC frame",
        clock=clock,
        coordinate_unit="Å" if clock else "nm",
        sha256=digests,
    )
    if issue == "unknown":
        mapping["time_source"] = "unknown"
    files["atom_map"] = json.dumps(mapping).encode()
    outputs, rows = [], []
    for key, ext, role, representation in (
        ("output_structure", "pdb", "transformed frame zero", "structure"),
        ("output_trajectory", fmt, "transformed frames", "trajectory"),
        (
            "atom_map",
            "json",
            "ordered atom identities, units, clock and artifact digests",
            "artifact",
        ),
        ("frames", "csv", "zero-based frame map", "table"),
    ):
        spec: Payload = dict(role=role, format=ext, representation=representation)
        if ext == "pdb":
            spec.update(coordinate_frame="transformed", unit="Å")
        elif ext == fmt:
            spec.update(
                format="same as input trajectory",
                coordinate_frame="transformed",
                unit="XTC nm or DCD Å",
                topology_port="output_structure",
            )
        elif ext == "csv":
            spec["columns"] = [
                dict(name="source_frame", role="source frame"),
                dict(name="output_frame", role="output frame"),
                dict(name="time_ps", role="time if known", unit="ps"),
                dict(name="step", role="simulation step if known"),
            ]
        outputs.append(
            dict(name=key, result_path_key=key, kind="file", required=True, semantics=spec)
        )
        rows.append(
            dict(
                name=key,
                kind="artifact",
                suffix=f".{ext}",
                available=True,
                record=asdict(store.put_bytes(files[key])),
            )
        )
    snapshot = dict(inputs=evidence, descriptor=dict(inputs=inputs, outputs=outputs))
    return settings, Run(
        project_id=project,
        environment="a" * 64,
        review="b" * 32,
        draft=dict(inputs=bindings),
        fingerprint=_fingerprint(snapshot),
        snapshot=snapshot,
        sources=sources,
        warnings=[],
        rows=rows,
        status="COMPLETED",
        complete=True,
    )


@pytest.mark.parametrize("fmt", ["xtc", "dcd"])
def test_nonzero_transformed_pair(tmp_path: Path, fmt: str) -> None:
    settings, run = _case(tmp_path, fmt)
    assert [has_pair(run, i) for i in range(4)] == [False, True, False, False]
    pair = resolve_pair(settings, run, 1)
    assert pair.topology == _PDB and pair.segment == (tmp_path / f"segment.{fmt}").read_bytes()
    assert pair.source_indices == (0, 1) and pair.suffix == "." + fmt
    assert pair.frames.steps is not None and list(pair.frames.steps) == [100, 150, 200]
    assert pair.frames.times_ps == pytest.approx([0.2, 0.3, 0.4])


@pytest.mark.parametrize(
    "issue",
    [
        "source_identity",
        "output_identity",
        "output_element",
        "index",
        "ordinal",
        "digest",
        "time",
        "step",
        "adjacent",
        "unknown",
        "clock",
        "xyz",
    ],
)
def test_contradictory_pair(tmp_path: Path, issue: str) -> None:
    settings, run = _case(tmp_path, "dcd" if issue == "clock" else "xtc", issue)
    with pytest.raises(HostError, match="invalid_trajectory_pair"):
        resolve_pair(settings, run, 1)


def test_declared_pair_and_review_required(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    outputs = run.snapshot["descriptor"]["outputs"]
    for port, field in ((0, "role"), (1, "topology_port"), (2, "role"), (3, "role")):
        spec = outputs[port]["semantics"]
        old = spec[field]
        spec[field] = "other"
        assert not has_pair(run, 1)
        spec[field] = old
    run.snapshot["inputs"]["trajectory"][0]["item"]["pair_id"] = "other"
    run.fingerprint = _fingerprint(run.snapshot)
    with pytest.raises(HostError, match="invalid_trajectory_pair"):
        resolve_pair(settings, run, 1)


def test_prior_pair_bound_to_same_project(tmp_path: Path) -> None:
    settings, run = _case(tmp_path)
    save(path_for(settings, run.project_id, run.id), run)
    child = run.model_copy(deep=True, update={"id": "d" * 32})
    for index, key in enumerate(("topology", "trajectory")):
        item = reusable(run, index)
        assert item
        child.draft["inputs"][key] = [item.model_dump()]
        child.sources[index].pop("upload_id")
        child.sources[index].update(item.model_dump())
    assert resolve_pair(settings, child, 1).source_indices == (0, 1)
    child.project_id = "other"
    with pytest.raises(HostError):
        resolve_pair(settings, child, 1)


@pytest.mark.parametrize(
    "issue",
    [
        "",
        "source_identity",
        "xyz",
        "step",
        "time",
        "duplicate",
        "frame",
        "template",
        "wrong_template",
        "paired_template",
    ],
)
def test_selected_frames_match_native_source(tmp_path: Path, issue: str) -> None:
    settings, run = _case(tmp_path, issue=issue)
    selection = dict(
        index_base=0,
        source_atoms=[0, 1],
        source_frames=[0, 1, 2],
        output_structure_frame=0 if issue != "frame" else 1,
        time_ps=[0.2, 0.31 if issue == "time" else 0.3, 0.4],
        steps=[100, 151 if issue == "step" else 150, 200],
    )
    if issue == "duplicate":
        selection["source_atoms"] = [0, 0]
    store = LocalArtifactStore(tmp_path / "host-results")
    run.rows = run.rows[:3]
    run.rows[2].update(
        name="selection", record=asdict(store.put_bytes(json.dumps(selection).encode()))
    )
    ports = run.snapshot["descriptor"]["outputs"]
    del ports[3:]
    ports[0]["semantics"].update(role="output_structure", coordinate_frame="workflow output")
    ports[1]["required"] = False
    ports[1]["semantics"].update(
        role="selected frames", coordinate_frame="source", format="xtc", unit="nm"
    )
    ports[2].update(name="selection", result_path_key="selection")
    ports[2]["semantics"]["role"] = "source frames and atoms"
    if issue.endswith("template"):
        key = "ligand_template"
        asset = dict(sha256="b" * 64, suffix=".sdf")
        upload = dict(upload_id="d" * 32, name="template.sdf", sha256=asset["sha256"])
        spec = dict(
            role=key,
            formats=["sdf"],
            paired_group="segment" if issue == "paired_template" else None,
        )
        run.snapshot["descriptor"]["inputs"].append(
            dict(name=key, kind="file", required=False, semantics=spec)
        )
        run.snapshot["inputs"][key] = [dict(item=dict(format="sdf", records=[key]), asset=asset)]
        run.draft["inputs"][key] = [upload]
        run.sources.append(
            dict(input=key, role=key, ordinal=0, records=[key], format="sdf", **upload)
        )
        if issue == "wrong_template":
            asset["sha256"] = "c" * 64
    run.fingerprint = _fingerprint(run.snapshot)
    assert has_pair(run, 1)
    if issue and issue != "template":
        with pytest.raises(HostError, match="invalid_trajectory_pair"):
            resolve_pair(settings, run, 1)
    else:
        pair = resolve_pair(settings, run, 1)
        assert pair.source_indices == (0, 1)
        assert pair.frames.times_ps == pytest.approx([0.2, 0.3, 0.4])
