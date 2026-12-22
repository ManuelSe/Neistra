"""Bootstrap tools run with the system interpreter before the project environment exists."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/api/src"))
