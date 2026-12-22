"""Stable entry point. This file runs from the installation directory."""

import json
import os
import sys
from pathlib import Path

home = Path(__file__).resolve().parent
try:
    root = Path(json.loads((home / "active.json").read_text(encoding="utf8"))["root"])
    if not (root / "launcher/cli.py").is_file():
        raise ValueError("Missing launcher")
except (OSError, KeyError, ValueError, TypeError):
    sys.exit(f"Cannot locate Neistra. Check {home / 'active.json'} or repeat installation.")
os.environ["NEISTRA_HOME"] = str(home)
sys.path.insert(0, str(root))
from launcher.cli import main  # noqa: E402

sys.exit(main())
