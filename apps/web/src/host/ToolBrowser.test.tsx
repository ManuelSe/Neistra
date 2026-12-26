import { InstalledSetup } from "./InstalledSetup";
import { molecularProject } from "../test/molecular-fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ToolBrowser } from "./ToolBrowser";
import { compareDraft, type Catalog, type Tool } from "./toolCatalog";

const tool: Tool = {
  id: "new/tool", title: "Novel", description: "Predict physical properties", operation: "batch",
  provider: { distribution: "sample", version: "1" }, descriptor_fingerprint: "f".repeat(64),
  schema: { properties: { count: {}, level: {}, options: {} } },
  defaults: { count: 0, level: false, options: { a: 1, b: 2 } },
  inputs: [], outputs: [], groups: [], settings: [], input_choices: [],
  blockers: { setup: [], execution: [], results: ["result_provider_required"] },
};
const catalog: Catalog = {
  catalog_digest: "a".repeat(64), environment_digest: "b".repeat(64), diagnostics: ["provider_failed"],
  tools: [tool, { ...tool, id: "other/tool", title: "Unavailable", description: "",
    blockers: { setup: ["missing:editor"], execution: ["setup_blocked"], results: [] } }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.removeItem("neistra-tool-favorites-v1");
});

async function open() {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(catalog));
  vi.stubGlobal("fetch", request);
  const onChoose = vi.fn();
  const view = render(<QueryClientProvider client={new QueryClient()}>
    <ToolBrowser onChoose={onChoose} />
  </QueryClientProvider>);
  await screen.findByText("Novel");
  return { request, onChoose, ...view };
}

it("keeps unrelated tools usable, finds tasks, and persists favorites", async () => {
  const { onChoose, request, unmount } = await open();
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/provider failed/)).toBeVisible();
  expect(screen.getByText("Unavailable")).toBeDisabled();
  expect(screen.getByText(/missing:editor/)).toBeVisible();
  expect(screen.getByText(/result provider required/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Search tools"), { target: { value: "properties BATCH" } });
  expect(screen.queryByText("Unavailable")).toBeNull();
  fireEvent.click(screen.getByText("Novel"));
  expect(onChoose).toHaveBeenCalledWith(tool, catalog);
  fireEvent.click(screen.getByLabelText("Favorite Novel"));
  unmount();
  await open();
  fireEvent.click(screen.getByLabelText("Favorites"));
  expect(screen.getByText("Novel")).toBeVisible();
  expect(screen.queryByText("Unavailable")).toBeNull();
});

it("checks only requested targets, shows required remedies and rejects stale reports", async () => {
  const { request } = await open();
  request.mockResolvedValueOnce(Response.json({ target: "planning", status: "blocked",
    checks: [{ name: "Engine", versions: ">=2", status: "incompatible", observed: "1",
      administrator: true, required: true, remedy: "Upgrade engine" }] }));
  fireEvent.click(screen.getAllByText("Target readiness")[0]);
  await screen.findByText(/Upgrade engine/);
  expect(request).toHaveBeenLastCalledWith("/api/v1/host/readiness", expect.objectContaining({
    method: "POST", body: JSON.stringify({ tool_id: tool.id, descriptor_fingerprint: tool.descriptor_fingerprint,
      catalog_digest: catalog.catalog_digest, target: "planning" }),
  }));
  request.mockResolvedValueOnce(Response.json({ target: "allocated", status: "unknown",
    reason: "Check on worker", checks: [] }));
  fireEvent.change(screen.getByLabelText("Check target"), { target: { value: "allocated" } });
  await screen.findByText(/Check on worker/);
  expect(screen.queryByText(/Upgrade engine/)).toBeNull();
  request.mockResolvedValueOnce(new Response(null, { status: 409 }));
  fireEvent.change(screen.getByLabelText("Check target"), { target: { value: "local" } });
  await screen.findByText(/Refresh and review/);
  expect(screen.getByText("Novel")).toBeEnabled();
});

it("detects removed fields and changed defaults without overwriting explicit null or false", () => {
  const previous = {
    schema: { properties: { count: {}, level: {}, options: {}, removed: {} } },
    defaults: { count: 1, level: null, options: { b: 2, a: 1 }, removed: 2 },
  };
  expect(compareDraft(previous, tool, { count: null, level: false, removed: 3 })).toEqual({
    removed: ["removed"], changedDefaults: ["count", "level"], retained: { count: null, level: false },
  });
});

it("keeps target checks accessible when session dispatch is unsupported", async () => {
  const session = { ...tool, operation: "session", title: "Interactive", blockers: { setup: [], execution: [], results: [] } };
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...catalog, tools: [session] }))
    .mockResolvedValueOnce(Response.json({ target: "planning", status: "ready", checks: [] }));
  vi.stubGlobal("fetch", request);
  const onChoose = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ToolBrowser onChoose={onChoose} /></QueryClientProvider>);
  expect(await screen.findByText("Interactive")).toBeDisabled();
  expect(screen.getByText(/Interactive sessions are unavailable/)).toHaveTextContent("Target readiness");
  fireEvent.click(screen.getByText("Target readiness"));
  await screen.findByText("ready");
  expect(screen.getByText("Interactive")).toBeDisabled();
  expect(onChoose).not.toHaveBeenCalled();
});

it("returns to the filtered tool, falling back to search if the catalog changed", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["host-tools"], catalog);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation((url, init) => {
    if (url === "/api/v1/compute/choices") return Promise.resolve(Response.json({
      profiles: { revision: 0, default: null, profiles: [] }, allow_local: true, allow_slurm: false,
    }));
    if (url === "/api/v1/host/readiness") {
      const { target } = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { target: string };
      return Promise.resolve(Response.json({ target, status: "ready", checks: [] }));
    }
    return Promise.resolve(Response.json([]));
  }));
  render(<QueryClientProvider client={client}>
    <InstalledSetup project={molecularProject([])} disabled={false} onSubmitted={vi.fn()} />
  </QueryClientProvider>);
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "physical" } });
  const button = screen.getByRole("button", { name: "Novel" });
  button.focus();
  fireEvent.click(button);
  expect(screen.getByText("All tools")).toHaveFocus();
  fireEvent.click(screen.getByText("All tools"));
  expect(button).toHaveFocus();
  expect(search).toHaveValue("physical");
  fireEvent.click(button);
  client.setQueryData(["host-tools"], { ...catalog, tools: [] });
  await screen.findByText(/Tool unavailable/);
  fireEvent.click(screen.getByText("All tools"));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("physical");
});
