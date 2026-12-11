"""Compatibility alias for neistra_core.pdb_hydrogen_connectivity."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_core.pdb_hydrogen_connectivity import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_core.pdb_hydrogen_connectivity")
