import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS } from "../src/settings/registry.ts";

const MAX_WORDS = 18;
const FORBIDDEN_WORDS = [
  "param", "config", "env", "flag", "toggle", "boolean",
  "string", "endpoint", "payload", "daemon", "TTL",
];
const UNIT_WORDS: Record<string, RegExp> = {
  ms: /\b(?:milliseconds?|ms)\b/i,
  tokens: /\btokens?\b/i,
  words: /\bwords?\b/i,
  jobs: /\bjobs?\b/i,
  seconds: /\bseconds?\b/i,
  port: /\bport\b/i,
};

function unitPattern(setting: (typeof SETTINGS)[number]): RegExp | null {
  if (setting.unit !== null) return UNIT_WORDS[setting.unit] ?? null;
  if (setting.name === "AGNTI_PORT") return UNIT_WORDS.port;
  return null;
}

function plainWordProblems(setting: (typeof SETTINGS)[number]): string[] {
  const problems: string[] = [];
  const what = setting.what;
  if (typeof what !== "string") return ["description is not text"];
  if (what !== what.trim()) problems.push("has leading or trailing space");
  if (what.includes("\n")) problems.push("is not on one line");

  const words = what.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length > MAX_WORDS) {
    problems.push(`has ${words.length} words, over ${MAX_WORDS}`);
  }
  if (!/^[A-Z]/.test(what)) problems.push("does not start with a capital letter");
  if (!what.endsWith(".")) problems.push("does not end with a full stop");
  const beforeStop = what.endsWith(".") ? what.slice(0, -1) : what;
  if (/[.!?]/.test(beforeStop)) problems.push("is not one sentence");

  for (const word of FORBIDDEN_WORDS) {
    if (new RegExp(`\\b${word}\\b`, "i").test(what)) {
      problems.push(`uses the word "${word}"`);
    }
  }

  if (setting.type === "number") {
    const pattern = unitPattern(setting);
    if (pattern === null || !pattern.test(what)) {
      problems.push("a number setting does not say its unit");
    }
  }

  if (setting.secret && /\b(?:key|token|secret|password|passcode|value|code)\b/i.test(what)) {
    problems.push("a secret setting description hints at its value");
  }

  return problems;
}

test("every registry description is one plain sentence of at most 18 words", () => {
  const failures: string[] = [];
  for (const setting of SETTINGS) {
    const problems = plainWordProblems(setting);
    if (problems.length > 0) failures.push(`${setting.name}: ${problems.join("; ")}`);
  }
  assert.deepEqual(
    failures,
    [],
    `Settings that break the plain-words rule:\n${failures.join("\n")}`,
  );
});
