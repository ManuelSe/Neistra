"""Compatibility package for neistra_core.alignment.ligand."""

import importlib
from typing import Any

_implementation = importlib.import_module("neistra_core.alignment.ligand")
__all__ = getattr(_implementation, "__all__", [])


def __getattr__(name: str) -> Any:
    return getattr(_implementation, name)
