import type { Entry, Point3D, Project, Selection, StandardAminoAcid } from "../api/types";

export type ExplicitEditScope = "all" | "selection";
export interface LigandEditorDraft {
  entryId: string;
  targetSeeded: boolean;
  atomSourceKey: string | null;
  element: string;
  charge: string;
  coordinates: [string, string, string];
  bondId: string;
  bondChoiceMade: boolean;
  atom1: string;
  atom2: string;
  bondOrder: string;
  hydrogenScope: ExplicitEditScope;
  rotatableBondId: string;
  rotationChoiceMade: boolean;
  angle: string;
  forceField: "auto" | "mmff" | "uff";
  maxIterations: string;
  cleanupScope: ExplicitEditScope;
}
export interface ProteinEditorDraft {
  entryId: string;
  targetSeeded: boolean;
  residueId: string;
  residueChoiceMade: boolean;
  chainId: string;
  chainChoiceMade: boolean;
  targetName: StandardAminoAcid;
  chainName: string;
  renumberStart: string;
  renumberStep: string;
  hydrogenScope: ExplicitEditScope;
  ph: string;
}
export interface MoreEditingDraft {
  category: "molecule" | "protein";
  molecule: LigandEditorDraft;
  protein: ProteinEditorDraft;
}

export const createLigandEditorDraft = (): LigandEditorDraft => ({ entryId: "", targetSeeded: false,
  atomSourceKey: null, element: "C", charge: "0", coordinates: ["0", "0", "0"],
  bondId: "", bondChoiceMade: false, atom1: "", atom2: "", bondOrder: "1", hydrogenScope: "all", rotatableBondId: "", rotationChoiceMade: false,
  angle: "30", forceField: "auto", maxIterations: "200", cleanupScope: "all" });
export const createProteinEditorDraft = (): ProteinEditorDraft => ({ entryId: "", targetSeeded: false,
  residueId: "", residueChoiceMade: false, chainId: "", chainChoiceMade: false,
  targetName: "ALA", chainName: "", renumberStart: "1", renumberStep: "1", hydrogenScope: "all", ph: "7" });
export const createMoreEditingDraft = (): MoreEditingDraft => ({ category: "molecule",
  molecule: createLigandEditorDraft(), protein: createProteinEditorDraft() });

/** Canonical deliberate selection only; an empty or ambiguous choice has no fallback. */
export function deliberateEditEntry(project: Project, selection: Selection, eligible: (entry: Entry) => boolean): string {
  const ids = new Set(selection.atoms.map(reference => reference.structure_id));
  if (ids.size !== 1 || !selection.atoms.length) return "";
  const entry = project.entries.find(value => value.visible && ids.has(value.id));
  if (!entry || !eligible(entry) || !entry.current_artifact_id) return "";
  const atoms = new Set(entry.atom_ids);
  return selection.atoms.every(reference => atoms.has(reference.atom_id)) ? entry.id : "";
}

export function finiteInput(value: string): number | null {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function integerInput(value: string): number | null {
  const number = finiteInput(value);
  return number !== null && Number.isSafeInteger(number) ? number : null;
}
export function coordinateInput(values: [string, string, string]): Point3D | null {
  const result = values.map(finiteInput);
  return result.every((value): value is number => value !== null) ? result as Point3D : null;
}

export function editEntryName(entry: Entry, entries: readonly Entry[]): string {
  return entries.some(other => other.id !== entry.id && other.name === entry.name) ? `${entry.name} (${entry.id})` : entry.name;
}
