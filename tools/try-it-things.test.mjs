// The try-it list: at most eight lines, and every quoted screen word is real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { thingsToTry } from "./try-it.mjs";

const WEB_SRC = fileURLToPath(new URL("../apps/web/src", import.meta.url));

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

function quotedScreenWords(lines) {
  const words = [];
  for (const line of lines) {
    const quoted = /"([^"]+)"/g;
    let match = quoted.exec(line);
    while (match !== null) {
      words.push(match[1]);
      match = quoted.exec(line);
    }
  }
  return words;
}

test("thingsToTry has at most eight lines and every quoted screen word is in the web app", () => {
  const lines = thingsToTry();
  assert.ok(Array.isArray(lines));
  assert.ok(lines.length > 0 && lines.length <= 8, `${lines.length} lines`);
  const source = sourceFiles(WEB_SRC).map((path) => readFileSync(path, "utf8"));
  const quoted = quotedScreenWords(lines);
  assert.ok(quoted.length > 0, "names words a person sees on screen");
  for (const word of quoted) {
    assert.ok(
      source.some((text) => text.includes(word)),
      `quoted screen word not found in apps/web/src: ${word}`,
    );
  }
  for (const line of lines) {
    assert.doesNotMatch(line, /\bsoon\b/i, `nothing promised for later: ${line}`);
  }
});
