import { useId, useLayoutEffect, useState, type ReactNode } from "react";
import { RotateCcw, X } from "lucide-react";
import {
  choices, initial, issue, items, kind, label, object, own, patch, prepare, unsupportedControl, variants,
  type Data, type FieldError,
} from "./settingsSchema";
import { scheduleControls } from "./settingSchedules";
import type { TableColumns } from "./TableInput";
import "./settingsEditor.css";

interface Props {
  schema: Data;
  defaults: Data;
  groups: Data[];
  settings: Data[];
  value: Data;
  onChange: (value: Data) => void;
  onValidityChange: (ok: boolean) => void;
  errors?: FieldError[];
  columns?: string[] | TableColumns;
  pendingProviders?: boolean;
}

function declaredColumns(raw: unknown, columns: string[] | TableColumns) {
  const { ports, role, optional_at_inference: optional } = object(raw);
  if (!Array.isArray(ports) || !ports.length || new Set(ports).size !== ports.length
    || !ports.every((port): port is string => typeof port === "string" && !!port.trim())
    || typeof role !== "string" || !role.trim() || typeof optional !== "boolean"
    || Array.isArray(columns) || !ports.every(port => columns.byPort.has(port)))
    return { names: [], description: "Column source unavailable. Check the input declaration." };

  const sources = ports.map(port => columns.byPort.get(port));
  const description = role + " · " + ports.join(", ") + (optional ? " · Optional at inference" : "");
  if (sources.some(source => !source))
    return { names: [], description: description + " · Preview unavailable" };
  const tables = sources.flatMap(source => source ?? []);
  // Preserve producer port order and literal header order. Inference may
  // legitimately omit a declared optional column on one of the bound tables.
  const names = optional ? [...new Set(tables.flat())] :
    (tables[0] ?? []).filter(name => tables.every(table => table.includes(name)));
  return { names, description: tables.length && !names.length ? description + " · No shared columns" : description };
}

function MapKey({ title, data, add }: { title: string; data: Data; add: (key: string) => void }) {
  const [key, setKey] = useState("");
  return <div className="setting-row">
    <input aria-label={`New key for ${title}`} placeholder="New key" value={key} onChange={e => setKey(e.target.value)} />
    <button type="button" disabled={!key.trim() || Object.hasOwn(data, key)}
      onClick={() => { add(key); setKey(""); }}>Add</button>
  </div>;
}

function visible(spec: Data, values: Data) {
  return Object.entries(object(spec.show_when)).every(([key, expected]) => (own(values, key) ?? null) === expected);
}

function section(spec: Data, children: ReactNode, invalid: boolean) {
  const title = label(spec.title, "Advanced");
  const content = <>{spec.description ? <small>{label(spec.description)}</small> : null}{children}</>;
  return spec.advanced
    ? <details open={invalid || undefined}><summary>{title}</summary>{content}</details>
    : <fieldset><legend>{title}</legend>{content}</fieldset>;
}

export function SettingsEditor({ schema, defaults, settings, groups, value, onChange, onValidityChange, columns = [], pendingProviders = false, errors = [] }: Props) {
  const headers = useId();
  const lists = new Map<string[], string>();
  const selectedHeaders = Array.isArray(columns) ? columns : columns.selected;
  const { properties, values, problems } = prepare(schema, defaults, settings, pendingProviders);
  const effective = { ...values, ...value };
  const unmatched = new Set(errors);
  let invalid = 0;

  // Traverse once to derive both the controls and the current validity, including
  // collapsed controls. The installed runtime owns scientific validation.
  function field(raw: unknown, path: FieldError["loc"], override: unknown, fallback: unknown,
    required: boolean, change: (next: unknown) => void, removable = false, inheritedColumns?: string[]): ReactNode {
    const active = override !== undefined;
    const provider = path.length === 1 ? settings.find(item => item.config_field === path[0]) : undefined;
    const stored = active ? override : fallback;
    const unitName = label(object(raw).unit);
    const quantity = path.length === 2 && settings.some(item => item.config_field === path[0])
      && unitName && typeof fallback === "string" && fallback.endsWith(" " + unitName);
    let current = stored;
    if (quantity && typeof stored === "string" && stored.endsWith(" " + unitName)) {
      const magnitude = stored.slice(0, -unitName.length - 1).trim();
      if (magnitude && Number.isFinite(Number(magnitude))) current = Number(magnitude);
    }
    const commit = (next: unknown) => change(quantity && typeof next === "number" ? `${next} ${unitName}` : next);
    const { options, selected, schema: spec, ambiguous } = variants(schema, raw, current);
    const title = label(spec.title, String(path.at(-1)));
    const type = kind(spec);
    const before = invalid;
    const unsupported = ambiguous || path.length > 12 || unsupportedControl(spec);
    const message = unsupported ? "Unsupported control" : issue(spec, current, required);
    const messages = errors.filter(error => error.loc.length === path.length && error.loc.every((key, i) => key === path[i]));
    messages.forEach(error => unmatched.delete(error));
    if ((message && (!unsupported || active || required)) || messages.length) invalid++;
    const attributes = { "aria-label": title, "aria-invalid": invalid > before };
    const declared = Object.hasOwn(spec, "x-caddforge-column")
      ? declaredColumns(spec["x-caddforge-column"], columns) : undefined;
    const conventional = path.some(part => typeof part === "string" && /(?:^|_)columns?$/i.test(part));
    const names = declared?.names ?? inheritedColumns ?? (conventional ? selectedHeaders : undefined);
    const suggest = type === "string" && names?.length;
    if (suggest && !lists.has(names)) lists.set(names, headers + "-" + lists.size);
    let control: ReactNode;
    if (!unsupported && type === "object" && current === undefined && (!required || options.length > 1)) {
      control = options.length === 1 && <button type="button" onClick={() => change(initial(selected))}>Set {title}</button>;
    } else if (!unsupported && type === "object") {
      const nested = object(spec.properties);
      const data = object(current);
      const overrides = object(override);
      const mapping = spec.additionalProperties;
      const schedules = provider && scheduleControls(provider, nested, object(fallback), overrides, change);
      if (schedules && !schedules.valid) invalid++;
      const keys = [...new Set([...Object.keys(nested), ...Object.keys(data)])];
      const insert = (key: string, next: unknown) => change(patch(mapping ? data : overrides, key, next));
      control = <>
        {provider?.engine_version ? <div>{label(provider.engine_name, "Engine")} {label(provider.engine_version)} · {label(provider.source, "Source unknown")}</div> : null}
        {items(provider?.warnings).map((warning, index) => <div role="status" key={index}>{label(warning)}</div>)}
        {schedules?.controls}
        {keys.map(key => {
          if (schedules?.paths.has(key)) return null;
          const entry = own(nested, key);
          if (Object.hasOwn(object(entry), "const") && options.length > 1) return null;
          const extra = entry === undefined;
          const inherited = extra || (active && options.length > 1) ? undefined : own(object(fallback), key);
          const reset = inherited === undefined ? object(entry).default : inherited;
          return field(entry ?? mapping, [...path, key], extra ? own(data, key) : own(overrides, key),
            reset, items(spec.required).includes(key), next => insert(key, next), extra);
        })}
        {mapping && typeof mapping === "object" ?
          <MapKey title={title} data={data} add={key => insert(key, initial(variants(schema, mapping, undefined).selected))} /> : null}
      </>;
    } else if (!unsupported && type === "array") {
      const data = items(current);
      control = <>
        {data.map((item, index) => field(spec.items, [...path, index], item, undefined, true, next => {
          const list = [...data];
          if (next === undefined) list.splice(index, 1);
          else list[index] = next;
          change(list);
        }, true, names))}
        <button type="button" onClick={() => change([...data, initial(variants(schema, spec.items, undefined).selected)])}>
          Add {title}
        </button>
      </>;
    } else if (!unsupported && type === "enum") {
      const entries = choices(spec);
      control = <select {...attributes} value={entries.indexOf(current)} onChange={e => change(entries[Number(e.target.value)])}>
        <option disabled value={-1}>Choose…</option>
        {entries.map((entry, index) => <option key={index} value={index}>{String(entry)}</option>)}
      </select>;
    } else if (!unsupported && type === "boolean") {
      control = <input {...attributes} type="checkbox" checked={current === true} onChange={e => change(e.target.checked)} />;
    } else if (!unsupported && type !== "null") {
      const numeric = type === "integer" || type === "number";
      control = <input {...attributes} list={suggest ? lists.get(names) : undefined} type={numeric ? "number" : "text"} step={type === "integer" ? 1 : "any"}
        value={typeof current === "number" || typeof current === "string" ? current : ""}
        onChange={e => commit(numeric && e.target.value !== "" ? e.target.valueAsNumber : e.target.value)} />;
    }
    const branch = options.length > 1 && !unsupported;
    const unit = label(spec.unit, label(spec.units));
    const body = <div className="setting-field">
      <div className="setting-row">
        <span title={label(spec.description)}>{title}{required && " *"}{unit && ` (${unit})`}</span>
        {branch && <select aria-label={`Type for ${title}`} value={!active && current == null ? -1 : options.indexOf(selected)}
          onChange={e => commit(initial(options[Number(e.target.value)]))}>
          {!active && current == null && <option disabled value={-1}>{current === null ? "Default (null)" : "Choose…"}</option>}
          {options.map((option, i) => <option key={i} value={i}>{label(option.title, kind(option))}</option>)}
        </select>}
        {type !== "object" && type !== "array" && control}
        {active && <button type="button" aria-label={`${removable ? "Remove" : "Reset"} ${title}`}
          onClick={() => change(undefined)}>{removable ? <X size={13} /> : <RotateCcw size={13} />}</button>}
      </div>
      {spec.description ? <details><summary>Help for {title}</summary>{label(spec.description)}</details> : null}
      {declared && <div>{declared.description}</div>}
      {!!suggest && typeof current === "string" && current && !names.includes(current) &&
        <small>Column absent from the preview. Check the name before review.</small>}
      {message && <small>{message}</small>}
      {messages.map((error, i) => <small role="alert" key={i}>{error.type}</small>)}
      {(type === "object" || type === "array") && <div className="setting-nested">{control}</div>}
    </div>;
    return <div key={JSON.stringify(path)}>{spec.advanced ? section({ title, advanced: true }, body, invalid > before) : body}</div>;
  }

  const grouped = new Set(groups.flatMap(group => items(group.fields)));
  const rest = Object.keys(properties).filter(key => !grouped.has(key));
  function update(key: string, changed: unknown) {
    const next = patch(value, key, changed);
    const candidate = { ...values, ...next };
    for (const group of groups) {
      if (visible(group, effective) && !visible(group, candidate)) {
        for (const name of items(group.fields)) delete next[label(name)];
      }
    }
    for (const [name, spec] of Object.entries(properties)) {
      if (visible(object(spec), effective) && !visible(object(spec), candidate)) delete next[name];
    }
    onChange(next);
  }
  const sections = [...groups, { title: "Settings", fields: rest } as Data].map((group, i) => {
    const keys = items(group.fields).map(key => label(key)).filter(key => own(properties, key));
    if (!keys.length || !visible(group, effective)) return null;
    const before = invalid;
    const controls = keys.filter(key => visible(object(properties[key]), effective)).map(key => {
      return field(properties[key], [key], own(value, key), own(values, key),
        items(schema.required).includes(key), next => update(key, next));
    });
    return controls.length ? <div key={i}>{section(group, controls, invalid > before)}</div> : null;
  });
  const valid = !invalid && !problems.length && !errors.length;
  useLayoutEffect(() => { onValidityChange(valid); }, [valid, onValidityChange]);
  return <div className="host-settings">
    {problems.map((message, i) => <small role="alert" key={i}>{message}</small>)}
    {[...unmatched].map((error, i) => <small role="alert" key={i}>{error.loc.join(".")} {error.type}</small>)}
    {Array.from(lists, ([names, id]) => <datalist key={id} id={id}>
      {names.map(name => <option key={name} value={name} />)}
    </datalist>)}
    {sections}
  </div>;
}
