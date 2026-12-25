import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function recording(directory: string) {
  execFileSync(".venv/bin/python", ["-c", [
    "import sys",
    "from pathlib import Path",
    "from tests.support.trajectory_benchmark import generate",
    "from tests.support.trajectory_topology import write_topologies",
    "root = Path(sys.argv[1])",
    "root.mkdir(parents=True)",
    "write_topologies(root)",
    "generate(root / 'first', 15, 7)",
    "generate(root / 'other', 15, 9)",
    "generate(root / 'mismatch', 16, 5)",
  ].join("\n"), directory]);
  const file = (name: string, path: string) => ({
    name, mimeType: "application/octet-stream", buffer: readFileSync(join(directory, path)),
  });
  return {
    topology: file("pair.pdb", "pair.pdb"),
    wrong: file("wrong.xtc", "mismatch/frames.xtc"),
    first: file("run-one.xtc", "first/frames.xtc"),
    other: file("run-two.xtc", "other/frames.xtc"),
  };
}
