import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellWord, wrappedCommand } from "../priv/command.ts";

const prefix = "NO_PROXY= no_proxy= exec ";

function withTempDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "priv-command-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("shellWord quotes plain words, empty strings and shell syntax", () => {
  const inputs = ["hello", "", "'", "$(touch x)", "`", ";", "\n", " "];
  withTempDir((dir) => {
    for (const input of inputs) {
      const result = shellWord(input);
      const out = execFileSync("/bin/sh", ["-c", "printf %s " + result], {
        encoding: "utf8",
        cwd: dir,
      });
      assert.strictEqual(out, input);
      assert.strictEqual(existsSync(join(dir, "x")), false);
    }
  });
});

test("shellWord refuses a NUL", () => {
  assert.throws(() => shellWord("a\0b"), /NUL/);
});

test("wrappedCommand prefixes the command and preserves words", () => {
  assert.ok(wrappedCommand(["node", "a b.js"]).startsWith(prefix));

  const cmd = wrappedCommand(["printf", "%s|", "a b", "c'd"]);
  assert.ok(cmd.startsWith(prefix));

  const out = execFileSync("/bin/sh", ["-c", cmd], { encoding: "utf8" });
  assert.strictEqual(out, "a b|c'd|");
});

test("wrappedCommand refuses an empty list", () => {
  assert.throws(() => wrappedCommand([]), /no command/);
});
