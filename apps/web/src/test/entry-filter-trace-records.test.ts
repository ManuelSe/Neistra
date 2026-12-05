import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { describe, expect as check, it } from "vitest";
import { traceRecords, type TraceRecord } from "../../../../tests/qualification/entry-filters/activeFairness";

// Verbatim prior parser, with only its declaration name changed, is the
// independent translation reference. These synthetic bytes are not producer evidence.
function oldTraceRecords(raw: Uint8Array, requireComplete: boolean) {
  const body = Buffer.from(raw); expect(body.byteLength).toBeLessThanOrEqual(128 * 1024 * 1024);
  const end = body.lastIndexOf(10), complete = end < 0 ? Buffer.alloc(0) : body.subarray(0, end + 1);
  if (requireComplete) expect(complete.byteLength).toBe(body.byteLength);
  const lines = complete.toString("utf8").split("\n").filter(Boolean), records = lines.map(line => JSON.parse(line) as TraceRecord);
  const header = records[0]; expect(header?.event).toBe("header"); expect(header.format_version).toBe(1);
  expect(header.caps).toEqual({ bytes: 128 * 1024 * 1024, records: 200_000, turns: 100_000, record_bytes: 256 * 1024 });
  records.forEach((row, index) => {
    expect(row.record).toBe(index + 1); expect(row.record).toBeLessThanOrEqual(header.caps!.records);
    expect(Buffer.byteLength(lines[index]) + 1).toBeLessThanOrEqual(header.caps!.record_bytes);
    expect(Number.isSafeInteger(row.epoch_us)).toBe(true); expect(BigInt(row.monotonic_ns)).toBeGreaterThanOrEqual(0n);
    expect(row.event).not.toBe("turn_error"); if (row.turn !== null) expect(row.turn).toBeLessThanOrEqual(header.caps!.turns);
  });
  return { complete, records, header, trailingPartialBytes: body.byteLength - complete.byteLength };
}


type JsonRecord = Record<string, unknown>;
const caps = { bytes: 128 * 1024 * 1024, records: 200_000, turns: 100_000, record_bytes: 256 * 1024 };
const header = (): JsonRecord => ({ event: "header", turn: null, format_version: 1, caps: { ...caps }, record: 1, epoch_us: 1, monotonic_ns: "0" });
const row = (record = 2): JsonRecord => ({ event: "turn_end", turn: 1, record, epoch_us: record, monotonic_ns: "1" });
const encode = (rows: JsonRecord[]) => Buffer.from(rows.map(value => JSON.stringify(value)).join("\n") + "\n");
const outcome = (parser: typeof traceRecords, raw: Uint8Array, complete: boolean) => {
  try { return { accepted: true as const, value: parser(raw, complete) }; }
  catch (error) { return { accepted: false as const, error }; }
};
function parity(raw: Uint8Array, complete: boolean, accepted: boolean) {
  const previous = outcome(oldTraceRecords, raw, complete), current = outcome(traceRecords, raw, complete);
  check(previous.accepted).toBe(accepted); check(current.accepted).toBe(previous.accepted);
  if (previous.accepted && current.accepted) {
    check(current.value.complete.equals(previous.value.complete)).toBe(true);
    check(current.value.records).toEqual(previous.value.records);
    check(current.value.header).toEqual(previous.value.header);
    check(current.value.header).toBe(current.value.records[0]);
    check(previous.value.header).toBe(previous.value.records[0]);
    check(current.value.trailingPartialBytes).toBe(previous.value.trailingPartialBytes);
  }
}
function mutated(change: (rows: JsonRecord[]) => void) {
  const rows = [header(), row()]; change(rows); return encode(rows);
}
const field = (key: string, value: unknown) => mutated(rows => { rows[1][key] = value; });

describe("strict trace parser translation on raw JSON", () => {
  it("retains all values, literal bytes, header identity and empty line behavior", () => {
    const valid = encode([header(), row()]); parity(valid, true, true); parity(valid, false, true);
    parity(Buffer.concat([Buffer.from("\n\n"), valid, Buffer.from("\n")]), true, true);
    parity(encode([header()]), true, true);
  });
  it("accepts reordered caps but rejects missing, extra, wrong-value and wrong-type caps", () => {
    parity(mutated(rows => { rows[0].caps = { record_bytes: caps.record_bytes, turns: caps.turns, records: caps.records, bytes: caps.bytes }; }), true, true);
    for (const key of Object.keys(caps)) {
      parity(mutated(rows => { const value = rows[0].caps as JsonRecord; delete value[key]; }), true, false);
      for (const wrong of ["128", true, null, {}, [], 0]) parity(mutated(rows => { (rows[0].caps as JsonRecord)[key] = wrong; }), true, false);
    }
    parity(mutated(rows => { (rows[0].caps as JsonRecord).extra = null; }), true, false);
  });
  for (const value of ["2", true, null, {}, [], 1, 3, 0, -1, 2.5]) {
    it(`rejects wrong ordinal ${JSON.stringify(value)}`, () => parity(field("record", value), true, false));
  }
  for (const value of ["1", true, {}, [], undefined, 1.5, 9007199254740992]) {
    it(`rejects unsafe/noninteger epoch ${JSON.stringify(value)}`, () => parity(field("epoch_us", value), true, false));
  }
  for (const value of [-1, -0, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]) {
    it(`preserves safe epoch ${String(value)}`, () => parity(field("epoch_us", value), true, true));
  }
  for (const value of ["1", true, {}, [], undefined]) {
    it(`rejects nonnumeric turn ${JSON.stringify(value)}`, () => parity(field("turn", value), true, false));
  }
  for (const value of [null, 100000, -1, 0, 0.5]) {
    it(`preserves permitted numeric/null turn ${String(value)}`, () => parity(field("turn", value), true, true));
  }
  it("rejects turn above the exact limit", () => parity(field("turn", 100001), true, false));
  it("preserves JSON numeric overflow semantics", () => {
    const valid = encode([header(), row()]).toString();
    parity(Buffer.from(valid.replace('"turn":1', '"turn":-1e400')), true, true);
    parity(Buffer.from(valid.replace('"turn":1', '"turn":1e400')), true, false);
    parity(Buffer.from(valid.replace('"epoch_us":2', '"epoch_us":1e400')), true, false);
    parity(Buffer.from(valid.replace('"monotonic_ns":"1"', '"monotonic_ns":1e400')), true, false);
  });
  for (const value of ["", " ", "0x10", "0b10", "12", 0, 1, true, false, [], ["2"], 9007199254740992]) {
    it(`preserves existing BigInt conversion ${JSON.stringify(value)}`, () => parity(field("monotonic_ns", value), true, true));
  }
  for (const value of ["-1", -1, "1.5", 1.5, "no", null, {}, ["2", "3"], undefined]) {
    it(`refuses negative/malformed BigInt conversion ${JSON.stringify(value)}`, () => parity(field("monotonic_ns", value), true, false));
  }
  it("preserves header/version and producer-error refusals", () => {
    for (const value of ["not-header", null, true]) parity(mutated(rows => { rows[0].event = value; }), true, false);
    for (const value of ["1", 2, true, null]) parity(mutated(rows => { rows[0].format_version = value; }), true, false);
    parity(field("event", "turn_error"), true, false);
    parity(field("event", "existing-unchecked-event"), true, true);
  });
  for (const complete of [false, true]) {
    it(`preserves empty/no-newline/malformed and partial semantics complete=${complete}`, () => {
      for (const raw of [Buffer.alloc(0), Buffer.from("\n\n"), Buffer.from(" "), Buffer.from("{broken}\n")]) parity(raw, complete, false);
      const first = encode([header()]);
      parity(Buffer.concat([first, Buffer.from('{"trailing":')]), complete, !complete);
      parity(Buffer.concat([first, Buffer.from([0xc3])]), complete, !complete);
      parity(Buffer.from(JSON.stringify(header())), complete, false);
      parity(Buffer.concat([first, Buffer.from(" \n")]), complete, false);
      parity(Buffer.concat([first, Buffer.from("{\"padding\":\""), Buffer.from([0xc3]), Buffer.from("\"}\n")]), complete, false);
    });
  }
  it("retains replacement decoding for malformed UTF8 inside an otherwise valid row", () => {
    const second = Buffer.concat([Buffer.from(JSON.stringify(row()).slice(0, -1) + ',"padding":"'), Buffer.from([0xc3]), Buffer.from('"}\n')]);
    parity(Buffer.concat([encode([header()]), second]), true, true);
  });
  it("uses UTF8 byte length for exact and over line limits", () => {
    const make = (extra: boolean) => {
      const value = { ...row(), padding: "" }, base = Buffer.byteLength(JSON.stringify(value)) + 1;
      value.padding = "é".repeat(Math.floor((caps.record_bytes - base) / 2));
      let text = JSON.stringify(value); text = text.slice(0, -2) + "x".repeat(caps.record_bytes - (Buffer.byteLength(text) + 1) + Number(extra)) + text.slice(-2);
      return Buffer.concat([encode([header()]), Buffer.from(text + "\n")]);
    };
    parity(make(false), true, true); parity(make(true), true, false);
  });
});

// Capacity cases stay outside instrumented browser trials. Digesting each complete
// parsed row avoids retaining two 128MiB parsed graphs simultaneously; these
// fixtures contain only finite numbers/ASCII strings, so JSON digests are exact.
function compact(parser: typeof traceRecords, body: Uint8Array) {
  const value = parser(body, true), digest = createHash("sha256");
  for (const record of value.records) digest.update(JSON.stringify(record) + "\n");
  return { complete: createHash("sha256").update(value.complete).digest("hex"), records: digest.digest("hex"),
    count: value.records.length, header: value.header, sameHeader: value.header === value.records[0], trailing: value.trailingPartialBytes };
}
function capacityParity(body: Uint8Array, accepted: boolean, count?: number) {
  if (!accepted) { parity(body, true, false); return; }
  const previous = compact(oldTraceRecords, body), current = compact(traceRecords, body);
  check(current).toEqual(previous); check(current.count).toBe(count); check(current.sameHeader).toBe(true); check(current.trailing).toBe(0);
}
describe("trace parser capacity boundaries without browser instrumentation", () => {
  it("accepts exact record count and rejects the next contiguous record", () => {
    const records = Array.from({ length: caps.records }, (_, index) => index === 0 ? header() : row(index + 1));
    // Full legacy parity runs in a separate Node process: instrumented assertion
    // construction at200000 rows blocks the unit worker's RPC heartbeat.
    const body = encode(records), exact = traceRecords(body, true);
    check(exact.records).toHaveLength(caps.records); check(exact.complete.equals(body)).toBe(true);
    check(exact.header).toBe(exact.records[0]); check(exact.trailingPartialBytes).toBe(0);
    records.push(row(caps.records + 1)); check(() => traceRecords(encode(records), true)).toThrow();
  }, 180_000);
  it("accepts the exact byte cap and rejects one additional byte", () => {
    const chunks = [encode([header()])]; let size = chunks[0].byteLength, ordinal = 2;
    while (size < caps.bytes) {
      const remaining = caps.bytes - size, target = Math.min(remaining, caps.record_bytes);
      const value = { ...row(ordinal++), padding: "" }, base = Buffer.byteLength(JSON.stringify(value)) + 1;
      check(target).toBeGreaterThanOrEqual(base); value.padding = "x".repeat(target - base);
      const chunk = Buffer.from(JSON.stringify(value) + "\n"); check(chunk.byteLength).toBe(target); chunks.push(chunk); size += chunk.byteLength;
    }
    const body = Buffer.concat(chunks); check(body.byteLength).toBe(caps.bytes);
    capacityParity(body, true, chunks.length); capacityParity(Buffer.concat([body, Buffer.from("\n")]), false);
  }, 180_000);
});
