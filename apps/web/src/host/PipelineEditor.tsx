import { PipelineLaunch } from "./PipelineRun";
import * as Dialog from "@radix-ui/react-dialog";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Project } from "../api/types";
import { IconButton } from "../components/IconButton";
import { PanelPlacement } from "../components/PanelPlacement";
import { deferWorkspaceToolEscape, eventDialog, ownsWorkspaceToolEscape } from "../components/workspaceToolFocus";
import { PipelineProfile, PipelineStage } from "./PipelineStage";
import { pipelineIssues, stageFor, type Pipeline, type Stage, type State, type Template } from "./pipelineGraph";
import { useCatalog, type Tool } from "./toolCatalog";
import "./pipelineEditor.css";

interface Props {
  project: Project;
  writeBlocked: boolean;
  assertWritable?: (id: string) => void;
}

async function request<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, mode: "same-origin", cache: "no-store", redirect: "error" });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw new Error(error?.detail?.message || "Check the pipeline and try again.");
  }
  return await response.json() as T;
}

function download(template: Template) {
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
  const target = document.createElement("a");
  target.download = template.name + ".json";
  target.href = URL.createObjectURL(blob);
  target.click();
  window.setTimeout(URL.revokeObjectURL.bind(URL, target.href), 1000);
}

export function PipelineEditor(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  return <>
    <IconButton label="Pipelines" ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <GitBranch size={15} />
    </IconButton>
    <Dialog.Root modal={false} open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Content className="dialog-content pipeline-editor" aria-modal="false" ref={panel}
          data-workspace-tool="pipeline" onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => deferWorkspaceToolEscape(event, eventDialog(event, panel.current))}
          onKeyDownCapture={event => { if (event.key === "Tab") event.stopPropagation(); }}
          onKeyDown={event => {
            if (!ownsWorkspaceToolEscape(event.nativeEvent, event.currentTarget)) return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
          onOpenAutoFocus={event => {
            event.preventDefault();
            panel.current?.querySelector("h2")?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (document.activeElement === document.body) trigger.current?.focus();
          }}>
          <div className="dialog-heading">
            <Dialog.Title tabIndex={-1}>Pipelines</Dialog.Title>
            <PanelPlacement name="Pipelines" />
            <Dialog.Close asChild><IconButton label="Close pipelines"><X size={16} /></IconButton></Dialog.Close>
          </div>
          <Dialog.Description>Save a pipeline to review and submit linked file stages.</Dialog.Description>
          <Editor key={props.project.id} {...props} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}

function Diagram({ graph, tools, selected, select, problems }: {
  graph: Pipeline; tools: Tool[]; selected?: string; select: (id: string) => void;
  problems: ReturnType<typeof pipelineIssues>;
}) {
  const levels = new Map<string, number>();
  const columns: Stage[][] = [];
  for (const stage of graph.stages) {
    const depth = Math.max(0, ...Object.values(stage.links).map(link => (levels.get(link.stage) ?? -1) + 1));
    levels.set(stage.id, depth);
    (columns[depth] ??= []).push(stage);
  }
  return <nav aria-label="Pipeline stages" className="pipeline-graph">
    {columns.map((stages, depth) => <div key={depth}>
      {stages.map(stage => {
        const tool = tools.find(item => item.id === stage.tool_id);
        const count = problems.filter(problem => problem.stage === stage.id).length;
        return <button type="button" key={stage.id} aria-pressed={stage.id === selected}
          onClick={() => select(stage.id)}>
          <strong>{stage.id} · {tool?.title ?? stage.tool_id}</strong>
          {tool?.descriptor_fingerprint === stage.descriptor_fingerprint && <small>Version {tool.provider.version}</small>}
          <small>{count ? `${count} issues` : "Draft"} · {stage.auto_import ? "Auto import" : "Manual import"}</small>
          {Object.entries(stage.links).map(([name, link]) => {
            const input = tool?.inputs.find(port => port.name === name);
            return <small key={name}>{link.stage}.{link.output} → {name} ({input?.kind ?? "unknown"})</small>;
          })}
        </button>;
      })}
    </div>)}
  </nav>;
}

interface Draft {
  graph: Pipeline;
  revision: number;
  expected_revision: number;
}

function Editor({ project, writeBlocked, assertWritable }: Props) {
  const url = `/api/v1/projects/${encodeURIComponent(project.id)}/host/pipeline`;
  const client = useQueryClient();
  const savedKey = ["pipeline", project.id];
  const draftKey = ["pipeline-draft", project.id];
  const saved = useQuery({
    queryKey: savedKey, queryFn: ({ signal }) => request<State>(url, { signal }),
    retry: false, refetchOnWindowFocus: false,
  });
  const catalog = useCatalog();
  const tools = catalog.data?.tools ?? [];
  const [draft, setDraft] = useState(() => client.getQueryData<Draft>(draftKey));
  const [selection, setSelection] = useState<string>();
  const [adding, setAdding] = useState("");
  const [confirm, setConfirm] = useState<"remove" | "reload" | "new" | "import">();
  const [valid, setValid] = useState(true);
  const [generation, setGeneration] = useState(0);
  const [notice, setNotice] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const graph = draft?.graph ?? saved.data?.graph ?? { name: "", stages: [], compute: null };
  const selected = graph.stages.find(stage => stage.id === selection) ?? graph.stages[0];
  const problems = pipelineIssues(graph, tools, project);
  const input: State = {
    revision: draft?.revision ?? saved.data?.revision ?? 0,
    expected_revision: project.revision, graph,
  };
  const changed = draft && saved.data && draft.revision !== saved.data.revision;
  const stale = (draft ?? saved.data)?.expected_revision !== project.revision;

  function edit(next: Pipeline) {
    const value = { ...input, graph: next };
    setDraft(value);
    client.setQueryData(draftKey, value);
    setConfirm(undefined);
    setNotice("");
    if (action.isError) action.reset();
  }

  function select(id?: string) {
    setSelection(id);
    if (id !== selected?.id) setValid(true);
    setConfirm(undefined);
  }

  const action = useMutation({
    retry: false,
    mutationFn: async (command: "save" | "export" | File) => {
      const headers = { "Content-Type": "application/json" };
      if (command === "save") {
        assertWritable?.(project.id);
        const result = await request<State>(url, { method: "PUT", headers, body: JSON.stringify(input) });
        await client.cancelQueries({ queryKey: savedKey });
        client.setQueryData(savedKey, result);
        client.removeQueries({ queryKey: draftKey });
        setDraft(undefined);
        setNotice("Pipeline saved.");
      } else if (command === "export") {
        const template = await request<Template>(url + "/export", {
          method: "POST", headers, body: JSON.stringify(input),
        });
        download(template);
        setNotice("Exported template. Check input, text and compute placeholders on import.");
      } else {
        if (command.size > 1024 * 1024) throw new Error("Choose a template up to 1 MiB.");
        const body = await command.text();
        const result = await request<Pipeline>(url + "/import", { method: "POST", headers, body });
        setGeneration(n => n + 1);
        edit(result);
        select(result.stages[0]?.id);
        setNotice("Template imported. Review omitted values before export.");
      }
    },
  });

  const submitting = useIsMutating({ mutationKey: ["submit-pipeline", project.id] });
  if (!saved.data) return <div className="pipeline-body">{saved.error ?
    <div role="alert">{saved.error.message} <button onClick={() => void saved.refetch()}>Retry</button></div>
    : "Loading pipeline…"}</div>;

  function replace(kind: "reload" | "new" | "import", approved = false) {
    if (draft && !approved) {
      setConfirm(kind);
      return;
    }
    action.reset();
    setConfirm(undefined);
    if (kind === "import") {
      file.current?.click();
      return;
    }
    select();
    setNotice("");
    if (kind === "new") edit({ name: "", compute: null, stages: [] });
    else {
      void saved.refetch().then(result => {
        if (result.isSuccess) {
          setGeneration(n => n + 1);
          client.removeQueries({ queryKey: draftKey });
          setDraft(undefined);
        }
      });
    }
  }

  const tool = tools.find(item => item.id === adding);
  const disabled = action.isPending || saved.isFetching || submitting > 0;
  return <div className="pipeline-body">
    <fieldset disabled={disabled} className="pipeline-work">
      <div className="pipeline-actions">
        <input aria-label="Pipeline name" placeholder="Pipeline name" maxLength={64} value={graph.name}
          onChange={event => edit({ ...graph, name: event.target.value })} />
        <button type="button" onClick={() => replace("new")}>New</button>
        <button type="button" onClick={() => replace("reload")}>Reopen saved</button>
        <button type="button" disabled={writeBlocked || !graph.name.trim() || !graph.stages.length || !!changed}
          onClick={() => action.mutate("save")}>Save draft</button>
      </div>
      <div className="pipeline-actions">
        <button type="button" onClick={() => replace("import")}>Import template</button>
        <input ref={file} type="file" hidden accept=".json,application/json" aria-label="Template file"
          onChange={event => {
            const item = event.target.files?.[0];
            if (item) action.mutate(item);
            event.target.value = "";
          }} />
        <button type="button" title="Exclude project bindings, text settings and compute profiles" disabled={!valid || !!problems.length || !!changed || catalog.isError || catalog.isFetching}
          onClick={() => action.mutate("export")}>Export template</button>
        {draft && <small>Unsaved changes</small>}
      </div>
      {confirm && confirm !== "remove" && <div role="alert">
        Discard unsaved changes? <button type="button" onClick={() => replace(confirm, true)}>Discard and continue</button>
        <button type="button" onClick={() => setConfirm(undefined)}>Keep editing</button>
      </div>}
      {draft && saved.data.graph && saved.data.graph.name !== graph.name &&
        <small>Saving replaces the project draft “{saved.data.graph.name}”.</small>}
      {changed && <div role="alert">The saved pipeline changed. Reopen it before saving.</div>}
      {stale && <div role="status">Project changed. Check each input before saving.</div>}
      {notice && <div role="status">{notice}</div>}
      {(action.error || saved.error) && <div role="alert">{action.error?.message ?? saved.error?.message}</div>}
      {!draft && saved.data.graph && !stale && <PipelineLaunch key={saved.data.revision}
        project={project.id} state={saved.data} disabled={writeBlocked || !valid || !!problems.length || catalog.isError || catalog.isFetching} />}
      <PipelineProfile label="Pipeline compute" value={graph.compute} fallback="Instance default"
        onChange={compute => edit({ ...graph, compute })} />
      {graph.compute_placeholder && !graph.compute && <div className="pipeline-actions">
        <span>Template omitted pipeline compute.</span>
        <button type="button" onClick={() => edit({ ...graph, compute_placeholder: false })}>
          Use instance default
        </button>
      </div>}
      <div className="pipeline-actions">
        <select aria-label="Stage tool" value={adding} onChange={event => setAdding(event.target.value)}>
          <option value="">Choose tool…</option>
          {tools.map(item => <option key={item.id} value={item.id}
            disabled={item.operation !== "batch" || !!item.blockers.setup.length || !!item.blockers.execution.length}>
            {item.title} · {item.provider.version} · {item.id}
          </option>)}
        </select>
        <button type="button" disabled={!tool || tool.operation !== "batch" || !!tool.blockers.setup.length || !!tool.blockers.execution.length || graph.stages.length >= 32 || catalog.isFetching || catalog.isError}
          onClick={() => {
            if (!tool) return;
            let i = 1;
            while (graph.stages.some(stage => stage.id === `s${i}`)) i++;
            const stage = stageFor(tool, `s${i}`);
            edit({ ...graph, stages: [...graph.stages, stage] });
            select(stage.id);
          }}>Add stage</button>
        <button type="button" onClick={() => void catalog.refetch()}>Refresh tools</button>
      </div>
      {catalog.error && <div role="alert">{catalog.error.message}</div>}
      {catalog.data?.diagnostics.map((message, i) => <small key={i}>{message.replaceAll("_", " ")}</small>)}
      <Diagram graph={graph} tools={tools} selected={selected?.id} select={select} problems={problems} />
      {!!problems.length && <details><summary>{problems.length} validation issues</summary>
        {problems.map(({ stage, message }, i) => <div key={i}>
          {stage && <button type="button" onClick={() => select(stage)}>{stage}</button>} {message}
        </div>)}
      </details>}
      {selected && <>
        <div className="pipeline-actions">
          <strong>{selected.id} · {selected.tool_id}</strong>
          <button type="button" onClick={() => {
            if (confirm !== "remove") return setConfirm("remove");
            const stages = graph.stages.filter(stage => stage.id !== selected.id).map(stage => ({
              ...stage, links: Object.fromEntries(Object.entries(stage.links).filter(([, link]) => link.stage !== selected.id)),
            }));
            edit({ ...graph, stages });
            select(stages[0]?.id);
          }}>{confirm === "remove" ? "Remove stage and links" : "Remove stage"}</button>
        </div>
        <PipelineStage key={generation + ":" + selected.id} stage={selected} pipeline={graph} project={project} tools={tools}
          onValidityChange={setValid} onChange={next => edit({
            ...graph, stages: graph.stages.map(stage => stage.id === next.id ? next : stage),
          })} />
      </>}
    </fieldset>
  </div>;
}
