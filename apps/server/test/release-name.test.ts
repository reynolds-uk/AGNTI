// T66-63: where an install's release name comes from. Each test has its own folder, so none
// depends on whether a VERSION file is at the repository's root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseName } from "../src/settings/release.ts";

type After = { after: (fn: () => void) => void };

/** A new folder, with a VERSION file holding the text when some is given. */
function folder(t: After, text?: string): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-release-name-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (text !== undefined) writeFileSync(join(root, "VERSION"), text);
  return root;
}

test("a well-formed setting beats the file, and one that is not is passed over", (t) => {
  const root = folder(t, "2026.12.28\n");
  assert.equal(releaseName({ AGNTI_RELEASE: "my-build_1.0" }, root), "my-build_1.0");
  assert.equal(releaseName({ AGNTI_RELEASE: "a".repeat(40) }, root), "a".repeat(40));
  for (const bad of ["", " ", "my build", "a/b", "a".repeat(41), "1.0\n"]) {
    assert.equal(releaseName({ AGNTI_RELEASE: bad }, root), "2026.12.28", JSON.stringify(bad));
  }
});

test("the file alone gives the name", (t) => {
  assert.equal(releaseName({}, folder(t, "v2026.12.28-rc_1")), "v2026.12.28-rc_1");
});

test("a file ending in a new line, or a carriage return and a new line, gives the same name", (t) => {
  assert.equal(releaseName({}, folder(t, "2026.12.28\n")), "2026.12.28");
  assert.equal(releaseName({}, folder(t, "2026.12.28\r\n")), "2026.12.28");
  assert.equal(releaseName({}, folder(t, "2026.12.28\nmade on the 28th\n")), "2026.12.28");
});

test("an empty file, or one whose first line is empty, counts as not there", (t) => {
  assert.equal(releaseName({}, folder(t, "")), null);
  assert.equal(releaseName({}, folder(t, "\n2026.12.28\n")), null);
});

test("a name of 40 characters is taken and one of 41 is not", (t) => {
  assert.equal(releaseName({}, folder(t, `${"v".repeat(40)}\n`)), "v".repeat(40));
  assert.equal(releaseName({}, folder(t, `${"v".repeat(41)}\n`)), null);
});

test("a name with a space is not taken", (t) => {
  assert.equal(releaseName({}, folder(t, "release 1\n")), null);
  assert.equal(releaseName({}, folder(t, " 1.0\n")), null);
});

test("a name with a slash is not taken", (t) => {
  assert.equal(releaseName({}, folder(t, "release/1.0\n")), null);
});

test("a file of 64 bytes is read and one of 65 is not", (t) => {
  assert.equal(releaseName({}, folder(t, `1.0\n${"x".repeat(60)}`)), "1.0");
  assert.equal(releaseName({}, folder(t, `1.0\n${"x".repeat(61)}`)), null);
});

test("a link to a good file is refused", (t) => {
  const root = folder(t);
  writeFileSync(join(root, "good"), "2026.12.28\n");
  symlinkSync(join(root, "good"), join(root, "VERSION"));
  assert.equal(releaseName({}, root), null);
  assert.equal(releaseName({ AGNTI_RELEASE: "1.0" }, root), "1.0");
});

test("a folder named VERSION counts as not there", (t) => {
  const root = folder(t);
  mkdirSync(join(root, "VERSION"));
  assert.equal(releaseName({}, root), null);
});

test("no file, or no folder to look in, gives nothing and writes nothing", (t) => {
  const root = folder(t);
  assert.equal(releaseName({}, root), null);
  assert.deepEqual(readdirSync(root), []);
  assert.equal(releaseName({}, join(root, "missing")), null);
  assert.equal(releaseName({}, undefined as never), null);
  assert.equal(releaseName(null as never, root), null);
});
