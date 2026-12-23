import { act, renderHook } from "@testing-library/react";
import { OrderedSet } from "molstar/lib/mol-data/int";
import { Sphere3D } from "molstar/lib/mol-math/geometry";
import { Vec3 } from "molstar/lib/mol-math/linear-algebra";
import { Loci } from "molstar/lib/mol-model/loci";
import type { StructureElement } from "molstar/lib/mol-model/structure";
import { afterEach, expect, it, vi } from "vitest";
import type { Point3D } from "../api/types";
import { measurementValue } from "../measurements/geometry";
import { inspectSelectionGeometry } from "../selection/inspection";
import type { RecordedFrame } from "../trajectory/frameStream";
import { basisLabel, presentedFrames, publishFrame, retireFrame, usePresentedFrames } from "../trajectory/presented";
import type { ViewerMeasurement } from "../viewer/MolecularViewer";
import { savedMeasurementData } from "../viewer/savedMeasurementGeometry";
import { molecularEntry, proteinStructure } from "./molecular-fixtures";

const topology = { id: "top", name: "p.pdb", size: 123, sha256: "", mode: "copy" as const };
const entry = { ...molecularEntry("run", "run", "protein"), trajectory: {
  topology, segments: [{ ...topology, id: "seg" }], atom_count: 4, frame_count: 10,
  duration_ps: 9, timing: "recorded" as const, warnings: [],
} };
const refs = [1, 2, 3, 4].map(atom_id => ({ structure_id: entry.id, atom_id }));
const points: Point3D[] = [[0, 1, 0], [0, 0, 0], [2, 0, 0], [2, 0, 1]];
const frame: RecordedFrame = { index: 3, topology: "top", segment: "seg", time_ps: 3, step: 3,
  box: null, warnings: [], access: "active", xyz: new Float32Array([...points].reverse().flat()) };

afterEach(() => {
  retireFrame("p", entry.id);
  vi.restoreAllMocks();
});

it("reads only the acknowledged frame by source index and keeps the original structure intact", () => {
  const structure = proteinStructure();
  structure.atoms = refs.map(({ atom_id }) => ({ ...structure.atoms[0], id: atom_id, source_index: 4 - atom_id }));
  const before = structuredClone(structure);
  const structures = new Map([[entry.id, structure]]);
  const display = () => presentedFrames("p", [entry]);
  const distance = () => measurementValue("distance", refs.slice(1, 3), structures, display());
  expect(distance()).toBeNull();
  publishFrame("p", entry, frame, "Average (5)");
  expect(distance()).toBe(2);
  expect(measurementValue("angle", refs.slice(0, 3), structures, display())).toBe(90);
  expect(inspectSelectionGeometry(refs, refs, structures, false, display())).toMatchObject({ value: 90 });
  expect(basisLabel(display(), refs)).toBe(" · Average (5) · frame 4");
  expect(presentedFrames("q", [entry]).get(entry.id)).toBeNull();
  expect(presentedFrames("p", [{ ...entry, current_artifact_id: "other" }]).get(entry.id)).toBeNull();
  expect(presentedFrames("p", [{ ...entry, trajectory: { ...entry.trajectory, segments: [] } }]).get(entry.id)).toBeNull();
  publishFrame("p", entry, { ...frame, xyz: new Float32Array(12) }, "Recorded");
  expect(measurementValue("dihedral", refs, structures, display())).toBeNull();
  expect(measurementValue("angle", refs.slice(0, 3), structures, display())).toBeNull();
  retireFrame("p", entry.id);
  expect(distance()).toBeNull();
  expect(structure).toEqual(before);
});

it("suppresses duplicate frame publications but publishes changed basis", () => {
  const hook = renderHook(() => usePresentedFrames("p", [entry], true));
  act(() => publishFrame("p", entry, frame, "Recorded"));
  const initial = hook.result.current;
  act(() => publishFrame("p", entry, frame, "Recorded"));
  expect(hook.result.current).toBe(initial);
  act(() => publishFrame("p", entry, frame, "Average (5)"));
  expect(hook.result.current.get(entry.id)?.basis).toBe("Average (5)");
  hook.unmount();
});

it("gates native labels until installation and recomputes signed torsions as loci move", () => {
  const measurement: ViewerMeasurement = {
    id: "m", name: "Twist", kind: "dihedral", atom_references: refs, visible: true, label: "stale",
    warnings: [], created_at: "", modified_at: "", trajectoryIds: [entry.id],
  };
  const loci = points.map((_, i) => ({ kind: "element-loci", structure: {},
    elements: [{ unit: {}, indices: OrderedSet.ofSortedArray([i]) }] }) as unknown as StructureElement.Loci);
  const spheres = points.map(point => Sphere3D.create(Vec3.create(...point), 0));
  vi.spyOn(Loci, "getBoundingSphere").mockImplementation(item => spheres[loci.indexOf(item as StructureElement.Loci)]);
  const data = (ready = true) => savedMeasurementData([measurement], ref => loci[ref.atom_id - 1], () => ready);
  expect(data(false).records).toHaveLength(0);
  expect(data().records[0].label).toBe("Twist: 90.0° · displayed");
  spheres[3].center[2] = -1;
  expect(data().records[0].label).toBe("Twist: -90.0° · displayed");
  spheres[3].center[2] = 0;
  expect(data().records).toHaveLength(0);
});
