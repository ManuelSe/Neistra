import { useState, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsEditor } from "./SettingsEditor";
import type { Data } from "./settingsSchema";

afterEach(cleanup);

function setup(props: Partial<ComponentProps<typeof SettingsEditor>>) {
  const change = vi.fn();
  const valid = vi.fn();
  function Form() {
    const [value, setValue] = useState<Data>({});
    return <SettingsEditor schema={{}} defaults={{}} groups={[]} settings={[]} value={value}
      onChange={data => { setValue(data); change(data); }} onValidityChange={valid} {...props} />;
  }
  render(<Form />);
  return { change, valid };
}

it("renders installed defaults, clears hidden overrides and supports explicit null and omission", () => {
  const { change, valid } = setup({
    schema: { properties: {
      enabled: { type: "boolean", default: true },
      cutoff: { anyOf: [{ type: "number", minimum: 0 }, { type: "null" }], unit: "nm", description: "Range" },
      mode: { type: "string", enum: ["fast", "normal"] },
    } },
    defaults: { enabled: false, cutoff: 0, mode: "normal" },
    groups: [{ title: "Limits", advanced: true, show_when: { enabled: true }, fields: ["cutoff"] }],
  });
  expect(screen.getByLabelText("enabled")).not.toBeChecked();
  expect(screen.getByLabelText("mode")).toHaveValue("1");
  expect(screen.queryByText("Limits")).toBeNull();
  fireEvent.click(screen.getByLabelText("enabled"));
  fireEvent.click(screen.getByText("Limits"));
  expect(screen.getByLabelText("cutoff")).toHaveValue(0);
  expect(screen.getByText("cutoff (nm)")).toHaveAttribute("title", "Range");
  fireEvent.change(screen.getByLabelText("cutoff"), { target: { value: "-1" } });
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("Type for cutoff"), { target: { value: "1" } });
  expect(change).toHaveBeenLastCalledWith({ enabled: true, cutoff: null });
  expect(valid).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByLabelText("Reset cutoff"));
  expect(change).toHaveBeenLastCalledWith({ enabled: true });
  fireEvent.change(screen.getByLabelText("cutoff"), { target: { value: "9" } });
  fireEvent.click(screen.getByLabelText("enabled"));
  expect(change).toHaveBeenLastCalledWith({ enabled: false });
});

it("edits referenced models, repeated values and typed mappings", () => {
  const { change, valid } = setup({
    schema: {
      $defs: { Model: { type: "object", required: ["count"], properties: { count: { type: "integer" } } } },
      properties: {
        runs: { type: "array", items: { $ref: "#/$defs/Model" } },
        tags: { type: "object", additionalProperties: { type: "string" } },
      },
    },
  });
  fireEvent.click(screen.getByText("Add runs"));
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("count"), { target: { value: "2" } });
  expect(valid).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByText("Set tags"));
  fireEvent.change(screen.getByLabelText("New key for tags"), { target: { value: "test" } });
  fireEvent.click(screen.getByText("Add"));
  fireEvent.change(screen.getByLabelText("test"), { target: { value: "alpha" } });
  expect(change).toHaveBeenLastCalledWith({ runs: [{ count: 2 }], tags: { test: "alpha" } });
  fireEvent.click(screen.getByLabelText("Remove 0"));
  expect(change).toHaveBeenLastCalledWith({ runs: [], tags: { test: "alpha" } });
});

it("uses resolved provider metadata and maps nested errors to advanced fields", () => {
  const { change, valid } = setup({
    schema: { properties: { options: { type: "object" }, owned: { type: "string" } } },
    settings: [{ config_field: "options", title: "Engine", managed_fields: ["owned"],
      fields: [{ path: "nested.key", label: "Level", schema: { type: "integer" }, common: false, value: 0 }] }],
    errors: [{ loc: ["options", "nested.key"], type: "value_error" }],
  });
  expect(screen.queryByLabelText("owned")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("value_error");
  expect(screen.getByLabelText("Level")).toHaveAttribute("aria-invalid", "true");
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("Level"), { target: { value: "3" } });
  expect(change).toHaveBeenLastCalledWith({ options: { "nested.key": 3 } });
});

it("blocks unresolved providers, unsupported required controls and nested path inputs", () => {
  const { valid } = setup({
    schema: { required: ["bad"], properties: {
      options: { type: "object" }, bad: { type: "unknown" },
      nested: { type: "object", properties: { target: { type: "string", format: "path" } } },
    } },
    settings: [{ config_field: "options", title: "Engine" }],
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Engine needs a settings provider");
  fireEvent.click(screen.getByText("Set nested"));
  expect(screen.queryByLabelText("target")).toBeNull();
  expect(screen.getAllByText("Unsupported control")).toHaveLength(2);
  expect(valid).toHaveBeenLastCalledWith(false);
});

it("replaces exclusive model alternatives and discards previous branch data", () => {
  const { change, valid } = setup({
    schema: { properties: { engine: { title: "Method", oneOf: [
      { title: "First", type: "object", properties: { id: { const: "a" }, count: { type: "number" } } },
      { title: "Second", type: "object", properties: { id: { const: "b" }, enabled: { type: "boolean" } } },
    ] } } }, defaults: { engine: { id: "a", count: 3 } },
  });
  expect(screen.getByLabelText("count")).toHaveValue(3);
  fireEvent.change(screen.getByLabelText("Type for Method"), { target: { value: "1" } });
  expect(screen.queryByLabelText("count")).toBeNull();
  fireEvent.click(screen.getByLabelText("enabled"));
  expect(change).toHaveBeenLastCalledWith({ engine: { id: "b", enabled: true } });
  expect(valid).toHaveBeenLastCalledWith(true);
});

const protocol = {
  config_field: "options", title: "Settings", engine_name: "Engine", engine_version: "1.3", source: "installed",
  fields: [
    ...["a", "b"].map(name => ({ path: "steps." + name, label: name,
      schema: { type: "array", minItems: 2, items: { type: "number", minimum: 0, maximum: 1 } }, default: [0, 1] })),
    { path: "rows", label: "Rows", schema: { type: "integer" }, default: 2 },
  ],
  schedules: [{ title: "Series", fields: ["steps.a", "steps.b"], count_field: "rows" }],
  warnings: ["Inspect settings."],
};
const schema = { properties: { options: { type: "object" } } };

it("edits coupled numeric schedules atomically without inventing samples", () => {
  const { change, valid } = setup({ schema, settings: [protocol] });
  expect(screen.getByText("Engine 1.3 · installed")).toBeVisible();
  expect(screen.getByText("Inspect settings.")).toBeVisible();
  expect(valid).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByText("Series · 2 rows"));
  fireEvent.click(screen.getByText("Add row"));
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("Series a row 3"), { target: { value: "0.5" } });
  fireEvent.change(screen.getByLabelText("Series b row 3"), { target: { value: "2" } });
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("Series b row 3"), { target: { value: "0.8" } });
  expect(valid).toHaveBeenLastCalledWith(true);
  expect(change).toHaveBeenLastCalledWith({ options: { "steps.a": [0, 1, 0.5], "steps.b": [0, 1, 0.8], rows: 3 } });
  fireEvent.click(screen.getByLabelText("Remove Series row 2"));
  expect(change).toHaveBeenLastCalledWith({ options: { "steps.a": [0, 0.5], "steps.b": [0, 0.8], rows: 2 } });
  fireEvent.click(screen.getByLabelText("Remove Series row 1"));
  expect(valid).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByText("Reset Series"));
  expect(valid).toHaveBeenLastCalledWith(true);
  expect(change).toHaveBeenLastCalledWith({ options: {} });
});

it("blocks ragged schedules without modifying the original overrides", () => {
  const { change, valid } = setup({ schema, settings: [protocol], value: { options: { "steps.a": [0] } } });
  expect(valid).toHaveBeenLastCalledWith(false);
  expect(screen.getByText(/lengths and count disagree/)).toBeVisible();
  expect(change).not.toHaveBeenCalled();
});
