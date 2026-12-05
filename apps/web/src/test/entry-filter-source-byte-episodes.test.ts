import { describe, expect, it } from "vitest";
import type { PropertyDemand } from "../ligandProperties/types";
import { sourceByteEpisodeBounds } from "../../../../tests/qualification/entry-filters/sourceByteEpisodes";
import { assertProtocolBounds, type TrafficRecord } from "../../../../tests/qualification/entry-filters/workloads";

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };
function fixture() {
  const project = "00000000-0000-4000-8000-000000000001";
  const first = "00000000-0000-4000-8000-000000000002";
  const second = "00000000-0000-4000-8000-000000000003";
  const base = `http://127.0.0.1/api/v1/projects/${project}/ligand-properties`;
  const allocation = (id: string, at: number): Mutable<TrafficRecord> => ({ method: "POST", url: `${base}/consumers`,
    requestBody: null, requestAt: at, responseAt: at + 1, status: 200,
    responseBody: JSON.stringify({ project_id: project, consumer_id: id, sequence: 0, entries: [] }) });
  const put = (id: string, at: number): Mutable<TrafficRecord> => ({ method: "PUT", url: `${base}/consumers/${id}`,
    requestAt: at, responseAt: at + 1, status: 200,
    requestBody: JSON.stringify({ sequence: 1, entries: [{ entry_id: "entry", instance_id: "instance", source_artifact_id: "artifact", atom_ids: [1] }],
      descriptor_ids: ["molecular_weight"], active_entry_id: null }) });
  const release: Mutable<TrafficRecord> = { method: "DELETE", url: `${base}/consumers/${first}?sequence=2`,
    requestBody: null, requestAt: 4, responseAt: 5, status: 200,
    responseBody: JSON.stringify({ consumer_id: first, sequence: 2, released: true }) };
  const records = [allocation(first, 0), put(first, 2), release, allocation(second, 6), put(second, 8)];
  return { records, boundary: { automaticOffset: 3, nodeFence: 5.5, referenceIdle: { projectId: project, reading: false, unsettledRows: 0,
    lease: { state: "idle", mutation: null as string | null, consumerId: null as string | null, sequence: null as number | null, waveEntries: 0 } } }, first, second, allocation, put };
}
function ack(f: ReturnType<typeof fixture>, patch: Record<string, unknown>) {
  f.records[2].responseBody = JSON.stringify({ ...JSON.parse(f.records[2].responseBody!), ...patch });
}
describe("source-byte acquisition episode boundary", () => {
  it("rejects an absent captured boundary", () => {
    expect(() => sourceByteEpisodeBounds(fixture().records, undefined as unknown as Parameters<typeof sourceByteEpisodeBounds>[1])).toThrow();
  });
  it("retains one consumer per episode and exact acknowledged retirement before the next", () => {
    const f = fixture();
    expect(() => assertProtocolBounds(f.records)).toThrow();
    expect(sourceByteEpisodeBounds(f.records, f.boundary)).toMatchObject({ automaticOffset: 3,
      automaticAllocationCount: 1, referenceReleaseHeaderAt: 5, nodeFence: 5.5, referenceOwner: { consumerId: f.first, maximumIssuedPut: 1 } });
  });
  it("allows a READ-only automatic episode without inventing another owner", () => {
    const f = fixture(); f.records.splice(3);
    expect(sourceByteEpisodeBounds(f.records, f.boundary).automaticAllocationCount).toBe(0);
  });
  it("accepts equality at the observed response/request fence", () => {
    const f = fixture(); f.records[3].requestAt = f.boundary.nodeFence;
    expect(() => sourceByteEpisodeBounds(f.records, f.boundary)).not.toThrow();
  });
  const corruptions: [string, (f: ReturnType<typeof fixture>) => void][] = [
    ["missing acknowledgement", f => { f.records.splice(2, 1); f.boundary.automaticOffset = 2; }],
    ["failed acknowledgement", f => { f.records[2].status = 500; }],
    ["missing acknowledgement body", f => { f.records[2].responseBody = undefined; }],
    ["malformed acknowledgement body", f => { f.records[2].responseBody = "{"; }],
    ["wrong owner acknowledgement", f => { ack(f, { consumer_id: f.second }); }],
    ["unreleased acknowledgement", f => { ack(f, { released: false }); }],
    ["low sequence", f => { f.records[2].url = f.records[2].url.replace("sequence=2", "sequence=1"); ack(f, { sequence: 1 }); }],
    ["string sequence", f => { ack(f, { sequence: "2" }); }],
    ["missing time", f => { f.records[2].responseAt = undefined; }],
    ["nonfinite time", f => { f.records[2].responseAt = Infinity; }],
    ["NaN time", f => { f.records[2].responseAt = NaN; }],
    ["early allocation", f => { f.records[3].requestAt = 5.49; }],
    ["unobserved allocation time", f => { f.records[3].requestAt = NaN; }],
    ["second automatic allocation", f => { f.records.push(f.allocation(f.first, 10)); }],
    ["second reference allocation", f => { f.records.splice(0, 0, f.allocation(f.second, 0)); f.boundary.automaticOffset++; }],
    ["no cold-reference owner", f => { f.records.splice(0, 3); f.boundary.automaticOffset = 1; }],
    ["unissued reference mutation", f => { f.records[1].url = f.records[1].url.replace(f.first, f.second); }],
    ["descriptor bound", f => { const body = JSON.parse(f.records[4].requestBody!) as PropertyDemand; body.descriptor_ids = Array.from({ length: 15 }, (_, i) => String(i)); f.records[4].requestBody = JSON.stringify(body); }],
    ["atom bound", f => { const body = JSON.parse(f.records[4].requestBody!) as PropertyDemand; body.entries[0].atom_ids = Array.from({ length: 16_385 }, (_, i) => i); f.records[4].requestBody = JSON.stringify(body); }],
    ["missing Node fence", f => { f.boundary.nodeFence = NaN; }],
    ["nonfinite Node fence", f => { f.boundary.nodeFence = Infinity; }],
    ["fence before observed header", f => { f.boundary.nodeFence = 4.99; }],
    ["reference reading", f => { f.boundary.referenceIdle.reading = true; }],
    ["reference unsettled", f => { f.boundary.referenceIdle.unsettledRows = 1; }],
    ["reference lease not idle", f => { f.boundary.referenceIdle.lease.state = "releasing"; }],
    ["reference mutation", f => { f.boundary.referenceIdle.lease.mutation = "release"; }],
    ["reference retained owner", f => { f.boundary.referenceIdle.lease.consumerId = f.first; }],
    ["reference lease sequence retained", f => { f.boundary.referenceIdle.lease.sequence = 0; }],
    ["reference lease wave retained", f => { f.boundary.referenceIdle.lease.waveEntries = 1; }],
    ["reference request after fence", f => { f.records[0].requestAt = 5.6; }],
    ["reference missing request time", f => { f.records[0].requestAt = NaN; }],
    ["reference wrong project", f => { f.boundary.referenceIdle.projectId = "other"; }],
    ["active foreground demand", f => { const body = JSON.parse(f.records[4].requestBody!) as PropertyDemand; body.active_entry_id = "entry"; f.records[4].requestBody = JSON.stringify(body); }],
  ];
  it.each(corruptions)("rejects %s", (_label, corrupt) => {
    const f = fixture(); corrupt(f); expect(() => sourceByteEpisodeBounds(f.records, f.boundary)).toThrow();
  });
  it.each([0, -1, 0.5, Infinity, NaN, 6])("rejects an invalid captured boundary %s", boundary => {
    expect(() => sourceByteEpisodeBounds(fixture().records, { ...fixture().boundary, automaticOffset: boundary })).toThrow();
  });
});
