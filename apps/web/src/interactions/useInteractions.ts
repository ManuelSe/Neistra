import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, interactionApi } from "../api/client";
import { useInteractionStore } from "../store/interactions";
import type { InteractionInput } from "./types";

export function interactionKey(projectId: string, inputs: InteractionInput[]) {
  return JSON.stringify([projectId, "interaction-v1", [...inputs].sort((a, b) => a.entry_id.localeCompare(b.entry_id))]);
}

export function useInteractions(projectId: string, inputs: InteractionInput[], paused: boolean, targetReady = true) {
  const state = useInteractionStore();
  const { setProject, excludedEntries } = state;
  const [feedback, setFeedback] = useState<{ key: string; excludedEntries: ReadonlySet<string>; loading: boolean; error: string | null } | null>(null);
  const generation = useRef(0);
  const [retry, setRetry] = useState(0);
  const key = interactionKey(projectId, inputs);
  const inputRef = useRef(inputs); inputRef.current = inputs;
  const enabled = state.projectId === projectId && state.show && targetReady
    && state.choices.types.length > 0 && (state.choices.intra || state.choices.inter);
  // Coverage and comparison budgets describe the exact analyzed workspace.
  // Dropping contacts from a larger result cannot recover those quantities.
  const cached = state.projectId === projectId && state.cache?.key === key ? state.cache.result : null;
  useLayoutEffect(() => { setProject(projectId); }, [projectId, setProject]);
  useLayoutEffect(() => {
    const active = useInteractionStore.getState();
    if (active.projectId === projectId && active.cache && active.cache.key !== key) {
      useInteractionStore.setState({ cache: null, inspectedKey: null, inspectedResultKey: null });
    }
  }, [projectId, key]);
  useLayoutEffect(() => {
    const current = ++generation.current;
    if (!enabled || paused || cached || !inputRef.current.length) return;
    const controller = new AbortController();
    const sources = inputRef.current;
    const currentRequest = () => {
      const active = useInteractionStore.getState();
      return active.projectId === projectId && active.excludedEntries === excludedEntries
        && generation.current === current && !controller.signal.aborted;
    };
    // An assignment can advance the workspace revision while the same
    // included artifacts are in flight. Keep the server's revision fence.
    let retried = false;
    const analyze = () => {
      if (!currentRequest() || sources.some(input => excludedEntries.has(input.entry_id))) return;
      setFeedback({ key, excludedEntries, loading: true, error: null });
      void interactionApi.analyze(projectId, sources, controller.signal).then(result => {
        if (!currentRequest()) return;
        if (interactionKey(projectId, result.inputs) !== key) throw new Error("Interaction sources changed. Retry analysis.");
        useInteractionStore.getState().publish(projectId, key, result);
      }).catch((error: unknown) => {
        if (!currentRequest()) return;
        if (!retried && error instanceof ApiError && error.status === 409 && error.code === "stale_interaction_input") {
          retried = true;
          timer = window.setTimeout(analyze, 250);
          return;
        }
        setFeedback({ key, excludedEntries, loading: false, error: error instanceof Error ? error.message : "Interaction analysis unavailable." });
      });
    };
    let timer = window.setTimeout(analyze, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, projectId, enabled, paused, cached, retry, excludedEntries]);
  const currentFeedback = enabled && !paused && !cached && feedback?.key === key && feedback.excludedEntries === excludedEntries
    ? feedback : null;
  return {
    choices: state.projectId === projectId ? state.choices : { types: [], intra: false, inter: true },
    result: cached, loading: currentFeedback?.loading ?? false, error: currentFeedback?.error ?? null,
    enabled, retry: () => setRetry(value => value + 1),
  };
}
