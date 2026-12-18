// The three faults P3's first run on a real machine found (17th December, 16:18 and 16:21), and Review's ruling on
// fault 3 (F3.1 to F3.6), against the fake machine. The real-find tests are in priv-sweep-real.test.ts.
// Invented users and paths only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeMac } from "./fake-mac.ts";
import { ownBase, ownPaths, sweepArgs } from "../priv/core.ts";
import type { PrivDeps } from "../priv/core.ts";

const DIR = "/srv/work/job-1";
const BASE1 = "/private/var/folders/zz/abc123def456";   // jobuser1's, as the fake's getconf says
const BASE2 = "/private/var/folders/zz/ghi789jkl012";   // jobuser2's
const settings = {
  network: { allowedDomains: ["127.0.0.1:4320", "127.0.0.1:8888"], deniedDomains: [], allowLocalBinding: false },
  filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/opt/sandbox", "/opt/node"], allowWrite: [DIR], denyWrite: [] },
};
const input = JSON.stringify({ settings, env: {} });

async function stopped(over: Parameters<typeof fakeMac>[0] = {}) {
  const m = fakeMac(over);
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  return { m, r, report: r.stdout ? JSON.parse(r.stdout) : null };
}
const findWords = (m: ReturnType<typeof fakeMac>) => m.calls.filter((c) => c[0] === "/usr/bin/find").at(-1)!.join(" ");

test("fault 1: run starts the job in its own work/, not in the caller's folder", async () => {
  const m = fakeMac();
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  const r = await m.priv(["run", "jobuser1", "job-1", "60", "--", "/bin/echo", "hi"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(m.calls.find((c) => c[0] === "as")![2], `cwd=${DIR}/work`);
});

test("fault 1: run refuses a job whose work/ is missing or not the job user's", async () => {
  const m = fakeMac();
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  m.made.set(`${DIR}/work`, { uid: 0, mode: 0o700, kind: "dir" });
  const r = await m.priv(["run", "jobuser1", "job-1", "60", "--", "/bin/echo", "hi"], undefined);
  assert.equal(r.code, 10);
  assert.match(r.stderr, /^refused not-prepared: .*work folder/);
  assert.ok(!m.calls.some((c) => c[0] === "as"), "nothing ran");
});

test("fault 2: stop deletes work/ as well as home/, and is not verified while work/ is still there", async () => {
  const ok = await stopped();
  assert.equal(ok.r.code, 0, ok.r.stderr);
  assert.ok(ok.m.calls.some((c) => c[0] === "/bin/rm" && c.at(-1) === `${DIR}/work`), "work/ removed");
  const stuck = await stopped({ stuck: [`${DIR}/work`] });
  assert.equal(stuck.r.code, 3);
  assert.equal(stuck.report.points.homeDeleted, false);
  assert.ok(stuck.report.left.includes("work: still there"));
});

test("F3.1, F3.2: the base is asked of the system as that user, before the kill; exactly its own folders (base, 0, T, C, X) are passed over, as entries", async () => {
  const { m, r } = await stopped();
  assert.equal(r.code, 0, r.stderr);
  const asked = m.calls.find((c) => c[0] === "runAs")!;
  assert.deepEqual(asked, ["runAs", "601", "cwd=/", "/usr/bin/getconf", "DARWIN_USER_DIR"]);
  assert.ok(m.calls.indexOf(asked) < m.calls.findIndex((c) => c[0] === "/usr/bin/pkill"), "asked before the kill");
  const words = findWords(m);
  assert.ok(words.includes(`! ( -type d ( -path ${BASE1} -o -path ${BASE1}/0 -o -path ${BASE1}/T -o -path ${BASE1}/C -o -path ${BASE1}/X ) )`), words);
  assert.ok(!words.includes("-prune"), "never -prune: find still goes inside");
  assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/sudo"), "agnti-priv itself uses no sudo");
});

test("F3.2 (Review's test 2): a link planted in place of T makes the stop not verified, and nothing is passed over", async () => {
  const { m, r, report } = await stopped({ ownOver: { [`${BASE1}/T`]: { uid: 601, mode: 0o755, kind: "link" } } });
  assert.equal(r.code, 3);
  assert.equal(report.points.filesOutside, false);
  assert.match(report.left.join(" "), /T: not a folder \(link\)/);
  assert.ok(!findWords(m).includes(BASE1), "with any problem, no own folder is passed over");
});

test("F3.2 (Review's test 3): a wrong owner or mode on the base, or a parent not root's, makes the stop not verified", async () => {
  for (const [over, why] of [
    [{ [BASE1]: { uid: 602, mode: 0o700, kind: "dir" } }, /not owned by the job user/],
    [{ [BASE1]: { uid: 601, mode: 0o775, kind: "dir" } }, /mode 775 lets others write/],
    [{ [`${BASE1}/C`]: { uid: 601, mode: 0o757, kind: "dir" } }, /C: mode 757 lets others write/],
    [{ [`${BASE1}/T`]: { uid: 601, mode: 0o2755, kind: "dir" } }, /T: mode 2755 .*setgid/],
    [{ [`${BASE1}/0`]: null }, /0: missing/],
    [{ "/private/var/folders/zz": { uid: 601, mode: 0o755, kind: "dir" } }, /parent is not root's/],
  ] as const) {
    const { r, report } = await stopped({ ownOver: over as never });
    assert.equal(r.code, 3, JSON.stringify(over));
    assert.match(report.left.join(" "), why);
  }
});

test("F3.2: a missing or odd answer from the system means no own folders and a stop that is not verified", async () => {
  const run = (stdout: string, code = 0) => ({ runAs: async () => ({ code, stdout, stderr: "", timedOut: false }) }) as unknown as PrivDeps;
  assert.equal((await ownBase(run("/var/folders/zz/abc123def456/0/\n"), 601, 20)).base, BASE1);
  for (const odd of ["", "/tmp/x/0/", "/var/folders/zz/abc/0/", "/var/folders/zz/abc123def456/1/", "/var/folders/zz/abc123def456/0/\n/var/folders/yy/abc123def456/0/", "/var/folders/zz/../abc123def456/0/"]) {
    const b = await ownBase(run(odd), 601, 20);
    assert.equal(b.base, null, JSON.stringify(odd));
    assert.ok(b.problem);
  }
  assert.equal((await ownBase(run("/var/folders/zz/abc123def456/0/", 1), 601, 20)).base, null);
  const { r, report } = await stopped({ userDirs: { jobuser1: null, jobuser2: null } });
  assert.equal(r.code, 3);
  assert.match(report.left.join(" "), /own folders: not known/);
});

test("F3.3: no wildcard or prefix ever reaches find's words for the own folders", async () => {
  const run = (stdout: string) => ({ runAs: async () => ({ code: 0, stdout, stderr: "", timedOut: false }) }) as unknown as PrivDeps;
  for (const wild of ["/var/folders/*/*/0/", "/var/folders/zz/abc123def45?/0/", "/var/folders/z[z]/abc123def456/0/", "/var/folders/zz/abc123def456*/0/"]) {
    assert.equal((await ownBase(run(wild), 601, 20)).base, null, wild);
  }
  const { m } = await stopped();
  const own = findWords(m).split(" ").filter((w) => w.startsWith("/private/var/folders/"));
  assert.deepEqual(own, ownPaths(BASE1));
  for (const w of own) assert.ok(!/[*?[\]]/.test(w), w);
});

test("F3.4 (Review's test 4): another user's T is never passed over", async () => {
  const { m } = await stopped();
  assert.ok(!findWords(m).includes(BASE2), "jobuser2's folders are not in jobuser1's sweep");
  const two = fakeMac();
  await two.priv(["prepare", "jobuser2", "job-1"], input);
  await two.priv(["stop", "jobuser2", "job-1"], undefined);
  const words = findWords(two);
  assert.ok(words.includes(`${BASE2}/T`) && !words.includes(BASE1));
});

test("F3.6: stop says how many files were left, and the first three", async () => {
  const left = ["a", "b", "c", "d", "e"].map((x) => `/private/tmp/${x}`);
  const { r, report } = await stopped({ filesOutside: { 601: left } });
  assert.equal(r.code, 3);
  assert.ok(report.left.includes("file: 5 (first 3: /private/tmp/a, /private/tmp/b, /private/tmp/c)"), report.left.join(" | "));
});

test("the own folders are passed over only while each is a folder", () => {
  const c = { sweepRoots: ["/private/tmp"], sweepPrune: [] } as never;
  const a = sweepArgs(c, 601, DIR, ownPaths(BASE1));
  const bang = a.indexOf("!");
  assert.deepEqual(a.slice(bang, bang + 4), ["!", "(", "-type", "d"]);
});

test("M-d1: a 755 own folder is accepted, as macOS makes `0`", async () => {
  const { r } = await stopped({ ownOver: { [`${BASE1}/0`]: { uid: 601, mode: 0o755, kind: "dir" }, [BASE1]: { uid: 601, mode: 0o755, kind: "dir" } } });
  assert.equal(r.code, 0, r.stderr);
});

test("M-d2: the prune list is checked after the kill, on every pass", async () => {
  const m = fakeMac({ folders: { "/private/tmp/held": "protected" }, stubborn: { 601: 1 } }, { sweepPrune: ["/private/tmp/held"] });
  await m.priv(["prepare", "jobuser1", "job-1"], input);
  m.state.procs[601] = ["412 the job"];
  const r = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(r.code, 0, r.stderr);
  const firstKill = m.calls.findIndex((c) => c[0] === "/usr/bin/pkill");
  const lists = m.calls.map((c, i) => (c[0] === "/bin/ls" ? i : -1)).filter((i) => i >= 0);
  assert.ok(lists.length >= 2, "one listing per pass");
  assert.ok(lists.every((i) => i > firstKill), "every listing comes after the kill");
});

test("S-d2: a file printed twice by find (two sweep roots) is counted once", async () => {
  const { r, report } = await stopped({ filesOutside: { 601: ["/private/tmp/a", "/private/tmp/a", "/private/tmp/b"] } });
  assert.equal(r.code, 3);
  assert.ok(report.left.some((l: string) => l.startsWith("file: 2 (first 2:")), report.left.join(" | "));
});
