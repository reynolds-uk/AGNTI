import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  checkDataFolderMode,
  checkDataFolderOutsideGit,
  checkDataFolderParent,
  checkNodeModules,
  checkNodeVersion,
  checkPortFree,
  checkWebBuild,
} from "../../doctor.mjs";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-doctor-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("node version check: ok and problem", () => {
  assert.equal(checkNodeVersion("22.18.0", ">=22.18").ok, true);
  assert.equal(checkNodeVersion("22.18.0").ok, true);
  assert.equal(checkNodeVersion("20.0.0", ">=22.18").ok, false);
});

test("node_modules check: ok and problem", (t) => {
  const dir = tempDir(t);
  const modules = join(dir, "node_modules");
  assert.equal(checkNodeModules(modules).ok, false);
  mkdirSync(modules);
  assert.equal(checkNodeModules(modules).ok, true);
});

test("web build check: ok and problem", (t) => {
  const dir = tempDir(t);
  const indexPath = join(dir, "dist", "index.html");
  assert.equal(checkWebBuild(indexPath).ok, false);
  mkdirSync(join(dir, "dist"));
  writeFileSync(indexPath, "<!doctype html>");
  assert.equal(checkWebBuild(indexPath).ok, true);
});

test("data folder outside git check: ok and problem", (t) => {
  const dir = tempDir(t);
  const outside = join(dir, "data");
  mkdirSync(outside);
  assert.equal(checkDataFolderOutsideGit(outside).ok, true);

  const repo = join(dir, "repo");
  mkdirSync(repo);
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo, stdio: "ignore" });
  } catch {
    mkdirSync(join(repo, ".git"));
  }
  const inside = join(repo, "data");
  mkdirSync(inside);
  assert.equal(checkDataFolderOutsideGit(inside).ok, false);
});

test("data folder parent check: ok and problem", (t) => {
  const dir = tempDir(t);
  const existing = join(dir, "data");
  mkdirSync(existing);
  assert.equal(checkDataFolderParent(existing).ok, true);
  assert.equal(checkDataFolderParent(join(dir, "new-data")).ok, true);
  assert.equal(checkDataFolderParent(join(dir, "missing", "data")).ok, false);
});

test("data folder mode check: ok and problem", (t) => {
  const dir = tempDir(t);
  const data = join(dir, "data");
  mkdirSync(data);
  chmodSync(data, 0o700);
  assert.equal(checkDataFolderMode(data).ok, true);
  chmodSync(data, 0o755);
  assert.equal(checkDataFolderMode(data).ok, false);
  assert.equal(checkDataFolderMode(join(dir, "not-yet")).ok, true);
});

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

test("port check: ok and problem", async () => {
  const port = await freePort();
  const free = await checkPortFree(port);
  assert.equal(free.ok, true);

  const holder = createServer();
  await new Promise((resolveListen, reject) => {
    holder.once("error", reject);
    holder.listen(0, "127.0.0.1", resolveListen);
  });
  const heldPort = holder.address().port;
  try {
    const held = await checkPortFree(heldPort);
    assert.equal(held.ok, false);
  } finally {
    await new Promise((resolveClose) => holder.close(resolveClose));
  }
});
