import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { rulesBody } from "../src/http/rules-routes.ts";

test("rulesBody", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "rules-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  const bodies: object[] = [];
  function call(file: string | null): { status: number; body: object } {
    const result = rulesBody(file);
    bodies.push(result.body);
    return result;
  }

  await t.test("no file set", () => {
    const result = call(null);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { set: false, rules: [], errors: [] });
  });

  await t.test("missing file", () => {
    const result = call(join(folder, "missing.md"));
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: true,
      rules: [],
      errors: ["the rules file cannot be read"],
    });
  });

  await t.test("file over 16 KB", () => {
    const file = join(folder, "large.md");
    writeFileSync(file, "x".repeat(17 * 1024));
    const result = call(file);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: true,
      rules: [],
      errors: ["the rules file is over 16 KB"],
    });
  });

  await t.test("two good sentences", () => {
    const file = join(folder, "good.md");
    writeFileSync(
      file,
      "research jobs use model-a\nbuild jobs under £5 use model-b.\n",
    );
    const result = call(file);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: true,
      rules: [
        { lane: "research", maxPence: null, model: "model-a" },
        { lane: "build", maxPence: 500, model: "model-b" },
      ],
      errors: [],
    });
  });

  await t.test("one bad sentence", () => {
    const file = join(folder, "bad.md");
    writeFileSync(file, "please use the good model\n");
    const result = call(file);
    assert.equal(result.status, 200);
    const body = result.body as { set: boolean; rules: unknown[]; errors: string[] };
    assert.equal(body.set, true);
    assert.deepEqual(body.rules, []);
    assert.equal(body.errors.length, 1);
    assert.match(body.errors[0], /^line 1: /);
  });

  await t.test("no body contains the folder path", () => {
    for (const body of bodies) {
      assert.equal(JSON.stringify(body).includes(folder), false);
    }
  });
});
