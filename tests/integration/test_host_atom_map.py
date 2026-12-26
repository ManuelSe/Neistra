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
    "change", ["", "missing", "index", "serial", "bool", "stale", "duplicate", "ambiguous"]
)
def test_map_envelope(tmp_path: Path, change: str) -> None:
    settings = Settings(data_dir=tmp_path, database_url="sqlite://")
    sources: list[Payload] = [
        dict(role="complex", sha256="a" * 64),
        dict(role="ligand_template", sha256="b" * 64),
    ]
    if change == "ambiguous":
        sources.append(dict(role="ligand", sha256="b" * 64))
    payload: Payload = dict(
        complex_sha256="a" * 64,
        template_sha256=("c" if change == "stale" else "b") * 64,
        atom_pairs=[
            dict(complex_atom_serial=1, template_atom_index=1),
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
    if change:
        with pytest.raises(HostError, match="invalid_ligand_atom_map"):
            check_atom_map(settings, "p", binding, sources)
    else:
        check_atom_map(settings, "p", binding, sources)
