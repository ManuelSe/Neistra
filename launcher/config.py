"""Per-user preferences and stable installation identity."""

import ipaddress
import json
import os
import re
import tempfile
import tomllib
from pathlib import Path

from neistra_api.store_paths import path_exists, resolve_store

DEFAULTS = {
    "host": "127.0.0.1",
    "port": "9000",
    "open-browser": "true",
    "cert-file": "",
    "key-file": "",
}


def home_dir() -> Path:
    path = Path(os.getenv("NEISTRA_HOME", Path.home() / ".local/share/neistra"))
    if not path.is_absolute():
        raise ValueError("NEISTRA_HOME must be absolute")
    return path.resolve()


def read(path: Path) -> dict[str, str]:
    try:
        obj = json.loads(path.read_text(encoding="utf8"))
    except (ValueError, OSError) as exc:
        raise ValueError(f"Cannot read {path}. Check permissions and JSON syntax.") from exc
    if not isinstance(obj, dict) or not all(isinstance(v, str) for v in obj.values()):
        raise ValueError(f"Expected a JSON object of strings in {path}")
    return obj


def save(path: Path, obj: dict[str, str]) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(json.dumps(obj, indent=2).encode())
        f.flush()
        os.fsync(f.fileno())
    Path(f.name).replace(path)


def version(root: Path) -> str:
    with (root / "pyproject.toml").open("rb") as f:
        return str(tomllib.load(f)["project"]["version"])


def env(name: str) -> str | None:
    return os.getenv("NEISTRA_" + name, os.getenv("MOLWEAVE_" + name))


def validate(key: str, value: str) -> str:
    if key not in DEFAULTS:
        raise ValueError(f"Unknown setting. Choose from {', '.join(DEFAULTS)}")
    if key == "host":
        try:
            return (
                str(ipaddress.ip_address(value.split("%")[0])) if "%" not in value else invalid(key)
            )
        except ValueError:
            if (
                len(value) > 253
                or re.fullmatch("[0-9.]+", value)
                or any(
                    not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", x)
                    for x in value.split(".")
                )
            ):
                return invalid(key)
            return value.lower()
    if key == "port" and not (re.fullmatch("[0-9]{1,5}", value) and 1 <= int(value) <= 65535):
        return invalid(key)
    if key == "open-browser" and value not in ("true", "false"):
        return invalid(key)
    if key.endswith("-file"):
        if not value.strip():
            return invalid(key)
        return str(Path(value).expanduser().resolve())
    return value


def invalid(key: str) -> str:
    raise ValueError(f"Invalid {key}. Run neistra config reset {key} or check environment.")


def preferences(
    home: Path, overrides: dict[str, str], action: list[str] | None = None
) -> dict[str, str]:
    path = home / "config.json"
    saved = read(path) if path_exists(path) else {}
    if action:
        match action:
            case ["set", key, value]:
                saved[key] = validate(key, value)
            case ["reset", key] if key in DEFAULTS:
                saved.pop(key, None)
            case _:
                raise ValueError("Use neistra config set KEY VALUE or neistra config reset KEY")
    for k, v in saved.items():
        validate(k, v)
    if action:
        save(path, saved)
    result = {}
    for k, default in DEFAULTS.items():
        name = k.upper().replace("-", "_")
        entries = [
            ("command", overrides.get(k)),
            ("environment", env(name)),
            ("saved", saved.get(k)),
        ]
        source, value = next(((s, v) for s, v in entries if v is not None), ("default", default))
        result[k] = validate(k, value) if source != "default" else default
        if action is not None:
            print(f"{k} = {result[k] or '(unset)'} ({source})")
    return result


def store(home: Path, source: Path, identity: dict[str, str]) -> tuple[Path, Path]:
    configured = env("DATA_DIR")
    url = env("DATABASE_URL")
    if configured is None:
        if "data" in identity:
            configured = identity["data"]
            if url is None:
                url = identity.get("database")
        else:
            roots = [
                r
                for r in (source / ".molweave", source / ".neistra", home / "data")
                if path_exists(r)
            ]
            if len(roots) > 1:
                raise ValueError(
                    "Set NEISTRA_DATA_DIR to select a store: " + ", ".join(map(str, roots))
                )
            configured = str(roots[0] if roots else home / "data")
    if not configured.strip():
        raise ValueError("NEISTRA_DATA_DIR must not be empty")
    data, db_url = resolve_store(str(source / configured), url)
    if not db_url.startswith("sqlite:///") or not db_url[10:] or "?" in db_url:
        raise ValueError("Set NEISTRA_DATABASE_URL to sqlite:/// followed by a database path")
    db = (source / db_url[10:]).resolve()
    return data, db
