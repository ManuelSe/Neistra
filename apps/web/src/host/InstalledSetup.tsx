import { useState } from "react";
import type { Project } from "../api/types";
import type { RoleBindings } from "./roleBindings";
import { ToolBrowser } from "./ToolBrowser";
import { ToolSetup } from "./ToolSetup";
import { useCatalog } from "./toolCatalog";

export type RunDraft = {tool_id: string; settings: Record<string, unknown>; inputs: RoleBindings};
export interface RunNavigation {
  selected: string | null | undefined;
  select: (id: string | null | undefined) => void;
  reuse: (draft: RunDraft) => void;
}

export function InstalledSetup({ project, initial, disabled, onSubmitted, hidden, onBusyChange }: {
  project: Project;
  initial?: RunDraft;
  hidden?: boolean;
  onBusyChange?: (busy: boolean) => void;
  disabled: boolean;
  onSubmitted: (id: string) => void;
}) {
  const [choice, setChoice] = useState<string | undefined>(initial?.tool_id);
  const [seed, setSeed] = useState(initial);
  const { data, isFetching, isError } = useCatalog();
  const tool = data?.tools.find(item => item.id === choice);
  return <div className="installed-setup" hidden={hidden}>
    {choice ? <>
      <div className="setup-heading">
        <button type="button" className="secondary-button compact-button" onClick={() => {
          setChoice(undefined); setSeed(undefined);
        }}>All tools</button>
        <strong>{tool?.title ?? choice}</strong>
      </div>
      {tool && data ? <ToolSetup project={project} tool={tool} catalog={data} initial={seed} onSeedApplied={() => setSeed(undefined)}
        onBusyChange={onBusyChange} disabled={disabled || isFetching || isError} onSubmitted={onSubmitted} /> :
        <p role="status">{isFetching ? "Loading…" : "Tool unavailable. Check installed plugins."}</p>}
    </> : <ToolBrowser onChoose={item => setChoice(item.id)} />}
  </div>;
}
