// agnti-priv's sweepPrune (Review, 17th December, section 4), run against the fake machine. Invented users and paths only.
// The rule under test: a folder may be pruned only while root's own listing of it is refused, so pruning never hides
// anything the sweep could otherwise see. /private/tmp, which a job user can write to, must never pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeMac } from "./fake-mac.ts";
import { sweepArgs } from "../priv/core.ts";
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

test("check refuses a pruned folder that is missing, is a link, or whose listing fails for another reason", async () => {
  await refusedWith(fakeMac({}, { sweepPrune: [LS_DV] }).priv(["check"], undefined), "bad-prune", /missing/);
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
