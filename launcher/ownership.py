"""Windows child-tree lifetime, using a private, non-inherited Job Object."""

from __future__ import annotations

import ctypes
import subprocess
import sys
from collections.abc import Callable, Iterator
from contextlib import contextmanager

# Wait for membership before importing the service. If the supervisor exits
# before assignment, the pipe closes and the child exits without writing.
WINDOWS_ENTRY = (
    "import runpy, sys; "
    "sys.stdin.buffer.read(1) == b'1' or sys.exit(1); "
    "runpy.run_module(sys.argv.pop(1), run_name='__main__', alter_sys=True)"
)


class _Limits(ctypes.Structure):
    _fields_ = [
        ("process_time", ctypes.c_int64),
        ("job_time", ctypes.c_int64),
        ("flags", ctypes.c_uint32),
        ("min_working_set", ctypes.c_size_t),
        ("max_working_set", ctypes.c_size_t),
        ("active_process_limit", ctypes.c_uint32),
        ("affinity", ctypes.c_size_t),
        ("priority", ctypes.c_uint32),
        ("scheduling", ctypes.c_uint32),
    ]


class _Extended(ctypes.Structure):
    _fields_ = [
        ("basic", _Limits),
        ("io_counters", ctypes.c_uint64 * 6),
        ("memory_limits", ctypes.c_size_t * 4),
    ]


@contextmanager
def child_job() -> Iterator[Callable[[subprocess.Popen[bytes]], None]]:
    if sys.platform != "win32":
        yield lambda _: None
        return
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    handle = ctypes.c_void_p
    kernel.CreateJobObjectW.restype = handle
    kernel.OpenProcess.restype = handle
    job = handle(kernel.CreateJobObjectW(None, None))
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        info = _Extended()
        info.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not kernel.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):
            raise ctypes.WinError(ctypes.get_last_error())

        def assign(child: subprocess.Popen[bytes]) -> None:
            # PROCESS_SET_QUOTA | PROCESS_TERMINATE
            process = handle(kernel.OpenProcess(0x101, False, child.pid))
            if not process:
                raise ctypes.WinError(ctypes.get_last_error())
            try:
                if not kernel.AssignProcessToJobObject(job, process):
                    raise ctypes.WinError(ctypes.get_last_error())
                assert child.stdin is not None
                child.stdin.write(b"1")
                child.stdin.close()
            finally:
                kernel.CloseHandle(process)

        yield assign
    finally:
        kernel.CloseHandle(job)
