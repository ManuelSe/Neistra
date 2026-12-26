import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsEditor } from "./SettingsEditor";
import { useTableInput } from "./TableInput";
import type { RoleBindings, UploadBinding } from "./roleBindings";
import type { Data } from "./settingsSchema";

const scalar = { minimum: 1, maximum: 1 };
const ports = ["first", "second", "other"];
const inputs = ports.map(name => ({
  name, kind: "tabular_scores", required: false, description: null,
  semantics: { role: name, formats: ["csv"], binding: "file", items: scalar, records_per_item: scalar,
    ordered: false, alternative_group: null, group_rule: "at_most_one", paired_group: null,
    constraints: [], preparation: "forbidden" },
}));
const file = (upload_id: string) => ({ upload_id, sha256: upload_id, name: "data.csv" });
const bindings = Object.fromEntries(ports.map(name => [name, [file(name)]]));
const both = { ports: ports.slice(0, 2), role: "ordered features", optional_at_inference: false };
const schema = { properties: {
  inputs: { type: "array", items: { type: "string" }, "x-caddforge-column": both },
  ordering: { type: "string", "x-caddforge-column": { ...both, ports: ["first"], role: "time" } },
  outcome: { type: "string", "x-caddforge-column": { ...both, optional_at_inference: true, role: "target" } },
  bogus_column: { type: "string", "x-caddforge-column": { ...both, ports: ["not-declared"] } },
  malformed_column: { type: "string", "x-caddforge-column": null },
  legacy_column: { type: "string" },
} };

function Form({ value }: { value: RoleBindings }) {
  const table = useTableInput("project", 1, inputs, value);
  const [settings, setSettings] = useState<Data>({ inputs: ["x", "y"] });
  return <>
    {table.preview}
    <SettingsEditor columns={table.columns} schema={schema} value={settings} onChange={setSettings}
      defaults={{}} groups={[]} settings={[]} onValidityChange={() => undefined} />
    <output>{JSON.stringify(settings)}</output>
  </>;
}

function setup() {
  const client = new QueryClient();
  const headers = new Map([["first", ["y", "ID.1", "x", "goal"]], ["second", ["x", "y"]], ["other", ["wrong"]]]);
  const request = vi.fn<typeof fetch>().mockImplementation((_, init) => {
    const { binding } = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { binding: UploadBinding };
    const names = headers.get(binding.upload_id);
    return Promise.resolve(names ? Response.json({ total: 1, rows: [], warnings: [], columns: names.map(name => ({ name })) }) :
      Response.json({ detail: { message: "Invalid file." } }, { status: 422 }));
  });
  vi.stubGlobal("fetch", request);
  const view = (value: RoleBindings) => <QueryClientProvider client={client}><Form value={value} /></QueryClientProvider>;
  return { ...render(view(bindings)), request, view };
}

function suggestions(name: string) {
  const input = screen.getByLabelText<HTMLInputElement>(name);
  return Array.from(input.list?.options ?? [], option => option.value);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("scopes ordered column choices by literal ports independently of the visible preview", async () => {
  const { request } = setup();
  await waitFor(() => expect(suggestions("0")).toEqual(["y", "x"]));
  expect(suggestions("1")).toEqual(["y", "x"]);
  expect(suggestions("ordering")).toEqual(["y", "ID.1", "x", "goal"]);
  expect(suggestions("outcome")).toContain("goal");
  expect(screen.getByText("target · first, second · Optional at inference")).toBeVisible();
  const select = screen.getByLabelText<HTMLSelectElement>("Table to preview");
  fireEvent.change(select, { target: { value: select.options[2].value } });
  await waitFor(() => expect(suggestions("legacy_column")).toEqual(["wrong"]));
  expect(suggestions("bogus_column")).toEqual([]);
  expect(suggestions("malformed_column")).toEqual([]);
  expect(suggestions("ordering")).not.toContain("wrong");
  expect(suggestions("0")).toEqual(["y", "x"]);
  expect(screen.getByText('{"inputs":["x","y"]}')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(3);
});

it("retires unavailable headers and restores choices when an optional table is unbound", async () => {
  const { rerender, view } = setup();
  await waitFor(() => expect(suggestions("0")).toEqual(["y", "x"]));
  rerender(view({ ...bindings, second: [file("invalid")] }));
  await waitFor(() => expect(suggestions("0")).toEqual([]));
  expect(screen.getByText(/ordered features.*Preview unavailable/)).toBeVisible();
  expect(suggestions("ordering")).toContain("ID.1");
  rerender(view({ ...bindings, second: [] }));
  expect(suggestions("0")).toEqual(["y", "ID.1", "x", "goal"]);
});
