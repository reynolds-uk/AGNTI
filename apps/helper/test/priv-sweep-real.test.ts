// The sweep and the job's start, run for real: the system's own find and lstat on a real folder tree, and real
// processes. Strategy, 17th December 16:35: the fake machine hid all three faults P3's first real run found, so these
// tests use no stand-in. Review's fault 3 tests 1 to 3 run here. Everything here is owned by the user running the
// tests; the invented layout copies macOS's shape (<folders>/zz/<base> with 0, T and C).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkOwnFolders, ownPaths, sweepArgs } from "../priv/core.ts";
import { realDeps } from "../priv/agnti-priv.ts";
import type { PrivConfig } from "../priv/paths.ts";

const FIND = "/usr/bin/find";
const uid = process.getuid!();
const gid = process.getgid!();
const asRoot = uid === 0;

function tree() {
  const top = mkdtempSync(join(tmpdir(), "agnti-sweep-"));
  const mk = (p: string, mode = 0o700) => { mkdirSync(join(top, p), { recursive: true }); chmodSync(join(top, p), mode); return join(top, p); };
  const file = (p: string) => { writeFileSync(join(top, p), "x"); return join(top, p); };
  mk("folders", 0o755); mk("folders/zz", 0o755);
  const base = mk("folders/zz/abc123def456");
  mk("folders/zz/abc123def456/0"); mk("folders/zz/abc123def456/0/protected/inside");
  mk("folders/zz/abc123def456/T"); mk("folders/zz/abc123def456/C");
  mk("jobs/job-1/work", 0o755); file("jobs/job-1/work/now.txt");   // this job: never counted
  mk("jobs/job-0/work", 0o755); file("jobs/job-0/work/old.txt");   // an earlier job's work/ that stop left behind
  const leftInT = file("folders/zz/abc123def456/T/left.txt");
  const leftInC = file("folders/zz/abc123def456/C/cache.bin");
  const config = {
    // T is also its own sweep root, as in Review's 16:20 list
    sweepRoots: [join(top, "folders"), join(top, "jobs"), join(base, "T")],
    sweepPrune: [join(base, "0/protected")],
  } as unknown as PrivConfig;
  return { top, base, config, jobDir: join(top, "jobs/job-1"), leftInT, leftInC };
}

function sweep(args: string[]) {
  const r = spawnSync(FIND, args, { encoding: "utf8" });
  return { code: r.status, found: [...new Set(r.stdout.split("\n").filter(Boolean))].sort(), err: r.stderr };
}

// On the real machine these are root's, so find -user never lists them; here they are the test user's.
const rootsHere = (top: string) => [join(top, "folders"), join(top, "folders/zz"), join(top, "jobs")];

test("Review's test 1, real find: the four own folders are not listed; files the user owns inside T and C are; this job is not; an earlier job's work/ is", () => {
  const t = tree();
  try {
    chmodSync(join(t.base, "0/protected"), 0o000);
    const r = sweep(sweepArgs(t.config, uid, t.jobDir, ownPaths(t.base)));
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.found, [
      ...rootsHere(t.top),
      join(t.top, "jobs/job-0"), join(t.top, "jobs/job-0/work"), join(t.top, "jobs/job-0/work/old.txt"),
      t.leftInT, t.leftInC,
    ].sort());
    for (const f of ownPaths(t.base)) assert.ok(!r.found.includes(f), `own folder listed: ${f}`);
    assert.ok(!r.found.some((f) => f.startsWith(t.jobDir)), "this job's folder is never counted");
  } finally {
    chmodSync(join(t.base, "0/protected"), 0o700);
    rmSync(t.top, { recursive: true, force: true });
  }
});

test("real find: a file where an own folder should be is listed, not passed over", () => {
  const t = tree();
  try {
    rmSync(join(t.base, "C"), { recursive: true });
    writeFileSync(join(t.base, "C"), "not a folder");
    const r = sweep(sweepArgs(t.config, uid, t.jobDir, ownPaths(t.base)));
    assert.ok(r.found.includes(join(t.base, "C")), r.found.join("\n"));
  } finally {
    rmSync(t.top, { recursive: true, force: true });
  }
});

test("real find: a folder the sweep cannot enter fails it without the prune and passes with it", { skip: asRoot ? "root can enter any folder here" : false }, () => {
  const t = tree();
  try {
    chmodSync(join(t.base, "0/protected"), 0o000);
    const without = sweep(sweepArgs({ ...t.config, sweepPrune: [] } as PrivConfig, uid, t.jobDir, ownPaths(t.base)));
    assert.notEqual(without.code, 0, "find cannot enter the folder, so the sweep fails");
    const withPrune = sweep(sweepArgs(t.config, uid, t.jobDir, ownPaths(t.base)));
    assert.equal(withPrune.code, 0, withPrune.err);
    assert.ok(withPrune.found.includes(t.leftInT), "the prune hides nothing else");
  } finally {
    chmodSync(join(t.base, "0/protected"), 0o700);
    rmSync(t.top, { recursive: true, force: true });
  }
});

test("real find: once stop has removed work/ and nothing is left in T or C, only folders root owns on the real machine remain", () => {
  const t = tree();
  try {
    rmSync(join(t.top, "jobs/job-0/work"), { recursive: true });
    rmSync(t.leftInT); rmSync(t.leftInC);
    const r = sweep(sweepArgs(t.config, uid, t.jobDir, ownPaths(t.base)));
    assert.equal(r.code, 0, r.err);
    // job-0 is made by agnti-priv as root on the real machine; here it is the test user's
    assert.deepEqual(r.found, [...rootsHere(t.top), join(t.top, "jobs/job-0")].sort());
  } finally {
    rmSync(t.top, { recursive: true, force: true });
  }
});

test("Review's tests 2 and 3, real lstat: the four folders pass, 755 too; a link in place of T, group or other write, or another uid does not", () => {
  const t = tree();
  const d = realDeps();
  const parentUid = statSync(join(t.top, "folders/zz")).uid;   // root's on the real machine; the test user's here
  try {
    assert.deepEqual(checkOwnFolders(d, uid, t.base, parentUid), []);
    assert.ok(checkOwnFolders(d, uid + 1, t.base, parentUid).some((p) => /not owned by the job user/.test(p)), "another uid");
    assert.ok(checkOwnFolders(d, uid, t.base, parentUid + 1).some((p) => /parent is not root's/.test(p)), "parent");

    chmodSync(t.base, 0o755);
    assert.deepEqual(checkOwnFolders(d, uid, t.base, parentUid), [], "755 is fine (M-d1): others may read, not write");
    chmodSync(t.base, 0o775);
    assert.ok(checkOwnFolders(d, uid, t.base, parentUid).some((p) => /abc123def456: mode 775 lets others write/.test(p)), "group write");
    chmodSync(t.base, 0o757);
    assert.ok(checkOwnFolders(d, uid, t.base, parentUid).some((p) => /abc123def456: mode 757 lets others write/.test(p)), "other write");
    chmodSync(t.base, 0o700);

    renameSync(join(t.base, "T"), join(t.top, "T-moved"));
    symlinkSync(join(t.top, "T-moved"), join(t.base, "T"));
    assert.ok(checkOwnFolders(d, uid, t.base, parentUid).some((p) => /T: not a folder \(link\)/.test(p)), "planted link");
  } finally {
    rmSync(t.top, { recursive: true, force: true });
  }
});

test("real process: the job starts in the folder it is given (spawnAs), not in the caller's", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-cwd-"));
  try {
    const work = join(dir, "work");
    mkdirSync(work);
    const r = await realDeps().spawnAs(uid, gid, work, "/bin/sh", ["-c", "pwd > here.txt"], { PATH: "/usr/bin:/bin" }, 5000);
    assert.equal(r.code, 0);
    assert.equal(readFileSync(join(work, "here.txt"), "utf8").trim(), execFileSync("/bin/sh", ["-c", "cd \"$1\" && pwd -P", "_", work], { encoding: "utf8" }).trim());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real process: runAs returns the program's output, from the folder it is given", async () => {
  const r = await realDeps().runAs(uid, gid, "/", "/bin/pwd", [], 5000);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "/");
});

test("X, the fifth own folder, real find and real lstat: passed over as an entry, a file inside it still listed; missing is fine; a link is not", () => {
  const t = tree();
  try {
    const x = join(t.base, "X");
    mkdirSync(x);
    chmodSync(x, 0o700);
    const inX = join(x, "left.bin");
    writeFileSync(inX, "x");
    chmodSync(join(t.base, "0/protected"), 0o000);
    const r = sweep(sweepArgs(t.config, uid, t.jobDir, ownPaths(t.base)));
    assert.equal(r.code, 0, r.err);
    assert.ok(!r.found.includes(x), "X itself is not listed");
    assert.ok(r.found.includes(inX), "a file the user owns inside X still counts");
    const d = realDeps();
    const parent = statSync(t.base.slice(0, t.base.lastIndexOf("/"))).uid;
    assert.deepEqual(checkOwnFolders(d, uid, t.base, parent), [], "X present and right");
    rmSync(x, { recursive: true, force: true });
    assert.deepEqual(checkOwnFolders(d, uid, t.base, parent), [], "X missing: not a problem");
    symlinkSync(tmpdir(), x);
    assert.ok(checkOwnFolders(d, uid, t.base, parent).some((p) => p.includes(`${x}: not a folder (link)`)), "X as a link: refused");
    rmSync(x);
    mkdirSync(x);
    chmodSync(x, 0o777);
    assert.ok(checkOwnFolders(d, uid, t.base, parent).some((p) => p.includes(`${x}: mode 777`)), "X writable by others: refused");
  } finally {
    chmodSync(join(t.base, "0/protected"), 0o700);
    rmSync(t.top, { recursive: true, force: true });
  }
});
