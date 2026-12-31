import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { JobSubmitDialog } from "../components/JobSubmitDialog";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { ToolSetup } from "./ToolSetup";
import type { Catalog, Tool } from "./toolCatalog";

const project = molecularProject([]);
const tool: Tool = {
  id: "test/analysis", title: "Analysis", description: "", operation: "batch",
  provider: { distribution: "example", version: "1" }, descriptor_fingerprint: "f".repeat(64),
  schema: { properties: { count: { type: "integer" }, old: { type: "string" } } },
  defaults: { count: 0 }, groups: [], settings: [], input_choices: [], inputs: [], outputs: [],
  blockers: { setup: [], execution: [], results: [] },
};
const catalog: Catalog = {
  environment_digest: "a".repeat(64), catalog_digest: "b".repeat(64), tools: [tool], diagnostics: [],
};
const reviewed = { id: "review1", fingerprint: "pinned", effective: { count: 12 },
  warnings: [{ message: "Conversion warning" }] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.removeItem("neistra-draft-v1:" + JSON.stringify([project.id, tool.id]));
});

const noProfiles = { profiles: { revision: 0, default: null, profiles: [] }, allow_local: true, allow_slurm: false };

const preview = {
  columns: [{ name: "atom_count", numeric: true, missing: 1 }, { name: "name", numeric: false, missing: 0 }],
  total: 2, rows: [["12", "Sample"], ["", "Other"]], warnings: ["One missing value."],
};

async function setup(active = tool, local = "ready", reusable: unknown[] = [], choices: unknown = noProfiles, workspace = project) {
  const request = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (url === "/api/v1/compute/choices") return Promise.resolve(Response.json(choices));
    if (url === `/api/v1/projects/${workspace.id}/host/tables/preview`) return Promise.resolve(Response.json(preview));
    if (url === `/api/v1/projects/${project.id}/host/reusable`) return Promise.resolve(Response.json(reusable));
    const { target } = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { target: string };
    if (target === "local" && local === "conditional") return Promise.resolve(Response.json({
      target, status: "ready", checks: [{ name: "Preparer", required: false, status: "missing", required_without_input: "data" }],
    }));
    return Promise.resolve(Response.json({ target, status: target === "local" ? local : "ready", checks: [] }));
  });
  vi.stubGlobal("fetch", request);
  const client = new QueryClient();
  const onSubmitted = vi.fn();
  const form = (next = active, revision = project.revision, hidden = false) =>
    <QueryClientProvider client={client}>
      <ToolSetup hidden={hidden} project={{ ...workspace, revision }} tool={next} catalog={catalog} onSubmitted={onSubmitted} disabled={false} />
    </QueryClientProvider>;
  const view = render(form());
  await screen.findByText(/Planning · ready/);
  return { request, onSubmitted, form, ...view };
}

it("requires review, binds explicit settings and submits only a current fingerprint", async () => {
  const { request, onSubmitted, rerender, form } = await setup();
  fireEvent.change(screen.getByLabelText("count"), { target: { value: "4" } });
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Conversion warning");
  expect(screen.getByText("12")).toBeVisible();
  expect(request).toHaveBeenLastCalledWith(`/api/v1/projects/${project.id}/host/reviews`,
    expect.objectContaining({ body: JSON.stringify({
      expected_revision: project.revision, tool_id: tool.id, catalog_digest: catalog.catalog_digest,
      descriptor_fingerprint: tool.descriptor_fingerprint, settings: { count: 4 }, inputs: {},
    }) }));
  expect(onSubmitted).not.toHaveBeenCalled();
  rerender(form(tool, project.revision + 1));
  expect(screen.queryByText("Submit")).toBeNull();
  request.mockResolvedValueOnce(Response.json(reviewed)).mockResolvedValueOnce(Response.json({ id: "run" }));
  fireEvent.click(screen.getByText("Review"));
  fireEvent.click(await screen.findByText("Submit"));
  await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith("run"));
  expect(request).toHaveBeenLastCalledWith(`/api/v1/projects/${project.id}/host/reviews/review1/submit`,
    expect.objectContaining({ body: JSON.stringify({ fingerprint: "pinned" }) }));
});

it("restores edits, requires migration acknowledgement, and clears field errors after edits", async () => {
  const { unmount } = await setup();
  fireEvent.change(screen.getByLabelText("count"), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText("old"), { target: { value: "obsolete" } });
  unmount();
  const { request } = await setup({ ...tool, descriptor_fingerprint: "c".repeat(64),
    schema: { properties: { count: { type: "integer" } } }, defaults: { count: 10 } });
  expect(screen.getByText(/Removed fields · old/)).toBeVisible();
  expect(screen.getByText(/Changed defaults · count/)).toBeVisible();
  expect(screen.getByLabelText("count")).toHaveValue(5);
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.click(screen.getByText("Use updated draft"));
  request.mockResolvedValueOnce(Response.json({ detail: {
    message: "Check values", fields: [{ loc: ["count"], type: "invalid_count" }],
  } }, { status: 422 }));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("invalid_count");
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("count"), { target: { value: "6" } });
  expect(screen.getByText("Review")).toBeEnabled();
  expect(screen.queryByText("invalid_count")).toBeNull();
});

it("gates on assignment, restores file bindings, and allows planning without local execution", async () => {
  const one = { minimum: 1, maximum: 1 };
  const fileTool = { ...tool, inputs: [{
    name: "data", required: true, kind: "file", description: null,
    semantics: { role: "table", formats: ["csv"], binding: "file", items: one, records_per_item: one,
      ordered: false, alternative_group: null, group_rule: "at_most_one", paired_group: null,
      constraints: [], preparation: "forbidden" },
  }] };
  const { request, unmount } = await setup(fileTool);
  expect(screen.getByText("Review")).toBeDisabled();
  const binding = { upload_id: "asset", name: "table.csv", sha256: "digest" };
  request.mockResolvedValueOnce(Response.json(binding));
  fireEvent.change(screen.getByLabelText("table upload"),
    { target: { files: [new File(["id\n1"], binding.name)] } });
  fireEvent.click(await screen.findByText("Assign (1)"));
  unmount();
  const second = await setup(fileTool, "blocked");
  expect(screen.getByText("table.csv")).toBeVisible();
  second.request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  expect(await screen.findByText("Submit")).toBeDisabled();
});

it("offers matching prior results, restores them and submits exact artifact bindings", async () => {
  const one = { minimum: 1, maximum: 1 };
  const active = { ...tool, inputs: [{
    name: "data", required: true, kind: "file", description: null,
    semantics: { role: "table", formats: ["csv"], binding: "files", items: { minimum: 1, maximum: null },
      records_per_item: one, ordered: true, alternative_group: null, group_rule: "at_most_one",
      paired_group: null, constraints: [], preparation: "forbidden" },
  }] };
  const binding = { run_id: "a".repeat(32), index: 4, name: "scores", sha256: "b".repeat(64), format: "csv" };
  const result = { ...binding, tool_id: "previous/tool", created: 100 };
  const { unmount } = await setup(active, "ready", [result, { ...result, name: "other", format: "sdf" }]);
  const option = await screen.findByRole<HTMLOptionElement>("option", { name: /scores/ });
  expect(screen.queryByRole("option", { name: /other/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("table source"), { target: { value: option.value } });
  fireEvent.click(screen.getByText("Assign (1)"));
  fireEvent.change(screen.getByLabelText("table source"), { target: { value: "upload" } });
  expect(screen.getByText("Add")).toBeDisabled();
  unmount();
  const { request } = await setup(active, "ready", [result]);
  expect(screen.getByText("scores · Run aaaaaaaa")).toBeVisible();
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  const body = request.mock.calls.at(-1)?.[1]?.body;
  if (typeof body !== "string") throw new Error("Missing review request");
  expect((JSON.parse(body) as { inputs: unknown }).inputs).toEqual({ data: [binding] });
});

it("requires fresh review for an automatic import and leaves it off in the next session", async () => {
  const active = { ...tool, outputs: [{ name: "out", required: true, description: null, kind: "file",
    semantics: { format: "sdf", representation: "structure", purpose: "primary" } }] };
  const { request, unmount } = await setup(active);
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  fireEvent.click(screen.getByLabelText(/Import small primary/));
  expect(screen.queryByText("Submit")).toBeNull();
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(request.mock.calls.at(-1)?.[1]?.body).toContain('"auto_import":true');
  unmount();
  await setup(active);
  expect(screen.getByLabelText(/Import small primary/)).not.toBeChecked();
});

it("loads the local default, scopes thread hints to one run and requires fresh review after changes", async () => {
  const choices = { ...noProfiles, profiles: { revision: 2, default: "Fast", profiles: [
    { backend: "local", name: "Fast", cpus: 4 }, { backend: "local", name: "Small", cpus: 1 },
  ] } };
  const { request } = await setup(tool, "ready", [], choices);
  const picker = screen.getByLabelText("Compute profile");
  const hint = screen.getByLabelText("Thread hint for this run");
  expect(picker).toHaveValue("Fast");
  expect(hint).toHaveValue(4);
  expect(screen.getByText(/Slurm · Dispatch unavailable/)).toBeDisabled();
  fireEvent.change(hint, { target: { value: "3" } });
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  const body = request.mock.calls.at(-1)?.[1]?.body;
  if (typeof body !== "string") throw new Error("Missing review request");
  expect(JSON.parse(body)).toMatchObject({ compute: { backend: "local", name: "Fast", cpus: 3 } });
  fireEvent.change(picker, { target: { value: "Small" } });
  expect(screen.queryByText("Submit")).toBeNull();
  expect(hint).toHaveValue(1);
  fireEvent.change(picker, { target: { value: "Fast" } });
  expect(hint).toHaveValue(4);
  fireEvent.change(hint, { target: { value: "0" } });
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.click(screen.getByText("Reset hint"));
  expect(hint).toHaveValue(4);
  expect(screen.getByText("Review")).toBeEnabled();
});

it("requires explicit local selection when a Slurm default cannot be dispatched", async () => {
  await setup(tool, "ready", [], { ...noProfiles, unavailable_default: true });
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Compute profile"), { target: { value: "" } });
  expect(screen.getByText("Review")).toBeEnabled();
});

it("blocks local execution when prohibited by the site", async () => {
  await setup(tool, "ready", [], { ...noProfiles, allow_local: false });
  expect(screen.getByText(/Local execution disabled/)).toBeVisible();
  expect(screen.getByText("Review")).toBeDisabled();
});

it("invalidates review when saved profiles change and keeps an override tied to its named profile", async () => {
  const local = { backend: "local", name: "Desktop", cpus: 3 };
  const { request } = await setup(tool, "ready", [], {
    ...noProfiles, profiles: { revision: 1, default: local.name, profiles: [local] },
  });
  fireEvent.change(screen.getByLabelText("Thread hint for this run"), { target: { value: "2" } });
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  request.mockResolvedValueOnce(Response.json({ ...noProfiles, profiles: {
    revision: 2, default: "New", profiles: [{ ...local, name: "New" }],
  } }));
  fireEvent.click(screen.getByText("Refresh profiles"));
  await screen.findByText(/Compute profiles changed/);
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Compute profile"), { target: { value: "New" } });
  expect(screen.getByLabelText("Thread hint for this run")).toHaveValue(3);
});

const scalar = { minimum: 1, maximum: 1 };
const csvTool = {
  ...tool, inputs: [{
    name: "measurements", required: true, kind: "tabular_scores", description: null,
    semantics: { role: "observations", formats: ["csv", "tsv"], binding: "file",
      items: scalar, records_per_item: scalar, ordered: false, alternative_group: null,
      group_rule: "at_most_one", paired_group: null, constraints: ["Choose finite observations."], preparation: "forbidden" },
  }], schema: { properties: { requested_column: { type: "string" } } }, defaults: { requested_column: "old" },
};
const csv = { upload_id: "snapshot", name: "data.csv", sha256: "abc" };

it("suggests actual headers in table-only projects and defers scientific validation to review", async () => {
  const { request } = await setup(csvTool);
  fireEvent.click(screen.getByText("Input requirements"));
  expect(screen.getByText("Choose finite observations.")).toBeVisible();
  request.mockResolvedValueOnce(Response.json(csv));
  fireEvent.change(screen.getByLabelText("observations upload"), {
    target: { files: [new File(["atom_count,name\n12,Sample"], csv.name)] },
  });
  fireEvent.click(await screen.findByText("Assign (1)"));
  fireEvent.click(await screen.findByText(/Preview · 2 rows/));
  expect(screen.getByText("Numeric · 1 missing")).toBeVisible();
  expect(screen.getByText("Sample")).toBeVisible();
  expect(screen.getByText("One missing value.")).toBeVisible();
  expect(screen.getByText(/Column absent/)).toBeVisible();
  const field = screen.getByLabelText<HTMLInputElement>("requested_column");
  expect(field.list?.options[0].value).toBe("atom_count");
  fireEvent.change(field, { target: { value: "atom_count" } });
  expect(screen.queryByText(/Column absent/)).toBeNull();
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(request).toHaveBeenLastCalledWith(`/api/v1/projects/${project.id}/host/reviews`, expect.objectContaining({
    body: expect.stringContaining('"settings":{"requested_column":"atom_count"}') as string,
  }));
});

it("exports explicit entries in order, assigns the snapshot, and surfaces preview failure with retry", async () => {
  const workspace = molecularProject(["b", "a"].map(id => molecularEntry(id, "Same", "ligand", null)));
  const { request } = await setup(csvTool, "ready", [], noProfiles, workspace);
  fireEvent.change(screen.getByLabelText("observations source"), { target: { value: "properties" } });
  fireEvent.change(screen.getByLabelText("observations property rows"), { target: { value: "all" } });
  request.mockResolvedValueOnce(Response.json(csv));
  fireEvent.click(screen.getByText("Export CSV (2)"));
  await screen.findByText("Assign (1)");
  expect(request).toHaveBeenLastCalledWith(`/api/v1/projects/${project.id}/host/tables/export`, expect.objectContaining({
    body: JSON.stringify({ expected_revision: workspace.revision, entry_ids: ["b", "a"] }),
  }));
  request.mockResolvedValueOnce(Response.json({ detail: { message: "Malformed table row." } }, { status: 422 }));
  fireEvent.click(screen.getByText("Assign (1)"));
  await screen.findByText("Malformed table row.");
  fireEvent.click(screen.getByText("Retry preview"));
  await screen.findByText(/Preview · 2 rows/);
  expect(request).toHaveBeenLastCalledWith(`/api/v1/projects/${project.id}/host/tables/preview`,
    expect.objectContaining({ body: JSON.stringify({ binding: csv }) }));
});

it("loads producer controls before review and requires renewed review on provider change", async () => {
  const settings = [{ config_field: "options", title: "Protocol" }];
  const { request } = await setup({ ...tool, settings, schema: { properties: { options: { type: "object" } } } });
  const reply = (version: string) => Response.json({ ...reviewed, producer_settings: [{
    ...settings[0], version: 1, engine_version: version, source: "installed",
    fields: [{ path: "duration", label: "Duration", unit: "1 / ps", schema: { type: "number" }, default: "2 1 / ps" }],
  }] });
  request.mockResolvedValueOnce(reply("1"));
  fireEvent.click(screen.getByText("Load settings"));
  expect(await screen.findByLabelText("Duration")).toHaveValue(2);
  expect(screen.queryByText("Submit")).toBeNull();
  fireEvent.change(screen.getByLabelText("Duration"), { target: { value: "3" } });
  request.mockResolvedValueOnce(reply("2"));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText(/settings provider changed/);
  expect(request.mock.calls.at(-1)?.[1]?.body).toContain('"duration":"3 1 / ps"');
  expect(request.mock.calls.at(-1)?.[1]?.body).toContain('"settings_review_id":"review1"');
  expect(screen.queryByText("Submit")).toBeNull();
  request.mockResolvedValueOnce(reply("2"));
  fireEvent.click(screen.getByText("Load settings"));
  await screen.findByText("Review");
  expect(request.mock.calls.at(-1)?.[1]?.body).not.toContain("duration");
  expect(screen.getByLabelText("Duration")).toHaveValue(3);
  request.mockResolvedValueOnce(reply("2"));
  fireEvent.click(screen.getByText("Review"));
  expect(await screen.findByText("Submit")).toBeEnabled();
});

it.each([["nm", false], ["Å", true], ["angstrom", true], ["Angstrom", true], [null, true]] as const)(
  "checks primary SDF unit %s before offering automatic import", async (unit, offered) => {
    await setup({ ...tool, outputs: [{ name: "out", required: true, description: null, kind: "file",
      semantics: { format: "sdf", representation: "structure", purpose: "primary", unit } }] });
    expect(!!screen.queryByLabelText(/Import small primary/)).toBe(offered);
  },
);

function bodyData(body: BodyInit | null | undefined): object {
  if (typeof body !== "string") throw new Error("Missing JSON body");
  return JSON.parse(body) as object;
}

it("guards replacement and consumes copied inputs only once across tab and catalog changes", async () => {
  const one = { minimum: 1, maximum: 1 };
  const active = { ...tool, inputs: [{ name: "data", required: true, description: null, kind: "text",
    semantics: { role: "value", formats: ["text"], binding: "value", items: one, records_per_item: one,
      ordered: false, alternative_group: null, group_rule: "at_most_one", paired_group: null,
      constraints: [], preparation: "forbidden" } }] };
  const current = { ...catalog, tools: [active] };
  const client = new QueryClient();
  client.setQueryData(["job-definitions"], []);
  const request = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (url === "/api/v1/compute/choices") return Promise.resolve(Response.json(noProfiles));
    if (url === "/api/v1/host/tools") return Promise.resolve(Response.json(current));
    if (typeof url === "string" && url.endsWith("/reviews")) return Promise.resolve(Response.json(reviewed));
    if (typeof url === "string" && url.endsWith("/reusable")) return Promise.resolve(Response.json([]));
    const { target } = bodyData(init?.body) as { target: string };
    return Promise.resolve(Response.json({ target, status: "ready", checks: [] }));
  });
  vi.stubGlobal("fetch", request);
  const dialog = (value: string, count: number) => <QueryClientProvider client={client}>
    <Tooltip.Provider><JobSubmitDialog open project={project} onOpenChange={vi.fn()} onSubmitted={vi.fn()}
      initial={{ tool_id: tool.id, settings: { count }, inputs: { data: [value] } }} /></Tooltip.Provider>
  </QueryClientProvider>;
  const { rerender } = render(dialog("A", 1));
  fireEvent.click(await screen.findByText("Use updated draft"));
  rerender(dialog("B", 2));
  expect(screen.getByLabelText("count")).toHaveValue(1);
  fireEvent.click(screen.getByText("Keep editing"));
  rerender(dialog("B", 2));
  fireEvent.click(screen.getByText("Replace draft"));
  fireEvent.click(await screen.findByText("Use updated draft"));
  expect(screen.getByLabelText("count")).toHaveValue(2);
  await waitFor(() => expect(screen.getByLabelText("count")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("count"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("value values"), { target: { value: "C" } });
  fireEvent.click(screen.getByText("Replace (1)"));
  fireEvent.click(screen.getByText("Built-in"));
  expect(screen.getByLabelText("count")).not.toBeVisible();
  fireEvent.click(screen.getByText("Tools"));
  expect(screen.getByLabelText("count")).toHaveValue(3);
  act(() => { client.setQueryData(["host-tools"], { ...current, catalog_digest: "changed" }); });
  fireEvent.click(await screen.findByText("Use updated draft"));
  await waitFor(() => expect(screen.getByText("Review")).toBeEnabled());
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(bodyData(request.mock.calls.at(-1)?.[1]?.body)).toMatchObject({
    catalog_digest: "changed", inputs: { data: ["C"] }, settings: { count: 3 },
  });
});

vi.mock("./editorFrame", () => ({
  verifiedDocument: () => Promise.resolve("<html></html>"),
  connectFrame: (_element: HTMLElement, _initial: object, handlers: { ready: () => void }) => {
    handlers.ready();
    return { dispose: vi.fn(), flush: () => Promise.resolve() };
  },
}));

it("restores an editor's exact compute hint and requires fresh consent for automatic import", async () => {
  const active = { ...tool, editor: { id: "edit", title: "Example", version: 1,
    sha256: "a".repeat(64), fields: [], sandbox: "allow-scripts" },
    outputs: [{ name: "out", required: true, description: null, kind: "file",
      semantics: { format: "sdf", representation: "structure", purpose: "primary" } }] };
  const choices = { ...noProfiles, profiles: { revision: 1, default: "Default", profiles: [
    { name: "Default", backend: "local", cpus: 1 }, { name: "Alternate", backend: "local", cpus: 3 },
  ] } };
  const session = { id: "a".repeat(32), revision: 1, state: {}, dirty: false, saved: false };
  async function launch(label: string) {
    fireEvent.click(screen.getByText(label));
    await waitFor(() => expect(screen.getByText("Save for review")).toBeEnabled());
  }
  const first = await setup(active, "ready", [], choices);
  fireEvent.change(screen.getByLabelText(/Compute profile/), { target: { value: "Alternate" } });
  fireEvent.change(screen.getByLabelText("Thread hint for this run"), { target: { value: "5" } });
  fireEvent.click(screen.getByLabelText(/Import small primary/));
  first.request.mockResolvedValueOnce(Response.json(session));
  await launch("Open editor");
  const original = bodyData(first.request.mock.calls.at(-1)?.[1]?.body);
  expect(original).toMatchObject({ compute: { name: "Alternate", backend: "local", cpus: 5 }, auto_import: true });
  fireEvent.click(screen.getByText("Keep draft"));
  await screen.findByText("Resume editor");
  first.unmount();
  const second = await setup(active, "ready", [], choices);
  expect(screen.getByLabelText("Thread hint for this run")).toHaveValue(5);
  second.request.mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(Response.json({ ...session, revision: 2, saved: true }))
    .mockResolvedValueOnce(Response.json(reviewed));
  await launch("Resume editor");
  fireEvent.click(screen.getByText("Save for review"));
  await screen.findByText("Saved for review");
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Reconfirm automatic import/));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(bodyData(second.request.mock.calls.at(-1)?.[1]?.body)).toEqual({
    ...original, editor_id: session.id, editor_revision: 2,
  });
  for (const key of Object.keys(localStorage)) if (key.startsWith("editor:neistra-draft-v1:")) localStorage.removeItem(key);
});

it("gates conditional dependencies on assigned inputs without a new catalog", async () => {
  const one = { minimum: 1, maximum: 1 };
  const { request } = await setup({ ...tool, inputs: [{
    name: "data", required: false, kind: "file", description: null,
    semantics: { role: "prepared", formats: ["csv"], binding: "file", items: one, records_per_item: one,
      ordered: false, alternative_group: null, group_rule: "at_most_one", paired_group: null,
      constraints: [], preparation: "forbidden" },
  }] }, "conditional");
  expect(await screen.findByText(/Required without data/)).toBeVisible();
  expect(screen.getByText(/Local · blocked/)).toBeVisible();
  request.mockResolvedValueOnce(Response.json({ upload_id: "asset", name: "data.csv", sha256: "digest" }));
  fireEvent.change(screen.getByLabelText("prepared upload"), { target: { files: [new File(["X"], "data.csv")] } });
  fireEvent.click(await screen.findByText("Assign (1)"));
  expect(screen.getByText(/Local · ready/)).toBeVisible();
  expect(screen.queryByText(/Required without data/)).toBeNull();
});

const protocolTool: Tool = {
  ...tool,
  editor: { id: "edit", title: "Example", version: 1, sha256: "a".repeat(64), fields: ["selection"], sandbox: "allow-scripts" },
  schema: { properties: { count: { type: "integer" }, options: { type: "object" } } },
  settings: [{ config_field: "options", title: "Protocol" }],
  inputs: [{ name: "data", required: true, description: null, kind: "text",
    semantics: { role: "value", formats: ["text"], binding: "value", items: {minimum:1, maximum:1},
      records_per_item: {minimum:1, maximum:1}, ordered: false, alternative_group: null,
      group_rule: "at_most_one", paired_group: null, constraints: [], preparation: "forbidden" } }],
};

const editorReply = { id: "a".repeat(32), revision: 1, state: {}, dirty: false, saved: false };
const providerReply = {
  ...reviewed, id: "b".repeat(32), producer_settings: [{
    ...protocolTool.settings[0], version: 1, engine_version: "1", source: "installed",
    fields: [{ path: "duration", label: "Duration", unit: "1 / ps", schema: { type: "number" }, default: "2 1 / ps" }],
  }],
  producer_review: { "Preparation · components · 2 · charge": -1, description: "<b>Example</b>", charged: false, count: 0, uncertainty: null },
};

type RequestMock = ReturnType<typeof vi.fn<typeof fetch>>;
function latest(request: RequestMock) {
  return bodyData(request.mock.calls.at(-1)?.[1]?.body);
}

async function openSaved(request: RequestMock, label = "Open editor") {
  request.mockResolvedValueOnce(Response.json(editorReply));
  fireEvent.click(screen.getByText(label));
  await waitFor(() => expect(screen.getByText("Save for review")).toBeEnabled());
  const launched = latest(request);
  request.mockResolvedValueOnce(Response.json({...editorReply, saved: true, revision: 2}));
  fireEvent.click(screen.getByText("Save for review"));
  await screen.findByText("Saved for review");
  return launched;
}

async function discardScope(request: RequestMock) {
  request.mockResolvedValueOnce(Response.json({cancelled:true}));
  fireEvent.click(screen.getByText("Discard draft…"));
  fireEvent.click(screen.getByText("Discard draft"));
  await waitFor(() => expect(screen.getByText("Open editor")).toBeEnabled());
  expect(latest(request)).toEqual({action:"cancel", revision:2});
}

function restoreOverrides() {
  localStorage.setItem("neistra-draft-v1:" + JSON.stringify([project.id, tool.id]), JSON.stringify({
    identity: JSON.stringify([catalog.environment_digest, catalog.catalog_digest, tool.descriptor_fingerprint]),
    settings: { count: 4, options: {duration:"7 1 / ps"} }, inputs: {data:["A"]},
    schema: protocolTool.schema, defaults: protocolTool.defaults,
  }));
}

it("pins the defaults for an existing editor and requires an explicit discard before applying retained overrides", async () => {
  restoreOverrides();
  const { request } = await setup(protocolTool);
  expect(screen.getByText(/Saved protocol overrides are set aside/)).toBeVisible();
  const opened = await openSaved(request);
  expect(opened).toMatchObject({settings:{ count:4 }, inputs:{data:["A"]}});
  expect(opened).not.toHaveProperty("settings.options");
  expect(opened).not.toHaveProperty("settings_review_id");
  const proof = {editor_id:editorReply.id, editor_revision:2};
  request.mockResolvedValueOnce(Response.json(providerReply));
  fireEvent.click(screen.getByText("Load settings"));
  expect(await screen.findByLabelText("Duration")).toHaveValue(2);
  expect(screen.getByLabelText("Duration")).toBeDisabled();
  expect(latest(request)).toEqual({...opened,...proof});
  request.mockResolvedValueOnce(Response.json(providerReply));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(latest(request)).toEqual({...opened,...proof});
  expect(screen.getByText("Producer review")).toBeVisible();
  expect(screen.getByText("<b>Example</b>")).toBeVisible();
  expect(screen.getByText("Input preparation (1)")).toBeVisible();
  expect(screen.getByText("components · 2 · charge")).toBeVisible();
  expect(screen.getByText("Unavailable")).toBeVisible();
  expect(screen.getByText("false")).toBeVisible();
  expect(screen.getByText("0")).toBeVisible();
  await discardScope(request);
  expect(screen.queryByText("Submit")).toBeNull();
  expect(screen.getByLabelText("Duration")).toHaveValue(7);
  fireEvent.change(screen.getByLabelText("Duration"), {target:{value:"3"}});
  const edited = await openSaved(request);
  expect(edited).toEqual({...opened, settings:{count:4, options:{duration:"3 1 / ps"}}, settings_review_id:providerReply.id});
  request.mockResolvedValueOnce(Response.json(providerReply));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(latest(request)).toEqual({...edited,...proof});
  await discardScope(request);
  fireEvent.change(screen.getByLabelText("value values"), {target:{value:"B"}});
  fireEvent.click(screen.getByText("Replace (1)"));
  const changed = await openSaved(request);
  expect(changed).toEqual({...opened, inputs:{data:["B"]}});
  await discardScope(request);
});

it("preserves deferred overrides and the exact original receipt when reloading an editor", async () => {
  restoreOverrides();
  const first = await setup(protocolTool);
  await openSaved(first.request);
  first.unmount();
  const second = await setup(protocolTool);
  await openSaved(second.request, "Resume editor");
  second.request.mockResolvedValueOnce(Response.json(providerReply));
  fireEvent.click(screen.getByText("Load settings"));
  expect(await screen.findByLabelText("Duration")).toHaveValue(2);
  await discardScope(second.request);
  expect(screen.getByLabelText("Duration")).toHaveValue(7);
  const launched = await openSaved(second.request);
  expect(launched).toMatchObject({settings_review_id:providerReply.id, settings:{options:{duration:"7 1 / ps"}}});
  second.unmount();
  const third = await setup(protocolTool);
  await openSaved(third.request, "Resume editor");
  const receipt = {...launched, editor_id:editorReply.id, editor_revision:2};
  third.request.mockResolvedValueOnce(Response.json({...providerReply,id:"d".repeat(32)}));
  fireEvent.click(screen.getByText("Load settings"));
  expect(await screen.findByLabelText("Duration")).toHaveValue(7);
  expect(latest(third.request)).toEqual(receipt);
  third.request.mockResolvedValueOnce(Response.json({ detail:{code:"stale_settings_review",message:"Stale"} }, {status:409}));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText(/Settings expired/);
  expect(latest(third.request)).toEqual(receipt);
  await discardScope(third.request);
  expect(await openSaved(third.request)).not.toHaveProperty("settings_review_id");
  await discardScope(third.request);
});

const cluster = {
  name: "Cluster", backend: "slurm", partition: "main", account: "lab", pack_digest: "d".repeat(64),
  cpus: 2, gpus: 1, memory_mb: 4096, time_minutes: 30, distribution: "block", nodes: 1, tasks: 1,
  qos: null, constraint: null, cache: true,
};
const scheduled = {
  site: { partitions: ["main"], accounts: ["lab"], issue: null },
  profiles: { revision: 1, profiles: [cluster], default: cluster.name },
  environment_digest: catalog.environment_digest,
  packs: [{ digest: cluster.pack_digest, environment_digest: catalog.environment_digest, issue: null }],
};
const operator = "c".repeat(64);

it("authorizes a scheduled review and submission on a Slurm-only site without local engine readiness", async () => {
  const { request, onSubmitted } = await setup(tool, "blocked", [], {
    ...noProfiles, allow_local: false, allow_slurm: true, unavailable_default: true,
  });
  expect(screen.getByText("Review")).toBeDisabled();
  const field = await screen.findByLabelText("Operator key");
  fireEvent.change(field, { target: { value: operator } });
  request.mockResolvedValueOnce(Response.json(scheduled));
  fireEvent.click(screen.getByText("Connect"));
  await screen.findByText(/main · lab · 2 CPU/);
  expect(screen.queryByText(/Local · blocked/)).toBeNull();
  expect(screen.getByLabelText("Compute profile")).toHaveValue("!slurm:Cluster");
  expect(screen.getByText("Local · Runtime defaults")).toBeDisabled();
  fireEvent.click(screen.getByText(/Environment pack · Cache on/));
  expect(screen.getByText("SHA-256 · " + cluster.pack_digest)).toBeVisible();
  fireEvent.change(screen.getByLabelText("CPUs for this run"), { target: { value: "5" } });
  request.mockResolvedValueOnce(Response.json(reviewed)).mockResolvedValueOnce(Response.json({ id: "allocated" }));
  fireEvent.click(screen.getByText("Review"));
  fireEvent.click(await screen.findByText("Submit"));
  await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith("allocated"));
  const auth = request.mock.calls.filter(([, init]) => new Headers(init?.headers).has("X-Neistra-Management"));
  expect(auth.map(([path]) => path)).toEqual([
    "/api/v1/compute/state", `/api/v1/projects/${project.id}/host/reviews`,
    `/api/v1/projects/${project.id}/host/reviews/review1/submit`,
  ]);
  for (const [, init] of auth) {
    expect(init?.headers).toMatchObject({ "X-Neistra-Management": operator });
    expect(init?.body).not.toContain(operator);
    expect(init?.redirect).toBe("error");
  }
  expect(auth[1][1]?.body).toContain(JSON.stringify({ ...cluster, cpus: 5 }));
  expect(JSON.stringify(localStorage)).not.toContain(operator);
});

it("rejects stale packs and unsupported options, and clears the key on leaving Slurm", async () => {
  const { request } = await setup(tool, "ready", [], { ...noProfiles, allow_slurm: true, unavailable_default: true });
  fireEvent.change(await screen.findByLabelText("Operator key"), { target: { value: operator } });
  request.mockResolvedValueOnce(Response.json({ ...scheduled, packs: [] }));
  fireEvent.click(screen.getByText("Connect"));
  await screen.findByText(/Pack unavailable/);
  expect(screen.getByText("Review")).toBeDisabled();
  request.mockResolvedValueOnce(Response.json({ ...noProfiles, allow_slurm: true, unavailable_default: true }))
    .mockResolvedValueOnce(Response.json({ ...scheduled, profiles: {
      ...scheduled.profiles, profiles: [{ ...cluster, tasks: 2 }],
    } }));
  fireEvent.click(screen.getByText("Refresh profiles"));
  await screen.findByText(/Choose one node and task/);
  expect(screen.getByText("Review")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Compute profile"), { target: { value: "" } });
  await waitFor(() => expect(screen.getByText("Review")).toBeEnabled());
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  expect(request.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty("X-Neistra-Management");
  fireEvent.change(screen.getByLabelText("Compute profile"), { target: { value: "!slurm" } });
  expect(screen.getByLabelText("Operator key")).toHaveValue("");
  expect(screen.queryByText("Submit")).toBeNull();
});

it("clears schedule authority on hiding setup and requires a fresh review after reconnecting", async () => {
  const { request, rerender, form } = await setup(tool, "ready", [], {
    ...noProfiles, allow_slurm: true, unavailable_default: true,
  });
  fireEvent.change(await screen.findByLabelText("Operator key"), { target: { value: operator } });
  request.mockResolvedValueOnce(Response.json(scheduled));
  fireEvent.click(screen.getByText("Connect"));
  await screen.findByText("Disconnect");
  request.mockResolvedValueOnce(Response.json(reviewed));
  fireEvent.click(screen.getByText("Review"));
  await screen.findByText("Submit");
  rerender(form(tool, project.revision, true));
  rerender(form());
  expect(screen.getByLabelText("Operator key")).toHaveValue("");
  expect(screen.getByText("Review")).toBeDisabled();
  expect(screen.queryByText("Submit")).toBeNull();
});

it("blocks editor dispatch on a Slurm default until local execution is explicitly selected", async () => {
  await setup(protocolTool, "ready", [], { ...noProfiles, allow_slurm: true, unavailable_default: true });
  expect(await screen.findByText("This editor requires local execution.")).toBeVisible();
  expect(screen.queryByLabelText("Operator key")).toBeNull();
  expect(screen.getByText(/Slurm · Dispatch unavailable/)).toBeDisabled();
});
