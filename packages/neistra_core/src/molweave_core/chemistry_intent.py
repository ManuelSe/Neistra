"""Compatibility alias for neistra_core.chemistry_intent; no second implementation."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_core.chemistry_intent import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_core.chemistry_intent")
