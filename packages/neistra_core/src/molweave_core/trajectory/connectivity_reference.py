"""Compatibility alias for neistra_core.trajectory.connectivity_reference."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_core.trajectory.connectivity_reference import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_core.trajectory.connectivity_reference")
