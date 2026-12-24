import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlignButton } from "../alignment/AlignButton";
import { AlignmentContext, useAlignmentReference } from "../alignment/reference";
import type { Entry, Project } from "../api/types";
import type { EntrySort } from "../entryFilters/types";
import { useWorkspaceStore } from "../store/workspace";
import { structureQueryKey } from "../structures/query";
import { molecularEntry, molecularProject, proteinProjection } from "./molecular-fixtures";
import { ProjectBrowser } from "./project-browser-presenter";

const actions = {
  onSelectEntries: vi.fn(), onRename: vi.fn(), onDuplicate: vi.fn(), onVisibility: vi.fn(), onLock: vi.fn(),
  onIsolate: vi.fn(), onGroup: vi.fn(), onDelete: vi.fn(), onExport: vi.fn(),
};
const quick = vi.fn(), advanced = vi.fn();

function Controls({ project, sort }: { project: Project; sort: EntrySort }) {
  const alignment = useAlignmentReference(project, useWorkspaceStore(state => state.projectVisit), sort);
  return <AlignmentContext value={{ ...alignment,
    onQuick: () => { quick(alignment.reference?.id, alignment.mobileIds); }, onAdvanced: advanced }}>
    <ProjectBrowser project={project} {...actions} />
    <AlignButton blocked={null} />
  </AlignmentContext>;
}

function setup(entries: Entry[], theme = "light") {
  const project = molecularProject(entries);
  const client = new QueryClient();
  const seed = (entry: Entry, protein: boolean, temporary = false) => {
    const data = proteinProjection();
    data.entry_id = entry.id;
    data.artifact_id = entry.current_artifact_id!;
    if (!protein) data.hierarchy.components[0].category = "ligand";
    if (temporary) data.projection_state = "coordinate-seed";
    client.setQueryData(structureQueryKey(project.id, entry.id, entry.current_artifact_id), data);
  };
  for (const entry of entries) seed(entry, entry.structure_type !== "ligand");
  const view = (next = entries, sort: EntrySort = "name") => (
    <QueryClientProvider client={client}><Tooltip.Provider>
      <div data-theme={theme}><Controls project={{ ...project, entries: next }} sort={sort} /></div>
    </Tooltip.Provider></QueryClientProvider>
  );
  const rendered = render(view());
  return { seed, update: (next: Entry[], sort?: EntrySort) => rendered.rerender(view(next, sort)) };
}

describe("workspace alignment reference", () => {
  beforeEach(() => {
    useWorkspaceStore.getState().setActiveProjectId("project-1");
    // Keep the panel resize handle away from JSDOM's default pointer origin.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-panel-resize-handle-id") ? new DOMRect(1000, 1000, 6, 100) : new DOMRect(0, 0, 320, 800);
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); useWorkspaceStore.getState().setActiveProjectId(null); });
  const a = molecularEntry("A", "Alex", "complex");
  const b = molecularEntry("B", "Beta", "protein", "group-1");
  const c = { ...molecularEntry("C", "Cobalt", "protein", "group-1"), atom_count: 100 };
  const ligand = molecularEntry("L", "Ligand", "ligand");

  it.each(["light", "dark"])("uses full group order and keeps an explicit pin through filtering and reorder (%s)", async theme => {
    const user = userEvent.setup();
    const entries = [a, c, b, ligand, { ...molecularEntry("H", "Hidden", "protein"), visible: false }];
    const { update } = setup(entries, theme);
    const align = screen.getByRole("button", { name: "Align" });
    expect(align).toHaveAccessibleDescription("Align 2 proteins to Beta (automatic)");
    expect(screen.queryByLabelText("Pin Ligand as alignment reference")).toBeNull();
    expect(screen.queryByLabelText("Pin Hidden as alignment reference")).toBeNull();
    update(entries, "atoms");
    expect(align).toHaveAccessibleDescription("Align 2 proteins to Cobalt (automatic)");
    const pin = screen.getByRole("button", { name: "Pin Beta as alignment reference" });
    pin.focus();
    await user.keyboard("{Enter}");
    expect(actions.onSelectEntries).not.toHaveBeenCalled();
    expect(pin).toHaveAccessibleName(/Beta is the current alignment reference \(pinned\)/);
    await user.click(screen.getByLabelText("Collapse Target"));
    await user.type(screen.getByRole("searchbox"), "Ligand");
    await user.click(screen.getByRole("button", { name: "Ligand" }));
    update([...entries].reverse());
    expect(align).toHaveAccessibleDescription("Align 2 proteins to Beta (pinned)");
    await user.click(align);
    expect(quick).toHaveBeenCalledWith("B", ["C", "A"]);
    await user.click(screen.getByLabelText("Alignment options"));
    await user.click(screen.getByRole("menuitem", { name: "Quick Align" }));
    expect(quick).toHaveBeenCalledTimes(2);
  });

  it("allows pinning from the row menu and announces the replacement on exclusion or deletion", async () => {
    const user = userEvent.setup(), { update } = setup([a, b, c]);
    await user.click(screen.getByLabelText("Actions for Alex"));
    await user.click(screen.getByRole("menuitem", { name: "Pin as alignment reference" }));
    expect(screen.getByLabelText("Align")).toHaveAccessibleDescription("Align 2 proteins to Alex (pinned)");
    update([{ ...a, visible: false }, b, c]);
    expect(screen.getByText("New automatic reference: Beta")).toBeVisible();
    await user.click(screen.getByLabelText("Dismiss reference change"));
    update([a, c]);
    expect(screen.getByText("New automatic reference: Cobalt")).toBeVisible();
    await user.click(screen.getByLabelText("Alignment options"));
    await user.click(screen.getByRole("menuitem", { name: "Protein Alignment…" }));
    expect(advanced).toHaveBeenCalledTimes(1);
  });

  it("keeps the arrow operable and explains both disabled paths below two proteins", async () => {
    const user = userEvent.setup();
    setup([a, ligand]);
    const align = screen.getByLabelText("Align");
    expect(align).toHaveAttribute("aria-disabled", "true");
    expect(align).toHaveAccessibleDescription(/Include at least two protein structures/);
    await user.click(align);
    screen.getByLabelText("Alignment options").focus();
    await user.keyboard("{ArrowDown}");
    expect(await screen.findByRole("menuitem", { name: "Quick Align" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    expect(quick).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText("Alignment options")).toHaveFocus());
  });

  it("blocks incomplete batches, retains pins across loading and resets only on confirmed loss", async () => {
    const user = userEvent.setup(), { update, seed } = setup([a, b, c]);
    await user.click(screen.getByLabelText("Pin Alex as alignment reference"));
    const next = { ...a, current_artifact_id: "updated" };
    seed(next, true, true);
    update([next, b, c]);
    const align = screen.getByLabelText("Align");
    expect(align).toHaveAttribute("aria-disabled", "true");
    expect(align).toHaveAccessibleDescription("Checking included proteins…");
    expect(screen.queryByLabelText("Pin Beta as alignment reference")).toBeNull();
    await user.click(align);
    expect(quick).not.toHaveBeenCalled();
    seed(next, true);
    await waitFor(() => expect(align).toHaveAccessibleDescription("Align 2 proteins to Alex (pinned)"));
    seed(next, false);
    expect(await screen.findByText("New automatic reference: Beta")).toBeVisible();
    expect(align).toHaveAccessibleDescription("Align 1 protein to Beta (automatic)");
  });

  it("distinguishes duplicate names and excludes trajectories even if their topology contains protein", () => {
    setup([a, { ...b, name: "Alex" }, { ...c, trajectory: {
      topology: { id: "top", name: "topology.pdb", size: 1, sha256: "abc", mode: "link" },
      segments: [], atom_count: 100, frame_count: 5, timing: "recorded", duration_ps: 1, warnings: [],
    } }]);
    expect(screen.getByLabelText("Align")).toHaveAccessibleDescription("Align 1 protein to Alex · entry 1 (automatic)");
    expect(screen.getByLabelText("Pin Alex · entry 2 as alignment reference")).toBeVisible();
  });
});
