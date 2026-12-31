export type ProducerSummary = Record<string, string | number | boolean | null>;

export function ReviewFields({ values, stage }: { values: ProducerSummary; stage?: string }) {
  const prefix = "Preparation · ";
  const rows = Object.entries(values);
  const primary = (key: string) => key.split(" · ").some(part => part === "profile" || part === "forcefields");
  const preparation = rows.filter(([key]) => key.startsWith(prefix) && !primary(key));
  const fields = (entries: typeof rows, offset = 0) => entries.length > 0 && <dl>{entries.map(([key, value]) => <div key={key}>
    <dt>{key.slice(offset)}</dt><dd>{value === null ? "Unavailable" : String(value)}</dd>
  </div>)}</dl>;
  return <>
    <strong>{stage && stage + " · "}Producer review</strong>
    {fields(rows.filter(([key]) => !key.startsWith(prefix)))}
    {fields(rows.filter(([key]) => key.startsWith(prefix) && primary(key)), prefix.length)}
    {preparation.length > 0 && <details open={preparation.length <= 12}>
      <summary>Input preparation ({preparation.length})</summary>
      {fields(preparation, prefix.length)}
    </details>}
  </>;
}
