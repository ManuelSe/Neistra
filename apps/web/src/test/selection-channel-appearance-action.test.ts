import { describe, expect, it, vi } from "vitest";
import type { SelectionChannelAppearanceChange } from "../api/types";
import { dispatchProjectCommand } from "../coordinates/projectCommand";
import type { SelectionTargetContext } from "../selection/capture";
import { selectionChannelAppearanceCommand } from "../selection/channelAppearanceAction";
import { canonicalSelection } from "../selection/selection";
import { molecularProject } from "./molecular-fixtures";

function fixture() {
  const project = molecularProject();
  const selection = canonicalSelection([{ structure_id: "protein", atom_id: 2 }, { structure_id: "ligand", atom_id: 1 }]);
  const context: SelectionTargetContext = {
    activeProjectId: project.id, selectionProjectId: project.id, projectEpoch: 5, project, selection,
  };
  const change: SelectionChannelAppearanceChange = {
    channel: "atomic", appearance: { color: { color_by: "chain" }, opacity: 0.375 },
  };
  const send = vi.fn().mockResolvedValue(project);
  return { project, selection, context, change, send,
    capture: () => selectionChannelAppearanceCommand(project, selection, 5, change, () => context, send) };
}

describe("selection channel commands", () => {
  it("sends exactly the captured multi-entry target and its original revision", async () => {
    const source = fixture();
    source.project.entries[0].locked = true;
    const command = source.capture();
    await dispatchProjectCommand(command, vi.fn());
    expect(source.send).toHaveBeenCalledExactlyOnceWith(source.project, source.selection, source.change);
    source.context.project = { ...source.project, revision: source.project.revision + 1 };
    expect(command.context?.ownsFeedback()).toBe(true);
  });

  it.each(["revision", "artifact", "selection", "project visit"] as const)(
    "refuses to dispatch when the captured %s changes during preflight", async (transition) => {
      const source = fixture();
      const command = source.capture();
      await Promise.resolve();
      const context = source.context;
      switch (transition) {
        case "revision": context.project = { ...source.project, revision: source.project.revision + 1 }; break;
        case "artifact":
          context.project = structuredClone(source.project);
          context.project.entries[1].current_artifact_id = "new-artifact";
          break;
        case "selection": context.selection = structuredClone(source.selection); break;
        case "project visit": context.projectEpoch += 2; break;
      }
      expect(() => dispatchProjectCommand(command, vi.fn())).toThrow(/changed/);
      expect(() => source.capture()).toThrow(/changed/);
      expect(source.send).not.toHaveBeenCalled();
    },
  );
});
