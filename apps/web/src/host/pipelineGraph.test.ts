import { describe, expect, it } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { compatibleLinks, effectiveCompute, linkIssue, pipelineIssues, stageFor, type Graph } from "./pipelineGraph";
import type { RoleInput } from "./roleBindings";
import type { Tool } from "./toolCatalog";

const scalar = { minimum: 1, maximum: 1 };
const project = molecularProject([molecularEntry("x", "Same", "ligand", null)]);
const input: RoleInput = {
  name: "source", description: null, required: true, kind: "custom_kind",
  semantics: {
    role: "ligands", binding: "files", formats: ["sdf"], items: { minimum: 1, maximum: null },
    records_per_item: scalar, ordered: true, alternative_group: null, group_rule: "exactly_one",
    paired_group: null, preparation: "optional", constraints: [],
  },
};
const output: RoleInput = {
  name: "result", description: null, required: true, kind: "custom_kind",
  semantics: {
    role: "candidates", format: "sdf", representation: "structure", purpose: "primary",
    items: scalar, records_per_item: scalar, reusable: true,
  },
};
const tool: Tool = {
  id: "example/new", title: "New", description: "", operation: "batch",
  descriptor_fingerprint: "a".repeat(64), provider: { distribution: "example", version: "1" },
  schema: {}, defaults: {}, inputs: [input], outputs: [output], settings: [], groups: [],
  input_choices: [], blockers: { setup: [], execution: [], results: [] },
};

function branch(): Graph {
  const root = stageFor(tool, "first");
  root.inputs.source = [{ entry_id: "x", artifact_id: "current-x" }];
  const children = ["second", "third"].map(id => ({
    ...stageFor(tool, id), links: { source: { stage: root.id, output: output.name } },
  }));
  return { name: "Branch 1", stages: [root, ...children], compute: null };
}

const messages = (graph: Graph, current = tool) =>
  pipelineIssues(graph, [current], project).map(problem => problem.message).join(" ");

describe("pipeline graph", () => {
  it("accepts a newly discovered tool and branches without modifying the selected profile", () => {
    const graph = branch();
    graph.compute = { backend: "local", name: "Default", cpus: 4 };
    graph.stages[1].compute = { ...graph.compute, cpus: 2 };
    expect(effectiveCompute(graph, graph.stages[0])).toEqual(graph.compute);
    const override = effectiveCompute(graph, graph.stages[1])!;
    expect(override.cpus).toBe(2);
    override.cpus = 8;
    expect(graph.compute.cpus).toBe(4);
    expect(graph.stages[1].compute.cpus).toBe(2);
    expect(messages(graph)).toBe("");
    expect(compatibleLinks(graph, graph.stages[1], input, [tool])).toEqual([{ stage: "first", output: "result" }]);
    expect(compatibleLinks(graph, graph.stages[0], input, [tool])).toEqual([]);
  });

  it.each([
    { records_per_item: { minimum: 1, maximum: null } },
    { records_per_item: { minimum: 0, maximum: 1 } },
    { records_per_item: { minimum: "1", maximum: 1 } },
    { items: { minimum: 1, maximum: 2 } },
    { format: "csv" }, { reusable: false }, { reusable: undefined }, { representation: "unknown" },
  ])("rejects incompatible output declarations %o", change => {
    expect(linkIssue({ ...output, semantics: { ...output.semantics, ...change } }, input)).toBeTruthy();
  });

  it("rejects inferred formats, ambiguous bindings, optional outputs and unmatched kinds", () => {
    expect(linkIssue({ ...output, name: "output.sdf", semantics: null }, input)).toBeTruthy();
    expect(linkIssue({ ...output, required: false }, input)).toBeTruthy();
    expect(linkIssue({ ...output, kind: "other" }, input)).toBeTruthy();
    for (const change of [{ binding: "value" }, { constraints: ["custom"] }, { preparation: "required" },
      { items: { minimum: 2, maximum: null } }, { paired_group: "pair" }])
      expect(linkIssue(output, { ...input, semantics: { ...input.semantics, ...change } })).toBeTruthy();
  });

  it("accepts unbounded ranges only when the consumer covers every record count", () => {
    const records_per_item = { minimum: 2, maximum: null };
    const many = { ...output, semantics: { ...output.semantics, records_per_item } };
    expect(linkIssue(many, { ...input, semantics: {
      ...input.semantics, records_per_item: { minimum: 1, maximum: null },
    } })).toBeNull();
  });

  it("rejects missing and forward references, cycles and duplicate stage ids", () => {
    const graph = branch();
    const [first, second, third] = graph.stages;
    second.links.source.stage = third.id;
    expect(messages(graph)).toContain("earlier");
    expect(messages(graph)).not.toContain("cycle");
    third.links.source.stage = second.id;
    expect(messages(graph)).toContain("cycle");
    third.links.source.stage = "missing";
    expect(messages(graph)).toContain("earlier");
    third.links.source = { stage: first.id, output: "missing" };
    expect(messages(graph)).toContain("Missing input or output");
    third.id = first.id;
    expect(messages(graph)).toContain("unique");
  });

  it("requires renewed review after descriptor, capability or artifact changes", () => {
    const graph = branch();
    graph.stages[0].descriptor_fingerprint = "b".repeat(64);
    expect(messages(graph)).toContain("changed");
    expect(compatibleLinks(graph, graph.stages[1], input, [tool])).toEqual([]);
    expect(messages(graph, { ...tool, operation: "session" })).toContain("batch");
    expect(messages(graph, { ...tool, id: "different" })).toContain("unavailable");
    graph.stages[1].inputs.source = graph.stages[0].inputs.source;
    expect(messages(graph)).toContain("one source");
    graph.stages[0].descriptor_fingerprint = tool.descriptor_fingerprint;
    graph.stages[0].inputs.source = [{ entry_id: "x", artifact_id: "old" }];
    expect(messages(graph)).toContain("Structure changed");
  });

  it("counts linked alternatives and direct inputs together and checks required settings", () => {
    const graph = branch();
    const choice = { ...input, semantics: { ...input.semantics, alternative_group: "molecules" } };
    const current = { ...tool, inputs: [choice, { ...choice, name: "another" }],
      schema: { properties: { steps: { type: "integer", minimum: 1 } }, required: ["steps"] } };
    expect(messages(graph, current)).toContain("Required");
    const defaults = { ...current, defaults: { steps: 1 } };
    expect(messages(graph, defaults)).toBe("");
    graph.stages[1].inputs.another = graph.stages[0].inputs.source;
    expect(messages(graph, defaults)).toContain("Choose one");
    graph.stages[1].inputs = {};
    graph.stages[1].links = {};
    expect(messages(graph, defaults)).toContain("Choose one");
    expect(messages(graph)).toContain("Assign");
  });
});

it("allows scalar selector links while rejecting unverified units and automatic regeneration", () => {
  const graph = branch();
  const selector = { ...input, semantics: { ...input.semantics, binding: "selector", items: scalar, scalar_file: true } };
  expect(linkIssue(output, selector)).toBeNull();
  expect(linkIssue(output, { ...selector, semantics: { ...selector.semantics, scalar_file: false } })).toBeTruthy();
  const regenerated = { ...tool, outputs: [{ ...output,
    semantics: { ...output.semantics, coordinate_frame: "regenerated", unit: "Å" } }] };
  expect(messages(graph, regenerated)).toEqual("");
  graph.stages[0].auto_import = true;
  expect(messages(graph, regenerated)).toContain("Automatic import");
  expect(messages(graph, { ...tool, outputs: [...regenerated.outputs, { ...output, name: "second" }] })).toContain("Automatic import");
  const incompatible = { ...tool, outputs: [{ ...output, semantics: { ...output.semantics, unit: "nm" } }] };
  expect(messages(graph, incompatible)).toContain("Automatic import");
  expect(linkIssue(incompatible.outputs[0], selector)).toContain("angstroms");
  expect(messages(graph, tool)).toEqual("");
});
