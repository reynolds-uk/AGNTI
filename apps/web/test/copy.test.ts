// One copy helper: works, fails, no clipboard, empty text, and the right words in one place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

// Loaded at run time so the test stays free of installed packages in the static import graph.
const {
  COPIED_LABEL,
  COPY_DONE_MS,
  COPY_FAILED_LABEL,
  COPY_FAIL_MS,
  COPY_LABEL,
  copyAnnouncement,
  copyLabel,
  copyText,
} = await import("../src/copy.ts");

async function withClipboard<T>(value: unknown, run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
  try {
    return await run();
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
}

test("copyText writes the text and answers true when the clipboard works", async () => {
  let written: string | null = null;
  const ok = await withClipboard(
    { clipboard: { writeText: async (text: string) => { written = text; } } },
    () => copyText("Keep this line exactly.\nAnd this one."),
  );
  assert.equal(ok, true);
  assert.equal(written, "Keep this line exactly.\nAnd this one.");
});

test("copyText answers false when the browser refuses the clipboard", async () => {
  const ok = await withClipboard(
    { clipboard: { writeText: async () => { throw new Error("Not allowed"); } } },
    () => copyText("Keep this line."),
  );
  assert.equal(ok, false);
});

test("copyText answers false when there is no clipboard at all", async () => {
  for (const navigatorValue of [undefined, { clipboard: undefined }, {}]) {
    const ok = await withClipboard(navigatorValue, () => copyText("Keep this line."));
    assert.equal(ok, false, String(navigatorValue));
  }
});

test("an empty text is not copied and answers that it did not work", async () => {
  let calls = 0;
  const ok = await withClipboard(
    { clipboard: { writeText: async () => { calls++; } } },
    () => copyText(""),
  );
  assert.equal(ok, false);
  assert.equal(calls, 0);
});

test("the button says Copied for two seconds and Could not copy for four seconds", () => {
  assert.equal(COPY_LABEL, "Copy");
  assert.equal(COPIED_LABEL, "Copied");
  assert.equal(COPY_FAILED_LABEL, "Could not copy");
  assert.equal(COPY_DONE_MS, 2000);
  assert.equal(COPY_FAIL_MS, 4000);
  assert.equal(copyLabel("idle"), "Copy");
  assert.equal(copyLabel("copied"), "Copied");
  assert.equal(copyLabel("failed"), "Could not copy");
  assert.equal(copyLabel("idle", "Copy diagnostics"), "Copy diagnostics");
  assert.equal(copyAnnouncement("idle"), "");
  assert.equal(copyAnnouncement("copied"), "Copied.");
  assert.equal(copyAnnouncement("failed"), "Could not copy.");
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

test("only copy.ts names navigator.clipboard", () => {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const offenders = sourceFiles(src)
    .filter((file) => relative(src, file) !== "copy.ts")
    .filter((file) => readFileSync(file, "utf8").includes("navigator.clipboard"))
    .map((file) => relative(src, file));
  assert.deepEqual(offenders, []);
});
