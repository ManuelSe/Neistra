import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { useNavigationStore } from "../store/navigation";
import { useSelectionStore } from "../store/selection";
import { RolePicker, type RoleBindings, type RoleInput, type UploadBinding } from "./RolePicker";
import { roleIssues } from "./roleBindings";

const project = molecularProject(["ref", "b", "a"].map((id, index) =>
  molecularEntry(id, "Same", "ligand", index ? "group-1" : null)));
const scalar = { minimum: 1, maximum: 1 };
function port(name: string, role: string, binding: string): RoleInput {
  const many = binding.endsWith("s");
  const inline = binding.startsWith("value");
  return { name, kind: inline ? "text" : "file", required: false, description: null,
    semantics: { role, binding, formats: [inline ? "smiles" : "sdf"], ordered: many,
      items: many ? { minimum: 1, maximum: null } : scalar, records_per_item: scalar,
      alternative_group: role, group_rule: "exactly_one", paired_group: null,
      preparation: "forbidden", constraints: [] } };
}
const reference = port("x", "reference", "file");
const candidate = port("y", "candidate", "files");
const inputs = [reference, candidate, port("z", "reference", "value")];
const frozen = (id: string) => ({ entry_id: id, artifact_id: `current-${id}` });

function Draft({ active = project, upload }: { active?: typeof project; upload?: (file: File) => Promise<UploadBinding> }) {
  const [value, setValue] = useState<RoleBindings>({});
  const [valid, setValid] = useState(false);
  return <>
    <RolePicker inputs={inputs} project={active} onChange={setValue} value={value}
      onValidityChange={setValid} upload={upload}/>
    <button disabled={!valid}>Run</button>
    <output data-testid="draft">{JSON.stringify(value)}</output>
  </>;
}
const draft = () => JSON.parse(screen.getByTestId("draft").textContent) as RoleBindings;
const group = (role: string) => within(screen.getByRole("group", { name: new RegExp(role) }));

afterEach(() => {
  cleanup();
  useNavigationStore.getState().setProject(null);
  useSelectionStore.getState().setProject(null);
});

describe("RolePicker", () => {
  it("freezes a row and a group in project order and rejects stale structures", async () => {
    const user = userEvent.setup();
    const rows = useNavigationStore.getState();
    rows.setProject(project.id);
    rows.selectRow(project.id, "ref", "replace", []);
    const view = render(<Draft/>);
    expect(screen.getByText("Run")).toBeDisabled();
    group("reference").getByText("Assign (1)").focus();
    await user.keyboard("{Enter}");
    await user.selectOptions(screen.getByLabelText("candidate source"), "group-group-1");
    await user.click(group("candidate").getByText("Assign (2)"));
    const assigned = { x: [frozen("ref")], y: [frozen("b"), frozen("a")] };
    expect(draft()).toEqual(assigned);
    expect(screen.getByText("Run")).toBeEnabled();
    act(() => rows.selectRow(project.id, "b", "replace", []));
    view.rerender(<Draft active={{ ...project, entries: project.entries.map(entry => ({ ...entry, visible: false })) }}/>);
    expect(draft()).toEqual(assigned);
    await user.click(screen.getByLabelText("Move Same · entry 3 up"));
    expect(draft().y).toEqual([frozen("a"), frozen("b")]);
    await user.click(screen.getByLabelText("Remove Same · entry 2"));
    expect(draft().y).toEqual([frozen("a")]);
    view.rerender(<Draft active={{ ...project, entries: project.entries.slice(1) }}/>);
    expect(screen.getByText("Run")).toBeDisabled();
    expect(screen.getByText(/Structure changed/)).toBeVisible();
    await user.click(group("reference").getByText("Replace (1)"));
    expect(draft().x).toEqual([frozen("b")]);
    expect(screen.getByText("Run")).toBeEnabled();
  });

  it("adds whole structures from a 3D selection and supports explicit alternatives", async () => {
    const user = userEvent.setup();
    const store = useSelectionStore.getState();
    store.setProject(project.id);
    store.replace({ schema_version: 1, source: "viewer", granularity: "atom",
      atoms: [{ structure_id: "a", atom_id: 1 }] });
    render(<Draft/>);
    await user.selectOptions(screen.getByLabelText("reference format"), "z");
    await user.type(screen.getByLabelText("reference values"), "CC");
    await user.click(group("reference").getByText("Assign (1)"));
    await user.selectOptions(screen.getByLabelText("candidate source"), "entry-b");
    await user.click(group("candidate").getByText("Assign (1)"));
    await user.selectOptions(screen.getByLabelText("candidate source"), "atoms");
    await user.click(screen.getByText("Add"));
    expect(draft()).toEqual({ z: ["CC"], y: [frozen("b"), frozen("a")] });
    await user.click(screen.getByText("Clear reference"));
    expect(screen.getByLabelText("reference format")).toBeEnabled();
    expect(screen.getByText("Run")).toBeDisabled();
  });

  it("stages uploads separately and preserves changes made while waiting", async () => {
    const user = userEvent.setup();
    const managed = { upload_id: "id", name: "test.sdf", sha256: "a".repeat(64) };
    let finish!: (file: UploadBinding) => void;
    const upload = vi.fn(() => new Promise<UploadBinding>(resolve => { finish = resolve; }));
    render(<Draft upload={upload}/>);
    await user.selectOptions(screen.getByLabelText("candidate source"), "upload");
    await user.upload(screen.getByLabelText("candidate upload"), new File(["record"], managed.name));
    await user.selectOptions(screen.getByLabelText("reference source"), "entry-ref");
    await user.click(group("reference").getByText("Assign (1)"));
    await act(() => Promise.resolve(finish(managed)));
    expect(draft()).toEqual({ x: [frozen("ref")] });
    await user.click(group("candidate").getByText("Assign (1)"));
    expect(draft()).toEqual({ x: [frozen("ref")], y: [managed] });
    expect(screen.getByText("Run")).toBeEnabled();
  });

  it("blocks a mixed group if one member cannot be captured as one SDF record", async () => {
    const user = userEvent.setup();
    render(<Draft active={{ ...project, entries: project.entries.map(entry =>
      entry.id === "a" ? { ...entry, conformer_count: 2 } : entry) }}/>);
    await user.selectOptions(screen.getByLabelText("candidate source"), "group-group-1");
    expect(group("candidate").getByText("Assign (2)")).toBeDisabled();
    expect(screen.getByText(/one conformer/)).toBeVisible();
    expect(draft()).toEqual({});
  });

  it("uses declarations across unrelated tools, enforcing group, count and ambiguity rules", () => {
    for (const id of ["one", "two"]) {
      const renamed = { ...reference, name: id };
      const valid = { [id]: [frozen("a")] };
      const ports = [renamed, inputs[2]];
      expect(roleIssues(ports, valid, project)).toEqual([]);
      expect(roleIssues(ports, { ...valid, z: ["CC"] }, project)).toHaveLength(1);
      expect(roleIssues(ports, { [id]: [frozen("a"), frozen("b")] }, project)).toHaveLength(1);
      expect(roleIssues([{ ...renamed, semantics: null }], valid, project)).toHaveLength(1);
      expect(roleIssues([{ ...renamed, semantics: { ...renamed.semantics, paired_group: "p" } }], valid, project)).toHaveLength(1);
      expect(roleIssues(ports, { [id]: [{ entry_id: "a", artifact_id: "old" }] }, project)).toHaveLength(1);
    }
  });
});

it("accepts prior files only as a homogeneous list matching the declared format", () => {
  const result = { run_id: "a".repeat(32), index: 0, name: "aligned", sha256: "b".repeat(64), format: "sdf" };
  expect(roleIssues([candidate], { y: [result, { ...result, index: 2 }] }, project)).toEqual([]);
  expect(roleIssues([candidate], { y: [{ ...result, format: "csv" }] }, project)).toContain("Invalid item for y.");
  expect(roleIssues([inputs[2]], { z: [result] }, project)).toContain("Invalid item for z.");
  const mixed = { y: [result, frozen("a")] } as RoleBindings;
  expect(roleIssues([candidate], mixed, project)).toContain("Mixed sources for y.");
});

it("allows only declared producer outputs by tool, key and format and blocks unrestricted alternatives", async () => {
  const user = userEvent.setup();
  const restricted = { ...candidate, semantics: { ...candidate.semantics, formats: ["csv", "sdf"] },
    retained_sources: [{ tool: "x/generate", result_path_key: "allowed" }] };
  const binding = { run_id: "a".repeat(32), index: 1, name: "allowed", sha256: "b".repeat(64), format: "sdf" };
  const result = { ...binding, tool_id: "x/generate", created: 100, retained_only: true };
  const reusable = [result, { ...result, name: "wrong" }, { ...result, tool_id: "wrong/tool" },
    { ...result, format: "wrong-format" }];
  const onChange = vi.fn();
  const upload = vi.fn();
  const props = { project, onChange, upload, exportProperties: vi.fn(), onValidityChange: vi.fn() };
  const { rerender } = render(<RolePicker {...props} inputs={[restricted]} value={{}} reusable={reusable} />);
  expect(screen.queryByLabelText("candidate upload")).toBeNull();
  expect(screen.queryByText("Upload files")).toBeNull();
  expect(screen.queryByText("Export entry properties")).toBeNull();
  expect(screen.queryByText(/Selected rows/)).toBeNull();
  expect(screen.queryByText(/wrong/)).toBeNull();
  await user.selectOptions(screen.getByLabelText("candidate source"), screen.getByRole("option", { name: /allowed/ }));
  await user.click(screen.getByText("Assign (1)"));
  expect(onChange).toHaveBeenCalledWith({ y: [binding] });
  expect(roleIssues([restricted], { y: [binding] }, project, [result])).toEqual([]);
  expect(roleIssues([restricted], { y: [frozen("a")] }, project, [result])).toHaveLength(1);
  expect(roleIssues([restricted], { y: [{ upload_id: "x", name: "allowed", sha256: "hash" }] }, project)).toHaveLength(1);
  rerender(<RolePicker {...props} inputs={[restricted]} value={{ y: [binding] }} reusable={reusable.slice(1)} />);
  expect(screen.getByText(/No matching retained result/)).toHaveTextContent("x/generate · allowed");
  expect(props.onValidityChange).toHaveBeenLastCalledWith(false);
  rerender(<RolePicker {...props} inputs={[candidate]} value={{ y: [binding] }} reusable={[result]} />);
  expect(screen.queryByRole("option", { name: /allowed/ })).toBeNull();
  expect(screen.getByText(/Prior result unavailable/)).toBeVisible();
});

it("uses one managed file for a server-approved scalar selector", async () => {
  const user = userEvent.setup();
  const input = port("points", "table", "selector");
  const managed = { upload_id: "id", name: "table.csv", sha256: "a".repeat(64) };
  const value = { points: [managed] };
  expect(roleIssues([input], value, project)).toContain("Unsupported binding for points.");
  input.semantics = { ...input.semantics, formats: ["csv"], scalar_file: true };
  const onChange = vi.fn();
  render(<RolePicker project={project} inputs={[input]} value={{}} onChange={onChange}
    onValidityChange={vi.fn()} upload={() => Promise.resolve(managed)}/>);
  const control = screen.getByLabelText("table upload");
  expect(control).not.toHaveAttribute("multiple");
  await user.upload(control, new File(["data"], managed.name));
  await user.click(await screen.findByText("Assign (1)"));
  expect(onChange).toHaveBeenCalledWith(value);
  expect(roleIssues([input], value, project)).toEqual([]);
  expect(roleIssues([input], { points: ["other.csv"] }, project)).toContain("Invalid item for points.");
  const array = { ...input, semantics: { ...input.semantics, items: { minimum: 1, maximum: null } } };
  expect(roleIssues([array], value, project)).toContain("Unsupported binding for points.");
});

it("binds a declared pair by role with distinct uploads or two results of the same run", async () => {
  const paired = (name: string, role: string, formats: string[]) => {
    const input = port(name, role, "file");
    return { ...input, required: true, semantics: {
      ...input.semantics, formats, paired_group: "segment", alternative_group: null,
    } };
  };
  const ports = [paired("motion", "trajectory", ["xtc", "dcd"]), paired("reference", "topology", ["pdb"])];
  const model = { upload_id: "m", name: "model.pdb", sha256: "a".repeat(64) };
  const frames = { upload_id: "f", name: "frames.xtc", sha256: "b".repeat(64) };
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<RolePicker project={project} inputs={ports} value={{ reference: [model] }} onChange={onChange}
    onValidityChange={vi.fn()} upload={() => Promise.resolve(frames)}/>);
  expect(screen.getByText(/same atom order/)).toBeVisible();
  expect(screen.getByLabelText("topology upload")).toHaveAttribute("accept", ".pdb");
  const control = screen.getByLabelText("trajectory upload");
  expect(control).toHaveAttribute("accept", ".xtc,.dcd");
  expect(control).not.toHaveAttribute("multiple");
  await user.upload(control, new File(["frames"], frames.name));
  await user.click(await group("trajectory").findByText("Assign (1)"));
  const bound = { reference: [model], motion: [frames] };
  expect(onChange).toHaveBeenCalledWith(bound);
  expect(roleIssues(ports, bound, project)).toEqual([]);
  expect(roleIssues(ports, { reference: [model] }, project)).toContain("Assign trajectory.");
  expect(roleIssues(ports, { ...bound, motion: [{ ...frames, sha256: model.sha256 }] }, project))
    .toContain("Choose distinct files for segment.");
  const prior = { run_id: "one", name: "model", index: 1, sha256: model.sha256, format: "pdb" };
  const second = { run_id: "one", name: "frames", index: 2, sha256: frames.sha256, format: "dcd" };
  expect(roleIssues(ports, { reference: [prior], motion: [second] }, project)).toEqual([]);
  for (const motion of [[frames], [{ ...second, run_id: "other" }]])
    expect(roleIssues(ports, { reference: [prior], motion }, project).join(" ")).toMatch(/same run/);
});

it("offers an unchanged workspace PDB for a singleton PDB or PDBQT port", async () => {
  const user = userEvent.setup();
  const input = port("protein", "receptor", "file");
  input.semantics = { ...input.semantics, formats: ["pdb", "pdbqt"] };
  const onChange = vi.fn();
  const active = { ...project, entries: project.entries.map(entry =>
    entry.id === "b" ? { ...entry, source_format: "sdf" } : entry) };
  render(<RolePicker project={active} inputs={[input]} value={{}} onChange={onChange}
    onValidityChange={vi.fn()} upload={vi.fn()}/>);
  expect(screen.getByText(/unchanged, single-model PDB/)).toBeVisible();
  const source = screen.getByLabelText("receptor source");
  await user.selectOptions(source, "entry-b");
  expect(screen.getByText("Assign (1)")).toBeDisabled();
  await user.selectOptions(source, "entry-ref");
  await user.click(screen.getByText("Assign (1)"));
  const value = { protein: [frozen("ref")] };
  expect(onChange).toHaveBeenCalledWith(value);
  expect(roleIssues([input], value, active)).toEqual([]);
  for (const formats of [["pdbqt"], ["pdb", "xyz"]])
    expect(roleIssues([{ ...input, semantics: { ...input.semantics, formats } }], value, active))
      .toContain("Invalid item for protein.");
});

it("keeps issued replicas paired by position even with identical topology content", () => {
  function member(role: string, format: string) {
    const input = port(role, role, "files");
    return { ...input, required: true, semantics: { ...input.semantics, paired_group: "segment",
      formats: [format], alternative_group: null } };
  }
  const ports = [member("topology", "json"), member("trajectory", "xtc")];
  const files = [0, 1, 2, 3].map(index => ({
    run_id: "record", index, sha256: index % 2 ? "frames" : "atoms",
    format: index % 2 ? "xtc" : "json", name: "file." + index,
  }));
  const results = files.map((file, index) => ({
    ...file, tool_id: "example/record", created: 0, retained_only: true, pair_id: String(Math.floor(index / 2)),
  }));
  const [a, first, b, second] = files;
  const issues = (...trajectory: typeof files) => roleIssues(ports, { topology: [a, b], trajectory }, project, results);
  expect(issues(first, second)).toEqual([]);
  expect(issues(second, first)).toContain("Match the replica at position 1 for segment.");
  expect(issues(first)).toContain("Match the number and order of files for segment.");
  expect(issues(first, first)).toContain("Choose distinct files for trajectory.");
});
