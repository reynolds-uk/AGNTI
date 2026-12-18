import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const EXAMPLE = fileURLToPath(new URL("../../../deploy/record/record.env.example", import.meta.url));

function namesReadByServer(): Set<string> {
  const names = new Set<string>();
  for (const entry of readdirSync(SRC, { recursive: true })) {
    if (typeof entry !== "string" || !entry.endsWith(".ts")) continue;
    const text = readFileSync(join(SRC, entry), "utf8");
    for (const match of text.matchAll(/AGNTI_[A-Z0-9_]+/g)) names.add(match[0]);
  }
  return names;
}

function namesInExample(): Set<string> {
  const names = new Set<string>();
  const text = readFileSync(EXAMPLE, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=/.exec(line);
    if (match) names.add(match[1]);
  }
  return names;
}

test("the example file lists every AGNTI setting the server reads", () => {
  const read = namesReadByServer();
  const example = namesInExample();
  const missing = [...read].filter((name) => !example.has(name)).sort();
  assert.deepEqual(missing, [], `missing from deploy/record/record.env.example: ${missing.join(", ")}`);
});

test("the example file lists no AGNTI setting the server does not read", () => {
  const read = namesReadByServer();
  const example = namesInExample();
  const stale = [...example].filter((name) => !read.has(name)).sort();
  assert.deepEqual(stale, [], `stale in deploy/record/record.env.example: ${stale.join(", ")}`);
});
