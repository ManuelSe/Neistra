import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, jobApi } from "../api/client";
import type { Job, JobDefinition, JobEvent } from "../api/types";
import { JobSubmitDialog } from "../components/JobSubmitDialog";
import { JobsPanel } from "../components/JobsPanel";
import { molecularEntry, molecularProject } from "./molecular-fixtures";

const definition: JobDefinition = {
  plugin_name: "molweave.demo",
  job_type: "molweave.demo.structure_statistics",
  implementation_version: "1.0.0",
  label: "Structure statistics",
  description: "Calculate statistics and return a translated copy.",
  parameter_schema: {
    properties: {
      step_count: { type: "integer", title: "Steps", default: 5, minimum: 1, maximum: 100 },
      delay_ms: { type: "integer", title: "Delay per step (ms)", default: 100 },
      fail_at_step: { title: "Fail at step", default: null, anyOf: [] },
      translation: { type: "array", title: "Result translation", default: [0, 0, 0] },
    },
  },
  input_roles: [
    {
      role: "structure",
      label: "Structures",
      minimum: 1,
      maximum: 2,
      structure_types: ["protein", "ligand", "complex", "solvent", "unknown"],
    },
  ],
  result_roles: [
    {
      role: "structure",
      label: "Structure copy",
      media_types: ["application/vnd.molweave.normalized-structure+json"],
      importable_structure: true,
    },
  ],
};

function job(status: Job["status"] = "completed"): Job {
  return {
    id: "job-1",
    project_id: "project-1",
    plugin_name: "molweave.demo",
    job_type: definition.job_type,
    implementation_version: "1.0.0",
    status,
    parameters: { step_count: 2, delay_ms: 0 },
    progress: status === "completed" ? 100 : 35,
    status_message: status === "failed" ? "Demonstration failure" : "Statistics completed",
    result_values: { atom_count: 3 },
    warnings: [],
    error: status === "failed" ? { code: "plugin_execution_failed", message: "Configured failure" } : null,
    provenance: {},
    cancellation_requested: false,
    inputs: [
      {
        id: "input-1",
        ordinal: 0,
        role: "structure",
        entry_id: "ligand",
        entry_name: "Ligand",
        structure_type: "ligand",
        artifact_id: "artifact-input",
        artifact_sha256: "a".repeat(64),
        artifact_size: 100,
        media_type: "application/json",
        filename: "ligand.json",
      },
    ],
    results: status === "completed" ? [
      {
        id: "result-1",
        role: "structure",
        filename: "result.normalized.json",
        media_type: "application/vnd.molweave.normalized-structure+json",
        metadata: {},
        importable_structure: true,
        imported_entry_ids: [],
        created_at: "2026-07-31T10:00:01Z",
        artifact: {
          id: "artifact-result",
          filename: "result.normalized.json",
          media_type: "application/vnd.molweave.normalized-structure+json",
          sha256: "b".repeat(64),
          size: 2048,
          download_url: "/api/v1/artifacts/artifact-result",
        },
      },
    ] : [],
    created_at: "2026-07-31T10:00:00Z",
    started_at: "2026-07-31T10:00:00Z",
    completed_at: status === "running" ? null : "2026-07-31T10:00:01Z",
    modified_at: "2026-07-31T10:00:01Z",
  };
}

function renderWithQuery(element: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Tooltip.Provider>{element}</Tooltip.Provider>
    </QueryClientProvider>,
  );
}

describe("jobs", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["jobs", "events"] as const)(
    "publishes a held %s refresh during repeated progress notifications",
    async (heldKind) => {
      const sockets: { onmessage: (() => void) | null; closed: boolean }[] = [];
      class Socket {
        onmessage: (() => void) | null = null;
        closed = false;
        constructor() { sockets.push(this); }
        close() { this.closed = true; }
      }
      vi.stubGlobal("WebSocket", Socket);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const initial = job("failed"), running = { ...job("running"), id: "job-2" };
      const log: JobEvent = { id: 1, job_id: initial.id, sequence: 1, kind: "log",
        stream: "stdout", message: "Running progress reached the log", data: {},
        created_at: "2026-07-31T10:00:01Z" };
      client.setQueryData(["jobs", initial.project_id], [initial]);
      client.setQueryData(["job-events", initial.id], []);
      const pending: (() => void)[] = [];
      const list = vi.spyOn(jobApi, "list").mockImplementation(() => heldKind === "jobs"
        ? new Promise(resolve => pending.push(() => resolve([running, initial])))
        : Promise.resolve([initial]));
      const events = vi.spyOn(jobApi, "events").mockImplementation(() => heldKind === "events"
        ? new Promise(resolve => pending.push(() => resolve([log])))
        : Promise.resolve([]));
      const ui = render(<QueryClientProvider client={client}><Tooltip.Provider>
        <JobsPanel project={molecularProject()} onNewJob={vi.fn()}
          onProjectUpdate={vi.fn()} onNotice={vi.fn()} />
      </Tooltip.Provider></QueryClientProvider>);
      try {
        await waitFor(() => expect(pending).toHaveLength(1));
        const tab = screen.getByRole("tab", { name: heldKind === "jobs" ? "Overview" : "Logs" });
        await userEvent.setup().click(tab);
        for (let index = 0; index < 4; index++) {
          await act(async () => {
            sockets.filter(socket => !socket.closed).at(-1)!.onmessage!();
            await Promise.resolve();
          });
        }
        expect(heldKind === "jobs" ? list : events).toHaveBeenCalledTimes(1);
        await act(async () => { pending[0](); await Promise.resolve(); });
        if (heldKind === "jobs") {
          await waitFor(() => expect(ui.container.querySelector(".job-detail-pane .job-status.running"))
            .toBeVisible());
          expect(ui.container.querySelector(".job-detail-header")).toHaveTextContent(running.id);
          expect(screen.getByRole("button", { name: /^Cancel$/ })).toBeEnabled();
        } else {
          expect(await screen.findByText(log.message)).toBeInTheDocument();
        }
        expect(tab).toHaveAttribute("aria-selected", "true");
        expect(tab).toHaveFocus();
      } finally { ui.unmount(); client.clear(); }
    },
  );

  it("keeps confirmed cancellation when an older progress refresh resolves late", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const running = job("running"), cancelled = job("cancelled");
    client.setQueryData(["jobs", running.project_id], [running]);
    let release!: (jobs: Job[]) => void;
    const list = vi.spyOn(jobApi, "list").mockImplementation(() => new Promise(resolve => { release = resolve; }));
    vi.spyOn(jobApi, "events").mockResolvedValue([]);
    vi.spyOn(jobApi, "cancel").mockResolvedValue(cancelled);
    const ui = render(<QueryClientProvider client={client}><Tooltip.Provider>
      <JobsPanel project={molecularProject()} onNewJob={vi.fn()}
        onProjectUpdate={vi.fn()} onNotice={vi.fn()} />
    </Tooltip.Provider></QueryClientProvider>);
    try {
      await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
      await user.click(screen.getByRole("button", { name: /^Cancel$/ }));
      await user.click(screen.getByRole("button", { name: "Cancel job" }));
      await waitFor(() => expect(client.getQueryData<Job[]>(["jobs", running.project_id])?.[0].status)
        .toBe("cancelled"));
      await act(async () => { release([running]); await Promise.resolve(); });
      expect(client.getQueryData<Job[]>(["jobs", running.project_id])?.[0].status).toBe("cancelled");
      expect(ui.container.querySelector(".job-detail-pane .job-status.cancelled")).toBeVisible();
    } finally { ui.unmount(); client.clear(); }
  });

  it.each(["cancelled", "completed", "failed"] as const)(
    "keeps newer %s state when a running cancellation acknowledgement arrives late",
    async (terminalStatus) => {
      const user = userEvent.setup();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const running = job("running"), terminal = job(terminalStatus);
      client.setQueryData(["jobs", running.project_id], [running]);
      let publishRead!: (jobs: Job[]) => void, acknowledge!: (job: Job) => void;
      vi.spyOn(jobApi, "list").mockImplementation(() => new Promise(resolve => { publishRead = resolve; }));
      vi.spyOn(jobApi, "events").mockResolvedValue([]);
      const cancel = vi.spyOn(jobApi, "cancel").mockImplementation(() => new Promise(resolve => { acknowledge = resolve; }));
      const ui = render(<QueryClientProvider client={client}><Tooltip.Provider>
        <JobsPanel project={molecularProject()} onNewJob={vi.fn()}
          onProjectUpdate={vi.fn()} onNotice={vi.fn()} />
      </Tooltip.Provider></QueryClientProvider>);
      try {
        await waitFor(() => expect(publishRead).toBeDefined());
        await user.click(screen.getByRole("button", { name: /^Cancel$/ }));
        await user.click(screen.getByRole("button", { name: "Cancel job" }));
        await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
        await act(async () => { publishRead([terminal]); await Promise.resolve(); });
        expect(client.getQueryData<Job[]>(["jobs", running.project_id])?.[0].status).toBe(terminalStatus);
        await act(async () => {
          acknowledge({ ...running, cancellation_requested: true });
          await Promise.resolve();
        });
        await waitFor(() => expect(screen.queryByRole("heading", { name: "Cancel job" })).not.toBeInTheDocument());
        expect(client.getQueryData<Job[]>(["jobs", running.project_id])?.[0].status).toBe(terminalStatus);
        expect(ui.container.querySelector(`.job-detail-pane .job-status.${terminalStatus}`)).toBeVisible();
      } finally { ui.unmount(); client.clear(); }
    },
  );

  it("guards the actual result import dispatch while downloads remain available", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "list").mockResolvedValue([job()]);
    vi.spyOn(jobApi, "events").mockResolvedValue([]);
    const dispatch = vi.spyOn(jobApi, "importResult");
    const notice = vi.fn();
    const guard = vi.fn(() => { throw new ApiError(409, "quick_publication_busy", "Confirm pending minimization first."); });
    renderWithQuery(<JobsPanel project={molecularProject()} onNewJob={vi.fn()}
      onProjectUpdate={vi.fn()} onNotice={notice} assertWritable={guard} />);
    await screen.findAllByText("Statistics completed");
    await user.click(screen.getByRole("tab", { name: "Results (1)" }));
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(notice).toHaveBeenCalledWith("error", "Confirm pending minimization first."));
    expect(guard).toHaveBeenCalledWith("project-1");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not import a retained job into another active project's revision", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "list").mockResolvedValue([{ ...job(), project_id: "previous-project" }]);
    vi.spyOn(jobApi, "events").mockResolvedValue([]);
    const dispatch = vi.spyOn(jobApi, "importResult");
    const notice = vi.fn();
    renderWithQuery(<JobsPanel project={molecularProject()} onNewJob={vi.fn()}
      onProjectUpdate={vi.fn()} onNotice={notice} />);
    await screen.findAllByText("Statistics completed");
    await user.click(screen.getByRole("tab", { name: "Results (1)" }));
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(notice).toHaveBeenCalledWith("error", "Open the job's project before importing its result."));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("retains a modeless job draft across workspace interaction and movement, then returns focus", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    function Workspace() {
      const [open, setOpen] = useState(false);
      return <>
        <button onClick={() => setOpen(true)}>Jobs</button>
        <button>Workspace action</button>
        <JobSubmitDialog open={open} project={molecularProject()} onOpenChange={setOpen} onSubmitted={vi.fn()} />
      </>;
    }
    renderWithQuery(<Workspace />);
    const launcher = screen.getByRole("button", { name: "Jobs" });
    await user.click(launcher);
    const dialog = await screen.findByRole("dialog", { name: "Run job" });
    expect(dialog).toHaveAttribute("aria-modal", "false");
    const ligand = await screen.findByLabelText(/^Ligand/);
    await user.click(ligand);
    const steps = screen.getByLabelText("Steps");
    await user.clear(steps);
    await user.type(steps, "9");
    await user.click(screen.getByRole("button", { name: "Workspace action" }));
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    const grip = screen.getByRole("button", { name: "Move Run job" });
    grip.focus();
    await user.keyboard("{ArrowRight}");
    expect(dialog).toHaveAttribute("data-placed");
    await user.keyboard("{Home}");
    await user.click(screen.getByRole("button", { name: "Collapse Run job" }));
    expect(dialog).toHaveAttribute("data-folded");
    await user.click(screen.getByRole("button", { name: "Expand Run job" }));
    expect(ligand).toBeChecked();
    expect(steps).toHaveValue(9);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(dialog).not.toBeInTheDocument();
  });

  it("requires reassignment after a modeless input changes and retires the draft on project switch", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    const onOpenChange = vi.fn();
    const client = new QueryClient();
    const project = molecularProject();
    const setup = (current: typeof project) =>
      <QueryClientProvider client={client}><Tooltip.Provider>
        <JobSubmitDialog open project={current} onOpenChange={onOpenChange} onSubmitted={vi.fn()} />
      </Tooltip.Provider></QueryClientProvider>;
    const { rerender } = render(setup(project));
    const ligand = await screen.findByLabelText(/^Ligand/);
    await user.click(ligand);
    const edited = { ...project, revision: project.revision + 1, entries: project.entries.map(entry =>
      entry.id === "ligand" ? { ...entry, current_artifact_id: "edited" } : entry) };
    rerender(setup(edited));
    expect(ligand).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Queue job" })).toBeDisabled();
    await user.click(ligand);
    expect(screen.getByRole("button", { name: "Queue job" })).toBeEnabled();
    rerender(setup({ ...edited, id: "other" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    client.clear();
  });

  it("returns to Jobs after a compact launcher retires and keeps a reopened draft on late success", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    let acknowledge!: (result: Job) => void;
    const reply = new Promise<Job>(resolve => { acknowledge = resolve; });
    vi.spyOn(jobApi, "submit").mockReturnValue(reply);
    const submitted = vi.fn();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    function CompactJobs() {
      const [open, setOpen] = useState(false);
      return <>
        <button aria-label="Jobs" onClick={() => setOpen(true)}>Jobs</button>
        {!open && <button onClick={() => setOpen(true)}>New</button>}
        <JobSubmitDialog open={open} project={molecularProject()} onOpenChange={setOpen} onSubmitted={submitted} />
      </>;
    }
    render(<QueryClientProvider client={client}><Tooltip.Provider><CompactJobs /></Tooltip.Provider></QueryClientProvider>);
    const jobs = screen.getByRole("button", { name: "Jobs" });
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByLabelText(/^Ligand/));
    await user.click(screen.getByRole("button", { name: "Queue job" }));
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(jobs).toHaveFocus());
    await user.click(jobs);
    await act(async () => { acknowledge(job("queued")); await reply; });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["jobs", "project-1"] }));
    expect(submitted).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Run job" })).toBeVisible();
    client.clear();
  });

  it("retires job inputs across a batched exclusion and reinclusion", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    const client = new QueryClient();
    const project = molecularProject();
    render(<QueryClientProvider client={client}><Tooltip.Provider>
      <JobSubmitDialog open project={project} onOpenChange={vi.fn()} onSubmitted={vi.fn()} />
    </Tooltip.Provider></QueryClientProvider>);
    const ligand = await screen.findByLabelText(/^Ligand/);
    await user.click(ligand);
    expect(ligand).toBeChecked();
    act(() => {
      client.setQueryData(["project", project.id], { ...project, entries: project.entries.map(entry => ({ ...entry, visible: false })) });
      client.setQueryData(["project", project.id], project);
    });
    expect(ligand).not.toBeChecked();
    expect(screen.getByText(/Unavailable inputs were removed/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Queue job" })).toBeDisabled();
    client.clear();
  });

  it("refreshes the captured project without retrying a stale job", async () => {
    const user = userEvent.setup();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const project = molecularProject();
    const submitted = vi.fn();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    const submit = vi.spyOn(jobApi, "submit").mockRejectedValue(new ApiError(409, "revision_conflict", "Changed"));
    render(<QueryClientProvider client={client}><Tooltip.Provider>
      <JobSubmitDialog open project={project} onOpenChange={vi.fn()} onSubmitted={submitted} />
    </Tooltip.Provider></QueryClientProvider>);
    await user.click(await screen.findByLabelText(/^Ligand/));
    await user.click(screen.getByRole("button", { name: "Queue job" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No job was queued");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["project", project.id], exact: true });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submitted).not.toHaveBeenCalled();
    client.clear();
  });

  it("submits validated generic parameters and immutable role inputs", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "definitions").mockResolvedValue([definition]);
    const submit = vi.spyOn(jobApi, "submit").mockResolvedValue(job("queued"));
    const onSubmitted = vi.fn();
    renderWithQuery(
      <JobSubmitDialog
        open
        project={molecularProject()}
        onOpenChange={vi.fn()}
        onSubmitted={onSubmitted}
      />,
    );

    await user.click(await screen.findByLabelText(/^Ligand/));
    await user.clear(screen.getByLabelText("Steps"));
    await user.type(screen.getByLabelText("Steps"), "2");
    await user.clear(screen.getByLabelText("Result translation X"));
    await user.type(screen.getByLabelText("Result translation X"), "1.5");
    await user.click(screen.getByRole("button", { name: "Queue job" }));

    await waitFor(() => expect(submit).toHaveBeenCalledWith(
      "project-1",
      definition.job_type,
      expect.objectContaining({ step_count: 2, translation: [1.5, 0, 0] }),
      [{ role: "structure", entry_id: "ligand" }],
      molecularProject().revision,
    ));
    expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ id: "job-1" }));
  });

  it.each([false, true])("inspects logs, downloads and imports a completed structure result (warned=%s)", async warned => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "list").mockResolvedValue([job()]);
    vi.spyOn(jobApi, "events").mockResolvedValue([
      {
        id: 1,
        job_id: "job-1",
        sequence: 1,
        kind: "log",
        stream: "stdout",
        message: "Calculated statistics",
        data: {},
        created_at: "2026-07-31T10:00:00Z",
      },
    ]);
    const entry = molecularEntry("generated-entry", "Result", "ligand");
    if (warned) entry.warnings.push({ code: "mapping", message: "Review mapping.", severity: "warning",
      operation: "test", field: null, blocking: false });
    const nextProject = { ...molecularProject([entry]), revision: 3 };
    const notice = vi.fn();
    const importResult = vi.spyOn(jobApi, "importResult").mockResolvedValue({
      project: nextProject,
      imported_entry_id: "generated-entry",
    });
    const onProjectUpdate = vi.fn();
    renderWithQuery(
      <JobsPanel
        project={molecularProject()}
        onNewJob={vi.fn()}
        onProjectUpdate={onProjectUpdate}
        onNotice={notice}
      />,
    );

    expect((await screen.findAllByText("Statistics completed")).length).toBe(2);
    await user.click(screen.getByRole("tab", { name: "Logs" }));
    expect(await screen.findByText("Calculated statistics")).toBeInTheDocument();
    const logs = screen.getByRole("region", { name: "Job logs" });
    expect(logs).toHaveAttribute("tabindex", "0");
    logs.focus();
    expect(logs).toHaveFocus();
    await user.click(screen.getByRole("tab", { name: "Results (1)" }));
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/api/v1/artifacts/artifact-result",
    );
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(importResult).toHaveBeenCalled());
    expect(onProjectUpdate).toHaveBeenCalledWith(nextProject);
    expect(notice).toHaveBeenCalledWith("success",
      warned ? "Job result imported into the project. Review mapping." : "Job result imported into the project.",
      warned ? "persistent" : "transient");
  });

  it("shows structured failures and confirms running-job cancellation", async () => {
    const user = userEvent.setup();
    vi.spyOn(jobApi, "list").mockResolvedValue([job("failed"), { ...job("running"), id: "job-2" }]);
    vi.spyOn(jobApi, "events").mockResolvedValue([]);
    const cancel = vi.spyOn(jobApi, "cancel").mockResolvedValue({ ...job("cancelled"), id: "job-2" });
    renderWithQuery(
      <JobsPanel
        project={molecularProject()}
        onNewJob={vi.fn()}
        onProjectUpdate={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    expect(await screen.findByText("plugin_execution_failed")).toBeInTheDocument();
    await user.click(screen.getByText("running"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Cancel job" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel job" }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith("job-2"));
  });
});
