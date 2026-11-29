/** Qualification-only stop handshake, before managed service cleanup. */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, readlink, link, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { FullConfig } from "@playwright/test";

const GRACE_NS = 10_000_000_000n;
const MAX_JSON = 256 * 1024;
const MAX_TRACE = 128 * 1024 * 1024;
const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const DECIMAL = /^(0|[1-9][0-9]*)$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const NONCE = "NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE";
type Json = Record<string, unknown>;
type Runner = "chromium" | "mobile-chromium";
export interface WindowContext {
  window: Runner;
  candidate: string;
  campaignNonce: string;
  dataDir: string;
  database: string;
  trace: string;
  directory: string;
  root: string;
}
interface Birth { pid: number; start_ticks: string; boot_id: string }
interface Binding {
  window: Runner; candidate: string; campaign_nonce: string; data_dir: string;
  database: string; trace: string; source_digest: string; source_count: number;
  supervisor: Birth; worker: Birth;
}
interface CleanupClocks {
  request_ns: string;
  completed_idle_ns: string;
  terminal_ns: string;
  parent_wait_ns: string;
  deadline_ns: string;
}
interface RecordRead { row: Json; bytes: Buffer; sha256: string }
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
// Match the control publisher's finite, sorted, ASCII JSON encoding. Requiring
// this exact representation also refuses duplicate keys and trailing material.
function controlJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(controlJson).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    const row = value as Json;
    return `{${Object.keys(row).sort().map(key => `${controlJson(key)}: ${controlJson(row[key])}`).join(", ")}}`;
  }
  const encoded = JSON.stringify(value);
  requireProof(typeof encoded === "string", "non-JSON control value");
  return encoded.replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
function controlRecord(bytes: Buffer): RecordRead {
  requireProof(bytes.length > 0 && bytes.length <= MAX_JSON, "invalid control record size");
  const row = object(JSON.parse(bytes.toString("utf8")));
  requireProof(bytes.equals(Buffer.from(controlJson(row) + "\n")), "noncanonical or duplicate-key control JSON");
  return { row, bytes, sha256: hash(bytes) };
}
function requireProof(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`Ordinary worker teardown refused: ${message}`);
}
function object(value: unknown): Json {
  requireProof(!!value && typeof value === "object" && !Array.isArray(value), "JSON object required");
  return value as Json;
}
function keys(row: Json, expected: string[]) {
  requireProof(JSON.stringify(Object.keys(row).sort()) === JSON.stringify([...expected].sort()), "unexpected JSON schema fields");
}
function exact(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (Array.isArray(actual) && Array.isArray(expected)) return actual.length === expected.length && actual.every((v, i) => exact(v, expected[i]));
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object" || Array.isArray(actual) || Array.isArray(expected)) return false;
  const a = actual as Json, b = expected as Json;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.hasOwn(b, key) && exact(a[key], b[key]));
}
function remaining(deadline: bigint): number {
  const left = deadline - process.hrtime.bigint();
  requireProof(left > 0n, "10-second ownership deadline exceeded");
  return Math.max(1, Math.ceil(Number(left) / 1e6));
}

/** Absence preserves the legacy caller's path and startup behavior. */
export function ordinaryWindowContext(environment: NodeJS.ProcessEnv = process.env, root = process.cwd()): WindowContext | undefined {
  const window = environment.NEISTRA_ORDINARY_WINDOW;
  if (window === undefined) return undefined;
  requireProof(window === "chromium" || window === "mobile-chromium", "invalid NEISTRA_ORDINARY_WINDOW");
  const candidate = environment.NEISTRA_QUALIFICATION_CANDIDATE;
  requireProof(typeof candidate === "string" && HEX40.test(candidate), "exact candidate required");
  requireProof(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", timeout: 1_000 }).trim() === candidate, "candidate differs from HEAD");
  const campaignNonce = environment[NONCE];
  requireProof(typeof campaignNonce === "string" && HEX64.test(campaignNonce), "exact campaign nonce required");
  const rawData = environment.NEISTRA_E2E_DATA_DIR;
  requireProof(typeof rawData === "string" && /^[A-Za-z0-9._/-]+$/.test(rawData)
    && isAbsolute(rawData) && resolve(rawData) === rawData && rawData !== "/", "dedicated canonical data directory required");
  const dataDir = resolve(root, rawData), trace = resolve(dataDir, "qualification", `ordinary-${window}`, "worker-turns.jsonl");
  requireProof(environment.NEISTRA_PROPERTY_WORKER_TRACE === trace, "exact canonical ordinary trace required");
  for (const name of ["MOLWEAVE_E2E_DATA_DIR", "NEISTRA_DATA_DIR", "MOLWEAVE_DATA_DIR"]) {
    requireProof(environment[name] === undefined || resolve(root, environment[name]!) === dataDir, `conflicting ${name}`);
  }
  for (const name of ["NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL", "DATABASE_URL"]) requireProof(environment[name] === undefined, `unexpected ${name}`);
  requireProof(environment.NEISTRA_ENTRY_FILTER_WORKER_STAGING === undefined, "ordinary window cannot stage worker turns");
  return { window, candidate, campaignNonce, dataDir, database: join(dataDir, "neistra.db"), trace, directory: dirname(trace), root: resolve(root) };
}

export function ordinaryTracePath(dataDir: string, environment: NodeJS.ProcessEnv = process.env): string {
  const window = environment.NEISTRA_ORDINARY_WINDOW;
  requireProof(window === undefined || window === "chromium" || window === "mobile-chromium", "invalid NEISTRA_ORDINARY_WINDOW");
  return window === undefined ? resolve(dataDir, "qualification/worker-turns.jsonl")
    : resolve(dataDir, "qualification", `ordinary-${window}`, "worker-turns.jsonl");
}

async function safeComponents(path: string) {
  requireProof(isAbsolute(path) && resolve(path) === path, "noncanonical evidence path");
  let current = "/";
  for (const part of path.split("/").filter(Boolean)) {
    current = join(current, part);
    const info = await lstat(current);
    requireProof(!info.isSymbolicLink() && info.isDirectory(), "unsafe evidence directory");
  }
}
class HeldDirectory {
  readonly path: string;
  readonly handle: FileHandle;
  readonly dev: number;
  readonly ino: number;
  constructor(path: string, handle: FileHandle, dev: number, ino: number) {
    this.path = path; this.handle = handle; this.dev = dev; this.ino = ino;
  }
  static async acquire(path: string) {
    await safeComponents(path);
    const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      const held = new HeldDirectory(path, handle, info.dev, info.ino);
      await held.check();
      return held;
    } catch (error) { await handle.close(); throw error; }
  }
  file(name: string) {
    requireProof(/^[a-z][a-z0-9.-]*$/.test(name), "unsafe evidence filename");
    return `/proc/self/fd/${this.handle.fd}/${name}`;
  }
  async check() {
    await safeComponents(this.path);
    const current = await lstat(this.path);
    requireProof(current.dev === this.dev && current.ino === this.ino, "evidence directory changed");
  }
  async absent(name: string) {
    try { await lstat(this.file(name)); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
    throw new Error(`Ordinary worker teardown refused: existing ${name}`);
  }
  async read(name: string, limit = MAX_JSON): Promise<RecordRead | undefined> {
    await this.check();
    let handle: FileHandle;
    try { handle = await open(this.file(name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
    try {
      const before = await handle.stat();
      requireProof(before.isFile() && before.uid === process.getuid?.() && before.size > 0 && before.size <= limit, `unsafe ${name}`);
      const buffer = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const bytes = buffer.subarray(0, bytesRead);
      const after = await handle.stat(), named = await lstat(this.file(name));
      requireProof(bytes.length === before.size && before.dev === after.dev && before.ino === after.ino
        && before.size === after.size && before.mtimeMs === after.mtimeMs
        && before.ino === named.ino && before.dev === named.dev && !named.isSymbolicLink(), `${name} changed while reading`);
      await this.check();
      return controlRecord(bytes);
    } finally { await handle.close(); }
  }
  async publish(name: string, row: Json) {
    await this.check();
    const temporary = `.stop-${randomBytes(16).toString("hex")}.tmp`;
    const tempPath = `/proc/self/fd/${this.handle.fd}/${temporary}`;
    const bytes = Buffer.from(controlJson(row) + "\n");
    const handle = await open(tempPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    try { await this.check(); await link(tempPath, this.file(name)); await this.handle.sync(); }
    finally { await unlink(tempPath); await this.handle.sync(); }
    await this.check();
    return { row, bytes, sha256: hash(bytes) };
  }
}
function birth(value: unknown): Birth {
  const row = object(value); keys(row, ["pid", "start_ticks", "boot_id"]);
  requireProof(Number.isSafeInteger(row.pid) && Number(row.pid) > 0 && typeof row.start_ticks === "string"
    && DECIMAL.test(row.start_ticks) && BigInt(row.start_ticks) > 0n && typeof row.boot_id === "string" && UUID.test(row.boot_id), "invalid process birth");
  return row as unknown as Birth;
}
async function liveBirth(expected: Birth, context: WindowContext, parent?: Birth, command?: string[]) {
  const boot = (await readFile("/proc/sys/kernel/random/boot_id", "utf8")).trim();
  const raw = await readFile(`/proc/${expected.pid}/stat`, "utf8");
  const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
  requireProof(boot === expected.boot_id && fields[19] === expected.start_ticks && !["Z", "X", "x"].includes(fields[0]), "process birth changed or worker already exited");
  if (parent) requireProof(fields[1] === String(parent.pid), "worker parent does not own its wait");
  const environment = new Map((await readFile(`/proc/${expected.pid}/environ`, "utf8")).split("\0").filter(Boolean).map(item => {
    const equals = item.indexOf("="); return [item.slice(0, equals), item.slice(equals + 1)];
  }));
  for (const [name, value] of Object.entries({ NEISTRA_ORDINARY_WINDOW: context.window, NEISTRA_QUALIFICATION_CANDIDATE: context.candidate,
    [NONCE]: context.campaignNonce, NEISTRA_DATA_DIR: context.dataDir, NEISTRA_PROPERTY_WORKER_TRACE: context.trace })) {
    requireProof(environment.get(name) === value, "owned process lacks exact window environment");
  }
  if (command) {
    const actual = (await readFile(`/proc/${expected.pid}/cmdline`, "utf8")).split("\0").filter(Boolean);
    const relativeSupervisor = command[2] === "tests.support.qualification_worker_window"
      && exact(actual, [".venv/bin/python", ...command.slice(1)])
      && await readlink(`/proc/${expected.pid}/cwd`) === context.root;
    requireProof(exact(actual, command) || relativeSupervisor, "owned process command differs");
  }
}
async function currentSource(context: WindowContext, deadline: bigint): Promise<{ digest: string; count: number }> {
  const code = "import json; from tests.support.ligand_property_performance_qualification import source_inventory,sha_json; s=source_inventory(); print(json.dumps({'digest':sha_json(s),'count':len(s)}))";
  const raw = execFileSync(resolve(context.root, ".venv/bin/python"), ["-c", code], {
    cwd: context.root, env: process.env, encoding: "utf8", timeout: remaining(deadline), maxBuffer: MAX_JSON,
  });
  const result = object(JSON.parse(raw)); keys(result, ["digest", "count"]);
  requireProof(typeof result.digest === "string" && HEX64.test(result.digest) && Number.isSafeInteger(result.count) && Number(result.count) > 0, "source inventory unavailable");
  return result as { digest: string; count: number };
}
function ownerBinding(owner: RecordRead, context: WindowContext, source: { digest: string; count: number }): Binding {
  keys(owner.row, ["schema", "binding", "command"]);
  requireProof(owner.row.schema === "ordinary-worker-owner-v1", "invalid owner schema");
  const binding = object(owner.row.binding);
  keys(binding, ["window", "candidate", "campaign_nonce", "data_dir", "database", "trace", "source_digest", "source_count", "supervisor", "worker"]);
  requireProof(binding.window === context.window && binding.candidate === context.candidate && binding.campaign_nonce === context.campaignNonce
    && binding.data_dir === context.dataDir && binding.database === context.database && binding.trace === context.trace
    && binding.source_digest === source.digest && binding.source_count === source.count, "owner binding differs from current window/source/store");
  const worker = birth(binding.worker), supervisor = birth(binding.supervisor);
  requireProof(worker.pid !== supervisor.pid, "worker cannot own its parent wait");
  requireProof(exact(owner.row.command, [join(context.root, ".venv/bin/python"), "-m", "tests.support.ligand_property_performance_qualification", "worker", "--trace", context.trace]), "invalid owner command");
  return binding as unknown as Binding;
}
function ackBinding(ack: RecordRead, binding: Binding, owner: RecordRead, request: RecordRead) {
  keys(ack.row, ["schema", "binding", "owner_sha256", "request_sha256", "request_nonce", "boundary_turn", "trace_records", "trace_bytes", "trace_sha256"]);
  requireProof(ack.row.schema === "ordinary-worker-stop-ack-v1" && exact(ack.row.binding, binding)
    && ack.row.owner_sha256 === owner.sha256 && ack.row.request_sha256 === request.sha256 && ack.row.request_nonce === request.row.request_nonce, "acknowledgment does not match fresh request/owner");
  requireProof(Number.isSafeInteger(ack.row.boundary_turn) && Number(ack.row.boundary_turn) > 0 && Number(ack.row.boundary_turn) <= 100_000
    && Number.isSafeInteger(ack.row.trace_records) && Number(ack.row.trace_records) > 0 && Number(ack.row.trace_records) <= 200_000
    && Number.isSafeInteger(ack.row.trace_bytes) && Number(ack.row.trace_bytes) > 0 && Number(ack.row.trace_bytes) <= MAX_TRACE
    && typeof ack.row.trace_sha256 === "string" && HEX64.test(ack.row.trace_sha256), "invalid sealed trace bounds");
}
function requestBinding(request: RecordRead, binding: Binding, owner: RecordRead) {
  keys(request.row, ["schema", "binding", "owner_sha256", "request_nonce", "requested_monotonic_ns", "deadline_monotonic_ns"]);
  requireProof(request.row.schema === "ordinary-worker-stop-request-v1" && exact(request.row.binding, binding)
    && request.row.owner_sha256 === owner.sha256 && typeof request.row.request_nonce === "string" && HEX64.test(request.row.request_nonce)
    && typeof request.row.requested_monotonic_ns === "string" && DECIMAL.test(request.row.requested_monotonic_ns)
    && typeof request.row.deadline_monotonic_ns === "string" && DECIMAL.test(request.row.deadline_monotonic_ns)
    && BigInt(request.row.deadline_monotonic_ns) - BigInt(request.row.requested_monotonic_ns) === GRACE_NS,
  "request lacks exact binding or fixed ownership grace");
}
function exitBinding(exit: RecordRead, binding: Binding, owner: RecordRead, ack: RecordRead, request: RecordRead) {
  keys(exit.row, ["schema", "binding", "owner_sha256", "exit_code", "wait_observed", "waited_monotonic_ns", "ack_sha256", "error"]);
  requireProof(exit.row.schema === "ordinary-worker-exit-v1" && exact(exit.row.binding, binding) && exit.row.owner_sha256 === owner.sha256
    && exit.row.ack_sha256 === ack.sha256 && exit.row.exit_code === 0 && exit.row.wait_observed === true && exit.row.error === null, "missing successful actual parent wait");
  requireProof(typeof exit.row.waited_monotonic_ns === "string" && DECIMAL.test(exit.row.waited_monotonic_ns)
    && BigInt(exit.row.waited_monotonic_ns) >= BigInt(String(request.row.requested_monotonic_ns))
    && BigInt(exit.row.waited_monotonic_ns) <= BigInt(String(request.row.deadline_monotonic_ns)), "parent wait lies outside ownership grace");
}

/** The final receipt join is shared by the live hook and offline refusal controls. */
export function validateOrdinaryWindowProof(context: WindowContext, source: { digest: string; count: number },
  records: { owner: Buffer; request: Buffer; ack: Buffer; exit: Buffer }): void {
  const owner = controlRecord(records.owner), request = controlRecord(records.request), ack = controlRecord(records.ack), exit = controlRecord(records.exit);
  const binding = ownerBinding(owner, context, source);
  requestBinding(request, binding, owner); ackBinding(ack, binding, owner, request); exitBinding(exit, binding, owner, ack, request);
}

/** Validate optional normal-EOF cleanup without consulting live processes or time. */
export function validateOrdinaryResourceTrackerCleanup(value: unknown, binding: Binding, root: string, clocks: CleanupClocks): void {
  const terminal = object(value);
  if (!Object.hasOwn(terminal, "resource_tracker_cleanup")) return;
  requireProof(terminal.event === "worker_stopped", "tracker cleanup outside terminal worker seal");
  const cleanup = object(terminal.resource_tracker_cleanup);
  keys(cleanup, ["schema", "python_version", "stdlib_source_sha256", "worker_birth", "tracker_birth", "tracker_ppid",
    "tracker_argv", "pipe", "eof_monotonic_ns", "waited_monotonic_ns", "wait_status", "exit_code", "normal_eof", "actual_waitpid"]);
  requireProof(cleanup.schema === "ordinary-resource-tracker-cleanup-v1" && cleanup.python_version === "3.12.3"
    && cleanup.stdlib_source_sha256 === "b0099f5e2285fe2462b77c47bbf29220b57c778741a34f386c10c1e9940884c8",
  "unqualified resource tracker implementation");
  requireProof(exact(cleanup.worker_birth, binding.worker), "resource tracker worker birth differs");
  const tracker = birth(cleanup.tracker_birth);
  requireProof(tracker.pid > 1 && tracker.pid !== binding.worker.pid && tracker.pid !== binding.supervisor.pid
    && tracker.boot_id === binding.worker.boot_id && BigInt(tracker.start_ticks) >= BigInt(binding.worker.start_ticks)
    && Number.isSafeInteger(cleanup.tracker_ppid) && cleanup.tracker_ppid === binding.worker.pid,
  "resource tracker ownership differs");
  const pipe = object(cleanup.pipe);
  keys(pipe, ["device", "inode", "write_fd", "read_fd"]);
  requireProof(["device", "inode", "write_fd", "read_fd"].every(key => Number.isSafeInteger(pipe[key]) && Number(pipe[key]) >= 0)
    && Number(pipe.inode) > 0 && pipe.write_fd !== pipe.read_fd, "invalid resource tracker pipe identity");
  requireProof(exact(cleanup.tracker_argv, [join(root, ".venv/bin/python"), "-c",
    `from multiprocessing.resource_tracker import main;main(${Number(pipe.read_fd)})`]), "resource tracker command differs");
  requireProof(Number.isSafeInteger(cleanup.wait_status) && cleanup.wait_status === 0
    && Number.isSafeInteger(cleanup.exit_code) && cleanup.exit_code === 0
    && cleanup.normal_eof === true && cleanup.actual_waitpid === true, "resource tracker lacks actual successful normal EOF wait");
  const chain = [clocks.request_ns, clocks.completed_idle_ns, cleanup.eof_monotonic_ns, cleanup.waited_monotonic_ns,
    clocks.terminal_ns, clocks.parent_wait_ns, clocks.deadline_ns];
  requireProof(chain.every(item => typeof item === "string" && /^[1-9][0-9]*$/.test(item)), "invalid resource tracker monotonic clock");
  const times = chain.map(item => BigInt(item as string));
  requireProof(times.every((item, index) => index === 0 || item >= times[index - 1])
    && times.at(-1)! - times[0] === GRACE_NS, "resource tracker cleanup lies outside original completed idle boundary or ownership grace");
}

async function sealedTrace(directory: HeldDirectory, ack: RecordRead, binding: Binding, owner: RecordRead, request: RecordRead, exit: RecordRead, deadline: bigint, root: string) {
  await directory.absent("worker-turns.jsonl.incomplete.json");
  const sources = await directory.read("worker-turns.sources.json");
  requireProof(sources && Object.keys(sources.row).length === binding.source_count
    && Object.entries(sources.row).every(([path, digest]) => /^[A-Za-z0-9._/-]+$/.test(path) && !isAbsolute(path)
      && !path.split("/").includes("..") && typeof digest === "string" && HEX64.test(digest))
    && hash(JSON.stringify(Object.fromEntries(Object.entries(sources.row).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))) === binding.source_digest,
  "trace source companion differs from current inventory");
  const handle = await open(directory.file("worker-turns.jsonl"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    requireProof(info.isFile() && info.nlink === 1 && info.size === ack.row.trace_bytes && info.size <= MAX_TRACE, "trace size differs from seal");
    const digest = createHash("sha256");
    let partial = Buffer.alloc(0), count = 0, previousTime = -1n, terminal: Json | undefined;
    let activeTurn: number | undefined, lastTurn = 0, completed: Json | undefined;
    for await (const chunk of handle.createReadStream({ autoClose: false, highWaterMark: MAX_JSON })) {
      remaining(deadline); digest.update(chunk);
      partial = Buffer.concat([partial, chunk]);
      let newline: number;
      while ((newline = partial.indexOf(10)) !== -1) {
        requireProof(newline + 1 <= MAX_JSON, "trace record cap exceeded");
        const row = object(JSON.parse(partial.subarray(0, newline).toString("utf8")));
        partial = partial.subarray(newline + 1); count++;
        requireProof(row.record === count && count <= 200_000 && typeof row.monotonic_ns === "string" && DECIMAL.test(row.monotonic_ns)
          && BigInt(row.monotonic_ns) >= previousTime, "trace sequence or clock discontinuity");
        previousTime = BigInt(row.monotonic_ns);
        if (count === 1) requireProof(row.event === "header" && row.format_version === 1 && row.worker_pid === binding.worker.pid
          && row.database === binding.database && row.data_dir === binding.data_dir && row.source_digest === binding.source_digest
          && row.source_count === binding.source_count && exact(row.ordinary_window, binding) && row.owner_sha256 === owner.sha256
          && row.sources === "worker-turns.sources.json"
          && BigInt(row.monotonic_ns) <= BigInt(String(request.row.requested_monotonic_ns))
          && exact(row.caps, { bytes: MAX_TRACE, records: 200_000, turns: 100_000, record_bytes: MAX_JSON }), "trace header differs from owner");
        requireProof(terminal === undefined, "trace continues after terminal worker seal");
        if (row.event === "turn_begin") {
          requireProof(activeTurn === undefined && row.turn === lastTurn + 1 && Number(row.turn) <= 100_000, "noncontiguous or overlapping worker turn");
          activeTurn = Number(row.turn); lastTurn = activeTurn;
        } else if (row.event === "turn_end") {
          requireProof(activeTurn !== undefined && row.turn === activeTurn && typeof row.worked === "boolean", "missing completed original worker turn");
          activeTurn = undefined; completed = row;
        } else requireProof(row.turn === (activeTurn ?? null), "trace event outside owning turn");
        if (row.event === "worker_stopped") terminal = row;
      }
      requireProof(partial.length < MAX_JSON, "unterminated oversized trace record");
    }
    requireProof(partial.length === 0 && count === ack.row.trace_records && digest.digest("hex") === ack.row.trace_sha256, "trace incomplete or changed after seal");
    requireProof(terminal && terminal.boundary_turn === ack.row.boundary_turn && terminal.request_sha256 === request.sha256
      && terminal.request_nonce === request.row.request_nonce && previousTime >= BigInt(String(request.row.requested_monotonic_ns))
      && previousTime <= BigInt(String(exit.row.waited_monotonic_ns)), "terminal trace lacks requested completed idle boundary");
    const materialize = completed?.materialize as Json | undefined;
    requireProof(completed, "sealed trace lacks completed worker turn");
    requireProof(activeTurn === undefined && completed.turn === ack.row.boundary_turn && completed.worked === false
      && Number.isSafeInteger(completed.ordinary_checks) && Number(completed.ordinary_checks) >= 1 && completed.owners_observed === true
      && exact(completed.ordinary_claims, []) && exact(completed.active_owners, []) && materialize
      && (materialize.kind === "None" || materialize.kind === "False") && exact(materialize.admitted, [])
      && typeof completed.monotonic_ns === "string" && BigInt(completed.monotonic_ns) >= BigInt(String(request.row.requested_monotonic_ns)),
    "sealed trace lacks fresh empty completed original turn");
    validateOrdinaryResourceTrackerCleanup(terminal, binding, root, {
      request_ns: String(request.row.requested_monotonic_ns), completed_idle_ns: String(completed.monotonic_ns),
      terminal_ns: String(terminal.monotonic_ns), parent_wait_ns: String(exit.row.waited_monotonic_ns),
      deadline_ns: String(request.row.deadline_monotonic_ns),
    });
    const after = await handle.stat(), named = await lstat(directory.file("worker-turns.jsonl"));
    requireProof(after.size === info.size && after.ino === info.ino && after.mtimeMs === info.mtimeMs && named.ino === info.ino && named.dev === info.dev && !named.isSymbolicLink(), "sealed trace mutated");
    await directory.absent("worker-turns.jsonl.incomplete.json");
  } finally { await handle.close(); }
}

export async function stopOrdinaryWindow(context: WindowContext, signal?: AbortSignal): Promise<void> {
  const started = process.hrtime.bigint(), deadline = started + GRACE_NS;
  const interrupted = () => requireProof(!signal?.aborted, "teardown interrupted");
  interrupted();
  const directory = await HeldDirectory.acquire(context.directory);
  try {
    for (const name of ["stop-request.json", "stop-ack.json", "worker-exit.json", "worker-turns.jsonl.incomplete.json"]) await directory.absent(name);
    const owner = await directory.read("worker-owner.json"); requireProof(owner, "worker owner missing");
    const source = await currentSource(context, deadline), binding = ownerBinding(owner, context, source);
    await liveBirth(binding.worker, context, binding.supervisor, owner.row.command as string[]);
    await liveBirth(binding.supervisor, context, undefined, [join(context.root, ".venv/bin/python"), "-m", "tests.support.qualification_worker_window"]);
    interrupted(); remaining(deadline);
    // The fixed grace starts with the request; preparation consumes that same budget.
    const request = await directory.publish("stop-request.json", {
      schema: "ordinary-worker-stop-request-v1", binding, owner_sha256: owner.sha256,
      request_nonce: randomBytes(32).toString("hex"), requested_monotonic_ns: started.toString(), deadline_monotonic_ns: deadline.toString(),
    });
    let ack: RecordRead | undefined;
    while (true) {
      interrupted(); remaining(deadline);
      const next = await directory.read("stop-ack.json");
      if (next) { ackBinding(next, binding, owner, request); ack = next; }
      const exit = await directory.read("worker-exit.json");
      if (exit) {
        requireProof(ack, "parent exited without matching completed idle boundary");
        exitBinding(exit, binding, owner, ack, request);
        await sealedTrace(directory, ack, binding, owner, request, exit, deadline, context.root);
        const ownerAfter = await directory.read("worker-owner.json"), ackAfter = await directory.read("stop-ack.json"), requestAfter = await directory.read("stop-request.json"), exitAfter = await directory.read("worker-exit.json");
        requireProof(ownerAfter?.sha256 === owner.sha256 && ackAfter?.sha256 === ack.sha256 && requestAfter?.sha256 === request.sha256 && exitAfter?.sha256 === exit.sha256, "control evidence changed");
        validateOrdinaryWindowProof(context, source, { owner: owner.bytes, request: request.bytes, ack: ack.bytes, exit: exit.bytes });
        requireProof(exact(await currentSource(context, deadline), source), "sources changed during teardown");
        interrupted(); remaining(deadline); await directory.check(); return;
      }
      await new Promise<void>(done => setTimeout(done, Math.min(20, remaining(deadline))));
    }
  } finally { await directory.handle.close(); }
}

export default async function ordinaryWindowTeardown(config: FullConfig) {
  const context = ordinaryWindowContext();
  if (!context) return;
  requireProof(config.projects.length === 1 && config.projects[0].name === context.window, "runner/ordinary-window pairing differs");
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  try { await stopOrdinaryWindow(context, controller.signal); }
  finally { process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt); }
}
