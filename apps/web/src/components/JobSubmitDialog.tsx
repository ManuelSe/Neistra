import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ApiError, jobApi } from "../api/client";
import type { Job, JobDefinition, Project } from "../api/types";
import { IconButton } from "./IconButton";
import { InstalledSetup, type RunDraft } from "../host/InstalledSetup";
import { PluginManagerButton } from "./PluginManager";
import { PanelPlacement } from "./PanelPlacement";
import { deferWorkspaceToolEscape, eventDialog, ownsWorkspaceToolEscape } from "./workspaceToolFocus";
import "./job-submit-panel.css";

interface JobSubmitDialogProps {
  open: boolean;
  initial?: RunDraft;
  writeBlocked?: boolean;
  onInstalled?: (id: string) => void;
  project: Project | undefined;
  onOpenChange: (open: boolean) => void;
  onSubmitted: (job: Job) => void;
}

function initialParameters(definition: JobDefinition | undefined) {
  return Object.fromEntries(
    Object.entries(definition?.parameter_schema.properties ?? {}).map(
      ([name, schema]) => [
        name,
        "default" in schema
          ? schema.default
          : schema.type === "array"
            ? [0, 0, 0]
            : "",
      ],
    ),
  );
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.code === "revision_conflict") {
    return "Project changed. No job was queued. Review the current inputs before submitting again.";
  }
  return error instanceof ApiError ? error.message : "The job could not be submitted.";
}

export function JobSubmitDialog(props: JobSubmitDialogProps) {
  return props.open ? <JobSetup {...props} /> : null;
}

interface ReviewedInput {
  id: string;
  artifact: string;
}

function JobSetup({
  project,
  onOpenChange,
  onSubmitted, initial, writeBlocked, onInstalled,
}: JobSubmitDialogProps) {
  const [installed, setInstalled] = useState(!!initial);
  const [toolBusy, setToolBusy] = useState(false);
  const [visited, setVisited] = useState(!!initial);
  const [copy, setCopy] = useState({ accepted: initial, handled: initial, generation: 0 });
  const pending = initial && initial !== copy.handled ? initial : undefined;
  const replacement = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (pending) replacement.current?.focus();
  }, [pending]);
  const [projectId] = useState(project?.id);
  const panel = useRef<HTMLDivElement>(null);
  const active = !!projectId && project?.id === projectId;
  useLayoutEffect(() => {
    if (!active) onOpenChange(false);
  }, [active, onOpenChange]);
  const definitionsQuery = useQuery({
    queryKey: ["job-definitions"],
    queryFn: jobApi.definitions,
    enabled: active,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const [jobType, setJobType] = useState("");
  const [parameters, setParameters] = useState<Record<string, unknown>>({});
  const [selected, setSelected] = useState<Record<string, ReviewedInput[]>>({});
  const query = useQueryClient();
  const [removed, setRemoved] = useState(false);
  const definitions = (definitionsQuery.data ?? []).filter(item => !["coordinates.minimize", "coordinates.quick_minimize"].includes(item.job_type));
  const definition =
    definitions.find((item) => item.job_type === jobType) ?? definitions[0];

  useEffect(() => {
    if (!definition) return;
    if (jobType !== definition.job_type) setJobType(definition.job_type);
    setRemoved(false);
    setParameters(initialParameters(definition));
    setSelected(Object.fromEntries(definition.input_roles.map((role) => [role.role, []])));
  }, [definition, jobType]);

  const inputs = useMemo(
    () =>
      definition?.input_roles.flatMap((role) =>
        (selected[role.role] ?? []).map(({ id }) => ({
          role: role.role,
          entry_id: id,
        })),
      ) ?? [],
    [definition, selected],
  );
  useLayoutEffect(() => {
    if (!active || !project || !inputs.length) return;
    const prune = (current: Project) => {
      // A modeless draft must never silently switch to an edited artifact.
      const artifacts = new Map(current.entries.filter(entry => entry.visible).map(entry => [entry.id, entry.current_artifact_id]));
      const retained = (input: ReviewedInput) => artifacts.get(input.id) === input.artifact;
      if (Object.values(selected).every(items => items.every(retained))) return;
      setSelected(values => Object.fromEntries(Object.entries(values).map(([role, items]) =>
        [role, items.filter(retained)])));
      setRemoved(true);
    };
    prune(project);
    return query.getQueryCache().subscribe(event => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      const key = event.query.queryKey as readonly unknown[];
      if (key[0] !== "project" || key[1] !== project.id) return;
      const current = query.getQueryData<Project>(["project", project.id]);
      if (current) prune(current);
    });
  }, [active, inputs, project, query, selected]);
  const rolesValid = inputs.every(input => project?.entries.some(entry => entry.id === input.entry_id && entry.visible)) && (
    definition?.input_roles.every((role) => {
      const count = selected[role.role]?.length ?? 0;
      return count >= role.minimum && count <= role.maximum;
    }) ?? false);
  const submit = useMutation({
    mutationFn: (submission: Parameters<typeof jobApi.submit>) => jobApi.submit(...submission),
    onError: (error, [projectId]) => {
      if (error instanceof ApiError && error.code === "revision_conflict") {
        void query.invalidateQueries({ queryKey: ["project", projectId], exact: true });
      }
    },
    onSuccess: (job) => {
      if (!panel.current?.isConnected) {
        void query.invalidateQueries({ queryKey: ["jobs", job.project_id] });
        return;
      }
      onSubmitted(job);
      onOpenChange(false);
    },
  });

  const setParameter = (name: string, value: unknown) =>
    setParameters((current) => ({ ...current, [name]: value }));

  if (!active) return null;
  return (
    <JobPanel panel={panel} onOpenChange={onOpenChange}>
      <div className="job-sources">
        <button type="button" aria-pressed={!installed} onClick={() => setInstalled(false)}>Built-in</button>
        <button type="button" aria-pressed={installed} onClick={() => { setInstalled(true); setVisited(true); }}>Tools</button>
        <PluginManagerButton compact />
      </div>
      {pending && <div className="job-sources" role="alert">
        <span>Replace the open tool draft with a copy from {pending.tool_id}?</span>
        <button type="button" ref={replacement} onClick={() => setCopy({ ...copy, handled: pending })}>Keep editing</button>
        <button type="button" disabled={submit.isPending || toolBusy} onClick={() => {
          setCopy({ accepted: pending, handled: pending, generation: copy.generation + 1 });
          setVisited(true);
          setInstalled(true);
        }}>Replace draft</button>
      </div>}
      {visited && project && <InstalledSetup key={copy.generation} project={project} initial={copy.accepted} hidden={!installed} onBusyChange={setToolBusy}
        disabled={!!writeBlocked} onSubmitted={id => {
          if (!panel.current) return;
          onInstalled?.(id);
          onOpenChange(false);
        }} />}
      {installed ? null : definitionsQuery.isLoading ? (
        <p className="empty-label">Loading job definitions...</p>
      ) : definitionsQuery.isError ? (
        <p className="inline-error" role="alert">Job definitions are unavailable.</p>
      ) : definitions.length === 0 ? (
        <p className="empty-label">No allowlisted job plugins are installed.</p>
      ) : (
        <form
          className="dialog-form job-submit-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (rolesValid && project && definition && !submit.isPending) {
              submit.mutate([project.id, definition.job_type, parameters, inputs, project.revision]);
            }
          }}
        >
          <label>
            Job type
            <select value={definition?.job_type} onChange={(event) => setJobType(event.target.value)}>
              {definitions.map((item) => (
                <option key={item.job_type} value={item.job_type}>{item.label}</option>
              ))}
            </select>
          </label>
          <p className="job-definition-description">{definition?.description}</p>
          {removed && <p role="status">Unavailable inputs were removed. Review changed structures and remaining selections.</p>}
          {definition?.input_roles.map((role) => {
            const eligible =
              project?.entries.filter(
                (entry) =>
                  entry.visible && entry.current_artifact_id &&
                  (role.structure_types.length === 0 || role.structure_types.includes(entry.structure_type)),
              ) ?? [];
            const chosen = selected[role.role] ?? [];
            return (
              <fieldset className="job-input-role" key={role.role}>
                <legend>
                  {role.label} <span>{role.minimum}-{role.maximum}</span>
                </legend>
                {eligible.length === 0 ? (
                  <p className="inline-error">No compatible structures are available.</p>
                ) : (
                  eligible.map((entry) => (
                    <label key={entry.id}>
                      <input
                        type="checkbox"
                        checked={chosen.some(item => item.id === entry.id)}
                        disabled={!chosen.some(item => item.id === entry.id) && chosen.length >= role.maximum}
                        onChange={(event) => {
                          const artifact = entry.current_artifact_id;
                          if (!artifact) return;
                          const next = event.target.checked
                            ? [...chosen, { id: entry.id, artifact }]
                            : chosen.filter(item => item.id !== entry.id);
                          setSelected(current => ({ ...current, [role.role]: next }));
                        }}
                      />
                      <span>{entry.name}</span>
                      <small>{entry.structure_type}</small>
                    </label>
                  ))
                )}
              </fieldset>
            );
          })}
          <div className="job-parameter-grid">
            {Object.entries(definition?.parameter_schema.properties ?? {}).map(
              ([name, schema]) => {
                const title = schema.title ?? name;
                const value = parameters[name];
                if (schema.type === "array") {
                  const numbers = Array.isArray(value) ? value.map(Number) : [0, 0, 0];
                  return (
                    <fieldset key={name} className="vector-parameter">
                      <legend>{title}</legend>
                      {numbers.map((item, index) => (
                        <label key={index}>
                          <span>{["X", "Y", "Z"][index] ?? index + 1}</span>
                          <input
                            aria-label={`${title} ${["X", "Y", "Z"][index] ?? index + 1}`}
                            type="number"
                            step="any"
                            value={Number(item)}
                            onChange={(event) => {
                              const next = [...numbers];
                              next[index] = Number(event.target.value);
                              setParameter(name, next);
                            }}
                          />
                        </label>
                      ))}
                    </fieldset>
                  );
                }
                const numeric = schema.type === "integer" || schema.type === "number" || schema.anyOf;
                return (
                  <label key={name}>
                    {title}
                    <input
                      type={numeric ? "number" : "text"}
                      step={schema.type === "integer" ? "1" : "any"}
                      min={typeof schema.minimum === "number" ? schema.minimum : undefined}
                      max={typeof schema.maximum === "number" ? schema.maximum : undefined}
                      value={
                        value === null || value === undefined
                          ? ""
                          : typeof value === "string" || typeof value === "number"
                            ? value
                            : ""
                      }
                      onChange={(event) =>
                        setParameter(
                          name,
                          event.target.value === ""
                            ? schema.anyOf
                              ? null
                              : ""
                            : numeric
                              ? Number(event.target.value)
                              : event.target.value,
                        )
                      }
                    />
                  </label>
                );
              },
            )}
          </div>
          {submit.isError ? <p className="inline-error" role="alert">{errorMessage(submit.error)}</p> : null}
          <div className="dialog-actions">
            <button type="button" className="secondary-button" onClick={() => onOpenChange(false)}>Cancel</button>
            <button type="submit" className="primary-button" disabled={!project || !rolesValid || submit.isPending}>
              Queue job
            </button>
          </div>
        </form>
      )}
    </JobPanel>
  );
}

function JobPanel({ panel, onOpenChange, children }: {
  panel: RefObject<HTMLDivElement | null>;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const launcher = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open modal={false} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content
          ref={panel}
          className="dialog-content job-submit-panel"
          aria-modal="false"
          data-workspace-tool="job-setup"
          onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => deferWorkspaceToolEscape(event, eventDialog(event, panel.current))}
          onKeyDown={event => {
            if (!ownsWorkspaceToolEscape(event.nativeEvent, event.currentTarget)) return;
            event.preventDefault();
            event.stopPropagation();
            onOpenChange(false);
          }}
          onKeyDownCapture={event => {
            // Keep native Tab traversal between the draft and the workspace.
            if (event.key === "Tab") event.stopPropagation();
          }}
          onOpenAutoFocus={event => {
            event.preventDefault();
            const trigger = document.activeElement;
            launcher.current = trigger instanceof HTMLButtonElement ? trigger : null;
            const root = panel.current;
            (root?.querySelector("select") ?? root?.querySelector("h2"))?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (document.activeElement !== document.body) return;
            const trigger = launcher.current?.isConnected ? launcher.current
              : document.querySelector<HTMLElement>('button[aria-label="Jobs"]');
            if (!trigger?.closest('[hidden], [inert], [aria-hidden="true"]')) trigger?.focus();
          }}
        >
          <div className="dialog-heading">
            <Dialog.Title tabIndex={-1}>Run job</Dialog.Title>
            <PanelPlacement name="Run job" />
            <Dialog.Close asChild>
              <IconButton label="Close dialog"><X size={18} /></IconButton>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Choose an installed job definition, immutable structure inputs, and parameters.
          </Dialog.Description>
          <div className="job-panel-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
