import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS } from "../src/settings/registry.ts";

const CAPITAL_WORD = /^[A-Z]{2,}$/;

function labelProblems(label: unknown): string[] {
  const problems: string[] = [];
  if (typeof label !== "string") return ["label is not text"];
  if (label !== label.trim()) problems.push("has leading or trailing space");
  if (label.includes("\n")) problems.push("is not on one line");
  if (label.length < 2 || label.length > 40) {
    problems.push(`has length ${label.length}, outside 2 to 40`);
  }
  if (!/^[A-Z]/.test(label)) problems.push("does not start with a capital letter");
  if (label.includes("_")) problems.push("contains an underscore");
  if (/^AGNTI/i.test(label)) problems.push("starts with AGNTI");
  for (const word of label.trim().split(/\s+/)) {
    const bare = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (bare.length > 1 && CAPITAL_WORD.test(bare) && bare !== "ID") {
      problems.push(`has a word in all capitals (${bare})`);
    }
  }
  return problems;
}

test("every registry entry has a plain label of 2 to 40 characters in sentence case", () => {
  const failures: string[] = [];
  for (const setting of SETTINGS) {
    const problems = labelProblems(setting.label);
    if (problems.length > 0) failures.push(`${setting.name}: ${problems.join("; ")}`);
  }
  assert.deepEqual(
    failures,
    [],
    `Settings that break the label rule:\n${failures.join("\n")}`,
  );
});

test("no two settings have the same label", () => {
  const seen = new Map<string, string[]>();
  for (const setting of SETTINGS) {
    const list = seen.get(setting.label) ?? [];
    list.push(setting.name);
    seen.set(setting.label, list);
  }
  const duplicates = [...seen.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([label, names]) => `${label}: ${names.join(", ")}`);
  assert.deepEqual(duplicates, [], `Duplicate setting labels:\n${duplicates.join("\n")}`);
});

test("labels are not the variable names", () => {
  for (const setting of SETTINGS) {
    assert.notEqual(setting.label, setting.name, setting.name);
    assert.equal(setting.label.toUpperCase().includes("AGNTI"), false, setting.name);
    assert.equal(setting.label.includes("_"), false, setting.name);
  }
});
