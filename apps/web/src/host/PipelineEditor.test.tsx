import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularProject } from "../test/molecular-fixtures";
import { PipelineEditor } from "./PipelineEditor";
import type { State } from "./pipelineGraph";
import type { Tool } from "./toolCatalog";

const project = molecularProject([]);
const path = `/api/v1/projects/${project.id}/host/pipeline`;
const scalar = { minimum: 1, maximum: 1 };
const producer: Tool = {
  id: "new/first", title: "Produce", description: "", operation: "batch",
  provider: { distribution: "unknown", version: "1" }, descriptor_fingerprint: "f".repeat(64),
  schema: { properties: {} }, defaults: {}, groups: [], settings: [], input_choices: [],
  blockers: { setup: [], execution: [], results: [] }, inputs: [],
  outputs: [{ name: "output", kind: "file", description: null, required: true,
    semantics: { role: "measurement", format: "csv", representation: "table", reusable: true,
      items: scalar, records_per_item: scalar } }],
};
const consumer: Tool = { ...producer, id: "new/next", title: "Consume", outputs: [],
  inputs: [{ name: "input", kind: "file", description: null, required: true,
    semantics: { role: "measurement", formats: ["csv"], binding: "file", items: scalar,
      records_per_item: scalar, ordered: false, alternative_group: null, group_rule: "at_most_one",
      paired_group: null, constraints: [], preparation: "forbidden" } }] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function change(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function open(tools = [producer, consumer]) {
  let saved: State = { graph: null, revision: 0, expected_revision: project.revision };
  const request = vi.fn<typeof fetch>().mockImplementation((url, init) => {
    if (url === path + "/review") return Promise.resolve(Response.json({
      id: "parent", fingerprint: "verified", warnings: [{stage: "s2", message: "Check charge"}],
      effective: { s1: { copies: 2 }, s2: {} },
      producer_review: {
        s1: { "Preparation · profile": "fixed ff14SB", "Preparation · forcefields · 0": "water.xml",
          ...Object.fromEntries(Array.from({length: 13}, (_, i) => ["Preparation · components · " + i + " · charge", -1])) },
        s2: { "Preparation · profile": "supplied Amber", "Preparation · charge": 2 },
      },
    }));
    if (url === path.replace("/pipeline", "/reviews/parent/submit")) {
      expect(JSON.parse(init?.body as string)).toEqual({ fingerprint: "verified" });
      return Promise.resolve(Response.json({ id: "parent" }));
    }
    if (url === path && init?.method === "PUT") {
      const incoming = JSON.parse(init.body as string) as State;
      saved = { ...incoming, revision: incoming.revision + 1 };
    }
    const data = url === path ? saved : url === "/api/v1/host/tools" ?
      { tools, diagnostics: [] } : url === "/api/v1/compute/choices" ?
        { allow_local: true, profiles: { profiles: [{ name: "Local", backend: "local", cpus: 2 }] } } : [];
    return Promise.resolve(Response.json(data));
  });
  vi.stubGlobal("fetch", request);
  render(<QueryClientProvider client={new QueryClient()}><Tooltip.Provider>
    <PipelineEditor project={project} writeBlocked={false} />
  </Tooltip.Provider></QueryClientProvider>);
  click("Pipelines");
  await screen.findByLabelText("Pipeline name");
  await screen.findByText(/Produce · 1/);
  return { request, state: () => saved };
}

it("branches from a typed port, saves profiles and reopens a project draft without dispatch", async () => {
  const { state } = await open();
  expect(screen.getByRole("dialog")).toHaveAttribute("data-movable", "Pipelines");
  expect(screen.getByText(/review and submit linked file stages/)).toBeVisible();
  change("Pipeline name", "Linked");
  await screen.findByText(/Local · 2 threads/);
  change("Pipeline compute", "Local");
  change("Stage tool", producer.id);
  click("Add stage");
  change("Stage tool", consumer.id);
  for (let index = 0; index < 2; index++) {
    click("Add stage");
    change(/input · csv/, "0");
  }
  expect(screen.getAllByText(/s1.output → input/)).toHaveLength(2);
  click("Save draft");
  await screen.findByText("Pipeline saved.");
  expect(state().graph?.compute).toEqual({ name: "Local", backend: "local", cpus: 2 });
  expect(state().graph?.stages.slice(1).map(stage => stage.links.input)).toEqual([
    { stage: "s1", output: "output" }, { stage: "s1", output: "output" },
  ]);
  click("Close pipelines");
  click("Pipelines");
  expect(await screen.findByLabelText("Pipeline name")).toHaveValue("Linked");
  await waitFor(() => expect(screen.getByText("Remove stage")).toBeEnabled());
  click("Remove stage");
  click("Remove stage and links");
  expect(screen.queryByText(/s1.output → input/)).toBeNull();
  expect(screen.getByText("Export template")).toBeDisabled();
});

it("retains unsaved edits on revision conflict and rejects malformed imports", async () => {
  const { request } = await open();
  change("Pipeline name", "Work");
  change("Stage tool", producer.id);
  click("Add stage");
  request.mockResolvedValueOnce(Response.json({ detail: { message: "Pipeline changed." } }, { status: 409 }));
  click("Save draft");
  await screen.findByText("Pipeline changed.");
  expect(screen.getByLabelText("Pipeline name")).toHaveValue("Work");
  request.mockResolvedValueOnce(Response.json({ detail: { message: "Invalid template." } }, { status: 422 }));
  fireEvent.change(screen.getByLabelText("Template file"), {
    target: { files: [{ size: 2, text: () => Promise.resolve("{}") }] },
  });
  await screen.findByText("Invalid template.");
  expect(screen.getByLabelText("Pipeline name")).toHaveValue("Work");
});

it("downloads the portable server projection and reopens a named template for reassignment", async () => {
  const { request } = await open();
  change("Pipeline name", "Shared");
  change("Stage tool", producer.id);
  click("Add stage");
  const stage = { id: "s1", tool_id: producer.id, descriptor_fingerprint: producer.descriptor_fingerprint,
    links: {}, auto_import: false, settings: {} };
  const template = { schema_version: 1, name: "Shared", compute_placeholder: false, stages: [
    { ...stage, placeholders: [], setting_placeholders: ["caption"], compute_placeholder: false },
  ] };
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  const create = vi.fn(() => "blob:test");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  });
  request.mockResolvedValueOnce(Response.json(template));
  click("Export template");
  await screen.findByText(/Exported template/);
  expect(request).toHaveBeenLastCalledWith(path + "/export", expect.objectContaining({ method: "POST" }));
  expect(create).toHaveBeenCalledWith(expect.any(Blob));
  expect(download.mock.instances[0]).toHaveProperty("download", "Shared.json");
  click("Import template");
  click("Discard and continue");
  request.mockResolvedValueOnce(Response.json({ name: "Reopened", compute: null,
    stages: [{ ...stage, inputs: {}, compute: null }] }));
  fireEvent.change(screen.getByLabelText("Template file"), {
    target: { files: [{ size: 256, text: () => Promise.resolve(JSON.stringify(template)) }] },
  });
  await screen.findByText(/Template imported/);
  expect(request).toHaveBeenCalledWith(path + "/import", expect.objectContaining({ body: JSON.stringify(template) }));
  expect(screen.getByLabelText("Pipeline name")).toHaveValue("Reopened");
});

it("persists unresolved template choices and requires explicit acceptance before export", async () => {
  const tool = { ...producer,
    schema: { properties: { protocol: { type: "string" } } }, defaults: { protocol: "ordinary" },
    inputs: [{ ...consumer.inputs[0], required: false }],
  };
  const { request, state } = await open([tool]);
  const stage = { id: "s1", tool_id: tool.id, descriptor_fingerprint: tool.descriptor_fingerprint,
    links: {}, inputs: {}, auto_import: false, settings: {}, compute: null,
    placeholders: ["input"], setting_placeholders: ["protocol"], compute_placeholder: true };
  const graph = { name: "Review", stages: [stage], compute: null, compute_placeholder: true };
  request.mockResolvedValueOnce(Response.json(graph));
  fireEvent.change(screen.getByLabelText("Template file"), {
    target: { files: [{ size: 128, text: () => Promise.resolve("{}") }] },
  });
  await screen.findByText(/Template imported/);
  expect(screen.getByText("Export template")).toBeDisabled();
  expect(screen.getByText("Set value · protocol")).toBeVisible();
  expect(screen.getByText("Assign input · input")).toBeVisible();
  click("Save draft");
  await screen.findByText("Pipeline saved.");
  expect(state().graph).toEqual(graph);
  click("Close pipelines");
  click("Pipelines");
  await waitFor(() => expect(screen.getByText("Use instance default")).toBeEnabled());
  click("Use instance default");
  click("Leave input unassigned");
  change("Stage compute", "Local");
  expect(screen.queryByText("Use pipeline compute")).toBeNull();
  expect(screen.getByText("Export template")).toBeDisabled();
  click("Use default for protocol");
  await waitFor(() => expect(screen.getByText("Export template")).toBeEnabled());
});

it("reviews only the saved pipeline and submits its confirmed fingerprint", async () => {
  const { request } = await open();
  change("Pipeline name", "Saved");
  change("Stage tool", producer.id);
  click("Add stage");
  expect(screen.queryByText("Review pipeline")).toBeNull();
  click("Save draft");
  await screen.findByText("Pipeline saved.");
  click("Review pipeline");
  await screen.findByText("s1 · Effective settings");
  expect(screen.getByText("fixed ff14SB")).toBeVisible();
  expect(screen.getByText("water.xml")).toBeVisible();
  expect(screen.getByText("supplied Amber")).toBeVisible();
  expect(screen.getByText("s2 · Check charge")).toBeVisible();
  expect(screen.getByText("Input preparation (13)").closest("details")).not.toHaveAttribute("open");
  expect(screen.getByText("Input preparation (1)").closest("details")).toHaveAttribute("open");
  click("Submit pipeline");
  await screen.findByText(/Submitted · Open Runs/);
  expect(request.mock.calls.filter(([url]) => typeof url === "string" && url.endsWith("/submit"))).toHaveLength(1);
});
