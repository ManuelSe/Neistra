import os
import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from unittest.mock import Mock

import pytest

from launcher import supervisor
from launcher.cli import options
from launcher.config import DEFAULTS, save
from launcher.storage import lease


@pytest.fixture(autouse=True)
def isolate_job_object(monkeypatch: pytest.MonkeyPatch) -> None:
    from contextlib import nullcontext

    monkeypatch.setattr(supervisor, "child_job", lambda: nullcontext(lambda _: None))


def test_defaults_and_browser_failure(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    assert options(["--no-browser", "--port", "9123"]) == {"open-browser": "false", "port": "9123"}
    url = supervisor.network(DEFAULTS)["url"]
    assert url == "http://127.0.0.1:9000"
    monkeypatch.setenv("DISPLAY", ":99")
    browser = Mock(side_effect=OSError())
    monkeypatch.setattr(webbrowser, "open", browser)
    supervisor.open_browser(url)
    browser.assert_called_once_with(url)
    assert url in capsys.readouterr().out


@pytest.mark.parametrize("open_tab", ["true", "false"])
def test_delayed_readiness_and_cleanup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, open_tab: str
) -> None:
    browser = Mock()
    children = [Mock(), Mock()]
    for child in children:
        child.poll.return_value = None
    monkeypatch.setattr(subprocess, "Popen", Mock(side_effect=children))
    monkeypatch.setattr(supervisor, "open_browser", browser)
    monkeypatch.setattr(supervisor, "ready", Mock(side_effect=[False, True, True]))
    monkeypatch.setattr(time, "sleep", Mock(side_effect=[None, None, KeyboardInterrupt]))
    stop = Mock()
    monkeypatch.setattr(supervisor, "stop", stop)
    settings = supervisor.network(dict(DEFAULTS, **{"open-browser": open_tab}))
    with pytest.raises(KeyboardInterrupt):
        supervisor.launch(tmp_path, tmp_path, tmp_path, tmp_path / "db", settings, ())
    assert browser.call_count == int(open_tab == "true")
    assert stop.call_count == 2
    assert not (tmp_path / "instance.json").exists()


def test_failed_worker(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api, worker = Mock(), Mock()
    monkeypatch.setattr(supervisor, "ready", Mock(return_value=True))
    api.poll.return_value = None
    worker.poll.return_value = 2
    stop = Mock()
    monkeypatch.setattr(subprocess, "Popen", Mock(side_effect=[api, worker]))
    monkeypatch.setattr(supervisor, "stop", stop)
    with pytest.raises(RuntimeError, match="worker"):
        supervisor.launch(
            tmp_path, tmp_path, tmp_path, tmp_path / "db", supervisor.network(DEFAULTS), ()
        )
    assert stop.call_count == 2
    assert not (tmp_path / "instance.json").exists()


def test_stop_owned_process() -> None:
    child = subprocess.Popen(
        [sys.executable, "-c", "import time;time.sleep(30)"], start_new_session=os.name != "nt"
    )
    supervisor.stop(child)
    assert child.poll() is not None


def test_reuse_requires_matching_live_instance(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    save(tmp_path / "instance.json", {"identity": "wrong"})
    root = tmp_path
    (root / "pyproject.toml").write_text('[project]\nversion="1.0.0"')
    with (
        lease(tmp_path, root, tmp_path, tmp_path / "db"),
        pytest.raises(BlockingIOError),
    ):
        supervisor.run(tmp_path, root, tmp_path, tmp_path / "db", DEFAULTS, "start")


def test_api_failure_never_starts_worker(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    child = Mock()
    child.poll.return_value = 1
    spawn = Mock(return_value=child)
    stop = Mock()
    monkeypatch.setattr(subprocess, "Popen", spawn)
    monkeypatch.setattr(supervisor, "stop", stop)
    monkeypatch.setattr(supervisor, "ready", Mock(return_value=False))
    with pytest.raises(RuntimeError, match="API"):
        supervisor.launch(
            tmp_path, tmp_path, tmp_path, tmp_path / "db", supervisor.network(DEFAULTS), ()
        )
    assert spawn.call_count == 1
    stop.assert_called_once_with(child)


def test_conflict_before_migration(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    save(tmp_path / "active.json", {"root": str(tmp_path)})
    (tmp_path / "pyproject.toml").write_text('[project]\nversion="1.0.0"')
    migrate = Mock()
    monkeypatch.setattr(supervisor, "migrate", migrate)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        settings = dict(DEFAULTS, port=str(sock.getsockname()[1]))
        with pytest.raises(RuntimeError, match="Cannot bind"):
            supervisor.run(
                tmp_path, tmp_path, tmp_path / "data", tmp_path / "db", settings, "start"
            )
        migrate.assert_not_called()
        assert sock.getsockname()[1] == int(settings["port"])
