import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url)),
  "utf8",
);

function bareWrapperClasses(): string[] {
  const start = source.indexOf("if (resolved.bare && entry)");
  assert.notEqual(start, -1, "expected the bare view branch");
  const branch = source.slice(start, source.indexOf("\n  }\n", start));
  const match = branch.match(/className=\{cx\(\s*"([^"]*)"/);
  assert.ok(match, "expected the bare wrapper's class list");
  return match[1].split(/\s+/).filter(Boolean);
}

test("the bare wrapper clips sideways without being a scroll container", () => {
  const classes = bareWrapperClasses();
  assert.ok(classes.includes("overflow-x-clip"));
});

test("the bare wrapper holds no hidden or vertical overflow", () => {
  const classes = bareWrapperClasses();
  for (const name of classes) {
    assert.notEqual(name, "overflow-hidden", "bare wrapper must not use overflow-hidden");
    assert.notEqual(name, "overflow-auto", "bare wrapper must not use overflow-auto");
    assert.ok(!name.startsWith("overflow-y-"), `bare wrapper must not use ${name}`);
  }
});
