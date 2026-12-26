from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

from neistra_core.configuration import environment_string, environment_value

from .store_paths import resolve_store as resolve_paths


@dataclass(frozen=True, slots=True)
class Settings:
    data_dir: Path
    database_url: str
    cors_origins: tuple[str, ...] = ("http://127.0.0.1:5173", "http://localhost:5173")
    auto_create_schema: bool = False
    enable_test_routes: bool = False
    max_structure_file_bytes: int = 100 * 1024 * 1024
    max_upload_request_bytes: int = 500 * 1024 * 1024
    max_archive_upload_bytes: int = 500 * 1024 * 1024
    max_archive_uncompressed_bytes: int = 1024 * 1024 * 1024
    max_archive_members: int = 10_000
    max_archive_compression_ratio: float = 100.0
    atom_warning_limit: int = 250_000
    atom_hard_limit: int = 1_000_000
    job_plugin_allowlist: tuple[str, ...] = (
        "molweave.demo",
        "molweave.minimization",
        "neistra.ligand_properties",
    )
    job_plugin_targets: tuple[str, ...] = (
        "neistra_demo_plugin.plugin:plugin",
        "neistra_core.minimization.plugin:plugin",
        "neistra_api.ligand_property_plugin:plugin",
    )
    job_worker_poll_seconds: float = 0.1
    job_worker_health_port: int | None = None
    edit_preview_timeout_seconds: float = 30.0
    edit_compute_timeout_seconds: float = 300.0
    edit_worker_max_rss_bytes: int = 4 * 1024**3
    edit_cleanup_grace_seconds: float = 2.0
    trajectory_root: Path | None = None
    # Assigned by the launcher only. Generic ASGI deployments need operator proof.
    standalone_origin: str | None = None
    local_settings: bool = False
    environment_policy: Path | None = None
    micromamba: Path | None = None

    @classmethod
    def from_env(cls) -> Settings:
        data_dir, database_url = resolve_store()
        allowlist = csv_setting(
            "JOB_PLUGIN_ALLOWLIST", "molweave.demo,molweave.minimization,neistra.ligand_properties"
        )
        default_targets = (
            "neistra_demo_plugin.plugin:plugin,neistra_core.minimization.plugin:plugin"
        )
        if "neistra.ligand_properties" in allowlist:
            default_targets += ",neistra_api.ligand_property_plugin:plugin"
        policy = environment_string("ENVIRONMENT_POLICY", "").strip()
        micromamba = environment_string("MICROMAMBA", "").strip()
        root = environment_string("TRAJECTORY_ROOT", "").strip()
        if root and not Path(root).is_absolute():
            raise ValueError("NEISTRA_TRAJECTORY_ROOT must be an absolute directory")
        return cls(
            trajectory_root=Path(root) if root else None,
            environment_policy=Path(policy) if policy else None,
            micromamba=Path(micromamba) if micromamba else None,
            data_dir=data_dir,
            database_url=database_url,
            auto_create_schema=boolean_setting("AUTO_CREATE_SCHEMA"),
            enable_test_routes=boolean_setting("ENABLE_TEST_ROUTES"),
            max_structure_file_bytes=positive_int("MAX_STRUCTURE_FILE_BYTES", 100 * 1024**2),
            max_upload_request_bytes=positive_int("MAX_UPLOAD_REQUEST_BYTES", 500 * 1024**2),
            max_archive_upload_bytes=positive_int("MAX_ARCHIVE_UPLOAD_BYTES", 500 * 1024**2),
            max_archive_uncompressed_bytes=positive_int("MAX_ARCHIVE_UNCOMPRESSED_BYTES", 1024**3),
            max_archive_members=positive_int("MAX_ARCHIVE_MEMBERS", 10000),
            max_archive_compression_ratio=positive_float("MAX_ARCHIVE_COMPRESSION_RATIO", 100),
            atom_warning_limit=positive_int("ATOM_WARNING_LIMIT", 250000),
            atom_hard_limit=positive_int("ATOM_HARD_LIMIT", 1000000),
            job_plugin_allowlist=allowlist,
            job_plugin_targets=csv_setting("JOB_PLUGIN_TARGETS", default_targets),
            job_worker_poll_seconds=positive_float("JOB_WORKER_POLL_SECONDS", 0.1),
            job_worker_health_port=health_port(),
            edit_preview_timeout_seconds=positive_float("EDIT_PREVIEW_TIMEOUT_SECONDS", 30),
            edit_compute_timeout_seconds=positive_float("EDIT_COMPUTE_TIMEOUT_SECONDS", 300),
            edit_worker_max_rss_bytes=positive_int("EDIT_WORKER_MAX_RSS_BYTES", 4 * 1024**3),
            edit_cleanup_grace_seconds=positive_float("EDIT_CLEANUP_GRACE_SECONDS", 2),
        )


def boolean_setting(name: str) -> bool:
    value = environment_string(name, "0")
    if value not in {"0", "1"}:
        raise ValueError(f"NEISTRA_{name} must be 0 or 1")
    return value == "1"


def positive_int(name: str, default: int) -> int:
    try:
        value = int(environment_string(name, str(default)))
        if value > 0:
            return value
    except ValueError:
        pass
    raise ValueError(f"NEISTRA_{name} must be a positive integer")


def positive_float(name: str, default: float) -> float:
    try:
        value = float(environment_string(name, str(default)))
        if math.isfinite(value) and value > 0:
            return value
    except ValueError:
        pass
    raise ValueError(f"NEISTRA_{name} must be finite and positive")


def csv_setting(name: str, default: str) -> tuple[str, ...]:
    return tuple(
        item.strip() for item in environment_string(name, default).split(",") if item.strip()
    )


def health_port() -> int | None:
    if environment_value("JOB_WORKER_HEALTH_PORT") is None:
        return None
    value = positive_int("JOB_WORKER_HEALTH_PORT", 8011)
    if value > 65535:
        raise ValueError("NEISTRA_JOB_WORKER_HEALTH_PORT must be between 1 and 65535")
    return value


def resolve_store() -> tuple[Path, str]:
    return resolve_paths(environment_value("DATA_DIR"), environment_value("DATABASE_URL"))
