import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularProject } from "../test/molecular-fixtures";
import { TrajectoryResult } from "./TrajectoryResult";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function open() {
  const project = molecularProject([]);
  const base = "/api/v1/projects/" + project.id + "/trajectories/drafts";
  const updated = { ...project, revision: project.revision + 1 };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    id:"recording", preview: {atom_count:5,frame_count:3,warnings:["Frame warning"],timing:"recorded",duration_ps:0.2},
  })).mockResolvedValueOnce(Response.json(updated));
  vi.stubGlobal("fetch",fetcher);
  const onProjectUpdate = vi.fn();
  const client = new QueryClient();
  const renderPair = (revision:number) => <QueryClientProvider client={client}>
    <Tooltip.Provider><TrajectoryResult project={{...project,revision}} run="source" index={2}
      disabled={false} onProjectUpdate={onProjectUpdate} /></Tooltip.Provider>
  </QueryClientProvider>;
  const view = render(renderPair(project.revision));
  fireEvent.click(screen.getByText("Review trajectory"));
  return {fetcher, base, updated, onProjectUpdate, change:()=>view.rerender(renderPair(updated.revision))};
}

it("requires confirmation of input order and publishes one trajectory", async () => {
  const {fetcher, base, updated, onProjectUpdate} = open();
  expect(await screen.findByText("Frame warning")).toBeVisible();
  expect(screen.getByText("Add trajectory")).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Add trajectory"));
  await waitFor(()=>expect(onProjectUpdate).toHaveBeenCalledWith(updated));
  expect(fetcher).toHaveBeenLastCalledWith(base+"/recording/commit",
    expect.objectContaining({method:"POST",body:JSON.stringify({confirm_order:true})}));
});

it("discards a stale pair without creating an entry", async () => {
  const {fetcher,base,change,onProjectUpdate} = open();
  fireEvent.click(await screen.findByRole("checkbox"));
  change();
  expect(screen.getByText("Add trajectory")).toBeDisabled();
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetcher).toHaveBeenLastCalledWith(base+"/recording",expect.objectContaining({method:"DELETE"}));
  expect(onProjectUpdate).not.toHaveBeenCalled();
});
