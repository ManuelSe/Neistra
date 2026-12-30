import type { Entry, Project } from "../api/types";

export interface RoleInput {
  name: string;
  kind: string;
  description: string | null;
  required: boolean;
  semantics: Record<string, unknown> | null;
  retained_sources?: { tool: string; result_path_key: string }[];
}

export type EntryBinding = { entry_id: string; artifact_id: string };
export type UploadBinding = { upload_id: string; name: string; sha256: string };
export type ResultBinding = { run_id: string; index: number; name: string; sha256: string; format: string };
export type ReusableResult = ResultBinding & { tool_id: string; created: number; retained_only?: boolean; pair_id?: string; replica?: string };
export type Items = EntryBinding[] | UploadBinding[] | ResultBinding[] | string[];
export type RoleBindings = Record<string, Items>;
interface Limits { minimum: number; maximum: number | null }

function limits(value: unknown): value is Limits {
  if (!value || typeof value !== "object" || !("minimum" in value) || !("maximum" in value)) return false;
  const { minimum, maximum } = value;
  return typeof minimum === "number" && Number.isSafeInteger(minimum) && minimum >= 0
    && (maximum === null || (typeof maximum === "number" && Number.isSafeInteger(maximum) && maximum >= Math.max(1, minimum)));
}

const named = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const accepts = ({ minimum, maximum }: Limits, count: number) =>
  count >= minimum && (maximum === null || count <= maximum);

export function validResult(value: Record<string, unknown>) {
  return Object.keys(value).length === 5 && named(value.run_id) && named(value.name)
    && named(value.sha256) && named(value.format) && typeof value.index === "number"
    && Number.isSafeInteger(value.index) && value.index >= 0;
}

function supportedPair(inputs: RoleInput[], pair: string) {
  const members = inputs.filter(port => port.semantics?.paired_group === pair);
  return members.length === 2 && members[0].semantics?.role !== members[1].semantics?.role
    && members[0].semantics?.binding === members[1].semantics?.binding
    && members.every(({ required, semantics }) => required && semantics
      && semantics.alternative_group === null
      && limits(semantics.records_per_item) && semantics.records_per_item.minimum === 1 && semantics.records_per_item.maximum === 1
      && limits(semantics.items) && semantics.items.minimum === 1
      && ((semantics.binding === "file" && semantics.items.maximum === 1)
        || (semantics.binding === "files" && semantics.ordered === true)));
}

export function declaration(input: RoleInput, inputs: RoleInput[] = []) {
  if (!input.semantics) return null;
  const { role, binding, formats, items, records_per_item: records, ordered, alternative_group: group,
    group_rule: rule, paired_group, constraints, preparation } = input.semantics;
  if (!named(role) || !Array.isArray(formats) || !formats.length || !formats.every(named)
    || !limits(items) || !limits(records) || typeof ordered !== "boolean"
    || (group !== null && !named(group)) || (rule !== "exactly_one" && rule !== "at_most_one")
    || !Array.isArray(constraints) || !constraints.every(named)
    || (paired_group !== null && !named(paired_group))
    || (binding !== "file" && binding !== "files" && binding !== "value" && binding !== "values" && binding !== "selector")
    || ((binding === "file" || binding === "value") && items.maximum !== 1)) return null;
  const inline = binding === "value" || binding === "values";
  const retained = input.retained_sources;
  if (retained !== undefined && (inline || !Array.isArray(retained)
    || !retained.every(source => source && named(source.tool) && named(source.result_path_key)))) return null;
  const pdb = binding === "file" && !paired_group && !retained
    && records.minimum === 1 && records.maximum === 1 && formats.includes("pdb")
    && formats.every(format => format === "pdb" || format === "pdbqt");
  const workspace = pdb || (!paired_group && !retained && !inline && formats.includes("sdf") && accepts(records, 1));
  // Never infer pair keys, selector paths or constraints from display strings.
  const unsupportedSelector = binding === "selector" && (input.semantics.scalar_file !== true || items.maximum !== 1);
  const unsupported = unsupportedSelector || (!!paired_group && !supportedPair(inputs, paired_group))
    || (inline && !!constraints.length)
    || (preparation !== "optional" && preparation !== "forbidden")
    || (inline && !accepts(records, 1));
  return { role, pair: paired_group, formats, items, ordered, group, rule, inline, workspace, pdb, unsupported, constraints, retained };
}

export function acceptsResult(spec: NonNullable<ReturnType<typeof declaration>>, result: ReusableResult) {
  if (spec.inline || spec.unsupported || !spec.formats.includes(result.format)) return false;
  return spec.retained === undefined ? (!result.retained_only || (!!spec.pair && !!result.pair_id)) : spec.retained.some(source =>
    source.tool === result.tool_id && source.result_path_key === result.name);
}

export function snapshot(entry: Entry, pdb = false): EntryBinding | null {
  if (pdb && (entry.source_format !== "pdb" || !entry.original_artifact_id || !entry.original_filename)) return null;
  return entry.current_artifact_id && !entry.trajectory && entry.conformer_count === 1
    && !entry.warnings.some(warning => warning.code === "missing_coordinates")
    ? { entry_id: entry.id, artifact_id: entry.current_artifact_id } : null;
}

export function roleIssues(inputs: RoleInput[], value: RoleBindings, project: Project, reusable?: ReusableResult[]): string[] {
  const entries = new Map(project.entries.map(entry => [entry.id, entry]));
  const pairs = new Map<string, UploadBinding | ResultBinding>();
  const pairSizes = new Map<string, number>();
  const issued = new Map(reusable?.map(row => [JSON.stringify([row.run_id, row.index]), row.pair_id]));
  const groups = new Map<string, { rule: string; count: number }>();
  const names = new Set(inputs.map(input => input.name));
  const issues = new Set<string>();
  if (names.size !== inputs.length) issues.add("Duplicate input names.");
  if (Object.keys(value).some(key => !names.has(key))) issues.add("Clear obsolete inputs.");
  for (const input of inputs) {
    const spec = declaration(input, inputs);
    const name = input.name;
    if (!spec) {
      issues.add(`Missing or invalid input declaration for ${name}.`);
      continue;
    }
    const items = Object.hasOwn(value, name) ? value[name] : [];
    if (!Array.isArray(items)) {
      issues.add(`Invalid binding for ${name}.`);
      continue;
    }
    if (spec.group) {
      const choice = groups.get(spec.group) ?? { rule: spec.rule, count: 0 };
      if (choice.rule !== spec.rule) issues.add(`Conflicting rules for ${spec.group}.`);
      if (items.length) choice.count++;
      groups.set(spec.group, choice);
    }
    if (spec.pair && spec.unsupported) {
      issues.add(`Unsupported binding for ${name}.`);
      continue;
    }
    if (!items.length) {
      if (input.required && !spec.group) issues.add(`Assign ${spec.role}.`);
      continue;
    }
    if (spec.unsupported) issues.add(`Unsupported binding for ${name}.`);
    if (!accepts(spec.items, items.length)) issues.add(`Check the number of items for ${name}.`);
    const kinds = new Set<string>();
    if (spec.pair) {
      if (pairSizes.has(spec.pair) && pairSizes.get(spec.pair) !== items.length)
        issues.add(`Match the number and order of files for ${spec.pair}.`);
      pairSizes.set(spec.pair, items.length);
    }
    const assigned = new Set<string>();
    for (const [index, item] of items.entries()) {
      if (spec.pair && item && typeof item === "object" && "sha256" in item) {
        const slot = JSON.stringify([spec.pair, index]);
        const identity = "run_id" in item ? JSON.stringify([item.run_id, item.index]) : item.upload_id;
        if (assigned.has(identity)) issues.add(`Choose distinct files for ${name}.`);
        assigned.add(identity);
        const other = pairs.get(slot);
        if (other) {
          if (other.sha256 === item.sha256
            || ("upload_id" in item && "upload_id" in other && item.upload_id === other.upload_id)
            || ("run_id" in item && "run_id" in other && item.run_id === other.run_id && item.index === other.index))
            issues.add(`Choose distinct files for ${spec.pair}.`);
          if (("run_id" in item ? item.run_id : null) !== ("run_id" in other ? other.run_id : null))
            issues.add(`Upload both files or choose both from the same run for ${spec.pair}.`);
        }
        if (other && "run_id" in item && "run_id" in other
          && issued.get(identity) !== issued.get(JSON.stringify([other.run_id, other.index])))
          issues.add(`Match the replica at position ${index + 1} for ${spec.pair}.`);
        pairs.set(slot, item);
        if ("upload_id" in item && (!named(item.name)
          || !spec.formats.some(format => item.name.toLowerCase().endsWith("." + format))))
          issues.add(`Choose ${spec.formats.join(" or ")} for ${spec.role}.`);
      }
      if (named(item) && spec.inline) kinds.add("value");
      else if (item && typeof item === "object" && !spec.inline && "entry_id" in item && spec.workspace) {
        kinds.add("entry");
        const entry = entries.get(item.entry_id);
        if (!entry || !item.artifact_id || snapshot(entry, spec.pdb)?.artifact_id !== item.artifact_id)
          issues.add(`Structure changed or removed. Replace ${name}.`);
      } else if (item && typeof item === "object" && !spec.inline && !spec.retained && "upload_id" in item
        && named(item.upload_id) && named(item.name) && named(item.sha256)) kinds.add("upload");
      else if (item && typeof item === "object" && !spec.inline && "run_id" in item
        && validResult(item) && spec.formats.includes(item.format)) {
        kinds.add("result");
        if ((spec.retained || reusable) && !reusable?.some(result =>
          result.run_id === item.run_id && result.index === item.index && result.sha256 === item.sha256
          && result.name === item.name && result.format === item.format && acceptsResult(spec, result)))
          issues.add(`Prior result unavailable or incompatible. Replace ${name}.`);
      } else issues.add(`Invalid item for ${name}.`);
    }
    if (kinds.size > 1) issues.add(`Mixed sources for ${name}.`);
  }
  for (const [group, { rule, count }] of groups)
    if (count > 1 || (rule === "exactly_one" && !count)) issues.add(`Choose one input for ${group}.`);
  return [...issues];
}
