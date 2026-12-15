import { readFileSync } from "node:fs";
import { validate } from "./schema.ts";
import type { Problem, Schema } from "./schema.ts";

export const manifestSchema: Schema = JSON.parse(
  readFileSync(new URL("./manifest.schema.json", import.meta.url), "utf8"),
);

export type Network = "none" | "gateway" | "gateway-and-search";
export type AskFor = "more-time" | "more-budget" | "a-decision";

export interface Manifest {
  manifestVersion: 1;
  jobId: string;
  engine: { adapter: string; version: string };
  modelRoute: { allowedModels: string[] };
  environment: { network: Network; timeLimitSeconds: number };
  authority: {
    read: string[];
    write: string[];
    tools: { name: string; readOnly: boolean }[];
    mayAskFor: AskFor[];
  };
  budget: { currency: "GBP" | "EUR" | "USD"; limitMinor: number };
  deadline: string;
}

export type ManifestResult =
  | { ok: true; manifest: Manifest }
  | { ok: false; problems: Problem[] };

export function checkManifest(value: unknown): ManifestResult {
  const problems = validate(manifestSchema, value);
  return problems.length === 0 ? { ok: true, manifest: value as Manifest } : { ok: false, problems };
}
