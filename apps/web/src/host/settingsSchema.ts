export type Data = Record<string, unknown>;
export type FieldError = { loc: (string | number)[]; type: string };

export function object(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}

export function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value as unknown[] : [];
}

export function label(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

export function own(data: Data, key: string) {
  return Object.hasOwn(data, key) ? data[key] : undefined;
}

export function patch(data: Data, key: string, value: unknown) {
  const next = { ...data, [key]: value };
  if (value === undefined) delete next[key];
  return next;
}

function resolve(root: Data, raw: unknown): Data {
  const schema = object(raw);
  const ref = label(schema.$ref);
  if (!ref) return schema;
  if (!ref.startsWith("#/$defs/")) return {};
  const definition = own(object(root.$defs), ref.slice(8));
  if (!definition) return {};
  return { ...object(definition), ...schema };
}

export function choices(schema: Data): unknown[] {
  return Object.hasOwn(schema, "const") ? [schema.const] : items(schema.enum);
}

export function kind(schema: Data) {
  if (choices(schema).length) return "enum";
  return label(schema.type);
}

function matches(schema: Data, value: unknown) {
  switch (kind(schema)) {
    case "array": return Array.isArray(value);
    case "object": return value != null && typeof value === "object" && !Array.isArray(value)
      && Object.entries(constants(schema)).every(([key, literal]) => own(object(value), key) === literal);
    case "integer": return Number.isInteger(value);
    case "enum": return choices(schema).includes(value);
    case "null": return value === null;
    default: return typeof value === schema.type;
  }
}

function constants(schema: Data) {
  return Object.fromEntries(Object.entries(object(schema.properties))
    .filter(([, field]) => Object.hasOwn(object(field), "const"))
    .map(([key, field]) => [key, object(field).const]));
}

function overlap(a: Data, b: Data) {
  if (kind(a) === "object" && kind(b) === "object") {
    const other = constants(b);
    return !Object.entries(constants(a)).some(([key, literal]) =>
      Object.hasOwn(other, key) && other[key] !== literal);
  }
  return kind(a) === kind(b) || [kind(a), kind(b)].every(k => ["number", "integer"].includes(k));
}

export function initial(schema: Data): unknown {
  if (Object.hasOwn(schema, "default")) return schema.default;
  switch (kind(schema)) {
    case "array": return [];
    case "object": return constants(schema);
    case "enum": return choices(schema)[0];
    case "integer":
    case "number": return schema.minimum ?? 0;
    case "boolean": return false;
    case "null": return null;
    default: return "";
  }
}

export function variants(root: Data, raw: unknown, value: unknown) {
  const base = resolve(root, raw);
  const union = items(base.oneOf ?? base.anyOf);
  const options: Data[] = union.length ? union.map(item => resolve(root, item))
    : Array.isArray(base.type) ? items(base.type).map(type => ({ ...base, type })) : [base];
  const selected = options.find(option => matches(option, value)) ?? options[0] ?? {};
  const schema: Data = { ...base, ...selected, title: base.title ?? selected.title };
  const ambiguous = options.some((option, i) =>
    options.some((other, j) => j < i && overlap(option, other)));
  return { options, selected, schema, ambiguous };
}

export function unsupportedControl(schema: Data) {
  const type = kind(schema);
  return Boolean(schema.readOnly) || ["path", "file-path", "directory-path", "file", "binary"].includes(label(schema.format))
    || !["string", "boolean", "number", "integer", "array", "object", "enum", "null"].includes(type)
    || (type === "array" && !schema.items)
    || (type === "object" && !schema.properties && typeof schema.additionalProperties !== "object");
}

export function issue(schema: Data, value: unknown, required: boolean) {
  const type = kind(schema);
  if (value === undefined) return required ? "Required" : "";
  if (!matches(schema, value)) return "Invalid value";
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) return `Minimum ${schema.minItems} items`;
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) return `Maximum ${schema.maxItems} items`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || (type === "integer" && !Number.isSafeInteger(value))) return "Invalid number";
    if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) return "Above minimum required";
    if (typeof schema.exclusiveMaximum === "number" && value >= schema.exclusiveMaximum) return "Below maximum required";
    if (typeof schema.minimum === "number" && value < schema.minimum) return `Minimum ${schema.minimum}`;
    if (typeof schema.maximum === "number" && value > schema.maximum) return `Maximum ${schema.maximum}`;
  }
  return "";
}

// Provider paths are literal dictionary keys. Never expand them into object paths.
export function prepare(schema: Data, defaults: Data, settings: Data[], pendingProviders = false) {
  const properties = { ...object(schema.properties) };
  const values = { ...defaults };
  for (const [key, field] of Object.entries(properties)) {
    if (!Object.hasOwn(values, key) && Object.hasOwn(object(field), "default")) values[key] = object(field).default;
  }
  const problems: string[] = [];
  for (const spec of settings) {
    const key = label(spec.config_field);
    const fields = items(spec.fields).map(object);
    for (const managed of items(spec.managed_fields)) delete properties[label(managed)];
    if (!own(properties, key) || !fields.length || fields.some(field => !field.path || !field.schema)) {
      if (!pendingProviders) problems.push(`${label(spec.title, key)} needs a settings provider.`);
      delete properties[key];
      continue;
    }
    properties[key] = {
      type: "object", title: spec.title,
      properties: Object.fromEntries(fields.map(field => [label(field.path), {
        ...object(field.schema), title: field.label, unit: field.unit,
        description: field.description, advanced: field.common === false,
      }])),
    };
    values[key] = Object.fromEntries(fields.map(field => [
      label(field.path), Object.hasOwn(field, "value") ? field.value : field.default,
    ]));
  }
  return { properties, values, problems };
}
