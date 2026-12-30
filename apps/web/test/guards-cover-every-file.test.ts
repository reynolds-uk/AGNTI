// Every screen file is read by a thumb test and by a keyboard test. A new
// screen file that no guard reads fails here, naming the file.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const TEST_DIR = fileURLToPath(new URL(".", import.meta.url));
const NOT_GUARDED = new Set(["ui.tsx", "overlays.tsx", "main.tsx"]);

const KNOWN_EXCEPTIONS = [
  // Sign-in code is changed only by a reviewer, never in a task like this one.
  "screens/SignIn.tsx",
  // Passkey set-up is sign-in code, changed only by a reviewer.
  "passkey-setup.tsx",
  // The links in the words of a mail stand in their sentence, as in an answer. It has nothing else to press.
  "mail-text.tsx",
];

function screenFiles(dir: string = SRC): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "gallery") continue;
      out.push(...screenFiles(join(dir, entry.name)));
      continue;
    }
    if (!entry.name.endsWith(".tsx")) continue;
    const rel = relative(SRC, join(dir, entry.name)).split(sep).join("/");
    if (NOT_GUARDED.has(rel)) continue;
    out.push(rel);
  }
  return out;
}

function guardTexts(prefix: string): string[] {
  return readdirSync(TEST_DIR)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".test.ts"))
    .map((name) => readFileSync(join(TEST_DIR, name), "utf8"));
}

function withoutGuard(files: string[], guards: string[]): string[] {
  return files.filter((file) => !guards.some((text) => (
    text.includes(`"${file}"`) || text.includes(`'${file}'`) || text.includes(`\`${file}\``)
  )));
}

test("every screen file is read by a thumb test and a keyboard test", () => {
  const files = screenFiles().sort();
  for (const file of KNOWN_EXCEPTIONS) {
    assert.ok(files.includes(file), `known exception no longer exists: ${file}`);
  }
  const exceptions = new Set(KNOWN_EXCEPTIONS);
  const checked = files.filter((file) => !exceptions.has(file));
  assert.ok(checked.length > 0, "expected to find screen files to check");

  const thumb = withoutGuard(checked, guardTexts("thumb-"));
  assert.equal(thumb.length, 0, `Screen files read by no thumb test:\n${thumb.join("\n")}`);

  const keys = withoutGuard(checked, guardTexts("keys-"));
  assert.equal(keys.length, 0, `Screen files read by no keyboard test:\n${keys.join("\n")}`);
});
