import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ComputeButton } from "./ComputeDialog";
import type { ComputeState, ProfileState } from "./compute";

const key = "a".repeat(64);
const digest = "b".repeat(64);
const environment = "c".repeat(64);
const state: ComputeState = {
  profiles: { revision: 0, profiles: [], default: null },
  site: { allow_builds: true, allow_local: true, partitions: ["main"], accounts: ["lab"], qos: ["normal"],
    constraints: ["fast"], sources: ["provided"], issue: null },
  environment_digest: environment, packs: [], progress: null, error: null,
};
const pack = { digest, environment_digest: environment, size_bytes: 42, source: "managed" as const, issue: null, pins: 0 };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

async function connect(initial = state) {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(initial));
  vi.stubGlobal("fetch", request);
  render(<Tooltip.Provider><ComputeButton /></Tooltip.Provider>);
  click("Compute");
  change("Operator key", key);
  click("Connect");
  await screen.findByText("Profiles");
  expect(request).toHaveBeenCalledWith("/api/v1/compute/state", expect.objectContaining({
    method: "POST", mode: "same-origin", cache: "no-store", redirect: "error",
    headers: { "X-Neistra-Management": key, "Content-Type": "application/json" }, body: "{}",
  }));
  return request;
}

it("stores a local default without Slurm, keeps the operator key transient and redacts errors", async () => {
  const request = await connect({ ...state, site: null });
  change("Name", "Desktop");
  change("CPUs", "3");
  fireEvent.click(screen.getByLabelText("Default"));
  const profiles: ProfileState = {
    revision: 0, profiles: [{ name: "Desktop", cpus: 3, backend: "local" }], default: "Desktop",
  };
  request.mockResolvedValueOnce(Response.json({ ...profiles, revision: 1 }));
  click("Save");
  await screen.findByText("Profiles saved.");
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/profiles", expect.objectContaining({
    body: JSON.stringify(profiles),
  }));
  expect(screen.getByLabelText("Saved profile")).toHaveValue("Desktop");
  request.mockResolvedValueOnce(Response.json({ detail: { message: "Conflict " + key } }, { status: 409 }));
  change("Name", "Renamed");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Conflict ••••");
  expect(screen.getByLabelText("Name")).toHaveValue("Renamed");
  click("Close dialog");
  click("Compute");
  expect(screen.getByLabelText("Operator key")).toHaveValue("");
});

it("saves all Slurm controls, copies to Local without scheduler fields and confirms deletion", async () => {
  const request = await connect({ ...state, packs: [pack] });
  change("Name", "Cluster");
  change("Backend", "slurm");
  change("Partition", "main");
  change("Account", "lab");
  change("Environment pack", digest);
  change("GPUs", "2");
  change("Quality of service", "normal");
  change("Constraint", "fast");
  change("Distribution", "cyclic");
  fireEvent.click(screen.getByLabelText("Cache pack"));
  const profiles: ProfileState = {
    revision: 1, default: null, profiles: [{ name: "Cluster", cpus: 1, backend: "slurm", partition: "main",
      account: "lab", pack_digest: digest, nodes: 1, tasks: 1, gpus: 2, memory_mb: 1024, time_minutes: 60,
      distribution: "cyclic", qos: "normal", constraint: "fast", cache: false }],
  };
  request.mockResolvedValueOnce(Response.json(profiles));
  click("Save");
  await screen.findByText("Profiles saved.");
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/profiles", expect.objectContaining({
    body: JSON.stringify({ revision: 0, profiles: profiles.profiles, default: null }),
  }));
  click("Duplicate");
  change("Name", "Desktop");
  change("Backend", "local");
  expect(screen.queryByLabelText("Partition")).toBeNull();
  const copy = { ...profiles, profiles: [...profiles.profiles, { name: "Desktop", cpus: 1, backend: "local" }] };
  request.mockResolvedValueOnce(Response.json({ ...copy, revision: 2 }));
  click("Save as");
  await waitFor(() => expect(screen.getByLabelText("Saved profile")).toHaveValue("Desktop"));
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/profiles", expect.objectContaining({ body: JSON.stringify(copy) }));
  click("Delete");
  request.mockResolvedValueOnce(Response.json({ ...profiles, revision: 3 }));
  click("Confirm deletion");
  await waitFor(() => expect(screen.getByLabelText("Saved profile")).toHaveValue(""));
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/profiles", expect.objectContaining({
    body: JSON.stringify({ ...profiles, revision: 2 }),
  }));
});

it("creates from the active environment, polls progress and protects pinned versions", async () => {
  const request = await connect();
  click("Environments");
  request.mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ ...state, progress: "Checking checksum" }))
    .mockResolvedValueOnce(Response.json({ ...state, packs: [{ ...pack, pins: 1 }] }));
  click("Create pack");
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/packs/create", expect.objectContaining({
    body: JSON.stringify({ environment_digest: environment }),
  }));
  await screen.findByText(/Checking checksum/, {}, { timeout: 2000 });
  expect(screen.getByText("Create pack")).toBeDisabled();
  expect(await screen.findByText(/SHA-256/, {}, { timeout: 2000 })).toHaveTextContent(digest);
  expect(screen.getByText("Retire")).toBeDisabled();
});

it("registers only named sources and surfaces a failed operation", async () => {
  const request = await connect();
  click("Environments");
  expect(screen.getByText("Register")).toBeDisabled();
  change("Administrator pack", "provided");
  request.mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ ...state, progress: "failed", error: "Invalid archive" }));
  click("Register");
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/packs/register", expect.objectContaining({
    body: JSON.stringify({ environment_digest: environment, source: "provided" }),
  }));
  await screen.findByText("Invalid archive", {}, { timeout: 2000 });
  expect(screen.getByText("Register")).toBeEnabled();
});

it("shows stale pack issues and requires confirmation before retiring by digest", async () => {
  const request = await connect({ ...state, packs: [{ ...pack, issue: "Checksum changed." }] });
  click("Environments");
  expect(screen.getByText("Checksum changed.")).toBeVisible();
  click("Retire");
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json(state));
  click("Confirm retirement");
  expect(request).toHaveBeenLastCalledWith("/api/v1/compute/packs/retire", expect.objectContaining({
    body: JSON.stringify({ digest }),
  }));
  await screen.findByText("No packs registered.", {}, { timeout: 2000 });
});
