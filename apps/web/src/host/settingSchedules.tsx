import { issue, items, label, object, own, unsupportedControl, type Data } from "./settingsSchema";

// Each column and its length belong to a single edit. Never generate numeric
// samples for newly inserted rows or repair unequal series by truncation.
export function scheduleControls(provider: Data, fields: Data, defaults: Data, overrides: Data,
  change: (value: Data) => void) {
  const paths = new Set<string>();
  let valid = true;
  const controls = items(provider.schedules).map(object).map((schedule, i) => {
    const title = label(schedule.title, "Schedule");
    const names = items(schedule.fields).map(name => label(name));
    const count = label(schedule.count_field);
    const keys = [...names, count];
    const effective = { ...defaults, ...overrides };
    const columns = names.map(name => {
      const spec = object(own(fields, name));
      return { name, spec, item: object(spec.items), data: items(own(effective, name)) };
    });
    const countSpec = object(own(fields, count));
    const rows = columns[0]?.data.length ?? 0;
    const supported = keys.every(name => name && !paths.has(name)) && new Set(keys).size === keys.length
      && names.length > 0 && countSpec.type === "integer" && !unsupportedControl(countSpec)
      && columns.every(({ spec, item }) => spec.type === "array" && !unsupportedControl(spec)
        && ["number", "integer"].includes(label(item.type)) && !unsupportedControl(item));
    for (const key of keys) paths.add(key);
    const bounded = rows * names.length <= 4096;
    const aligned = supported && bounded && columns.every(({ data, name }) => Array.isArray(own(effective, name))
      && data.length === rows) && own(effective, count) === rows;
    const ok = aligned && !issue(countSpec, rows, true) && columns.every(({ data, spec, item }) =>
      !issue(spec, data, true) && data.every(value => !issue(item, value, true)));
    if (!ok) valid = false;
    const update = (length: number, transform: (data: unknown[], name: string) => unknown[]) => {
      change({ ...overrides, ...Object.fromEntries(columns.map(({ data, name }) =>
        [name, transform(data, name)])), [count]: length });
    };
    return <details key={i} open={!ok || undefined}>
      <summary>{title} · {rows} rows</summary>
      {!ok && <small role="alert">{!supported ? "Unsupported schedule declaration." : !bounded ?
        "Schedule exceeds 4,096 editable values." : !aligned ?
        "Schedule lengths and count disagree. Reset this schedule." : "Check row count and numeric values."}</small>}
      {aligned && <>
        <div style={{ overflow: "auto", maxHeight: "18rem" }}>
          <table aria-label={title}><thead><tr><th>Row</th>{columns.map(({ name, spec }) =>
            <th key={name}>{label(spec.title, name)} {label(spec.unit)}</th>)}<th>Actions</th></tr></thead>
            <tbody>{Array.from({ length: rows }, (_, row) => <tr key={row}>
              <th scope="row">{row + 1}</th>
              {columns.map(({ name, spec, item, data }) => {
                const value = data[row];
                return <td key={name}><input type="number" step={item.type === "integer" ? 1 : "any"}
                  aria-label={`${title} ${label(spec.title, name)} row ${row + 1}`}
                  aria-invalid={!!issue(item, value, true)} style={{ width: "6rem" }}
                  value={typeof value === "number" && Number.isFinite(value) ? value : ""}
                  onChange={event => update(rows, (series, path) => path !== name ? series :
                    series.map((entry, n) => n !== row ? entry : event.target.value === "" ? "" : event.target.valueAsNumber))} /></td>;
              })}
              <td><button type="button" aria-label={`Remove ${title} row ${row + 1}`}
                onClick={() => update(rows - 1, data => data.filter((_, n) => n !== row))}>Remove</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        <button type="button" disabled={(rows + 1) * names.length > 4096} onClick={() => update(rows + 1, data => [...data, ""])}>Add row</button>
      </>}
      <button type="button" onClick={() => change(Object.fromEntries(
        Object.entries(overrides).filter(([key]) => !keys.includes(key))))}>Reset {title}</button>
    </details>;
  });
  return { paths, controls, valid };
}
