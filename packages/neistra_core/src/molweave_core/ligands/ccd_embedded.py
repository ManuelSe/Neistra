"""Compatibility alias for neistra_core.ligands.ccd_embedded."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_core.ligands.ccd_embedded import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_core.ligands.ccd_embedded")
