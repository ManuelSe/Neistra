"""Package the pinned upstream scoped editor example without development overrides."""

from __future__ import annotations

import argparse
import ast
import base64
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from neistra_api.environment_policy import LockedPackage

REVISION = "9faff2876f687421ca87c675e9cc40c410ca4257"
_TEST_SHA256 = "0c29f4f161ec1baed2efe5efe99f65eeb65acffd6ded547334e8a748dda88080"


def build_editor_wheel(gui: Path, output: Path) -> LockedPackage:
    """Read only the two top-level literals from the hash-verified handoff test."""
    gui = gui.resolve(strict=True)
    output = output.resolve()
    if output.is_relative_to(gui):
        raise ValueError("Keep generated wheels outside the GUI checkout")
    payload = (gui / "tests/test_editor_handoff.py").read_bytes()
    if hashlib.sha256(payload).hexdigest() != _TEST_SHA256:
        raise ValueError(f"Expected the scoped editor test from GUI {REVISION}")
    literals = {
        node.targets[0].id: node.value.value
        for node in ast.parse(payload).body
        if isinstance(node, ast.Assign)
        and isinstance(node.targets[0], ast.Name)
        and isinstance(node.value, ast.Constant)
        and isinstance(node.value.value, str)
    }
    info = "example_editor-1.dist-info"
    files = {
        "example_editor/__init__.py": literals["PRODUCER"],
        "example_editor/portable.js": literals["MODULE"],
        "example_editor/standalone.js": "export function mount(){}",
        f"{info}/METADATA": "Metadata-Version: 2.1\nName: example-editor\nVersion: 1\n",
        f"{info}/WHEEL": (
            "Wheel-Version: 1.0\nGenerator: fixture\nRoot-Is-Purelib: true\nTag: py3-none-any\n"
        ),
        f"{info}/entry_points.txt": (
            "[caddforge.tools]\nfixture-repeat = example_editor:Producer\n"
            "[caddforge.gui_extensions]\nfixture-gui = example_editor:Extension\n"
        ),
    }
    records = []
    for path, text in files.items():
        data = text.encode()
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")
        records.append(f"{path},sha256={digest},{len(data)}")
    files[f"{info}/RECORD"] = "\n".join([*records, f"{info}/RECORD,,", ""])
    output.mkdir(parents=True, exist_ok=True)
    wheel = output / "example_editor-1-py3-none-any.whl"
    with ZipFile(wheel, "x") as archive:
        for path, text in files.items():
            member = ZipInfo(path)
            member.create_system = 3
            member.external_attr = 0o100644 << 16
            archive.writestr(member, text.encode())
    return LockedPackage(
        package_id="example-editor",
        kind="plugin",
        version="1",
        revision=REVISION,
        artifact_type="wheel",
        filename=wheel.name,
        sha256=hashlib.sha256(wheel.read_bytes()).hexdigest(),
        size=wheel.stat().st_size,
        python_min="3.12",
        python_max="3.12",
        qualification="unknown",
        requires=("caddforge-core", "caddforge-gui"),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gui", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(build_editor_wheel(args.gui, args.output).model_dump_json(indent=2))
