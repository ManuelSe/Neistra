"""Compatibility alias for neistra_api.host_pipeline_execution."""

import importlib
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from neistra_api.host_pipeline_execution import *  # noqa: F403

sys.modules[__name__] = importlib.import_module("neistra_api.host_pipeline_execution")
