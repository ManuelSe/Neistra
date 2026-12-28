"""Compatibility alias for neistra_api.host_trajectory_map."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_api.host_trajectory_map import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_api.host_trajectory_map")
