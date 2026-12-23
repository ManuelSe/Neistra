"""Check actual ZIP64 transfer of a managed recording in a disposable installation."""

import argparse
import hashlib
import json
import struct
import tempfile
import zipfile
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import httpx
import numpy as np

from tests.support.trajectory_large import generate, positions


def qualify(client: httpx.Client, root: Path) -> None:
    dataset = generate(root, frames=36_000)
    assert int(dataset["bytes"]) > 2**32
    t = perf_counter()
    base = "/api/v1/projects"
    pid = client.post(base, json={"name": "Managed ZIP64"}).raise_for_status().json()["id"]
    drafts = f"{base}/{pid}/trajectories/drafts"
    draft = client.post(drafts, json={"expected_revision": 0}).raise_for_status().json()
    active = drafts + "/" + draft["id"]
    for role, name in (("topology", "large.pdb"), ("segment", "large.dcd")):
        with (root / name).open("rb") as src:
            result = client.put(
                active + "/copy/" + role,
                params={"name": name},
                headers={"Content-Length": str((root / name).stat().st_size)},
                content=src,
            )
            result.raise_for_status()
            source = result.json()["sources"][role]
            assert source["mode"] == "copy" and source["sha256"] == dataset[name[6:] + "_sha256"]
    copied = perf_counter()
    client.post(active + "/validate").raise_for_status()
    client.post(active + "/commit").raise_for_status()
    published = perf_counter()
    response = (
        client.post(
            f"{base}/{pid}/archive",
            json={"operation_id": str(uuid4()), "filename_style": "neistra"},
        )
        .raise_for_status()
        .json()
    )
    artifact = response["artifact"]
    assert response["manifest_schema_version"] == 7 and artifact["size"] > 2**32
    exported = perf_counter()
    archive = root / "managed.neistra.zip"
    digest = hashlib.sha256()
    with client.stream("GET", artifact["download_url"]) as stream, archive.open("xb") as out:
        stream.raise_for_status()
        for block in stream.iter_bytes(1024**2):
            digest.update(block)
            out.write(block)
    assert archive.stat().st_size == artifact["size"] and digest.hexdigest() == artifact["sha256"]
    with zipfile.ZipFile(archive) as check:
        assert max(item.file_size for item in check.infolist()) == dataset["bytes"]
    downloaded = perf_counter()
    with archive.open("rb") as data:
        result = client.post(base + "/import-archive", files={"file": (archive.name, data)})
        restored = result.raise_for_status().json()["project"]
    finished = perf_counter()
    assert restored["id"] != pid
    entry = restored["entries"][0]
    recording = entry["trajectory"]
    assert recording["segments"][0]["sha256"] == dataset["dcd_sha256"]
    assert recording["segments"][0]["id"] != source["id"]
    path = f"{base}/{restored['id']}/trajectories/{entry['id']}/frames/35999"
    payload = (
        client.get(
            path, params={"topology": recording["topology"]["id"], "segment": recording["binding"]}
        )
        .raise_for_status()
        .content
    )
    offset = 4 + struct.unpack_from("<I", payload)[0]
    np.testing.assert_array_equal(
        np.frombuffer(payload, dtype="<f4", offset=offset).reshape(-1, 3), positions(35_999)
    )
    print(
        json.dumps(
            dict(
                dataset=dataset,
                archive_bytes=artifact["size"],
                copy_s=copied - t,
                validate_publish_s=published - copied,
                export_s=exported - published,
                download_s=downloaded - exported,
                restore_s=finished - downloaded,
                verified_frame=36000,
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("--url", default="http://127.0.0.1:18742")
    args = parser.parse_args()
    with (
        tempfile.TemporaryDirectory(dir=args.scratch) as tmp,
        httpx.Client(base_url=args.url, timeout=900, trust_env=False) as client,
    ):
        qualify(client, Path(tmp))
