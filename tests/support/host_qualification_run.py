"""Bounded installed-producer probes using a private, disposable workspace."""

import argparse
import base64
import hashlib
import time
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache


def main(probe: Callable[[HostEnvironment, Payload], None], *ids: str) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        environment = HostEnvironment(args.python, Path(root), args.digest)
        catalog = HostCatalogCache().discover(environment)
        print(environment.digest, catalog.protocol)
        for name in ids:
            tool = next(t for t in catalog.tools if t["id"] == name)
            print(name, tool["provider"])
            assert not any(tool["blockers"].values())
            probe(environment, tool)


def reject(session: HostSession, draft: Payload, location: list[str | int] | None = None) -> None:
    try:
        session.request("validate", draft)
    except HostError as error:
        assert error.fields, error.code
        if location:
            assert any(f["loc"] == location for f in error.fields), error.fields
    else:
        raise AssertionError("Invalid inputs accepted")


def _download(session: HostSession, asset: Payload) -> bytes:
    assert 0 < asset["size"] <= 16 * 1024**2
    buf = bytearray()
    while len(buf) < asset["size"]:
        chunk = session.request(
            "download", {"handle": asset["handle"], "offset": len(buf), "limit": 262144}
        )
        assert chunk["offset"] == len(buf)
        data = base64.b64decode(chunk["data"], validate=True)
        assert 0 < len(data) <= 262144
        buf.extend(data)
    assert len(buf) == asset["size"] and hashlib.sha256(buf).hexdigest() == asset["sha256"]
    return bytes(buf)


def run(environment: HostEnvironment, review: Payload, *, failed: bool = False) -> dict[str, bytes]:
    with HostSession(environment, timeout=60) as session:
        job = session.request(
            "submit",
            {"review": review["review"], "fingerprint": review["fingerprint"], "key": uuid4().hex},
        )["job"]
    with HostSession(environment, timeout=60) as session:
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            state = session.request("status", {"job": job})["status"]
            if state in ("COMPLETED", "FAILED", "CANCELLED"):
                break
            time.sleep(1)
        else:
            session.request("cancel", {"job": job})
            raise TimeoutError(job)
        assert state == ("FAILED" if failed else "COMPLETED"), state
        page = session.request("results", {"job": job})
        assert page["snapshot"] == review["snapshot"] and page["status"] == state
        assert len(page["rows"]) == page["total"]
        return {
            r["name"]: _download(session, r["asset"]) for r in page["rows"] if r.get("available")
        }
