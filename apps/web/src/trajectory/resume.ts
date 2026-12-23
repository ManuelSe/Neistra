import { flushSelections } from "./selection";
import type { TrajectoryDescriptor } from "../api/types";
import type { PlaybackSettings } from "./playback";

const writes = new Map<string, Promise<void>>();
const failures = new Set<string>();
const active = new Set<ResumeWriter>();

export async function flushPlayers(projectId: string, entries?: ReadonlySet<string>) {
  const prefix = root(projectId);
  await flushSelections(projectId, entries);
  const relevant = (url: string) => url.startsWith(prefix) && (!entries || entries.has(url.slice(prefix.length)));
  await Promise.all([...active].filter(writer => relevant(writer.url)).map(writer => writer.flush()));
  while ([...writes.keys()].some(relevant)) {
    await Promise.all([...writes].filter(([url]) => relevant(url)).map(([, task]) => task));
  }
  if ([...failures].some(relevant)) throw Error("Unsaved trajectory settings.");
}

function root(project: string) {
  return `/api/v1/projects/${project}/trajectories/`;
}

interface Snapshot { revision: number; settings: PlaybackSettings }
async function receive<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw Error(error?.detail?.message ?? "Could not access player settings. Retry.");
  }
  return await response.json() as T;
}

/** One revision owner per mounted recording. Coalesce seeks while a write is in flight. */
export class ResumeWriter {
  readonly url: string;
  private readonly ids: { topology: string; segment: string };
  private pending?: PlaybackSettings;
  private saved?: Snapshot;
  private saving = false;
  private failed = false;

  constructor(readonly projectId: string, entry: string, source: TrajectoryDescriptor,
    private readonly report: (reason: unknown) => void, readonly flush: () => Promise<void>) {
    this.url = root(projectId) + entry;
    this.ids = { topology: source.topology.id, segment: source.binding || source.segments[0].id };
  }

  async read(signal: AbortSignal) {
    await writes.get(this.url)?.catch(() => undefined);
    this.saved = await receive<Snapshot>(this.url + "/presentation", { signal });
    if (!signal.aborted) {
      active.add(this);
      if (failures.delete(this.url)) this.report(Error("Previous changes were lost. Reloaded the saved settings."));
    }
    return this.saved.settings;
  }

  async time(time_ps: number, signal: AbortSignal) {
    const query = new URLSearchParams({ ...this.ids, time_ps: String(time_ps) });
    const result = await receive<{ index: number }>(this.url + "/time?" + query.toString(), { signal });
    return result.index;
  }

  close() { active.delete(this); }

  save(settings: PlaybackSettings) {
    if (!this.saved || this.failed) return;
    this.pending = settings;
    if (this.saving) return;
    this.saving = true;
    const write = this.drain();
    writes.set(this.url, write);
    void write.catch((error: unknown) => {
      failures.add(this.url);
      this.failed = true;
      this.report(error);
    }).finally(() => {
      this.saving = false;
      if (writes.get(this.url) === write) writes.delete(this.url);
      if (this.pending) this.save(this.pending);
    });
  }

  private async drain() {
    while (this.pending && this.saved) {
      const settings = this.pending;
      this.pending = undefined;
      if (JSON.stringify(settings) === JSON.stringify(this.saved.settings)) continue;
      const body = JSON.stringify({ expected_revision: this.saved.revision, ...this.ids, settings });
      this.saved = await receive<Snapshot>(this.url + "/presentation", {
        method: "PUT", keepalive: body.length < 48000, headers: { "Content-Type": "application/json" },
        body,
      });
    }
  }
}
