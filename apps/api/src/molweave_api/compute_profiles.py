"""Compatibility alias for neistra_api.compute_profiles."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_api.compute_profiles import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_api.compute_profiles")
