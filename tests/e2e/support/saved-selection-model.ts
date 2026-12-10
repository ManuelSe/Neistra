import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { Project, SavedSelection, Selection } from "../../../apps/web/src/api/types";
import type * as SelectionModule from "../../../apps/web/src/selection/selection";
import type * as SelectionStoreModule from "../../../apps/web/src/store/selection";
import type * as WorkspaceModule from "../../../apps/web/src/store/workspace";

/** Inspect the retained canonical model; there is deliberately no saved-selection UI. */
export async function currentSelection(page: Page, projectId: string): Promise<Selection> {
  return page.evaluate(async id => {
    const selectionPath = "/src/store/selection.ts", workspacePath = "/src/store/workspace.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ selectionPath) as typeof SelectionStoreModule;
    const { useWorkspaceStore } = await import(/* @vite-ignore */ workspacePath) as typeof WorkspaceModule;
    if (useWorkspaceStore.getState().activeProjectId !== id || useSelectionStore.getState().projectId !== id)
      throw new Error("Selection model belongs to another project visit.");
    return structuredClone(useSelectionStore.getState().selection);
  }, projectId);
}

export async function readSavedSelection(request: APIRequestContext, projectId: string, name: string): Promise<SavedSelection> {
  const response = await request.get(`/api/v1/projects/${projectId}`);
  expect(response.status()).toBe(200);
  const project = await response.json() as Project;
  const matches = project.saved_selections.filter(value => value.name === name);
  expect(matches).toHaveLength(1);
  return matches[0];
}

/** Existing durable API command; the response is not a synthetic UI acknowledgment. */
export async function saveCurrentSelection(page: Page, request: APIRequestContext, projectId: string, name: string): Promise<Project> {
  return saveSelectionModel(request, projectId, name, await currentSelection(page, projectId));
}

/** Save a previously captured exact model before a deliberate canonical reload. */
export async function saveSelectionModel(request: APIRequestContext, projectId: string, name: string, selection: Selection): Promise<Project> {
  const response = await request.get(`/api/v1/projects/${projectId}`);
  expect(response.status()).toBe(200);
  const before = await response.json() as Project;
  const saved = await request.post(`/api/v1/projects/${projectId}/selections`, {
    data: { expected_revision: before.revision, name, selection },
  });
  expect(saved.status()).toBe(201);
  const after = await saved.json() as Project;
  expect(after.revision).toBe(before.revision + 1);
  const record = after.saved_selections.find(value => value.name === name);
  expect(record?.atom_references).toEqual(selection.atoms);
  expect(record?.granularity).toBe(selection.granularity);
  return after;
}

/** Reconstruct a service-read saved model through the retained canonical reducer. */
export async function restoreSavedSelection(page: Page, projectId: string, saved: SavedSelection): Promise<void> {
  await page.evaluate(async ({ id, saved }) => {
    const selectionPath = "/src/store/selection.ts", workspacePath = "/src/store/workspace.ts", reducerPath = "/src/selection/selection.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ selectionPath) as typeof SelectionStoreModule;
    const { useWorkspaceStore } = await import(/* @vite-ignore */ workspacePath) as typeof WorkspaceModule;
    const { canonicalSelection } = await import(/* @vite-ignore */ reducerPath) as typeof SelectionModule;
    if (useWorkspaceStore.getState().activeProjectId !== id || useSelectionStore.getState().projectId !== id)
      throw new Error("Saved selection cannot be restored in another project visit.");
    useSelectionStore.getState().replace(canonicalSelection(saved.atom_references, saved.granularity, "saved"));
  }, { id: projectId, saved });
}
