import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { PluginManagerButton } from "../components/PluginManager";
import type { EnvironmentState, LockedPackage } from "../api/environment";

const key = "a".repeat(64);
const hash = "b".repeat(64);
const old = "c".repeat(64);

function pkg(package_id: string, kind: LockedPackage["kind"], requires: string[] = []): LockedPackage {
  return { package_id, kind, requires, version: "1.0", size: 1024, conflicts: [],
    python_min: "3.9", python_max: "3.13", qualification: "tested" };
}

const packages = [
  pkg("base", "core"), pkg("md", "plugin", ["gui"]), pkg("gui", "gui", ["runtime"]),
  pkg("runtime", "dependency"), pkg("openmm", "engine"),
  { ...pkg("new-engine", "engine"), conflicts: ["openmm"] },
  { ...pkg("legacy", "engine"), python_max: "3.9" },
];
const state: EnvironmentState = {
  catalog: { catalog_sha256: hash, platform: "linux-x86_64", packages },
  active: null, versions: [], platform: "linux-x86_64", python: "3.12",
  operation: { stage: "idle", error: null },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
const check = (name: RegExp) => screen.getByRole("checkbox", { name });

async function connect(first: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(first);
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><Tooltip.Provider>
    <PluginManagerButton compact />
  </Tooltip.Provider></QueryClientProvider>);
  const trigger = button("Manage plugins");
  await user.click(trigger);
  const field = screen.getByLabelText("Operator key");
  expect(field).toHaveAttribute("type", "password");
  await user.click(field);
  await user.paste(key);
  await user.click(button("Connect"));
  return { user, fetchMock, trigger, invalidate };
}

it("sends the key only in a same-origin header, clears it on close and returns focus", async () => {
  const { user, fetchMock, trigger } = await connect(Response.json(state));
  expect(fetchMock).toHaveBeenCalledWith("/api/v1/environments/state", expect.objectContaining({
    body: "{}", method: "POST", mode: "same-origin", redirect: "error", cache: "no-store",
    headers: { "X-Neistra-Management": key, "Content-Type": "application/json" },
  }));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  expect(screen.getByLabelText("Operator key")).toHaveValue("");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("recovers from blocked authorization and checks optional profiles before preview", async () => {
  const { user, fetchMock } = await connect(Response.json({ detail: { message: "Operator required" } }, { status: 403 }));
  expect(screen.getByRole("alert")).toHaveTextContent("Operator required");
  expect(screen.getByLabelText("Operator key")).toHaveValue("");
  fetchMock.mockResolvedValueOnce(Response.json(state));
  await user.click(screen.getByLabelText("Operator key"));
  await user.paste(key);
  await user.click(button("Connect"));
  await user.click(check(/legacy/));
  expect(screen.getByRole("alert")).toHaveTextContent("3.9");
  await user.click(check(/legacy/));
  await user.click(check(/new-engine/));
  await user.click(check(/openmm/));
  expect(button("Review changes")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("new-engine conflicts with openmm");
  await user.click(button("Start fresh"));
  expect(button("Review changes")).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("locks transitive requirements, previews exact packages, polls and refreshes the live catalog", async () => {
  const { user, fetchMock, invalidate } = await connect(Response.json(state));
  invalidate.mockClear();
  await user.click(check(/md/));
  for (const name of [/base/, /gui/, /runtime/]) {
    expect(check(name)).toBeChecked();
    expect(check(name)).toBeDisabled();
  }
  expect(check(/openmm/)).not.toBeChecked();
  fetchMock.mockResolvedValueOnce(Response.json({ packages: packages.slice(0, 4) }));
  await user.click(button("Review changes"));
  const body = JSON.stringify({ catalog_sha256: hash, package_ids: ["md"] });
  expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/environments/preview", expect.objectContaining({ body }));
  expect(screen.getByText(/4 KiB of packages/)).toBeVisible();
  const operation = { stage: "installing", error: null };
  fetchMock.mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(Response.json({ ...state, operation }))
    .mockResolvedValueOnce(Response.json({ ...state, operation: { stage: "completed", error: null } }));
  await user.click(button("Confirm install"));
  expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/v1/environments/install", expect.objectContaining({ body }));
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(button("Review changes")).toBeDisabled();
  expect(await screen.findByText("Last change completed.", {}, { timeout: 2500 })).toBeVisible();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["host-tools"] });
});

it.each([
  ["Repair active environment", "repair", "repair", { digest: hash }],
  ["Restore cccccccccccc", "restore", "rollback", { digest: old }],
  ["Remove cccccccccccc", "remove", "remove", { digest: old }],
] as const)("confirms %s and allows recovery from a failed change", async (name, label, action, payload) => {
  const { user, fetchMock } = await connect(Response.json({
    ...state, active: hash, versions: [
      { digest: hash, package_ids: ["base", "md"], external: false },
      { digest: old, package_ids: ["base"], external: true },
    ],
  }));
  await user.click(screen.getByText(/Environment versions/));
  await user.click(button(name));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.click(button("Back"));
  await user.click(button(name));
  const operation = { stage: "failed", error: "Probe failed." };
  fetchMock.mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(Response.json({ ...state, operation }));
  await user.click(button(`Confirm ${label}`));
  expect(fetchMock).toHaveBeenNthCalledWith(2, `/api/v1/environments/${action}`,
    expect.objectContaining({ body: JSON.stringify(payload) }));
  expect(screen.getByRole("alert")).toHaveTextContent("Probe failed.");
  expect(button("Review changes")).toBeEnabled();
});

it("requires a state refresh after an uncertain change and never retries the mutation", async () => {
  const { user, fetchMock } = await connect(Response.json(state));
  fetchMock.mockResolvedValueOnce(Response.json({ packages: packages.slice(0, 1) }))
    .mockRejectedValueOnce(new TypeError("network unavailable"))
    .mockResolvedValueOnce(Response.json(state));
  await user.click(button("Review changes"));
  await user.click(button("Confirm install"));
  expect(screen.getByRole("alert")).toHaveTextContent("Connection interrupted");
  expect(button("Review changes")).toBeDisabled();
  await user.click(button("Refresh environments and tool readiness"));
  expect(button("Review changes")).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/environments/state", expect.anything());
});
