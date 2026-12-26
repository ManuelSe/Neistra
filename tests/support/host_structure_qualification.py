"""Verify installed structure repair and trajectory processing on synthetic inputs."""

import argparse
import hashlib
import io
import json
import time
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import numpy as np
from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache
from neistra_api.host_monitor import poll
from neistra_api.host_review import DraftRequest, _upload, _verify
from neistra_api.host_runs import Run
from neistra_api.host_trajectory_map import resolve_pair
from neistra_api.host_uploads import UploadBinding, _folder, _path
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.support.host_classifier_qualification import _submit
from tests.support.host_table_qualification import _rows


def _atom(
    i: int, name: str, residue: str, chain: str, number: int, x: float, y: float, z: float
) -> str:
    return (
        f"ATOM  {i:5}  {name:3} {residue:3} {chain}{number:4}    "
        f"{x:8.3f}{y:8.3f}{z:8.3f}  1.00  0.00          {name[0]:>2}\n"
    )


def _sample(folder: Path, fmt: str) -> dict[str, Path]:
    topology = folder / "topology.pdb"
    topology.write_text(
        "".join(_atom(i, "CA", "ALA", chain, 1, i * 2, 0, 0) for i, chain in enumerate("ABC", 1))
        + "END\n"
    )
    trajectory = folder / ("trajectory." + fmt)
    mda = import_module("MDAnalysis")
    universe = mda.Universe(str(topology))
    options = dict(dt=0.5, istart=1250, nsavc=250) if fmt == "dcd" else {}
    with mda.Writer(str(trajectory), 3, **options) as writer:
        for i, t in enumerate([12.5, 12.75, 13.5]):
            universe.atoms.positions = [[2, 0, i], [4, 0, i], [6, 0, i]]
            universe.dimensions = [20, 20, 20, 90, 90, 90]
            universe.trajectory.ts.time = t
            universe.trajectory.ts.data["step"] = 100 + i * 20
            writer.write(universe.atoms)
    return dict(topology=topology, trajectory=trajectory)


def _repair(folder: Path) -> dict[str, Path]:
    structure = folder / "structure.pdb"
    atoms = [
        ("CH3", -2.0, 0.0, 0.0),
        ("C", -0.7, 0.0, 0.0),
        ("O", -0.1, 1.1, 0.0),
        ("N", 0.0, 0.0, 0.0),
        ("CA", 1.4, 0.0, 0.0),
        ("C", 2.0, 1.4, 0.0),
        ("O", 1.3, 2.4, 0.0),
        ("CB", 2.0, -1.0, 1.0),
        ("HXT", 2.9, 1.5, 0.0),
    ]
    structure.write_text(
        "".join(
            _atom(i, name, "ACE" if i <= 3 else "ALA", "A", 1 if i <= 3 else 2, x, y, z)
            for i, (name, x, y, z) in enumerate(atoms, 1)
        )
        + "TER\nCONECT    6    9\nCONECT    9    6\nEND\n"
    )
    return dict(structure=structure)


def _execute(
    host: HostSession,
    env: HostEnvironment,
    catalog_digest: str,
    tool: Payload,
    paths: dict[str, Path],
    options: Payload,
) -> dict[str, bytes]:
    roles = {p["name"]: p["semantics"]["role"] for p in tool["inputs"]}
    settings = Settings(data_dir=env.root.parent, database_url="sqlite://")
    project_id = uuid4().hex
    folder = _folder(settings, project_id, create=True)
    bindings = {}
    expected = {}
    handles = {}
    sources: list[Payload] = []
    for name, path in paths.items():
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        asset = _upload(host, io.BytesIO(raw), len(raw), path.suffix, digest)
        binding = dict(upload_id=uuid4().hex, sha256=digest, name=path.name)
        upload = _path(folder, UploadBinding.model_validate(binding))
        upload.touch(mode=0o600, exist_ok=False)
        upload.write_bytes(raw)
        bindings[name] = [binding]
        handles[name] = [asset["handle"]]
        expected[name] = [{"asset": asset}]
        sources.append(dict(input=name, role=roles[name], ordinal=0, **binding))
    draft: Payload = dict(
        tool=tool["id"], descriptor=tool["descriptor_fingerprint"], inputs=handles, settings=options
    )
    invalid = draft.copy()
    if "structure" in paths:
        invalid["settings"] = {"forcefields": ["/tmp/custom.xml"]}
    else:
        raw = b"".join(paths["topology"].read_bytes().splitlines(keepends=True)[:2]) + b"END\n"
        wrong = _upload(host, io.BytesIO(raw), len(raw), ".pdb", hashlib.sha256(raw).hexdigest())
        invalid["inputs"] = {**handles, "topology": [wrong["handle"]]}
    try:
        host.request("review", invalid)
    except HostError as error:
        assert error.code == ("validation_failed" if "structure" in paths else "invalid_binding"), (
            error.code
        )
    else:
        raise AssertionError("Invalid review accepted")
    review = host.request("review", draft)
    _verify(review, tool, sources, expected)
    job = _submit(host, review)
    store = LocalArtifactStore(env.root.parent / "host-results")
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        result = poll(host, job, review["snapshot"], store, remaining_bytes=16 * 1024**2)
        if result["status"] not in ("PENDING", "RUNNING"):
            break
        time.sleep(0.25)
    else:
        host.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert result["status"] == "COMPLETED" and result["complete"] and not result["error"], result
    run = Run(
        project_id=project_id,
        environment=env.digest,
        draft=DraftRequest.model_validate(
            dict(
                tool_id=tool["id"],
                expected_revision=0,
                catalog_digest=catalog_digest,
                descriptor_fingerprint=tool["descriptor_fingerprint"],
                settings=options,
                inputs=bindings,
            )
        ).model_dump(),
        sources=sources,
        warnings=[],
        fingerprint=review["fingerprint"],
        review=review["review"],
        snapshot=review["snapshot"],
        job=job,
        **result,
    )
    files = {}
    for row in run.rows:
        if record := row.get("record"):
            data = store.read_bytes(record["relative_path"])
            assert hashlib.sha256(data).hexdigest() == record["sha256"]
            files[row["name"]] = data
    if "representative_files" in files:
        from neistra_api.host_representatives import resolve

        primary = next(i for i, r in enumerate(run.rows) if r["name"] == "complex_structure")
        rows, members = resolve(settings, run, primary)
        assert rows == json.loads(files["selection"])["representatives"]
        assert members[rows[0]["member"]] == files["complex_structure"]
    if "output_trajectory" in files:
        (index,) = [i for i, r in enumerate(run.rows) if r["name"] == "output_trajectory"]
        pair = resolve_pair(settings, run, index)
        assert pair.source_indices == (0, 2) and pair.suffix == (
            ".xtc" if "selection" in files else paths["trajectory"].suffix
        )
        assert (
            pair.topology == files["output_structure"]
            and pair.segment == files["output_trajectory"]
        )
    print(tool["id"], list(files))
    return files


def _check_frames(paths: dict[str, Path], files: dict[str, bytes], fmt: str) -> None:
    mapping = json.loads(files["atom_map"])
    assert mapping["coordinate_unit"] == ("nm" if fmt == "xtc" else "Å")
    assert mapping["indices"] == "zero-based"
    assert [
        (a["chain"], a["source_index"], a["output_index"], a["atom"]) for a in mapping["atoms"]
    ] == [("A", 0, 0, "CA"), ("C", 2, 1, "CA")]
    artifacts = {k: p.read_bytes() for k, p in paths.items()}
    artifacts.update({k: files[k] for k in ("frames", "output_structure", "output_trajectory")})
    assert mapping["sha256"] == {k: hashlib.sha256(v).hexdigest() for k, v in artifacts.items()}
    frames = _rows(files["frames"])
    expected = [2.5, 3.0, 3.5] if fmt == "dcd" else [12.5, 12.75, 13.5]
    steps = [1250, 1500, 1750] if fmt == "dcd" else [100, 120, 140]
    assert [int(row["step"]) for row in frames] == steps
    assert all(r["source_frame"] == r["output_frame"] == str(i) for i, r in enumerate(frames))
    # DCD header timing and trajectory positions pass through float32 storage.
    np.testing.assert_allclose([float(r["time_ps"]) for r in frames], expected, rtol=2e-7)
    top = paths["topology"].with_name("out.pdb")
    out = top.with_suffix("." + fmt)
    top.write_bytes(files["output_structure"])
    out.write_bytes(files["output_trajectory"])
    result = import_module("MDAnalysis").Universe(str(top), str(out))
    assert list(result.atoms.chainIDs) == ["A", "C"]
    with result.trajectory as reader:
        for ts, t in zip(reader, expected, strict=True):
            np.testing.assert_allclose(ts.time, t, rtol=2e-7)
            np.testing.assert_allclose(
                ts.positions, [[8, 10, 10], [12, 10, 10]], rtol=0, atol=0.001
            )
    print(fmt, expected, "ps", steps)


def _check_repair(source: bytes, files: dict[str, bytes]) -> None:
    states = json.loads(files["protein_states"])
    links = json.loads(files["protein_links"])
    normalization = json.loads(files["normalization"])
    output = files["output_pdb"]
    assert json.loads(files["atom_aliases"])["aliases"] == []
    assert normalization["source_sha256"] == hashlib.sha256(source).hexdigest()
    assert states["output_sha256"] == hashlib.sha256(output).hexdigest()
    assert states["policy"] == "assign" and states["source_sha256"] == links["source_sha256"]
    assert links["links"] == []
    treatment = normalization["normalization"]["terminal_treatment"]
    assert treatment["effective_policy"] == "cap" and treatment["validation"] == "passed"
    assert treatment["removed_atoms"] == [{"residue": "A:2", "atom": "HXT"}]
    assert [c["cap"] for c in treatment["caps"]] == ["NME"]

    def heavy(raw: bytes) -> dict[bytes, bytes]:
        return {
            r[12:27]: r[30:54] + r[76:78]
            for r in raw.splitlines()
            if r.startswith((b"ATOM  ", b"HETATM")) and r[76:78].strip() != b"H"
        }

    assert len(heavy(source)) == 8 and heavy(source).items() <= heavy(output).items()
    app = import_module("openmm.app")
    topology = app.PDBFile(io.StringIO(output.decode())).topology
    assert [r.name for r in topology.residues()] == ["ACE", "ALA", "NME"]
    system = app.ForceField("amber14-all.xml").createSystem(topology, nonbondedMethod=app.NoCutoff)
    assert system.getNumParticles() == topology.getNumAtoms()


def qualify(env: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(env)
    tools = {t["id"]: t for t in catalog.tools}
    folder = env.root.parent
    with HostSession(env, timeout=60) as host:
        for fmt in ("xtc", "dcd"):
            paths = _sample(folder, fmt)
            files = _execute(
                host,
                env,
                catalog.digest,
                tools["md/center-and-align"],
                paths,
                dict(keep_selection="index 0 2", unwrap=False, wrap=False),
            )
            _check_frames(paths, files, fmt)
        paths = _repair(folder)
        files = _execute(
            host,
            env,
            catalog.digest,
            tools["md/fix-structure"],
            paths,
            dict(
                forcefields=["amber14-all.xml"], termini_policy="cap", protonation_policy="assign"
            ),
        )
        _check_repair(paths["structure"].read_bytes(), files)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify(HostEnvironment(args.python, Path(root) / "host", args.digest, threads=1))
