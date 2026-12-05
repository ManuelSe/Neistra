import type { FilterCell, GuardedEntryFacts } from "../entryFilters/types";

interface HarnessCellReadout {
  readonly descriptorId: string;
  readonly state: FilterCell["state"] | "missing";
  readonly value: number | null;
}

/** Test presentation only. Scientific qualification and work remain matrix-owned. */
export function readHarnessCell(facts: GuardedEntryFacts | undefined, descriptorId: string): HarnessCellReadout {
  if (!facts) return { descriptorId, state: "missing", value: null };
  if (facts.state === "current" || facts.state === "unverified") {
    const cell = facts.cells.get(descriptorId);
    if (cell) return { descriptorId, state: cell.state, value: cell.state === "ready" ? cell.value : null };
    return { descriptorId, state: facts.state === "current" ? facts.missing : "pending", value: null };
  }
  return { descriptorId, state: facts.state, value: null };
}
