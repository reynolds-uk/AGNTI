// agnti-priv's real-file dependencies, run as an ordinary user in a temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, realDeps } from "../priv/agnti-priv.ts";
import { PrivError } from "../priv/paths.ts";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-real-"));
}

test("stat reports a file, a folder, a link and a missing path", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "file");
    writeFileSync(file, "x");
    const folder = join(dir, "folder");
    mkdirSync(folder);
    const link = join(dir, "link");
    symlinkSync(file, link);
    const deps = realDeps();
    const uid = process.getuid!();
    assert.deepEqual(
      { uid: deps.stat(file)!.uid, kind: deps.stat(file)!.kind },
      { uid, kind: "file" },
    );
    assert.deepEqual(
      { uid: deps.stat(folder)!.uid, kind: deps.stat(folder)!.kind },
      { uid, kind: "dir" },
    );
    assert.deepEqual(
      { uid: deps.stat(link)!.uid, kind: deps.stat(link)!.kind },
      { uid, kind: "link" },
    );
    assert.equal(deps.stat(join(dir, "missing")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("writeFile creates a file with the mode asked and refuses an existing one", () => {
  const dir = tempDir();
  try {
    const deps = realDeps();
    const path = join(dir, "note");
    deps.writeFile(path, "first", 0o640);
    assert.equal(readFileSync(path, "utf8"), "first");
    assert.equal(statSync(path).mode & 0o777, 0o640);
    assert.throws(() => deps.writeFile(path, "second", 0o600));
    assert.equal(readFileSync(path, "utf8"), "first");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readOwner returns null for a missing file and a marker, not the content, for this user's file", () => {
  const dir = tempDir();
  try {
    const deps = realDeps();
    assert.equal(deps.readOwner(join(dir, "missing")), null);
    // Only root-owned notes count; as an ordinary user this file is owned by someone else.
    const path = join(dir, "owner");
    writeFileSync(path, "the owner note", { mode: 0o600 });
    chmodSync(path, 0o600);
    const got = deps.readOwner(path);
    assert.equal(got, "\0not-root-owned");
    assert.ok(!String(got).includes("the owner note"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("removeFile removes a file and leaves a folder alone", () => {
  const dir = tempDir();
  try {
    const deps = realDeps();
    const file = join(dir, "file");
    writeFileSync(file, "x");
    const folder = join(dir, "folder");
    mkdirSync(folder);
    deps.removeFile(file);
    assert.throws(() => statSync(file));
    deps.removeFile(folder);
    assert.equal(statSync(folder).isDirectory(), true);
    deps.removeFile(join(dir, "missing"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("writeEnvFile then readEnvFile round-trips AGNTI_ names and refuses a file whose mode is not 600", () => {
  const dir = tempDir();
  try {
    const deps = realDeps();
    const path = join(dir, "job.env");
    const vars = { AGNTI_ALPHA: "a=b c", AGNTI_GATEWAY_KEY: "k=1 2" };
    deps.writeEnvFile(path, vars);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(deps.readEnvFile(path), vars);
    const loose = join(dir, "loose.env");
    writeFileSync(loose, "AGNTI_OK=1\n", { mode: 0o644 });
    chmodSync(loose, 0o644);
    assert.throws(() => deps.readEnvFile(loose));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("loadConfig refuses a config that is not root-owned", () => {
  const dir = tempDir();
  try {
    const etc = join(dir, "etc");
    mkdirSync(etc);
    const path = join(etc, "config.json");
    writeFileSync(path, "{}", { mode: 0o644 });
    // This test runs as an ordinary user, so the config and its folder are not root-owned.
    assert.throws(
      () => loadConfig(path),
      (e: unknown) => e instanceof PrivError && e.code === "bad-config" && /root-owned/.test(e.message),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stat: only 'no such file' is missing; a refused lstat is 'refused', other errors 'other', each with its code (patch i)", { skip: process.getuid?.() === 0 ? "root is never refused here" : false }, () => {
  // EPERM, as macOS gives root for some of its own folders, cannot be made here without root. EACCES can: a path
  // inside a folder with no search permission. ENOTDIR: a path under a file.
  const dir = tempDir();
  const shut = join(dir, "shut");
  mkdirSync(shut);
  mkdirSync(join(shut, "inside"));
  writeFileSync(join(dir, "file"), "x");
  chmodSync(shut, 0o000);
  try {
    const deps = realDeps();
    assert.deepEqual(deps.stat(join(shut, "inside")), { uid: -1, mode: 0, kind: "refused", error: "EACCES" });
    assert.deepEqual(deps.stat(join(dir, "file", "below")), { uid: -1, mode: 0, kind: "other", error: "ENOTDIR" });
    assert.equal(deps.stat(join(dir, "missing")), null);
  } finally {
    chmodSync(shut, 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
});
