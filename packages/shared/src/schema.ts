// A small validator for the subset of JSON Schema that AGNTI's own schemas use.
// No dependencies. Unknown keywords are refused, so a schema cannot silently
// ask for a rule this validator does not enforce.

export type Schema = { [keyword: string]: unknown };
export type Problem = { path: string; message: string };

const KNOWN = new Set([
  "$schema", "$id", "title", "description",
  "type", "const", "enum", "required", "properties", "additionalProperties",
  "items", "minItems", "maxItems", "minLength", "maxLength", "pattern",
  "minimum", "maximum", "format",
]);

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

// Date.parse turns 2026-02-30 into 2nd March, so the calendar date is checked on its own.
function realDate(value: string): boolean {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  const [hh, mm, ss] = value.slice(11, 19).split(":").map(Number);
  if (hh > 23 || mm > 59 || ss > 59) return false;
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
}

// Every keyword anywhere in the schema is checked up front, even where the value has nothing to test.
function checkKeywords(schema: Schema, path: string): void {
  for (const k of Object.keys(schema)) {
    if (!KNOWN.has(k)) throw new Error(`schema keyword not supported: ${k} at ${path}`);
  }
  if (schema.items && typeof schema.items === "object") checkKeywords(schema.items as Schema, `${path}[]`);
  for (const [k, sub] of Object.entries((schema.properties ?? {}) as Record<string, Schema>)) {
    if (sub && typeof sub === "object") checkKeywords(sub, `${path}.${k}`);
  }
}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

export function validate(schema: Schema, value: unknown, path = "$"): Problem[] {
  const out: Problem[] = [];
  const add = (message: string, at = path) => out.push({ path: at, message });

  if (path === "$") checkKeywords(schema, path);

  if ("const" in schema && value !== schema.const) add(`must be ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) add(`must be one of ${schema.enum.join(", ")}`);

  if (typeof schema.type === "string") {
    const t = typeOf(value);
    const ok = t === schema.type || (schema.type === "number" && t === "integer");
    if (!ok) { add(`must be ${schema.type}, not ${t}`); return out; }
  }

  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) add(`must be at least ${schema.minLength} characters`);
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) add(`must be at most ${schema.maxLength} characters`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) add(`does not match ${schema.pattern}`);
    if (schema.format === "date-time" && (!DATE_TIME.test(value) || Number.isNaN(Date.parse(value)) || !realDate(value))) add("must be a date and time with a time zone");
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) add(`must be at least ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) add(`must be at most ${schema.maximum}`);
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) add(`must have at least ${schema.minItems} item(s)`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) add(`must have at most ${schema.maxItems} item(s)`);
    if (schema.items && typeof schema.items === "object") {
      value.forEach((v, i) => out.push(...validate(schema.items as Schema, v, `${path}[${i}]`)));
    }
  }

  if (typeOf(value) === "object") {
    const obj = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const r of (schema.required ?? []) as string[]) if (!(r in obj)) add(`${r} is required`);
    for (const [k, v] of Object.entries(obj)) {
      if (k in props) out.push(...validate(props[k], v, `${path}.${k}`));
      else if (schema.additionalProperties === false) add(`${k} is not allowed: anything not declared is denied`, `${path}.${k}`);
    }
  }

  return out;
}
