// The sample on its own page: the server says a project holds it, and one question comes before it goes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as words from "../src/sample-model.ts";
import { holdsSample } from "../src/sample-model.ts";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

test("only a plain yes from the server marks a project as the sample", () => {
  assert.equal(holdsSample({ project: {}, sample: true }), true);
  for (const reply of [null, undefined, [], "sample", {}, { sample: "true" }, { sample: 1 }, { sample: false }]) {
    assert.equal(holdsSample(reply), false, JSON.stringify(reply));
  }
});

test("taking the sample out asks first, says what stays, and never says deleted", () => {
  const sample = source("sample.tsx");
  assert.match(sample, /onClick=\{\(\) => setAsking\(true\)\}/);
  assert.match(sample, /<Dialog open=\{asking\}[\s\S]*onAction=\{\(\) => \{ void takeOut\(\); \}\}/);
  assert.match(words.SAMPLE_TAKE_OUT_BODY, /What you added yourself stays/);
  const all = Object.values(words).filter((value) => typeof value === "string").join(" ");
  assert.doesNotMatch(all, /delete|remove|!|command|packs\//i);
});

test("two quick taps load the sample once", () => {
  assert.match(source("sample.tsx"), /if \(busy\.current\) return;\s*busy\.current = true;/);
});

test("an unseen tooltip takes no room on a phone, so no page is wider than its screen", () => {
  assert.match(source("styles.css"), /@media \(hover: none\) \{ \.tooltip \{ display: none; \} \}/);
});
