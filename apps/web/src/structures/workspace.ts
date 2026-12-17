import type { Entry, Project } from "../api/types";

// Inclusion belongs to the entry. Component masks and hidden hydrogens affect
// presentation inside that entry and must never narrow its chemical graph.
export const included = (entry: Entry): boolean => entry.visible;

export function workspaceEntries(entries: Entry[]): Entry[] {
  return entries.every(included) ? entries : entries.filter(included);
}

export function includedEntry(project: Project | undefined, id: string | null | undefined) {
  return project?.entries.find(entry => entry.id === id && included(entry));
}
