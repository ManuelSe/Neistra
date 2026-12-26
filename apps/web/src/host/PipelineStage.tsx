import { useTableInput } from "./TableInput";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import type { Project } from "../api/types";
import type { ProfileState } from "./compute";
import { canAutoImport, compatibleLinks } from "./pipelineGraph";
import type { Pipeline, Stage } from "./pipelineGraph";
import { RolePicker } from "./RolePicker";
import { declaration } from "./roleBindings";
import { SettingsEditor } from "./SettingsEditor";
import type { Tool } from "./toolCatalog";
import { upload } from "./upload";

type Target = Stage["compute"];
export function PipelineProfile({ label, value, onChange, fallback }: {
  label: string; value: Target; onChange: (next: Target) => void; fallback: string;
}) {
  const query = useQuery({
    queryKey: ["compute-choices"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/v1/compute/choices", { signal, mode: "same-origin", cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error();
      return await response.json() as { profiles: ProfileState; allow_local: boolean; unavailable_default: boolean };
    },
    retry: false,
  });
  const locals = query.data?.profiles.profiles.filter(p => p.backend === "local") ?? [];
  const active = locals.find(p => p.name === value?.name);
  return <div>
    <label>{label} <select value={value?.name ?? ""} onChange={event => {
      const selected = locals.find(p => p.name === event.target.value);
      onChange(selected ? { ...selected } : null);
    }}>
      <option value="">{fallback}</option>
      {value && !active && <option disabled value={value.name}>{value.name} · Unavailable</option>}
      {locals.map(p => <option value={p.name} key={p.name}>{p.name} · {p.cpus} threads</option>)}
    </select></label>
    {value && active && <label>Thread hint <input type="number" min={1} max={2147483647} value={value.cpus}
      onChange={event => {
        const cpus = event.target.valueAsNumber;
        if (Number.isSafeInteger(cpus) && cpus >= 1 && cpus <= 2147483647) onChange({ ...value, cpus });
      }} /></label>}
    {(query.isError || query.data?.allow_local === false || (value && !active && !query.isPending)) &&
      <small role="alert">Check compute availability before execution.</small>}
  </div>;
}

interface Props {
  project: Project;
  pipeline: Pipeline;
  stage: Stage;
  tools: Tool[];
  onChange: (next: Stage) => void;
  onValidityChange: (ok: boolean) => void;
}

export function PipelineStage({ project, pipeline, stage, tools, onChange, onValidityChange }: Props) {
  const tool = tools.find(item => item.id === stage.tool_id);
  const table = useTableInput(project.id, project.revision, tool?.inputs ?? [], stage.inputs);
  const current = tool && tool.descriptor_fingerprint === stage.descriptor_fingerprint;
  const [inputsValid, setInputsValid] = useState(false);
  const [settingsValid, setSettingsValid] = useState(false);
  useLayoutEffect(() => {
    onValidityChange(!!current && inputsValid && settingsValid);
  }, [current, inputsValid, settingsValid, onValidityChange]);
  if (!tool) return <p role="alert">Stage tool unavailable. Check installed plugins.</p>;
  if (!current) return <div role="alert">This tool changed. Review the stage before replacing its settings.
    <button type="button" onClick={() => onChange({
      ...stage, descriptor_fingerprint: tool.descriptor_fingerprint,
      settings: {}, links: {}, inputs: {}, auto_import: false,
    })}>Reset stage to installed version</button>
  </div>;

  function group(name: string) {
    const input = tool?.inputs.find(port => port.name === name);
    return (input && declaration(input)?.group) || null;
  }
  const linked = Object.keys(stage.links);
  const available = tool.inputs.filter(input => !linked.some(name =>
    name === input.name || (!!group(name) && group(name) === group(input.name))));
  const options = tool.inputs.map(input => ({ input, choices: compatibleLinks(pipeline, stage, input, tools) }));
  return <div className="tool-setup">
    <PipelineProfile label="Stage compute" value={stage.compute} fallback={pipeline.compute?.name ?? "Pipeline default"}
      onChange={compute => onChange({ ...stage, compute })} />
    {(linked.length > 0 || pipeline.stages[0]?.id !== stage.id) && <fieldset>
      <legend>Earlier outputs</legend>
      {!options.some(o => o.choices.length) && <small>No compatible reusable outputs declared.</small>}
      {options.map(({ input, choices }) => {
        const existing = Object.hasOwn(stage.links, input.name) ? stage.links[input.name] : undefined;
        if (!choices.length && !existing) return null;
        const index = choices.findIndex(link => link.stage === existing?.stage && link.output === existing?.output);
        return <label key={input.name}>{input.name} · {declaration(input)?.formats.join(", ")}
          <select value={existing ? index : ""} onChange={event => {
            const links = { ...stage.links };
            const inputs = { ...stage.inputs };
            delete links[input.name];
            if (event.target.value !== "") {
              for (const name of Object.keys(links)) {
                if (group(input.name) && group(input.name) === group(name)) delete links[name];
              }
              links[input.name] = choices[Number(event.target.value)];
            }
            onChange({ ...stage, inputs, links });
          }}>
            <option value="">Direct input</option>
            {existing && index < 0 && <option disabled value={-1}>Unavailable · {existing.output}</option>}
            {choices.map((link, i) => <option key={i} value={i} disabled={Object.keys(stage.inputs).some(name =>
              input.name === name || (!!group(name) && group(name) === group(input.name)))}>
              Stage {pipeline.stages.findIndex(s => s.id === link.stage) + 1} · {link.output}
            </option>)}
          </select>
        </label>;
      })}
      {Object.keys(stage.inputs).length > 0 && <small>Clear assigned inputs before linking their roles.</small>}
      {linked.length > 0 && <button type="button" onClick={() => onChange({ ...stage, links: {} })}>
        Disconnect all inputs
      </button>}
    </fieldset>}
    <RolePicker exportProperties={table.exportProperties} project={project} inputs={available} value={stage.inputs}
      upload={file => upload(project.id, file)} onChange={inputs => onChange({ ...stage, inputs })}
      onValidityChange={setInputsValid} />
    {table.preview}
    <SettingsEditor columns={table.columns} schema={tool.schema} defaults={tool.defaults} settings={tool.settings} groups={tool.groups}
      value={stage.settings} onChange={settings => onChange({ ...stage, settings })}
      onValidityChange={setSettingsValid} />
    {(canAutoImport(tool) || stage.auto_import) && <label>
      <input type="checkbox" checked={stage.auto_import}
        onChange={event => onChange({ ...stage, auto_import: event.target.checked })} />
      Import eligible primary structures after this stage
    </label>}
  </div>;
}
