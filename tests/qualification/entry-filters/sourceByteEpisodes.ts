import { strict as assert } from "node:assert";
import { confirmKnownOwners } from "./controllerLifecycle";
import { allocationRecords, assertProtocolBounds, type TrafficRecord } from "./workloads";

export interface SourceByteEpisodeBoundary {
  readonly automaticOffset: number;
  /** Node monotonic observation AFTER the reference idle snapshot and traffic.drain(). */
  readonly nodeFence: number;
  readonly referenceIdle: { readonly projectId: string | null; readonly reading: boolean; readonly unsettledRows: number;
    readonly lease: { readonly state: string; readonly mutation: string | null; readonly consumerId: string | null; readonly sequence: number | null; readonly waveEntries: number } };
}

/** Separate acquisitions retain the original one-consumer bound per episode. */
export function sourceByteEpisodeBounds(records: readonly TrafficRecord[], boundary: SourceByteEpisodeBoundary) {
  const { automaticOffset, nodeFence, referenceIdle } = boundary;
  assert(Number.isSafeInteger(automaticOffset) && automaticOffset > 0 && automaticOffset <= records.length,
    "The actual drained episode boundary is required.");
  assert(Number.isFinite(nodeFence) && nodeFence >= 0, "An observed Node retirement fence is required.");
  assert.equal(referenceIdle.reading, false); assert.equal(referenceIdle.unsettledRows, 0);
  assert.equal(referenceIdle.lease.state, "idle"); assert.equal(referenceIdle.lease.mutation, null);
  assert.equal(referenceIdle.lease.consumerId, null);
  assert.equal(referenceIdle.lease.sequence, null); assert.equal(referenceIdle.lease.waveEntries, 0);
  const reference = records.slice(0, automaticOffset), automatic = records.slice(automaticOffset);
  assertProtocolBounds(reference); assertProtocolBounds(automatic);
  for (const record of reference) {
    assert(Number.isFinite(record.requestAt) && record.requestAt >= 0 && record.requestAt <= nodeFence,
      "A reference request cannot contradict the captured Node boundary.");
  }
  const owners = confirmKnownOwners(reference);
  assert.equal(owners.length, 1, "The cold reference needs one issued, confirmed retired owner.");
  const acknowledgement = owners[0].acknowledgement;
  assert(acknowledgement, "Reference retirement must be observed.");
  assert.equal(referenceIdle.projectId, new URL(acknowledgement.url).pathname.match(/\/projects\/([^/]+)\//)?.[1]);
  const headerAt = acknowledgement.responseAt;
  assert(typeof headerAt === "number" && Number.isFinite(headerAt) && headerAt >= 0 && headerAt <= nodeFence,
    "The drained full acknowledgement must have an earlier observed header.");
  const allocations = allocationRecords(automatic);
  for (const allocation of allocations) {
    assert(Number.isFinite(allocation.requestAt) && allocation.requestAt >= nodeFence,
      "A later allocation cannot precede the post-idle, post-body-drain Node fence.");
  }
  return { referenceOwner: owners[0], referenceReleaseHeaderAt: headerAt, nodeFence,
    automaticAllocationCount: allocations.length, automaticOffset, referenceIdle,
    scope: "Node fence captured after awaited reference idle and full observed body drain; no browser/Node clock comparison or exact client-validation-time claim." };
}
