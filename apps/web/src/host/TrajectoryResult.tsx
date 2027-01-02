import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Project, TrajectoryDescriptor } from "../api/types";
import { Modal } from "../components/Modal";

type Draft = { id: string; preview: TrajectoryDescriptor };
type Props = {
  project: Project;
  run: string;
  index: number;
  disabled: boolean;
  assertWritable?: (id: string) => void;
  onProjectUpdate: (project: Project) => void;
};

async function post<T>(url: string, data: object): Promise<T> {
  const response = await fetch(url, {
    method: "POST", mode: "same-origin", redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw new Error(body?.detail?.message ?? "Trajectory unavailable. Check the retained files.");
  }
  return await response.json() as T;
}

function discard(url: string) {
  void fetch(url, { method: "DELETE", mode: "same-origin", redirect: "error" }).catch(() => undefined);
}

export function TrajectoryResult({ project, run, index, disabled, assertWritable, onProjectUpdate }: Props) {
  const base = "/api/v1/projects/" + encodeURIComponent(project.id) + "/trajectories/drafts";
  const [review, setReview] = useState<(Draft & { revision: number })>();
  const [confirmed, setConfirmed] = useState(false);
  const active = useRef(true);
  const url = useRef("");
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (url.current) discard(url.current);
    };
  }, []);
  const stage = useMutation({
    retry: false,
    mutationFn: (revision: number) => post<Draft>(base + "/from-result", {
      expected_revision: revision, run_id: run, index,
    }),
    onSuccess: (draft, revision) => {
      url.current = base + "/" + draft.id;
      if (!active.current) return discard(url.current);
      setReview({ ...draft, revision });
    },
  });
  const changed = project.revision !== review?.revision;
  const commit = useMutation({
    retry: false,
    mutationFn: () => {
      if (!confirmed || changed || disabled) throw new Error("Review the current project first.");
      assertWritable?.(project.id);
      return post<Project>(url.current + "/commit", { confirm_order: true });
    },
    onSuccess: result => {
      url.current = "";
      setReview(undefined);
      if (active.current) onProjectUpdate(result);
    },
  });
  const preview = review?.preview;
  function close() {
    if (commit.isPending) return;
    if (url.current) discard(url.current);
    url.current = "";
    setReview(undefined);
  }
  return <>
    <button type="button" className="secondary-button compact-button run-import"
      disabled={disabled || !!review || stage.isPending} onClick={() => {
        commit.reset(); setConfirmed(false); stage.mutate(project.revision);
      }}>{stage.isPending ? "Checking pair…" : "Review trajectory"}</button>
    {stage.isError && <div role="alert">{stage.error.message}</div>}
    <Modal kind="prompt" open={!!review} title="Add trajectory?" description="One linked entry for all frames"
      onOpenChange={open => { if (!open) close(); }}>
      {preview && <>
        <p>{preview.atom_count} atoms · {preview.frame_count} frames · {preview.timing} timing
          {preview.duration_ps != null && ` · ${preview.duration_ps} ps duration`}</p>
        {preview.warnings.map((message, i) => <p role="alert" key={i}>{message}</p>)}
        <label><input type="checkbox" checked={confirmed} disabled={commit.isPending}
          onChange={event => setConfirmed(event.target.checked)} />
          I confirm the input topology matches the trajectory atom order. The trajectory alone cannot verify atom identities.</label>
        {changed && <p role="alert">Project changed. Close and review the pair again.</p>}
        {commit.isError && <p role="alert">{commit.error.message} Refresh before retrying.</p>}
        <button type="button" disabled={commit.isPending} onClick={close}>Cancel</button>
        <button type="button" disabled={!confirmed || disabled || changed || commit.isPending}
          onClick={() => commit.mutate()}>Add trajectory</button>
      </>}
    </Modal>
  </>;
}
