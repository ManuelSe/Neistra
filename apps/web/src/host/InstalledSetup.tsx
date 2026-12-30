import { useLayoutEffect, useRef, useState } from "react";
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
  const origin = useRef<HTMLButtonElement>(null);
  const browser = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const previous = useRef(choice);
  useLayoutEffect(() => {
    if (choice === previous.current) return;
    previous.current = choice;
    if (choice) back.current?.focus();
    else if (origin.current?.isConnected && !origin.current.disabled) origin.current.focus();
    else browser.current?.querySelector("input")?.focus();
  }, [choice]);
  return <>
    <div className="installed-setup" ref={browser} hidden={hidden || !!choice}>
      <ToolBrowser origin={origin} onChoose={item => setChoice(item.id)} />
    </div>
    {choice && <div className="installed-setup" hidden={hidden}>
      <div className="setup-heading">
        <button type="button" ref={back} className="secondary-button compact-button" onClick={() => {
          setChoice(undefined); setSeed(undefined);
        }}>All tools</button>
        <strong>{tool?.title ?? choice}</strong>
      </div>
      {tool && data ? <ToolSetup hidden={hidden} project={project} tool={tool} catalog={data} initial={seed} onSeedApplied={() => setSeed(undefined)}
        onBusyChange={onBusyChange} disabled={disabled || isFetching || isError} onSubmitted={onSubmitted} /> :
        <p role="status">{isFetching ? "Loading…" : "Tool unavailable. Check installed plugins."}</p>}
    </div>}
  </>;
}
