// T82-01: the pack format's one optional key that says the files are notes from another tool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPack } from "../src/pack.ts";

function pack(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    packVersion: 1,
    name: "Notes",
    life: "personal",
    confidential: false,
    ...extra,
    files: [{ path: "notes.md", kind: "note" }],
  };
}

test("a pack may say its files are notes", () => {
  const result = checkPack(pack({ readAs: "notes" }));
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.pack.readAs, "notes");
});

test("a pack without the key is still a good pack", () => {
  const result = checkPack(pack());
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.pack.readAs, undefined);
});

test("any other value is refused, once, in plain words", () => {
  for (const bad of ["words", "", "Notes", true, 1, null, ["notes"], {}]) {
    const result = checkPack(pack({ readAs: bad }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.deepEqual(result.errors, ['readAs must be "notes" or "paragraphs"']);
  }
});
