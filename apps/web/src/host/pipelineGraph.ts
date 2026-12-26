import type { Project } from "../api/types";
import type { Profile } from "./compute";
import { declaration, roleIssues, type RoleBindings, type RoleInput } from "./roleBindings";
import { issue, items, object, own, prepare, variants, type Data } from "./settingsSchema";
import type { Tool } from "./toolCatalog";

export type LocalProfile = Extract<Profile, { backend: "local" }>;
export interface Link { stage: string; output: string }

export interface Stage {
  placeholders?: string[];
  setting_placeholders?: string[];
  compute_placeholder?: boolean;
  id: string;
  tool_id: string;
  descriptor_fingerprint: string;
  settings: Data;
  inputs: RoleBindings;
  links: Record<string, Link>;
  auto_import: boolean;
  compute: LocalProfile | null;
}

export interface Graph {
  compute_placeholder?: boolean;
  name: string;
  stages: Stage[];
  compute: LocalProfile | null;
}
export type Pipeline = Graph;
export interface State { revision: number; expected_revision: number; graph: Graph | null }
export interface Template {
  schema_version: 1;
  name: string;
  compute_placeholder: boolean;
  stages: (Pick<Stage, "id" | "tool_id" | "descriptor_fingerprint" | "links" | "auto_import"> & {
    placeholders: string[];
    setting_placeholders: string[];
    settings: Record<string, number | boolean>;
    compute_placeholder: boolean;
  })[];
}

export function stageFor(tool: Tool, id: string): Stage {
  return {
    id, tool_id: tool.id, descriptor_fingerprint: tool.descriptor_fingerprint,
    settings: {}, inputs: {}, links: {}, auto_import: false, compute: null,
  };
}

export function effectiveCompute(graph: Graph, stage: Stage): LocalProfile | null {
  const profile = stage.compute ?? graph.compute;
  return profile && { ...profile };
}

function compatibleUnits(unit: unknown) {
  return unit == null || unit === "Å" || unit === "angstrom" || unit === "Angstrom";
}

export function pendingChoices(stage: Stage) {
  return {
    inputs: (stage.placeholders ?? []).filter(name =>
      !Object.hasOwn(stage.inputs, name) && !Object.hasOwn(stage.links, name)),
    settings: (stage.setting_placeholders ?? []).filter(name => !Object.hasOwn(stage.settings, name)),
    compute: stage.compute_placeholder && !stage.compute,
  };
}

export function canAutoImport(tool: Tool) {
  if (tool.outputs.some(({ semantics }) => semantics?.coordinate_frame === "regenerated" || semantics?.coordinate_frame === "generated 2D")) return false;
  return tool.outputs.some(({ semantics }) => semantics?.purpose === "primary"
    && semantics.format === "sdf" && semantics.representation === "structure"
    && compatibleUnits(semantics.unit));
}

function range(value: unknown) {
  const { minimum, maximum } = object(value);
  if (typeof minimum !== "number" || !Number.isSafeInteger(minimum) || minimum < 0) return null;
  if (maximum === null) return { minimum, maximum: Infinity };
  if (typeof maximum !== "number" || !Number.isSafeInteger(maximum) || maximum < Math.max(1, minimum))
    return null;
  return { minimum, maximum };
}

const namePattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/;
const representations = new Set(["table", "structure", "pose", "trajectory", "artifact"]);

export function linkIssue(output: RoleInput, input: RoleInput): string | null {
  const source = output.semantics;
  const target = declaration(input);
  if (!namePattern.test(output.name) || !namePattern.test(input.name)
    || !source || typeof source.role !== "string" || !source.role.trim()
    || typeof source.representation !== "string" || !representations.has(source.representation)
    || !target) return "Missing or unsupported port declaration.";
  if (output.required !== true || source.reusable !== true)
    return "Choose a required output declared reusable.";
  if (target.inline || target.unsupported || target.constraints.length) return "Input requires unsupported binding or preparation.";
  if (typeof output.kind !== "string" || !output.kind.trim() || output.kind === "directory"
    || output.kind !== input.kind) return "Artifact kinds differ or need directory support.";
  if (typeof source.format !== "string" || !target.formats.includes(source.format))
    return "Output format is not accepted by this input.";
  if (source.coordinate_frame === "generated 2D") return "Generated 2D depictions are download-only.";
  if (source.format === "sdf" && !compatibleUnits(source.unit))
    return "SDF coordinates must use angstroms.";
  const count = range(source.items);
  if (count?.minimum !== 1 || count.maximum !== 1 || target.items.minimum > 1)
    return "A connection must supply exactly one file.";
  // Without inspecting future bytes the entire declared range must be safe.
  const produced = range(source.records_per_item);
  const accepted = range(input.semantics?.records_per_item);
  if (!produced || !accepted || produced.minimum < accepted.minimum || produced.maximum > accepted.maximum)
    return "Output record counts may exceed the input limits.";
  return null;
}

function available(tool: Tool | undefined, stage: Stage): tool is Tool {
  return !!tool && tool.operation === "batch" && tool.descriptor_fingerprint === stage.descriptor_fingerprint
    && !tool.blockers.setup.length && !tool.blockers.execution.length;
}

export function compatibleLinks(graph: Graph, stage: Stage, input: RoleInput, tools: Tool[]): Link[] {
  const position = graph.stages.findIndex(item => item.id === stage.id);
  const catalog = new Map(tools.map(tool => [tool.id, tool]));
  if (position <= 0 || !available(catalog.get(stage.tool_id), stage)
    || new Set(graph.stages.map(item => item.id)).size !== graph.stages.length) return [];
  return graph.stages.slice(0, position).flatMap(source => {
    const tool = catalog.get(source.tool_id);
    if (!available(tool, source) || new Set(tool.outputs.map(port => port.name)).size !== tool.outputs.length)
      return [];
    return tool.outputs.filter(port => linkIssue(port, input) === null)
      .map(port => ({ stage: source.id, output: port.name }));
  });
}

function settingsIssues(tool: Tool, settings: Data) {
  const { properties, values, problems } = prepare(tool.schema, tool.defaults, tool.settings);
  for (const name of Object.keys(settings))
    if (!Object.hasOwn(properties, name)) problems.push(`Clear obsolete setting ${name}.`);
  for (const [name, field] of Object.entries(properties)) {
    const value = Object.hasOwn(settings, name) ? settings[name] : own(values, name);
    const { schema } = variants(tool.schema, field, value);
    const message = issue(schema, value, items(tool.schema.required).includes(name));
    if (message) problems.push(`${name} — ${message}.`);
  }
  return problems;
}

function inputIssues(stage: Stage, tool: Tool, project: Project) {
  const messages: string[] = [];
  const groups = new Map<string, { rule: string; count: number }>();
  const direct: RoleInput[] = [];
  for (const port of tool.inputs) {
    const spec = declaration(port);
    const linked = Object.hasOwn(stage.links, port.name);
    const assigned = Object.hasOwn(stage.inputs, port.name);
    if (linked && assigned) messages.push(`Choose only one source for ${port.name}.`);
    if (assigned && (!stage.inputs[port.name].length || stage.inputs[port.name].length > 256))
      messages.push(`Choose between 1 and 256 items for ${port.name}.`);
    if (spec?.group) {
      const group = groups.get(spec.group) ?? { rule: spec.rule, count: 0 };
      if (group.rule !== spec.rule) messages.push(`Conflicting rules for ${spec.group}.`);
      if (linked || assigned) group.count++;
      groups.set(spec.group, group);
    }
    // Count alternatives across both kinds of source, then validate direct
    // snapshots with the same rules as individual jobs.
    if (!linked) direct.push(spec?.group ? {
      ...port, required: false, semantics: { ...port.semantics, alternative_group: null },
    } : port);
  }
  for (const [name, group] of groups)
    if (group.count > 1 || (group.rule === "exactly_one" && !group.count))
      messages.push(`Choose one input for ${name}.`);
  return [...messages, ...roleIssues(direct, stage.inputs, project)];
}

function validName(name: string) {
  return name.length <= 64 && /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]*[A-Za-z0-9_-])?$/.test(name);
}

function validCompute(profile: LocalProfile | null) {
  return profile === null || (profile.backend === "local" && validName(profile.name)
    && Number.isSafeInteger(profile.cpus) && profile.cpus >= 1 && profile.cpus <= 2147483647);
}

export interface PipelineIssue { stage: string | null; message: string }

export function pipelineIssues(graph: Graph, tools: Tool[], project: Project): PipelineIssue[] {
  const problems: PipelineIssue[] = [];
  if (!validName(graph.name)) problems.push({ stage: null, message: "Check the pipeline name." });
  if (graph.compute_placeholder && !graph.compute)
    problems.push({ stage: null, message: "Review pipeline compute." });
  if (!validCompute(graph.compute)) problems.push({ stage: null, message: "Check the default local profile." });
  if (!graph.stages.length || graph.stages.length > 32)
    return [...problems, { stage: null, message: "Choose between 1 and 32 stages." }];

  const positions = new Map(graph.stages.map((stage, index) => [stage.id, index]));
  const catalog = new Map(tools.map(tool => [tool.id, tool]));
  const visited = new Set<string>();
  const active = new Set<string>();
  function visit(stage: Stage) {
    if (active.has(stage.id)) {
      problems.push({ stage: stage.id, message: "Remove the dependency cycle." });
      return;
    }
    if (visited.has(stage.id)) return;
    active.add(stage.id);
    for (const link of Object.values(stage.links)) {
      const index = positions.get(link.stage);
      if (index !== undefined) visit(graph.stages[index]);
    }
    active.delete(stage.id);
    visited.add(stage.id);
  }

  graph.stages.forEach((stage, index) => {
    visit(stage);
    const add = (message: string) => { problems.push({ stage: stage.id, message }); };
    if (!namePattern.test(stage.id) || positions.get(stage.id) !== index)
      add("Choose a unique stage identifier.");
    const pending = pendingChoices(stage);
    for (const name of pending.inputs) add(`Review template input ${name}.`);
    for (const name of pending.settings) add(`Review template setting ${name}.`);
    if (pending.compute) add("Review stage compute.");
    if (!validCompute(stage.compute)) add("Check the local profile override.");
    const tool = catalog.get(stage.tool_id);
    if (!tool) return add("This tool is unavailable.");
    if (tool.descriptor_fingerprint !== stage.descriptor_fingerprint)
      return add("Tool version or descriptor changed. Review the stage again.");
    if (!available(tool, stage))
      add("This tool cannot be used as a batch stage.");
    if (stage.auto_import && !canAutoImport(tool)) add("Automatic import needs a primary SDF in angstroms without regenerated coordinates.");
    for (const ports of [tool.inputs, tool.outputs]) {
      if (new Set(ports.map(port => port.name)).size !== ports.length)
        add("Duplicate port names.");
    }
    settingsIssues(tool, stage.settings).forEach(add);
    inputIssues(stage, tool, project).forEach(add);
    for (const [name, link] of Object.entries(stage.links)) {
      const upstream = positions.get(link.stage);
      if (upstream === undefined || upstream >= index) {
        add(`Choose an earlier stage for ${name}.`);
        continue;
      }
      const producer = catalog.get(graph.stages[upstream].tool_id);
      const output = producer?.outputs.find(port => port.name === link.output);
      const input = tool.inputs.find(port => port.name === name);
      const problem = output && input ? linkIssue(output, input) : "Missing input or output port.";
      if (problem) add(`${name} — ${problem}`);
    }
  });
  return problems;
}
