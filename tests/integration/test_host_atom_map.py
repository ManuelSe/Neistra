"""An explicit mapping cannot resolve against a name or an earlier revision."""

import hashlib
import json
from pathlib import Path

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_atom_map import check_atom_map
from neistra_api.host_uploads import UploadBinding, _folder, _path
from neistra_api.settings import Settings


@pytest.mark.parametrize(
    "change",
    [
        "",
        "missing",
        "index",
        "serial",
        "bool",
        "stale",
        "duplicate",
        "ambiguous",
        "absent",
        "overflow",
        "range",
        "element",
        "models",
        "reused",
        "multiple",
        "hydrogen",
        "ter",
        "after_end",
    ],
)
def test_map_envelope(tmp_path: Path, change: str) -> None:
    settings = Settings(data_dir=tmp_path, database_url="sqlite://")
    template = (Path(__file__).parents[1] / "fixtures/formats/ethanol.mol").read_bytes() + b"$$$$\n"
    pdb = b"""HETATM    1  C2  LIG A   1       0.000   0.000   0.000  1.00  0.00           C
HETATM    3  C1  LIG A   1       0.000   0.000   0.000  1.00  0.00           C
HETATM   19  O1  LIG A   1       0.000   0.000   0.000  1.00  0.00           O
"""
    if change == "element":
        pdb = pdb.replace(b" C\n", b" N\n")
    if change == "overflow":
        pdb = pdb.replace(b"    3 ", b"    30")
    if change == "multiple":
        template *= 2
    if change == "models":
        pdb = b"MODEL 1\nMODEL 2\n" + pdb
    if change == "after_end":
        pdb = b"ENDMDL\n" + pdb
    if change == "reused":
        pdb += pdb
    if change == "ter":
        pdb += b"TER       1  LIG A   1\n"
    if change == "hydrogen":
        pdb = pdb.replace(b" O\n", b" D\n")
        template = template.replace(b" O   0", b" H   0")
    a, b = hashlib.sha256(pdb).hexdigest(), hashlib.sha256(template).hexdigest()
    staged = {a: pdb, b: template}
    sources: list[Payload] = [
        dict(role="complex", sha256=a),
        dict(role="ligand_template", sha256=b),
    ]
    if change == "ambiguous":
        sources.append(dict(role="ligand", sha256=b))
    payload: Payload = dict(
        complex_sha256=a,
        template_sha256="c" * 64 if change == "stale" else b,
        atom_pairs=[
            dict(complex_atom_serial=1, template_atom_index=1),
            dict(
                complex_atom_serial=999 if change == "absent" else 19,
                template_atom_index=999 if change == "range" else 2,
            ),
            dict(
                complex_atom_serial=1 if change == "serial" else 3,
                template_atom_index=True if change == "bool" else 1 if change == "index" else 0,
            ),
        ],
    )
    data = json.dumps(payload).encode()
    if change == "missing":
        data = b'{"indices":[0,0,0]}'
    if change == "duplicate":
        data = b'{"schema_version":2,"schema_version":1,' + data[1:]
    binding = UploadBinding(
        upload_id="d" * 32, sha256=hashlib.sha256(data).hexdigest(), name="map.json"
    )
    _path(_folder(settings, "p", create=True), binding).write_bytes(data)
    if change not in ("", "hydrogen"):
        with pytest.raises(HostError, match="invalid_ligand_atom_map"):
            check_atom_map(settings, "p", binding, sources, staged)
    else:
        check_atom_map(settings, "p", binding, sources, staged)
