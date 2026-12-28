"""A transfer cannot monopolize observation of other pending jobs."""

import asyncio
import threading
from pathlib import Path

import pytest
from neistra_api import host_run_api
from neistra_api.settings import Settings


def test_parallel_progress_and_shutdown(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = tmp_path / "host-runs" / "project"
    folder.mkdir(parents=True)
    for name in ("a", "b", "c"):
        (folder / f"{name}.pending").touch()
    started = threading.Event()
    release = threading.Event()
    repeated = threading.Event()
    finished = threading.Event()
    counts: dict[Path, int] = {}
    processing: set[Path] = set()
    errors = []
    lock = threading.Lock()

    def tick(settings: Settings, path: Path, factory: object) -> None:
        with lock:
            if path in processing or len(processing) >= 2:
                errors.append(path)
            processing.add(path)
            first = not counts
            counts[path] = counts.get(path, 0) + 1
            if len(counts) == 3 and sum(counts.values()) >= 4:
                repeated.set()
        if first:
            started.set()
            release.wait(timeout=5)
            finished.set()
        with lock:
            processing.discard(path)

    async def exercise() -> None:
        task = asyncio.create_task(
            host_run_api.monitor(Settings(data_dir=tmp_path, database_url="sqlite://"), pytest.fail)
        )
        try:
            assert await asyncio.to_thread(started.wait, 2)
            assert await asyncio.to_thread(repeated.wait, 2)
            task.cancel()
            await asyncio.sleep(0.03)
            assert not task.done() and not finished.is_set()
        finally:
            release.set()
            if not task.cancelling():
                task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        assert not errors and not processing and finished.is_set()

    monkeypatch.setattr(host_run_api, "_tick", tick)
    monkeypatch.setattr(host_run_api, "_POLL_SECONDS", 0.02)
    asyncio.run(exercise())
