"""Verify a reviewed single-segment transformation before native attachment."""

from __future__ import annotations

import hashlib
import io
import json
import math
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numpy as np
from neistra_core.artifacts import ArtifactRecord
from neistra_core.trajectory.framing import _AKMA_PS, _DCD_HEADER, FrameIndex, scan
from neistra_core.trajectory.reader import open_trajectory
from neistra_core.trajectory.topology import read_topology

from .host_adapter import HostError, Payload
from .host_catalog import _fingerprint
from .host_incorporation import _content
from .host_runs import Run, path_for, read
from .host_uploads import UploadBinding, resolve_upload
from .project_service import InvalidProjectOperationError
from .settings import Settings

type Suffix = Literal[".xtc", ".dcd"]

_COLUMNS = (
    ("source_frame", "source frame", None),
    ("output_frame", "output frame", None),
    ("time_ps", "time if known", "ps"),
    ("step", "simulation step if known", None),
)
_OUTPUTS = {
    "output_structure": ("transformed frame zero", "pdb", "structure", "Å", "transformed"),
    "output_trajectory": (
        "transformed frames",
        "same as input trajectory",
        "trajectory",
        "XTC nm or DCD Å",
        "transformed",
    ),
    "atom_map": (
        "ordered atom identities, units, clock and artifact digests",
        "json",
        "artifact",
        None,
        None,
    ),
    "frames": ("zero-based frame map", "csv", "table", None, None),
}
_SELECTION = {
    "output_structure": ("output_structure", "pdb", "structure", "Å", "workflow output"),
    "output_trajectory": ("selected frames", "xtc", "trajectory", "nm", "source"),
    "selection": ("source frames and atoms", "json", "artifact", None, None),
}
_LIMITS = {"selection": 16 * 1024**2, "frames": 16 * 1024**2, "atom_map": 16 * 1024**2}
_INVALID = (
    ValueError,
    TypeError,
    KeyError,
    IndexError,
    AttributeError,
    OverflowError,
    RecursionError,
)


@dataclass(frozen=True, slots=True)
class TrajectoryPair:
    topology: bytes
    segment: bytes
    suffix: Suffix
    source_indices: tuple[int, ...]
    time_source: str
    frames: FrameIndex
    topology_suffix: Literal[".pdb", ".prmtop"] = ".pdb"


def _require(valid: bool) -> None:
    if not valid:
        raise ValueError("Inconsistent trajectory map")


def _records(run: Run, index: int) -> dict[str, ArtifactRecord]:
    _require(run.complete and not run.archived and run.status == "COMPLETED" and run.error is None)
    _require(0 <= index < len(run.rows) and run.rows[index]["name"] == "output_trajectory")
    suffix = run.rows[index]["suffix"]
    _require(suffix in (".xtc", ".dcd"))
    descriptor = run.snapshot["descriptor"]
    result = {}
    selected = any(p["result_path_key"] == "selection" for p in descriptor["outputs"])
    if selected:
        _require(suffix == ".xtc")
    for key, expected in (_SELECTION if selected else _OUTPUTS).items():
        (port,) = [p for p in descriptor["outputs"] if key in (p["name"], p["result_path_key"])]
        _require(
            port["name"] == port["result_path_key"] == key
            and port["required"] is (not (selected and key == "output_trajectory"))
            and port["kind"] == "file"
        )
        spec = port["semantics"]
        _require(
            tuple(
                spec.get(k)
                for k in ("role", "format", "representation", "unit", "coordinate_frame")
            )
            == expected
        )
        if key == "output_trajectory":
            _require(spec["topology_port"] == "output_structure")
        if key == "frames":
            _require(
                tuple((c["name"], c["role"], c.get("unit")) for c in spec["columns"]) == _COLUMNS
            )
        (row,) = [r for r in run.rows if r.get("name") == key]
        _require(row["kind"] == "artifact" and row["available"] is True)
        _require(row["suffix"] == (suffix if key == "output_trajectory" else "." + spec["format"]))
        record = ArtifactRecord(**row["record"])
        _require(0 < record.size <= _LIMITS.get(key, 100 * 1024**2))
        result[key] = record
    return result


def _simulation_ports(run: Run, index: int) -> tuple[str, str]:
    """Resolve the declared topology port without guessing from filenames."""
    _require(
        run.complete
        and not run.archived
        and run.status == "COMPLETED"
        and not run.error
        and bool(run.job)
    )
    _require(0 <= index < len(run.rows))
    row = run.rows[index]
    member = row["member"]
    _require(bool(row["issuance"] and member["pair_id"]) and row["suffix"] in (".xtc", ".dcd"))
    outputs = run.snapshot["descriptor"]["outputs"]
    (trajectory,) = [p for p in outputs if p["result_path_key"] == member["port"]]
    spec = trajectory["semantics"]
    _require(
        spec["representation"] == "trajectory"
        and spec["coordinate_frame"] == "simulation"
        and spec["reusable"] is True
    )
    (topology,) = [p for p in outputs if p["name"] == spec["topology_port"]]
    _require(
        topology["semantics"]["format"] in ("pdb", "prmtop")
        and topology["semantics"]["reusable"] is True
    )
    (manifest,) = [
        p
        for p in outputs
        if (p.get("semantics") or {}).get("role") == "Replica timing and segment boundaries"
        and p["semantics"]["format"] == "json"
    ]
    return topology["result_path_key"], manifest["result_path_key"]


def _simulation_clock(
    info: Payload, suffix: Suffix, count: int
) -> Iterator[tuple[float, int | None]]:
    _require(
        info["trajectory_format"] == suffix[1:]
        and info["time_unit"] == "ps"
        and info["frame_origin"] == 0
        and info["coordinate_unit"] == ("nm" if suffix == ".xtc" else "angstrom")
    )
    end = 0
    last = -math.inf
    stride = info.get("interval_steps")
    parts = info["frame_time_segments"]
    if stride is not None:
        _require(type(stride) is int and stride > 0)
        if "first_step" not in info:
            _require(len(info["step_origins"]) == len(parts))
    else:
        _require("first_step" not in info and "step_origins" not in info)
    for n, part in enumerate(parts):
        begin, stop = part["first_frame"], part["stop_frame"]
        time, interval = part["first_time_ps"], part["interval_ps"]
        _require(
            type(begin) is int
            and type(stop) is int
            and begin == end
            and end < stop <= count
            and all(type(v) in (int, float) and math.isfinite(v) for v in (time, interval))
            and interval > 0
        )
        first = None
        if stride is not None:
            if "first_step" in info:
                _require(type(info["first_step"]) is int)
                first = info["first_step"] + begin * stride
            else:
                first = info["step_origins"][n]
                _require(type(first) is int)
        for i in range(begin, stop):
            value = time + (i - begin) * interval
            _require(math.isfinite(value) and value > last)
            yield value, None if first is None or stride is None else first + (i - begin) * stride
            last = value
        end = stop
    _require(end == count and end > 0)


def _simulation_pair(settings: Settings, run: Run, index: int) -> TrajectoryPair:
    """Use the native player only when its actual file clock agrees with the producer."""
    top_key, manifest_key = _simulation_ports(run, index)
    segment = run.rows[index]
    (top,) = [
        r
        for r in run.rows
        if r.get("member", {}).get("port") == top_key
        and r["member"].get("pair_id") == segment["member"]["pair_id"]
    ]
    (manifest,) = [r for r in run.rows if r["name"] == manifest_key and r["kind"] == "artifact"]
    _require(bool(top["issuance"]) and top["suffix"] in (".pdb", ".prmtop"))
    record = ArtifactRecord(**manifest["record"])
    _require(record.size <= 16 * 1024**2)
    proof = json.loads(_content(settings, record).decode(), object_pairs_hook=_unique)
    _require(
        type(proof["version"]) is int
        and proof["version"] == 1
        and proof["job"] == run.job
        and proof["status"] == run.status
    )
    for row in (top, segment):
        member = proof["members"][row["name"]]
        _require(
            _fingerprint(member) == row["member"]["fingerprint"]
            and member["port"] == row["member"]["port"]
            and member["sha256"] == row["record"]["sha256"]
        )
    info = proof["members"][segment["name"]]
    _require(
        {k: v for k, v in proof["members"][top["name"]].items() if k not in ("port", "sha256")}
        == {k: v for k, v in info.items() if k not in ("port", "sha256")}
    )
    suffix: Suffix = segment["suffix"]
    topology = _content(settings, ArtifactRecord(**top["record"]))
    data = _content(settings, ArtifactRecord(**segment["record"]))
    with tempfile.TemporaryDirectory() as directory:
        pdb = Path(directory) / ("pair" + top["suffix"])
        path = Path(directory) / ("pair" + suffix)
        pdb.write_bytes(topology)
        path.write_bytes(data)
        atom_count = read_topology(pdb).atom_count
        frames = scan(path, atom_count)
    times = frames.times_ps
    if times is None or frames.steps is None:
        raise ValueError("Missing recording clock")
    for i, (expected, step) in enumerate(_simulation_clock(info, suffix, len(times))):
        _require(
            math.isclose(float(times[i]), expected, rel_tol=2e-7, abs_tol=1e-7)
            and (not i or times[i] > times[i - 1])
        )
        _require(step is None or frames.steps[i] == step)
    return TrajectoryPair(
        topology,
        data,
        suffix,
        tuple(range(atom_count)),
        "Verified simulation clock",
        frames,
        top["suffix"],
    )


def has_pair(run: Run, index: int) -> bool:
    """A declaration offers validation. It grants no access to bytes."""
    try:
        if (
            0 <= index < len(run.rows)
            and "member" in run.rows[index]
            and run.rows[index].get("name") != "output_trajectory"
        ):
            _simulation_ports(run, index)
        else:
            _records(run, index)
        return True
    except _INVALID:
        return False


def _inputs(
    settings: Settings, run: Run, suffix: Suffix, *, selection: bool = False
) -> dict[str, bytes]:
    # Avoid a reuse cycle. These prior bytes are already reviewed, and are
    # independently checked below against the current map and native headers.
    from .host_reuse import ResultBinding, reusable

    evidence = run.snapshot["inputs"]
    bindings = run.draft["inputs"]
    required = {"topology", "trajectory"}
    extras = set(evidence) - required
    _require(
        set(evidence) == set(bindings) == required | extras and len(run.sources) == len(evidence)
    )
    if extras:
        # A template can generate an additional ligand file. It cannot change
        # which two files supply the coordinates checked below.
        from .host_tables import _links

        _require(selection and len(extras) == 1)
        (key,) = extras
        (port,) = [p for p in run.snapshot["descriptor"]["inputs"] if p["name"] == key]
        spec = port["semantics"]
        _require(
            port["kind"] == "file"
            and port["required"] is False
            and spec["role"] == "ligand_template"
            and spec["formats"] == ["sdf"]
            and spec.get("paired_group") is None
        )
        (source,) = [s for s in run.sources if s["input"] == key]
        (proof,) = evidence[key]
        (identity,) = proof["item"]["records"]
        _require(
            len(bindings[key]) == 1 and source["role"] == spec["role"] and source["ordinal"] == 0
        )
        _require(
            proof["item"]["format"] == source["format"] == "sdf"
            and proof["asset"]["suffix"] == ".sdf"
        )
        link = _links(run).get(identity)
        _require(link is not None and link["input"] == key and link["ordinal"] == 0)
    pair_ids = set()
    origins: set[str | None] = set()
    result = {}
    issued_pairs = set()
    top = evidence["topology"][0]["asset"]["suffix"]
    _require(top == ".pdb" or (selection and top in (".json", ".prmtop")))
    for key, ext in (("topology", top), ("trajectory", suffix)):
        (port,) = [p for p in run.snapshot["descriptor"]["inputs"] if p["name"] == key]
        spec = port["semantics"]
        _require(
            port["required"] is True
            and port["kind"] == "file"
            and spec["role"] == key
            and spec["paired_group"] == "segment"
            and isinstance(spec["formats"], list)
            and ext[1:] in spec["formats"]
        )
        (binding,) = bindings[key]
        (source,) = [s for s in run.sources if s["input"] == key]
        (proof,) = evidence[key]
        item, asset = proof["item"], proof["asset"]
        pair_ids.add(item["pair_id"])
        _require(isinstance(item["pair_id"], str) and bool(item["pair_id"].strip()))
        _require(
            source["role"] == key
            and type(source["ordinal"]) is int
            and source["ordinal"] == 0
            and item["format"] == source["format"] == ext[1:]
        )
        _require(
            source["records"] == item["records"]
            and isinstance(item["records"], list)
            and len(item["records"]) == 1
            and isinstance(item["records"][0], str)
            and bool(item["records"][0].strip())
            and item.get("prepared") is False
        )
        _require(
            all(source[k] == v for k, v in binding.items())
            and asset["sha256"] == binding["sha256"]
            and asset["suffix"] == ext
        )
        if "upload_id" in binding:
            _require(ext != ".json")
            upload = UploadBinding.model_validate(binding)
            _require(Path(upload.name).suffix.lower() == ext)
            path = resolve_upload(settings, run.project_id, upload)
            limit = min(
                settings.max_structure_file_bytes, settings.max_upload_request_bytes, 100 * 1024**2
            )
            with path.open("rb") as stream:
                data = stream.read(limit + 1)
            _require(len(data) <= limit and hashlib.sha256(data).hexdigest() == upload.sha256)
            origins.add(None)
        else:
            prior = ResultBinding.model_validate(binding)
            origin = read(path_for(settings, run.project_id, prior.run_id))
            _require(
                origin.id != run.id
                and origin.project_id == run.project_id
                and origin.fingerprint == _fingerprint(origin.snapshot)
            )
            _require(reusable(origin, prior.index) == prior)
            row = origin.rows[prior.index]
            if member := row.get("member"):
                _require(
                    row["issuance"] == _fingerprint(asset)
                    and member["fingerprint"] == _fingerprint(asset["producer"]["member"])
                )
                issued_pairs.add(member["pair_id"])
            else:
                _require(
                    ext != ".json"
                    and prior.name == "output_" + ("structure" if key == "topology" else key)
                )
                if key == "trajectory":
                    _require(has_pair(origin, prior.index))
                issued_pairs.add(None)
            data = _content(settings, ArtifactRecord(**origin.rows[prior.index]["record"]))
            origins.add(origin.id)
        _require(len(data) == asset["size"])
        result[key] = data
    _require(len(origins) == len(pair_ids) == 1 and len(issued_pairs) <= 1)
    return result


def _unique(pairs: list[tuple[str, object]]) -> Payload:
    result = dict(pairs)
    _require(len(result) == len(pairs))
    return result


def _pdb(data: bytes) -> list[str]:
    lines = []
    for raw in io.BytesIO(data):
        if raw.startswith((b"ATOM  ", b"HETATM")):
            lines.append(raw.decode("ascii").rstrip("\r\n"))
            _require(len(lines) <= 100_000)
    return lines


def _atoms(source: list[str], output: list[str], records: list[Payload]) -> tuple[int, ...]:
    _require(0 < len(records) == len(output))

    # Segment fallback applies to the entire PDB, not to individual blank sites.
    def segment(lines: list[str]) -> slice:
        if any(line[72:76].strip() for line in lines):
            return slice(72, 76)
        if any(line[21:22].strip() for line in lines):
            return slice(21, 22)
        return slice(0, 0)

    before, after = segment(source), segment(output)
    indices: list[int] = []
    for i, record in enumerate(records):
        j = record["source_index"]
        _require(type(j) is int and 0 <= j < len(source) and (not indices or j > indices[-1]))
        _require(type(record["output_index"]) is int and record["output_index"] == i)
        _require(
            type(record["residue"]) is int and record["output_chain"] == (record["chain"] or "X")
        )
        for line, field, chain in (
            (source[j], before, "chain"),
            (output[i], after, "output_chain"),
        ):
            _require((line[field].strip() if field.stop else "SYSTEM") == record["segment"])
            _require(line[21:22].strip() == record[chain] and int(line[22:26]) == record["residue"])
            _require(
                line[26:27].strip() == record["insertion"]
                and line[17:21].strip() == record["resname"]
            )
            _require(
                line[12:16].strip() == record["atom"] and line[16:17].strip() == record["altloc"]
            )
        _require(source[j][76:78].strip().upper() == output[i][76:78].strip().upper())
        indices.append(j)
    return tuple(indices)


def _clock(mapping: Payload, data: bytes, suffix: Suffix) -> None:
    clock = mapping["clock"]
    # An unknown producer clock cannot be handed to a player that would
    # interpret the binary timestamps as known.
    if suffix == ".xtc":
        _require(
            mapping["time_source"] == "XTC frame"
            and mapping["coordinate_unit"] == "nm"
            and clock == {}
        )
    else:
        _require(
            mapping["time_source"] == "CHARMM DCD header" and mapping["coordinate_unit"] == "Å"
        )
        fields = _DCD_HEADER.unpack_from(data)
        start, stride, delta = fields[3], fields[4], fields[11]
        _require(type(clock["istart"]) is int and type(clock["nsavc"]) is int)
        _require(clock["istart"] == start and clock["nsavc"] == stride and stride > 0)
        _require(
            type(clock["dt"]) in (float, int)
            and clock["dt"] > 0
            and math.isclose(clock["dt"], stride * delta * _AKMA_PS, rel_tol=2e-7)
        )


def _frames(data: bytes, source: FrameIndex, output: FrameIndex) -> None:
    rows = io.BytesIO(data)
    _require(
        rows.readline(128).removesuffix(b"\n").removesuffix(b"\r")
        == b"source_frame,output_frame,time_ps,step"
    )
    n = len(source.offsets)
    _require(len(output.offsets) == n)
    if (
        source.steps is None
        or source.times_ps is None
        or output.steps is None
        or output.times_ps is None
    ):
        raise ValueError("Missing time evidence")
    last = -math.inf
    for i in range(n):
        line = rows.readline(256)
        _require(len(line) < 256)
        a, b, time, step = line.decode("ascii").removesuffix("\n").removesuffix("\r").split(",")
        _require(a == b == str(i) and step == str(source.steps[i]) == str(output.steps[i]))
        value = float(time)
        # Match producer tolerances for the float32 binary trajectory clock.
        _require(math.isfinite(value) and value > last and "_" not in time)
        for times in (source.times_ps, output.times_ps):
            _require(math.isclose(value, float(times[i]), rel_tol=2e-7, abs_tol=1e-7))
            _require(i == 0 or times[i] > times[i - 1])
        if source.timing == "recorded":
            # Distinct XTC steps may be closer than the relative tolerance
            # for large timestamps. Require the same stored float32 value.
            _require(float(np.float32(value)) == source.times_ps[i] == output.times_ps[i])
        last = value
    _require(not rows.read(1))


def _simulation_atoms(data: bytes, output: list[str], indices: list[int]) -> None:
    """Use a full ordered PDB projection only after verifying the retained atom identities."""
    record = json.loads(data.decode(), object_pairs_hook=_unique)
    digest = record.pop("identity_sha256")
    atoms = record["atoms"]
    _require(
        type(record["version"]) is int
        and record["version"] == 1
        and hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest() == digest
        and len(atoms) == len(output)
    )
    for i, (atom, line) in enumerate(zip(atoms, output, strict=True)):
        _require(
            type(atom["index"]) is int
            and atom["index"] == indices[i] == i
            and atom["name"] == line[12:16].strip()
            and atom["element"].upper() == line[76:78].strip().upper()
            and atom["residue_name"] == line[17:21].strip()
            and atom["residue_id"] == line[22:26].strip()
            and atom["chain_id"].strip() == line[21:22].strip()
            and atom["insertion_code"].strip() == line[26:27].strip()
            and not line[16:17].strip()
        )


def _selection_pair(settings: Settings, run: Run, outputs: dict[str, bytes]) -> TrajectoryPair:
    """Check an untransformed selection against its original coordinates and clock."""
    suffix: Suffix = run.snapshot["inputs"]["trajectory"][0]["asset"]["suffix"]
    _require(suffix in (".dcd", ".xtc"))
    inputs = _inputs(settings, run, suffix, selection=True)
    mapping = json.loads(outputs["selection"].decode(), object_pairs_hook=_unique)
    _require(type(mapping["index_base"]) is int and mapping["index_base"] == 0)
    topology, segment = outputs["output_structure"], outputs["output_trajectory"]
    before, after = _pdb(inputs["topology"]), _pdb(topology)
    indices = mapping["source_atoms"]
    _require(isinstance(indices, list) and len(indices) == len(after) > 0)
    evidence = run.snapshot["inputs"]
    top = evidence["topology"][0]["asset"]["suffix"]
    simulation = top == ".json" or (
        top == ".prmtop" and "producer" in evidence["topology"][0]["asset"]
    )
    if simulation:
        _require(
            mapping["source_assets"]
            == {k: [r["asset"]["sha256"] for r in rows] for k, rows in evidence.items()}
        )
        _require(
            mapping["source_producers"]
            == {k: [r["asset"].get("producer") for r in rows] for k, rows in evidence.items()}
        )
    if top != ".pdb":
        if top == ".json":
            _simulation_atoms(inputs["topology"], after, indices)
        else:
            _require(indices == list(range(len(after))))
        before = after
    for i, j in enumerate(indices):
        _require(type(j) is int and 0 <= j < len(before) and (not i or indices[i - 1] < j))
        # Atom, alternate location, residue, chain, insertion and element.
        for field in (
            slice(12, 16),
            slice(16, 17),
            slice(17, 21),
            slice(21, 22),
            slice(22, 27),
            slice(76, 78),
        ):
            _require(before[j][field].strip() == after[i][field].strip())
    frames, times, steps = mapping["source_frames"], mapping["time_ps"], mapping["steps"]
    _require(all(isinstance(values, list) for values in (frames, times, steps)))
    _require(2 <= len(frames) == len(times) == len(steps))
    _require(
        type(mapping["output_structure_frame"]) is int
        and mapping["output_structure_frame"] == frames[0]
    )
    xyz = np.array([[float(line[j : j + 8]) for j in (30, 38, 46)] for line in after])
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        original = root / ("original.prmtop" if top == ".prmtop" else "original.pdb")
        recording = root / ("original" + suffix)
        pdb, xtc = root / "pair.pdb", root / "pair.xtc"
        original.write_bytes(topology if top == ".json" else inputs["topology"])
        recording.write_bytes(inputs["trajectory"])
        pdb.write_bytes(topology)
        xtc.write_bytes(segment)
        with open_trajectory(original, recording) as source, open_trajectory(pdb, xtc) as output:
            _require(
                source.topology.atom_count == len(before)
                and output.topology.atom_count == len(after)
            )
            if top == ".prmtop":
                # Amber may omit author numbers and chain IDs. Require the full
                # ordered projection, including the original residue boundaries.
                for site, projected in zip(
                    source.topology.sites, output.topology.sites, strict=True
                ):
                    _require(
                        (site.name, site.element, site.residue_id)
                        == (projected.name, projected.element, projected.residue_id)
                        and source.topology.residues[site.residue_id - 1].name
                        == output.topology.residues[projected.residue_id - 1].name
                    )
            a, b = source.index, output.index
            _require(len(b.offsets) == len(frames))
            if a.times_ps is None or b.times_ps is None or a.steps is None or b.steps is None:
                raise ValueError("Missing selection clock")
            # Bound the number of isolated decoder requests and decoded coordinates.
            _require(len(frames) <= 4096 and len(frames) * len(before) <= 10_000_000)
            if simulation:
                info = evidence["trajectory"][0]["asset"]["producer"]["member"]
                wanted = set(frames)
                clock = {
                    n: t
                    for n, t in enumerate(_simulation_clock(info, suffix, len(a.offsets)))
                    if n in wanted
                }
            for i, j in enumerate(frames):
                _require(
                    type(j) is int and 0 <= j < len(a.offsets) and (not i or frames[i - 1] < j)
                )
                expected, issued_step = clock[j] if simulation else (float(a.times_ps[j]), None)
                step = a.steps[j] if issued_step is None else issued_step
                _require(type(steps[i]) is int and steps[i] == step == b.steps[i])
                _require(type(times[i]) in (float, int) and math.isfinite(times[i]))
                _require(math.isclose(times[i], expected, rel_tol=2e-7, abs_tol=1e-7))
                _require(
                    float(np.float32(times[i])) == b.times_ps[i]
                    and (not i or b.times_ps[i] > b.times_ps[i - 1])
                )
                if not simulation and suffix == ".xtc":
                    _require(a.times_ps[j] == b.times_ps[i])
                points = output.read(i).xyz
                _require(bool(np.allclose(source.read(j).xyz[indices], points, rtol=0, atol=0.006)))
                if not i:
                    _require(bool(np.allclose(xyz, points, rtol=0, atol=0.006)))
            return TrajectoryPair(
                topology,
                segment,
                ".xtc",
                tuple(indices),
                "Verified simulation clock"
                if simulation
                else "XTC frame"
                if suffix == ".xtc"
                else "CHARMM DCD header",
                b,
            )


def resolve_pair(settings: Settings, run: Run, index: int) -> TrajectoryPair:
    """Read only the retained artifacts, without contacting the producer."""
    try:
        _require(run.fingerprint == _fingerprint(run.snapshot))
        if (
            0 <= index < len(run.rows)
            and "member" in run.rows[index]
            and run.rows[index].get("name") != "output_trajectory"
        ):
            return _simulation_pair(settings, run, index)
        records = _records(run, index)
        suffix: Suffix = run.rows[index]["suffix"]
        outputs = {key: _content(settings, record) for key, record in records.items()}
        if "selection" in outputs:
            return _selection_pair(settings, run, outputs)
        inputs = _inputs(settings, run, suffix)
        mapping = json.loads(outputs.pop("atom_map").decode(), object_pairs_hook=_unique)
        _require(
            type(mapping["version"]) is int
            and mapping["version"] == 1
            and mapping["indices"] == "zero-based"
        )
        _require(type(mapping["source_segment"]) is int and mapping["source_segment"] == 0)
        _require(
            mapping["source_order"]
            == "user-supplied topology order; trajectory stores no atom identities"
        )
        _require(
            mapping["sha256"]
            == {k: hashlib.sha256(v).hexdigest() for k, v in (inputs | outputs).items()}
        )
        topology, segment = outputs["output_structure"], outputs["output_trajectory"]
        source, output = _pdb(inputs["topology"]), _pdb(topology)
        indices = _atoms(source, output, mapping["atoms"])
        with tempfile.TemporaryDirectory() as directory:
            pdb, path = Path(directory) / "pair.pdb", Path(directory) / ("pair" + suffix)
            pdb.write_bytes(inputs["topology"])
            _require(read_topology(pdb).atom_count == len(source))
            path.write_bytes(inputs["trajectory"])
            original = scan(path, len(source))
            _clock(mapping, inputs["trajectory"], suffix)
            pdb.write_bytes(topology)
            path.write_bytes(segment)
            with open_trajectory(pdb, path) as reader:
                _require(reader.topology.atom_count == len(indices))
                _clock(mapping, segment, suffix)
                _frames(outputs["frames"], original, reader.index)
                xyz = np.array([[float(line[j : j + 8]) for j in (30, 38, 46)] for line in output])
                # Native positions are Å. Allow PDB rounding and XTC quantization.
                _require(
                    bool(
                        np.allclose(
                            xyz,
                            reader.read(0).xyz,
                            rtol=0,
                            atol=0.006 if suffix == ".xtc" else 0.001,
                        )
                    )
                )
                return TrajectoryPair(
                    topology, segment, suffix, indices, mapping["time_source"], reader.index
                )
    except (*_INVALID, OSError, InvalidProjectOperationError):
        raise HostError("invalid_trajectory_pair") from None
