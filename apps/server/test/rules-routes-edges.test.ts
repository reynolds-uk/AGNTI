import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { rulesBody } from "../src/http/rules-routes.ts";

type Body = { set: boolean; rules: object[]; errors: string[] };

test("rulesBody edge cases", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "rules-edges-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  function write(name: string, contents: string): string {
    const path = join(folder, name);
    writeFileSync(path, contents);
    return path;
  }

  function body(file: string | null): Body {
    return rulesBody(file).body as Body;
  }

  await t.test("empty file parses with no rules", () => {
    assert.deepEqual(body(write("empty.md", "")), {
      set: true,
      rules: [],
      errors: [],
    });
  });

  await t.test("whitespace-only file parses with no rules", () => {
    assert.deepEqual(body(write("whitespace.md", " \t\n  \n")), {
      set: true,
      rules: [],
      errors: [],
    });
  });

  await t.test("file at exactly 16 KB is accepted", () => {
    const result = body(write("exact.md", "#" + "a".repeat(16383)));
    assert.deepEqual(result.errors, []);
  });

  await t.test("file one byte over 16 KB is rejected", () => {
    assert.deepEqual(body(write("over.md", "#" + "a".repeat(16384))), {
      set: true,
      rules: [],
      errors: ["the rules file is over 16 KB"],
    });
  });

  await t.test("multibyte text over 16 KB by bytes is rejected", () => {
    const result = body(write("emoji.md", "🎉".repeat(5000)));
    assert.deepEqual(result.errors, ["the rules file is over 16 KB"]);
  });

  await t.test("a directory path cannot be read", () => {
    assert.deepEqual(body(folder), {
      set: true,
      rules: [],
      errors: ["the rules file cannot be read"],
    });
  });

  await t.test("an empty path cannot be read", () => {
    const result = body("");
    assert.deepEqual(result.errors, ["the rules file cannot be read"]);
  });

  await t.test("comment lines are ignored around a rule", () => {
    const result = body(
      write("comment.md", "# a note\nResearch jobs under £2 use alpha-1"),
    );
    assert.deepEqual(result.rules, [
      { lane: "research", maxPence: 200, model: "alpha-1" },
    ]);
  });

  await t.test("repeated identical rules are all kept", () => {
    const result = body(
      write(
        "repeat.md",
        "Research jobs under £2 use alpha-1\nResearch jobs under £2 use alpha-1",
      ),
    );
    assert.equal(result.rules.length, 2);
  });

  await t.test("rules stay in file order", () => {
    const result = body(
      write(
        "order.md",
        "Build jobs use beta-2\nResearch jobs under £2 use alpha-1",
      ),
    );
    assert.deepEqual(result.rules, [
      { lane: "build", maxPence: null, model: "beta-2" },
      { lane: "research", maxPence: 200, model: "alpha-1" },
    ]);
  });

  await t.test("blank lines around a rule produce no errors", () => {
    const result = body(
      write("blank.md", "\n\nResearch jobs under £2 use alpha-1\n\n"),
    );
    assert.deepEqual(result.errors, []);
  });

  await t.test("quotes, emoji and non-English letters stay in the error", () => {
    const result = body(write("special.md", '"quoted" 🎉 и заметки'));
    assert.equal(
      result.errors[0],
      'line 1: "quoted" 🎉 и заметки is not a rule I understand.',
    );
  });

  await t.test("the same call twice gives the same answer", () => {
    const path = write("same.md", "Research jobs under £2 use alpha-1");
    assert.deepEqual(rulesBody(path), rulesBody(path));
  });
});
