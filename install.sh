#!/bin/sh
set -eu
cd "$(dirname "$0")"
command -v python3.12 >/dev/null || { echo 'Install Python 3.12 with venv and add python3.12 to PATH.' >&2; exit 1; }
exec python3.12 -B -m launcher.install "$@"
