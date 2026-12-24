"""Compatibility package for neistra_core.alignment."""

import importlib
from typing import Any

_implementation = importlib.import_module("neistra_core.alignment")
__all__ = getattr(_implementation, "__all__", [])


def __getattr__(name: str) -> Any:
    return getattr(_implementation, name)
