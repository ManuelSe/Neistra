import { included } from "../structures/workspace";
import type { Project, Selection, SelectionChannelAppearanceChange } from "../api/types";
import { captureProjectCommand } from "../coordinates/projectCommand";
import type { SelectionTargetContext } from "./capture";

export function selectionChannelAppearanceCommand(
  project: Project,
  selection: Selection,
  projectEpoch: number,
  change: SelectionChannelAppearanceChange,
  context: () => SelectionTargetContext,
  send: (project: Project, selection: Selection, change: SelectionChannelAppearanceChange) => Promise<Project>,
) {
  const selectedEntries = new Set(selection.atoms.map(atom => atom.structure_id));
  const artifacts = new Map(project.entries.filter(entry => entry.visible && selectedEntries.has(entry.id))
    .map(entry => [entry.id, entry.current_artifact_id]));

  const ownsSelection = (current: SelectionTargetContext) =>
    current.activeProjectId === project.id && current.selectionProjectId === project.id
    && current.projectEpoch === projectEpoch && current.selection === selection;

  const assertDispatchable = () => {
    const current = context();
    if (!ownsSelection(current) || current.project?.id !== project.id || current.project.revision !== project.revision) {
      throw new Error("The selection or project changed. Choose the appearance settings again.");
    }
    const currentArtifacts = new Map(current.project.entries.filter(included).map(entry => [entry.id, entry.current_artifact_id]));
    for (const id of selectedEntries) {
      const artifact = artifacts.get(id);
      if (!artifact || currentArtifacts.get(id) !== artifact) {
        throw new Error("A selected structure changed or is unavailable. Reopen styling to retry.");
      }
    }
  };
  assertDispatchable();
  return captureProjectCommand(project.id, () => send(project, selection, change), "quiet", {
    assertDispatchable,
    ownsFeedback: () => ownsSelection(context()),
  });
}
