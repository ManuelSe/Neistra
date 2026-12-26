"""Compatibility alias for neistra_api.managed_environments."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_api.managed_environments import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_api.managed_environments")
