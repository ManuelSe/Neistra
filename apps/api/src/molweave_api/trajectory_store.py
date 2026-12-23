"""Compatibility alias for neistra_api.trajectory_store; no second implementation."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_api.trajectory_store import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_api.trajectory_store")
