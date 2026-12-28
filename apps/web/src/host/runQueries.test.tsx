import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularProject } from "../test/molecular-fixtures";
import { refreshSubmittedRuns, useAutomaticImports } from "./runQueries";

const project = molecularProject([]);
const key = ["installed-runs", project.id];
const imported = { import_state: "imported", revision: project.revision };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const result = renderHook(useAutomaticImports, {
    initialProps: project,
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { client, invalidate, ...result };
}

it("supersedes an older list read after admission and refreshes only the owning project", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(Response.json([imported, imported])).mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetcher);
  const { client, invalidate, rerender } = setup();
  await act(async () => { await refreshSubmittedRuns(client, project.id); });
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith(
    { queryKey: ["project", project.id] }, { cancelRefetch: false }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["projects"] }, { cancelRefetch: false });
  expect(fetcher).toHaveBeenCalledTimes(2);
  invalidate.mockClear();
  rerender({ ...project, revision: project.revision + 1 });
  rerender({ ...project, id: "second" });
  await waitFor(() => expect(client.getQueryData(["installed-runs", "second"])).toEqual([]));
  act(() => { client.setQueryData(key, [imported]); });
  expect(invalidate).not.toHaveBeenCalled();
});

it("leaves archived, paused and older receipts idle outside Jobs", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([
    { ...imported, archived: true }, { ...imported, revision: project.revision - 1 },
    { import_state: "pending", retention_paused: true }, { import_state: "off" },
  ]));
  vi.stubGlobal("fetch", fetcher);
  const { client, invalidate } = setup();
  await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
  expect(client.getQueryData(key)).toHaveLength(4);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(invalidate).not.toHaveBeenCalled();
});

it("rechecks a stale project after a transient error and stops once caught up", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(() => Promise.resolve(Response.json([imported])));
  vi.stubGlobal("fetch", fetcher);
  const { invalidate, rerender } = setup();
  await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
  expect(invalidate).toHaveBeenCalledTimes(2);
  // No updated project yet. An identical run summary must still cause another refresh.
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(invalidate).toHaveBeenCalledTimes(4);
  rerender({ ...project, revision: project.revision + 1 });
  await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(invalidate).toHaveBeenCalledTimes(4);
});
