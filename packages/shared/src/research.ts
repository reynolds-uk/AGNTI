import { validate } from "./schema.ts";
import type { Problem, Schema } from "./schema.ts";

export interface ResearchBrief {
  briefVersion: 1;
  question: string;
  why?: string;
  scope: "public-web";
  maxSources: number;
  mustCite: true;
}

export interface ResearchSource {
  n: number;
  url: string;
  title: string;
  retrievedAt: string;
  quote: string;
}

export interface ResearchClaim {
  text: string;
  sources: number[];
}

export interface ResearchResult {
  resultVersion: 1;
  answer: string;
  claims: ResearchClaim[];
  sources: ResearchSource[];
}

export const briefSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["briefVersion", "question", "scope", "maxSources", "mustCite"],
  properties: {
    briefVersion: { type: "integer", const: 1 },
    question: { type: "string", minLength: 10, maxLength: 1000 },
    why: { type: "string", maxLength: 500 },
    scope: { type: "string", const: "public-web" },
    maxSources: { type: "integer", minimum: 1, maximum: 20 },
    mustCite: { type: "boolean", const: true },
  },
};

export const resultSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["resultVersion", "answer", "claims", "sources"],
  properties: {
    resultVersion: { type: "integer", const: 1 },
    answer: { type: "string" },
    claims: {
      type: "array",
      minItems: 1,
      maxItems: 50,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "sources"],
        properties: {
          text: { type: "string" },
          sources: {
            type: "array",
            minItems: 1,
            maxItems: 10,
            items: { type: "integer", minimum: 1 },
          },
        },
      },
    },
    sources: {
      type: "array",
      minItems: 0,
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "url", "title", "retrievedAt", "quote"],
        properties: {
          n: { type: "integer", minimum: 1 },
          url: { type: "string", pattern: "^https://" },
          title: { type: "string" },
          retrievedAt: { type: "string", format: "date-time" },
          quote: { type: "string", minLength: 1, maxLength: 600 },
        },
      },
    },
  },
};

export function checkBrief(v: unknown): { ok: true; brief: ResearchBrief } | { ok: false; problems: Problem[] } {
  const problems = validate(briefSchema, v);
  return problems.length === 0 ? { ok: true, brief: v as ResearchBrief } : { ok: false, problems };
}

export function checkResult(v: unknown): { ok: true; result: ResearchResult } | { ok: false; problems: Problem[] } {
  const problems = validate(resultSchema, v);
  return problems.length === 0 ? { ok: true, result: v as ResearchResult } : { ok: false, problems };
}
