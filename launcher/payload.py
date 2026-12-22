"""Build and verify the standalone source distribution from official releases."""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import re
import shutil
import stat
import subprocess
import tempfile
import tomllib
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO
from urllib.parse import urlsplit

_REPO = "ManuelSe/Neistra"
_API = f"https://api.github.com/repos/{_REPO}"
_MAX_SIZE = 128 * 1024**2
_MAX_EXPANDED = 256 * 1024**2
_MANIFEST = "release.json"
_REQUIRED = {
    "install.sh",
    "install.ps1",
    "README.md",
    "docs/THIRD_PARTY_NOTICES.md",
    "alembic.ini",
    "pyproject.toml",
    "uv.lock",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "apps/web/package.json",
    "apps/web/index.html",
    "apps/web/public/licenses/molstar.txt",
    "apps/web/vite.config.ts",
    "launcher/bootstrap.py",
    "launcher/cli.py",
    "launcher/payload.py",
    "launcher/install.py",
    "launcher/update.py",
    "launcher/storage.py",
    "launcher/runtime.py",
    "launcher/server.py",
    "launcher/supervisor.py",
    "apps/api/src/neistra_api/standalone.py",
    "scripts/configuration.mjs",
    "scripts/dev.mjs",
}
_SOURCE = (
    "apps/api/src/",
    "apps/api/migrations/",
    "apps/web/src/",
    "apps/web/public/",
    "packages/",
    "launcher/",
    "patches/",
)
_GIT_ID = re.compile("[0-9a-f]{40}")


def _allowed(path: str) -> bool:
    if path in _REQUIRED or path in {
        "docs/STANDALONE_RELEASE.md",
        "docs/STANDALONE.md",
        "apps/web/tsconfig.app.json",
        "apps/web/tsconfig.node.json",
        "apps/web/tsconfig.json",
    }:
        return True
    return (
        path.startswith(_SOURCE)
        and "/test/" not in path
        and Path(path).suffix
        in {
            ".ts",
            ".tsx",
            ".css",
            ".json",
            ".py",
            ".mako",
            ".svg",
            ".png",
            ".bin",
            ".cif",
            ".patch",
            ".md",
        }
    )


@dataclass(frozen=True)
class Release:
    version: str
    highlights: str
    commit: str
    digest: str
    size: int

    @property
    def url(self) -> str:
        return f"https://github.com/{_REPO}/releases/download/v{self.version}/{_filename(self.version)}"


def _filename(version: str) -> str:
    return f"neistra-v{version}-application.zip"


def _version(tag: str) -> str:
    if not re.fullmatch(r"v(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", tag):
        raise ValueError("Expected a stable vMAJOR.MINOR.PATCH release.")
    if tuple(map(int, tag[1:].split("."))) < (0, 51, 0):
        raise ValueError("Standalone updates require v0.51.0 or later.")
    return tag[1:]


class _GitHubRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self, req: urllib.request.Request, fp: Any, code: int, msg: str, headers: Any, newurl: str
    ) -> urllib.request.Request | None:
        parsed = urlsplit(newurl)
        if parsed.scheme != "https" or parsed.netloc not in {
            "release-assets.githubusercontent.com",
            "objects.githubusercontent.com",
        }:
            raise RuntimeError("Unexpected release download redirect.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _metadata(path: str) -> dict[str, Any]:
    with urllib.request.build_opener(_GitHubRedirect()).open(_API + path, timeout=20) as response:
        obj = json.loads(response.read(2 * 1024**2))
    if not isinstance(obj, dict):
        raise ValueError("Unexpected response from GitHub.")
    return obj


def discover(requested: str | None) -> Release:
    """Select only published stable versions with an annotated, commit-backed tag."""
    path = "/releases/latest"
    if requested is not None:
        path = "/releases/tags/v" + _version("v" + requested.removeprefix("v"))
    try:
        release = _metadata(path)
        tag = release["tag_name"]
        version = _version(tag)
        if (
            release["draft"] is not False
            or release["prerelease"] is not False
            or not release["published_at"]
            or (requested is not None and tag != "v" + requested.removeprefix("v"))
        ):
            raise ValueError("Unpublished, unstable or unexpected release.")
        ref = _metadata(f"/git/ref/tags/{tag}")["object"]
        if ref["type"] != "tag" or not _GIT_ID.fullmatch(ref["sha"]):
            raise ValueError("Expected an annotated tag.")
        annotated = _metadata("/git/tags/" + ref["sha"])
        target = annotated["object"]
        if (
            annotated["sha"] != ref["sha"]
            or annotated["tag"] != tag
            or target["type"] != "commit"
            or not _GIT_ID.fullmatch(target["sha"])
        ):
            raise ValueError("Tag identity mismatch.")
        (asset,) = [item for item in release["assets"] if item["name"] == _filename(version)]
        if (
            asset["state"] != "uploaded"
            or type(asset["size"]) is not int
            or not 0 < asset["size"] <= _MAX_SIZE
            or not re.fullmatch("sha256:[a-f0-9]{64}", asset["digest"])
        ):
            raise ValueError("Missing or invalid asset information.")
        notes = " ".join((release.get("body") or "").split())
        result = Release(
            version,
            "".join(c for c in notes if c.isprintable())[:500],
            target["sha"],
            asset["digest"][7:],
            asset["size"],
        )
        if asset["browser_download_url"] != result.url:
            raise ValueError("Unexpected asset origin.")
        return result
    except (OSError, http.client.HTTPException) as exc:
        raise RuntimeError(
            "Cannot read GitHub release. Check version, connectivity and API rate limits."
        ) from exc
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        raise RuntimeError("Missing or invalid stable application release, tag or digest.") from exc


def _download(release: Release, output: BinaryIO) -> None:
    with urllib.request.build_opener(_GitHubRedirect()).open(release.url, timeout=60) as response:
        while block := response.read(65536):
            if output.tell() + len(block) > release.size:
                raise ValueError("Asset exceeds advertised size.")
            output.write(block)


def safe_member(path: str) -> bool:
    return (
        len(path) <= 240
        and _allowed(path)
        and all(
            re.fullmatch(r"[A-Za-z0-9_@+-][A-Za-z0-9_@+.-]*", part)
            and not part.endswith(".")
            and part.split(".")[0].upper() not in {"CON", "AUX", "NUL", "PRN"}
            and not re.match(r"(?i)(?:com|lpt)[0-9](?:\.|$)", part)
            for part in path.split("/")
        )
    )


def _validate(archive: zipfile.ZipFile, version: str, commit: str) -> None:
    entries = archive.infolist()
    if len(entries) > 5000 or sum(item.file_size for item in entries) > _MAX_EXPANDED:
        raise ValueError("Oversized application archive.")
    names: set[str] = set()
    for entry in entries:
        path = entry.filename
        if (
            entry.orig_filename != path
            or len(path) > 240
            or stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG)
            or entry.flag_bits & 1
            or (path != _MANIFEST and not safe_member(path))
            or path.casefold() in names
        ):
            raise ValueError("Unexpected, unsafe or duplicate application entry.")
        names.add(path.casefold())
    if not _REQUIRED.issubset(archive.namelist()):
        raise ValueError("Incomplete application payload.")
    files = {
        path: hashlib.sha256(archive.read(path)).hexdigest()
        for path in archive.namelist()
        if path != _MANIFEST
    }
    if (
        json.loads(archive.read(_MANIFEST))
        != {"version": version, "commit": commit, "files": files}
        or tomllib.loads(archive.read("pyproject.toml").decode())["project"]["version"] != version
        or json.loads(archive.read("apps/web/package.json"))["version"] != version
    ):
        raise ValueError("Application version or commit mismatch.")


def extract(release: Release, destination: Path) -> None:
    """Verify the external digest and every entry before writing any application files."""
    try:
        with tempfile.TemporaryFile(dir=destination.parent) as stream:
            _download(release, stream)
            if stream.tell() != release.size:
                raise ValueError("Incomplete application download.")
            stream.seek(0)
            if hashlib.file_digest(stream, "sha256").hexdigest() != release.digest:
                raise ValueError("Application digest mismatch.")
            with zipfile.ZipFile(stream) as archive:
                _validate(archive, release.version, release.commit)
                destination.mkdir(mode=0o700)
                try:
                    for entry in archive.infolist():
                        file = destination / entry.filename
                        file.parent.mkdir(parents=True, exist_ok=True)
                        with archive.open(entry) as source, file.open("xb") as output:
                            shutil.copyfileobj(source, output)
                    (destination / "install.sh").chmod(0o755)
                except BaseException:
                    shutil.rmtree(destination)
                    raise
    except (
        OSError,
        http.client.HTTPException,
        zipfile.BadZipFile,
        KeyError,
        ValueError,
        TypeError,
    ) as exc:
        raise RuntimeError(
            "Could not download or verify application. Check release and disk space."
        ) from exc


def publish(commit: str, directory: Path) -> Path:
    """Create a local asset from immutable tree objects without reading worktree files."""
    if not _GIT_ID.fullmatch(commit):
        raise ValueError("Specify the full commit ID.")

    def git(*args: str) -> bytes:
        return subprocess.check_output(["git", "--no-replace-objects", *args])

    if git("cat-file", "-t", commit) != b"commit\n":
        raise ValueError("Supply a commit object.")
    metadata = tomllib.loads(git("show", commit + ":pyproject.toml").decode())
    version = _version("v" + metadata["project"]["version"])
    directory.mkdir(parents=True, exist_ok=True)
    output = directory / _filename(version)
    with tempfile.TemporaryFile(dir=directory) as buffer:
        with zipfile.ZipFile(buffer, "w") as archive:
            files = {}
            for record in git("ls-tree", "-rz", commit).split(b"\0")[:-1]:
                head, raw = record.split(b"\t", 1)
                path = raw.decode()
                if not _allowed(path):
                    continue
                mode, kind, oid = head.decode().split()
                if mode not in ("100644", "100755") or kind != "blob":
                    raise ValueError(f"Expected a regular file for {path}")
                info = zipfile.ZipInfo(path)
                info.create_system = 3
                info.external_attr = int(mode, 8) << 16
                blob = git("cat-file", "blob", oid)
                files[path] = hashlib.sha256(blob).hexdigest()
                archive.writestr(info, blob, compress_type=zipfile.ZIP_DEFLATED)
            archive.writestr(
                zipfile.ZipInfo(_MANIFEST),
                json.dumps(dict(version=version, commit=commit, files=files)),
            )
        if buffer.tell() > _MAX_SIZE:
            raise ValueError("Application archive exceeds download policy.")
        with zipfile.ZipFile(buffer) as check:
            _validate(check, version, commit)
            if check.testzip():
                raise ValueError("Corrupt application asset.")
        buffer.seek(0)
        with output.open("xb") as dest:
            shutil.copyfileobj(buffer, dest)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=publish.__doc__)
    parser.add_argument("commit")
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(publish(args.commit, args.directory))
