"""Build the two offline test wheels from a pinned Core checkout.

Run with the API and core packages on PYTHONPATH. Use one returned plugin
record per test release catalog. Roll back to the first installation for the
removed-setting case. The builder never installs packages or edits a catalog.
"""

from __future__ import annotations

import argparse
import ast
import base64
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from neistra_api.environment_policy import LockedPackage

REVISION = "5cb1e672b5e8944c1379784dc66314a1f1210a7a"
_TEST_SHA256 = "a4099b06e589c4803121394cf25eb4d2289b2eae28919f5d88176f239c0a8629"
_SOURCE_SHA256 = (
    "d323cd7b90af1663b3c407393c5ff302fd491089173d23d92dbb1454a52e1159",
    "873ed93e667e539e3c2e6077c26d0ba3786c7766a55727d5037a61fcb2ee1801",
)


_ORDERED_EXTENSION = r"""
# Test-only extension to the v2 fixture. Preserve each input record byte-for-byte.
from caddforge.host import Cardinality, Column


class OrderedConfig(Config):
    structures: list[Path] = []


class OrderedWorkflow(Workflow):
    def run(self, job, context=None):
        result = super().run(job, context)
        if self.config.structures:
            folder = Path(job.run_directory)
            structures = folder / "copies.sdf"
            links = folder / "links.csv"
            blocks = [p.read_bytes() for p in self.config.structures]
            structures.write_bytes(b"".join(blocks))
            links.write_text("identity,position\n" + "".join(
                f"ordered:{n},{n}\n" for n in range(1, len(blocks)+1)
            ))
            result.paths.update(structures=structures, links=links)
        return result


class OrderedProducer(Producer):
    config_cls = OrderedConfig
    workflow_cls = OrderedWorkflow
    input_ports = Producer.input_ports + (
        InputPort("structures", "file", "structures", required=False,
                  semantics=InputSemantics("ordered", ("sdf",), binding="files",
                                           items=Cardinality(1, 4), ordered=True)),
    )
    output_ports = Producer.output_ports + (
        OutputPort("copies", "file", "structures", required=False,
                   semantics=OutputSemantics("copies", "sdf", "structure", ordering="source",
                       unit="Å", coordinate_frame="input", records_per_item=Cardinality(1, 4))),
        OutputPort("links", "file", "links", required=False,
                   semantics=OutputSemantics("links", "csv", "table", ordering="source",
                       records_per_item=Cardinality(1, 4),
                       columns=(Column("identity", "source_id"),
                                Column("position", "copies:one_based_record")))),
    )

    def inspect_host_input(self, name, path, index, settings):
        if name != "structures":
            return super().inspect_host_input(name, path, index, settings)
        data = Path(path).read_bytes()
        if data.count(b"$$$$") != 1 or not data.endswith(b"$$$$\n"):
            raise ValueError("Expected a single terminated record")
        return Item(format="sdf", records=(f"ordered:{index+1}",))


Producer = OrderedProducer
"""


def _source(expression: ast.expr, base: str) -> str:
    """Read only the upstream literal and its chain of literal replacements."""
    if isinstance(expression, ast.Constant) and isinstance(expression.value, str):
        return expression.value
    if isinstance(expression, ast.Name) and expression.id == "PRODUCER":
        return base
    if (
        isinstance(expression, ast.Call)
        and isinstance(expression.func, ast.Attribute)
        and expression.func.attr == "replace"
        and len(expression.args) == 2
        and not expression.keywords
    ):
        text = _source(expression.func.value, base)
        return text.replace(_source(expression.args[0], base), _source(expression.args[1], base))
    raise ValueError("Unexpected upstream fixture expression")


def _sources(core: Path) -> tuple[str, str]:
    payload = (core / "tests/test_host_jobs.py").read_bytes()
    if hashlib.sha256(payload).hexdigest() != _TEST_SHA256:
        raise ValueError(f"Expected the fixture from Core {REVISION}")
    assignments = {
        node.targets[0].id: node.value
        for node in ast.walk(ast.parse(payload))
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
    }
    first = _source(assignments["PRODUCER"], "")
    second = _source(assignments["evolved"], first)
    if tuple(hashlib.sha256(s.encode()).hexdigest() for s in (first, second)) != _SOURCE_SHA256:
        raise ValueError("Producer source differs from the approved fixture")
    return first, second


def _wheel(output: Path, version: str, source: str) -> LockedPackage:
    """Match tests/host_v1/distribution.py with fixed timestamps and permissions."""
    name = f"example_producer-{version}"
    info = f"{name}.dist-info"
    files = {
        "example_producer.py": source,
        f"{info}/METADATA": (
            f"Metadata-Version: 2.1\nName: example-producer\nVersion: {version}\n"
        ),
        f"{info}/WHEEL": (
            "Wheel-Version: 1.0\nGenerator: fixture\nRoot-Is-Purelib: true\nTag: py3-none-any\n"
        ),
        f"{info}/entry_points.txt": "[caddforge.tools]\nexample = example_producer:Producer\n",
    }
    records = []
    for path, text in files.items():
        data = text.encode()
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")
        records.append(f"{path},sha256={digest},{len(data)}")
    files[f"{info}/RECORD"] = "\n".join([*records, f"{info}/RECORD,,", ""])
    buffer = io.BytesIO()
    with ZipFile(buffer, "w") as archive:
        for path, text in files.items():
            member = ZipInfo(path)
            member.create_system = 3
            member.external_attr = 0o100644 << 16
            archive.writestr(member, text.encode())
    data = buffer.getvalue()
    filename = f"{name}-py3-none-any.whl"
    destination = output / filename
    try:
        with destination.open("xb") as stream:
            stream.write(data)
    except FileExistsError:
        if (
            destination.is_symlink()
            or not destination.is_file()
            or destination.read_bytes() != data
        ):
            raise ValueError(f"Refusing to replace {filename}") from None
    return LockedPackage(
        package_id="example-producer",
        kind="plugin",
        version=version,
        revision=REVISION,
        artifact_type="wheel",
        filename=filename,
        sha256=hashlib.sha256(data).hexdigest(),
        size=len(data),
        python_min="3.12",
        python_max="3.12",
        qualification="unknown",
        requires=("caddforge-core",),
    )


def build_upgrade_wheels(
    core: Path, output: Path, *, slow: bool = False
) -> tuple[LockedPackage, LockedPackage]:
    core = core.resolve(strict=True)
    output = output.resolve()
    if output.is_relative_to(core):
        raise ValueError("Keep generated wheels outside the upstream checkout")
    first, second = _sources(core)
    if slow:
        # Keep the installed v1 worker alive across a real prefix switch.
        if first.count("time.sleep(0.5)") != 1:
            raise ValueError("Unexpected producer delay")
        second += _ORDERED_EXTENSION
        first = first.replace("time.sleep(0.5)", "time.sleep(120)")
    output.mkdir(parents=True, exist_ok=True)
    return _wheel(output, "1", first), _wheel(output, "2", second)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("core", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    packages = build_upgrade_wheels(args.core, args.output)
    print(json.dumps([package.model_dump(mode="json") for package in packages], indent=2))
