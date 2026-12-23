import type { Entry } from "../api/types";
import { publishFrame } from "../trajectory/presented";

export function recordingEntry(entry: Entry): Entry {
  const file = { id: "segment", name: "run.xtc", sha256: "00", mode: "copy" as const, size: 1024 };
  return { ...entry, trajectory: { topology: { ...file, name: "run.pdb", id: "top" }, segments: [file],
    atom_count: entry.atom_ids.length, frame_count: 9, warnings: [], timing: "recorded", duration_ps: 8 } };
}

export function present(entry: Entry, index: number) {
  const xyz = new Float32Array(entry.atom_ids.length * 3);
  xyz[0] = index * 10;
  publishFrame("project-1", entry, { index, topology: "top", segment: "segment", access: "active",
    step: index, time_ps: index, box: null, warnings: [], xyz }, "Average");
}
