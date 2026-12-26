import type { CoordinatePatch, Entry, Project } from "../api/types";
import type { LigandCandidate } from "../ligands/types";

export const methods = {
  automatic: ["Automatic", "Choose for each mobile by identity, common scaffold and support for chemical features or shape."],
  identical: ["Identical", "Compare poses of the same compound, allowing reordered atoms and symmetric matches."],
  scaffold: ["Common scaffold", "Fit a shared core in related compounds with different substituents."],
  shape: ["Shape", "Compare overall volumes across scaffolds without matching chemical features."],
  combined: ["Shape + features", "Balance volume and chemical overlap equally. Check protonation and bond orders."],
  pharmacophore: ["Pharmacophore", "Match at least three noncollinear chemical sites. Assignments depend on chemical state."],
  manual: ["Atom pairs", "Specify corresponding heavy atoms to test an orientation or resolve symmetry."],
} as const;
export type Method = keyof typeof methods;
export type AtomPair = [number, number];
export type LigandDraft = {
  reference_id: string;
  mobile_ids: string[];
  copies: boolean;
  options: {
    kind: "ligand"; method: Method; flexible: boolean; samples: number;
    pairs: Record<string, AtomPair[]>;
  };
  embedded?: { candidate: LigandCandidate; hash: string };
};
export type LigandReport = {
  method: Method; reason: string; warnings: string[]; atom_pairs: AtomPair[];
  rmsd: number | null; reference_coverage: number | null; mobile_coverage: number | null;
  shape_score: number | null; feature_score: number | null; matched_features: number | null;
  sampling: null | {
    seed: number; requested: number; generated: number; accepted: number;
    change_rmsd: number; version: string; active_conformer_id: number;
  };
};
export type AlignmentOutcome<R> = {
  reports: Record<string, R>; errors: Record<string, string>; digest: string;
  patches: CoordinatePatch[]; project: Project | null;
};
export type LigandPanelState = {
  entries: Entry[]; labels: Map<string, string>; draft: LigandDraft;
  phase: "preview" | "apply" | null; progressId?: string; blocked: boolean;
  message?: string; result?: AlignmentOutcome<LigandReport>; committed?: number; revision: number;
  change: (draft: LigandDraft) => void; run: (draft: LigandDraft, apply?: boolean) => void;
  close: () => void; undo: () => void; stop: () => void;
};

export function ligandDraft(entries: Entry[]): LigandDraft {
  const movable = entries.filter(e => e.structure_type === "ligand");
  const reference = movable.length > 1 ? movable[0] : entries.find(e => e.structure_type !== "ligand") ?? movable[0];
  return {
    reference_id: reference?.id ?? "", mobile_ids: movable.filter(e => e !== reference).map(e => e.id),
    copies: false, options: { kind: "ligand", method: "automatic", flexible: false, samples: 8, pairs: {} },
  };
}

export function ligandRequest({ embedded, options, ...targets }: LigandDraft) {
  const reference = embedded ? { candidate_key: embedded.candidate.candidate_key, input_hash: embedded.hash } : {};
  return { ...targets, options: { ...options, ...reference, pairs: options.method === "manual" ? options.pairs : {} } };
}

export function chooseMobiles(draft: LigandDraft, mobile_ids: string[]): LigandDraft {
  const chosen = new Set(mobile_ids);
  const pairs = Object.fromEntries(Object.entries(draft.options.pairs).filter(([id]) => chosen.has(id)));
  return { ...draft, mobile_ids, options: { ...draft.options, pairs } };
}

export function chooseReference(draft: LigandDraft, id: string, entries: Entry[]): LigandDraft {
  if (id === draft.reference_id) return draft;
  const selected = new Set(draft.mobile_ids);
  // Swap a selected mobile with the old reference, or make the former reference
  // mobile when choosing an embedded ligand from a previously complete set.
  if (selected.has(id) || entries.every(e =>
    e.structure_type !== "ligand" || e.id === draft.reference_id || selected.has(e.id))) selected.add(draft.reference_id);
  const mobile_ids = entries.filter(e => e.structure_type === "ligand" && e.id !== id && selected.has(e.id)).map(e => e.id);
  return { ...draft, reference_id: id, embedded: undefined, mobile_ids, options: { ...draft.options, pairs: {} } };
}
