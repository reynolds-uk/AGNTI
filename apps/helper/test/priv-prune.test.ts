// agnti-priv's sweepPrune (Review, 17th December, section 4), run against the fake machine. Invented users and paths only.
// The rule under test: a folder may be pruned only while root's own listing of it is refused, so pruning never hides
// anything the sweep could otherwise see. /private/tmp, which a job user can write to, must never pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeMac } from "./fake-mac.ts";
import type { FakeState } from "./fake-mac.ts";

type FakeFolders = FakeState["folders"];
import { sweepArgs, sweepFinished } from "../priv/core.ts";
import type { PrivConfig } from "../priv/paths.ts";

const DIR = "/srv/work/job-1";
const LS_DV = "/private/var/folders/zz/abc123/0/com.apple.LaunchServices.dv";
const VAULT = "/Users/example/Shared/Caches/com.example.vault";

const settings = {
  network: { allowedDomains: ["127.0.0.1:4320", "127.0.0.1:8888"], deniedDomains: [], allowLocalBinding: false },
  filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/opt/sandbox", "/opt/node"], allowWrite: [DIR], denyWrite: [] },
};
const input = JSON.stringify({ settings, env: {} });

async function refusedWith(p: Promise<{ code: number | null; stderr: string }>, code: string, text?: RegExp) {
  const r = await p;
  assert.equal(r.code, 10, r.stderr);
  assert.match(r.stderr, new RegExp(`^refused ${code}:`), r.stderr);
  if (text) assert.match(r.stderr, text);
}

test("check passes when every pruned folder is one root cannot list", async () => {
  const m = fakeMac({ folders: { [LS_DV]: "protected", [VAULT]: "protected" } }, { sweepPrune: [LS_DV, VAULT] });
  const r = await m.priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(m.calls.some((c) => c[0] === "/bin/ls" && c.at(-1) === LS_DV));
});

test("check refuses a pruned folder root can list: /private/tmp/x, which a job user could write to", async () => {
  const m = fakeMac({ folders: { "/private/tmp/x": "listable" } }, { sweepPrune: ["/private/tmp/x"] });
  await refusedWith(m.priv(["check"], undefined), "bad-prune", /root can list it/);
});

test("check refuses a pruned folder that is a link, or whose listing fails for another reason", async () => {
  await refusedWith(fakeMac({ folders: { [LS_DV]: "link" } }, { sweepPrune: [LS_DV] }).priv(["check"], undefined), "bad-prune", /not a folder/);
  const m = fakeMac({ folders: { [LS_DV]: "protected" }, broken: "/bin/ls" }, { sweepPrune: [LS_DV] });
  await refusedWith(m.priv(["check"], undefined), "bad-prune", /could not tell/);
});

test("stop gives find each pruned folder as -path … -prune before the owner test, and verifies when clean", async () => {
  const m = fakeMac({ folders: { [LS_DV]: "protected", [VAULT]: "protected" } }, { sweepPrune: [LS_DV, VAULT] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 0, r.stderr);
  const find = m.calls.find((c) => c[0] === "/usr/bin/find")!;
  const a = find.slice(1);
  const open = a.indexOf("(");
  assert.deepEqual(a.slice(open, a.indexOf("-prune") + 2), ["(", "-path", LS_DV, "-o", "-path", VAULT, ")", "-prune", "-o"]);
  assert.ok(open < a.indexOf("-user"), "the prune comes before the owner test");
  assert.ok(a.indexOf("-xdev") < open);
});

test("stop is not verified when a pruned folder has become listable, even if find finds nothing", async () => {
  const m = fakeMac({ folders: { [LS_DV]: "protected" } }, { sweepPrune: [LS_DV] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  m.state.folders[LS_DV] = "listable";
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.points.filesOutside, false);
  assert.match(report.left.join(" "), /root can list it/);
});

test("a file the job user left outside its job is still found with pruning on", async () => {
  const m = fakeMac({ folders: { [LS_DV]: "protected" }, filesOutside: { 601: ["/private/tmp/left-behind"] } }, { sweepPrune: [LS_DV] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3);
  assert.match(JSON.parse(r.stdout).left.join(" "), /left-behind/);
});

test("with no pruned folders and no own folders the sweep's words are exactly as before", () => {
  const c = { sweepRoots: ["/Users", "/private/tmp"], sweepPrune: [] } as unknown as PrivConfig;
  assert.deepEqual(sweepArgs(c, 601, DIR), ["/Users", "/private/tmp", "-xdev", "-user", "601", "!", "-path", `${DIR}/*`, "!", "-path", DIR, "-print"]);
});

// Patch i (Review's prune ruling, 18th December, section 2; the 12:40 check: macOS refuses even root's lstat of
// /Library/Caches/com.apple.amsengagementd.classicdatavault with EPERM).
const VAULT2 = "/Library/Caches/com.example.datavault";

test("i: a missing entry passes check, and check prints it as missing before ok", async () => {
  const m = fakeMac({}, { sweepPrune: [LS_DV] });
  const r = await m.priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, `sweepPrune: ${LS_DV}: missing\nok\n`);
});

test("i: present and refused passes; check prints it as present (protected)", async () => {
  const r = await fakeMac({ folders: { [LS_DV]: "protected" } }, { sweepPrune: [LS_DV] }).priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^sweepPrune: ${LS_DV.replace(/\./g, "\\.")}: present \\(protected\\)$`, "m"));
  assert.match(r.stdout, /ok\n$/);
});

test("i: an entry whose lstat root is refused (EPERM) counts as present and protected, never as missing", async () => {
  const r = await fakeMac({ folders: { [VAULT2]: "lstat-refused" } }, { sweepPrune: [VAULT2] }).priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /com\.example\.datavault: refused \(EPERM; counted as present and protected\)/);
});

test("i: an entry whose lstat is refused but root CAN list it is still a problem", async () => {
  // What root sees changes between the lstat and the listing: lstat refused first, then the listing works.
  const folders: FakeFolders = {};
  let reads = 0;
  Object.defineProperty(folders, VAULT2, { enumerable: true, get: () => (reads++ === 0 ? "lstat-refused" : "listable") });
  const r = await fakeMac({ folders }, { sweepPrune: [VAULT2] }).priv(["check"], undefined);
  assert.equal(r.code, 10, r.stderr);
  assert.match(r.stderr, /root can list it/);
});

test("i: present and listable fails, and a link fails (unchanged)", async () => {
  await refusedWith(fakeMac({ folders: { [LS_DV]: "listable" } }, { sweepPrune: [LS_DV] }).priv(["check"], undefined), "bad-prune", /root can list it/);
  await refusedWith(fakeMac({ folders: { [LS_DV]: "link" } }, { sweepPrune: [LS_DV] }).priv(["check"], undefined), "bad-prune", /not a folder \(link\)/);
});

test("i: a folder made at a missing entry's path between two passes of stop fails the next pass", async () => {
  // A process that survives the first kill keeps stop looping; the folder appears once the first kill has run.
  const m = fakeMac({ procs: { 601: ["left"] }, stubborn: { 601: 1 } }, { sweepPrune: [LS_DV] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  Object.defineProperty(m.state.folders, LS_DV, {
    enumerable: true,
    get: () => (m.calls.some((c) => c[0] === "/usr/bin/pkill") ? "listable" : undefined),
  });
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.points.processes, true, "the process went at the second pass");
  assert.equal(report.points.filesOutside, false);
  assert.match(report.left.join(" "), /root can list it/);
});

test("i: stop verifies when find's only errors are the refused entries themselves (macOS find cannot prune them)", async () => {
  const m = fakeMac({ folders: { [VAULT2]: "lstat-refused", [LS_DV]: "protected" } }, { sweepPrune: [VAULT2, LS_DV] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).verified, true);
});

test("i: stop is not verified when find reports any other error, beside a refused entry", async () => {
  const m = fakeMac({ folders: { [VAULT2]: "lstat-refused" }, findErrors: ["find: /private/tmp/other: Operation not permitted"] }, { sweepPrune: [VAULT2] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
  assert.match(JSON.parse(r.stdout).left.join(" "), /private\/tmp\/other/);
});

test("i: stop is not verified when find's error names a refused path that is not a sweepPrune entry", async () => {
  const m = fakeMac({ folders: { [VAULT2]: "lstat-refused" } }, { sweepPrune: [] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
});

test("i: sweepFinished takes exit 1 only with error lines that are all exactly a refused entry's", () => {
  const run = (code: number | null, stderr: string, timedOut = false) => ({ code, stdout: "", stderr, timedOut });
  const line = `find: ${VAULT2}: Operation not permitted\n`;
  const eperm = [{ path: VAULT2, error: "EPERM" }];
  const eacces = [{ path: VAULT2, error: "EACCES" }];
  assert.equal(sweepFinished(run(0, ""), []), true);
  assert.equal(sweepFinished(run(1, line), eperm), true);
  assert.equal(sweepFinished(run(1, `find: ${VAULT2}: Permission denied\n`), eacces), true);
  assert.equal(sweepFinished(run(1, `find: ${VAULT2}: Permission denied\n`), eperm), false, "the words must match the entry's own refusal");
  assert.equal(sweepFinished(run(1, line), []), false, "not an entry");
  assert.equal(sweepFinished(run(1, ""), eperm), false, "exit 1 with no error is not clean");
  assert.equal(sweepFinished(run(1, `${line}find: /x: Permission denied\n`), eperm), false);
  assert.equal(sweepFinished(run(1, `find: ${VAULT2}/inside: Operation not permitted\n`), eperm), false, "exact path only");
  assert.equal(sweepFinished(run(1, `find: ${VAULT2}: No such file or directory\n`), eperm), false, "that refusal only");
  assert.equal(sweepFinished(run(2, line), eperm), false);
  assert.equal(sweepFinished(run(null, line, true), eperm), false);
});

// Review's tests of 18th December, 13:20 (the EPERM ruling, section 3).
test("i: EACCES on a sweepPrune entry is fine: present and protected; check prints refused (EACCES)", async () => {
  const m = fakeMac({ folders: { [VAULT2]: "lstat-eacces" } }, { sweepPrune: [VAULT2] });
  const r = await m.priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /refused \(EACCES; counted as present and protected\)/);
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const s = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(s.code, 0, s.stdout);
});

test("i: any other lstat error on a sweepPrune entry (ELOOP) is a problem, with its code", async () => {
  await refusedWith(fakeMac({ folders: { [VAULT2]: "lstat-eloop" } }, { sweepPrune: [VAULT2] }).priv(["check"], undefined), "bad-prune", /not a folder \(other: ELOOP\)/);
});

test("i: EPERM on one of the job user's own folders is still a problem: the stop is not verified", async () => {
  const m = fakeMac({ ownOver: { "/private/var/folders/zz/abc123def456/T": { uid: -1, mode: 0, kind: "refused", error: "EPERM" } } });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
  assert.match(JSON.parse(r.stdout).left.join(" "), /abc123def456\/T: not a folder \(refused\)/);
});

test("i: an EPERM entry that root can list at a later pass is a problem at that pass", async () => {
  const folders: FakeFolders = {};
  const m = fakeMac({ folders, procs: { 601: ["left"] }, stubborn: { 601: 1 } }, { sweepPrune: [VAULT2] });
  Object.defineProperty(folders, VAULT2, {
    enumerable: true,
    get: () => (m.calls.some((c) => c[0] === "/usr/bin/pkill") ? "listable" : "lstat-refused"),
  });
  assert.equal((await m.priv(["check"], undefined)).code, 0, "refused at first: fine");
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 3, r.stderr);
  assert.match(JSON.parse(r.stdout).left.join(" "), /root can list it/);
});
