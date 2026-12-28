// A project's page reads at the reading width on a desk, like its loading,
// error and not-found states: its Page is never drawn wide.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("a project's page draws every Page at the reading width", () => {
  const page = source("project-page.tsx");
  const tags = [...page.matchAll(/<Page(?=[\s/>])[^>]*>/gs)].map((match) => match[0]);
  assert.ok(tags.length > 0, "expected to find a Page in project-page.tsx");
  const wide = tags.filter((tag) => /\swide(?=[\s/>])/.test(tag));
  assert.deepEqual(wide, [], `Page drawn wide:\n${wide.join("\n")}`);
});
