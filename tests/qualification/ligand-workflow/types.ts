import type { AtomReference, Project } from "../../../apps/web/src/api/types";

export type Workload = "real1STP" | "navigation30000" | "sdf1000";
export type ProjectionKey = readonly ["structure", string, string, string];
export interface PreparedWorkload {
  project: Project;
  expectedKeys: readonly ProjectionKey[];
  smallSeed: AtomReference[];
  largeSeed: AtomReference[];
  expectedCarbon: AtomReference[];
  expectedSmallWithin: AtomReference[];
  expectedLargeWithin: AtomReference[];
  sourceManifest: Record<string, unknown>;
}
export interface CacheRow {
  key: ProjectionKey;
  present: boolean;
  status: string | null;
  fetchStatus: string | null;
  observers: number;
  complete: boolean;
  coordinateSeed: boolean;
}
export interface CacheSnapshot {
  label: string;
  at: number;
  overheadMs: number;
  rows: CacheRow[];
}
export interface CacheProbe {
  snapshot(label: string): CacheSnapshot;
  finish(): { snapshots: CacheSnapshot[]; events: number; installedAt: number; finishedAt: number };
}
export interface SelectionMeasurementRow {
  protocol: "selection-browser-boundary-v2";
  armedAt: number;
  trustedAt: number | null;
  gestureCoverage: CacheSnapshot | null;
  gestureObservationFinishedAt: number | null;
  publicationAt: number | null;
  publications: number;
  projectId: string | null;
  projectEpoch: number;
  readyAt: number | null;
  firstRafAt: number | null;
  paintedAt: number | null;
  refusal: string | null;
}
export interface SelectionMeasurementRecord extends SelectionMeasurementRow {
  atoms: AtomReference[];
  currentOwner: { projectId: string | null; projectEpoch: number };
}
export interface BrowserSelectionMeasurement {
  row: SelectionMeasurementRow;
  read(): SelectionMeasurementRecord;
  stop(): { row: SelectionMeasurementRow; frameCancelled: boolean; subscriptionReleased: boolean };
}
declare global {
  interface Window {
    __neistra163Cache?: CacheProbe;
    __neistra163Install?: (client: unknown) => void;
    __neistra163Measurement?: BrowserSelectionMeasurement;
  }
}
