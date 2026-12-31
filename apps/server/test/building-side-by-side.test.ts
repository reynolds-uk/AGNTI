// Several changes at once: one in each project, no more than there is room for, and each paused or stopped by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BuildRunner, mostAtOnce } from "../src/building/runner.ts";
import type { BuildDeps } from "../src/building/runner.ts";
import { BuildStore } from "../src/building/store.ts";
import type { Change } from "../src/building/store.ts";
import { WorkLine } from "../src/work/line.ts";
import { DoorClient } from "../src/ais/door-client.ts";
import { startDoor } from "../../../packages/engines/src/ai-door/door.ts";
import { TOOLS } from "../../../packages/engines/src/ai-door/tools.ts";
import { AI, MODEL, buildingTool } from "./adapters/building-kit.ts";

const DONE = { files: [{ path: "a.txt", change: "changed", text: "two\n" }], checks: [], words: "Done.", rounds: 1, short: null, problems: [], left: [] };

function kit(most = 3) {
  const root = mkdtempSync(join(tmpdir(), "agnti-side-"));
  mkdirSync(join(root, "top"));
  writeFileSync(join(root, "top", "a.txt"), "one\n");
  spawnSync("tar", ["-czf", join(root, "c.tgz"), "-C", root, "top"]);
  const code = readFileSync(join(root, "c.tgz"));
  const going = new Map<string, { end: (result: unknown) => void }>(), paused: string[] = [], told: string[] = [];
  const builds = new BuildStore(root), line = new WorkLine(null);
  const door = {
    pauseBuild: async (id: string) => { paused.push(id); going.get(id)?.end({ ...DONE, short: "paused" }); return true; },
    async *build(o: { id: string }, signal: AbortSignal) {
      yield { kind: "step", step: "build", round: 1 };
      const result = await new Promise((ok, no) => { going.set(o.id, { end: ok }); signal.addEventListener("abort", () => no(new Error("stopped"))); });
      going.delete(o.id);
      yield { kind: "done", result };
    },
  };
  const host = { head: async () => "c".repeat(40), mayWrite: async () => {}, code: async () => code };
  const runner = new BuildRunner({ builds, line, door, host, most, now: () => new Date().toISOString(), tell: (went, c) => { told.push(`${c.title}: ${went}`); }, may: async () => ({ ok: true }) } as unknown as BuildDeps);
  const ask = (title: string, repo: string): string => {
    const c = builds.add({ projectId: 1, title, ask: title, earlier: null, repo, branch: "main", commit: null, ai: "tool:one", aiName: "One", model: null, state: "waiting", step: "", round: 0, did: 0, startedAt: new Date().toISOString(), endedAt: null, files: [], diff: null, checks: [], words: "", problems: [], left: [], problem: null, url: null, seen: false } as Omit<Change, "id">);
    assert.equal(runner.ask(c), true);
    return c.id;
  };
  const until = async (what: () => boolean): Promise<void> => { for (let i = 0; !what(); i++) { assert.ok(i < 400, "it never came"); await new Promise((ok) => setTimeout(ok, 5)); } };
  const states = (...ids: string[]): string[] => ids.map((id) => builds.get(id)!.state);
  return { runner, builds, line, going, paused, told, ask, until, states, finish: (id: string) => going.get(id)!.end(DONE), close: () => rmSync(root, { recursive: true, force: true }) };
}

test("changes to different projects are made side by side, and a second one to the same project waits and lets others by", async () => {
  const k = kit();
  try {
    const a = k.ask("a", "sam/shop"), again = k.ask("again", "Sam/Shop"), b = k.ask("b", "sam/site"), c = k.ask("c", "sam/app"), d = k.ask("d", "sam/last");
    await k.until(() => k.going.size === 3);
    assert.deepEqual(k.states(a, again, b, c, d), ["working", "waiting", "working", "working", "waiting"]);
    assert.equal(k.runner.inProject("SAM/shop"), true);
    k.finish(b);
    await k.until(() => k.going.has(d));
    assert.deepEqual(k.states(a, again, b, d), ["working", "waiting", "ready", "working"], "its project is still being changed");
    k.finish(a);
    await k.until(() => k.going.has(again));
    for (const id of [again, c, d]) k.finish(id);
    await k.runner.settled();
    assert.deepEqual(k.states(a, again, b, c, d), ["ready", "ready", "ready", "ready", "ready"]);
    assert.deepEqual([k.runner.running, k.line.waiting, k.told.length], [[], [], 5]);
  } finally { k.close(); }
});

test("one is paused and another stopped, and the third goes on", async () => {
  const k = kit();
  try {
    const a = k.ask("a", "x/a"), b = k.ask("b", "x/b"), c = k.ask("c", "x/c");
    await k.until(() => k.going.size === 3);
    assert.equal(await k.runner.pause(a), true);
    k.runner.halt(b);
    await k.runner.settled(a);
    await k.runner.settled(b);
    assert.deepEqual([k.states(a, b, c), k.paused, k.runner.running], [["paused", "stopped", "working"], [a], [c]]);
    k.finish(c);
    await k.runner.settled();
    assert.deepEqual(k.states(c), ["ready"]);
  } finally { k.close(); }
});

test("when AGNTI stops, every one is asked to rest and stands in the line again", async () => {
  const k = kit();
  try {
    const a = k.ask("a", "x/a"), b = k.ask("b", "x/b");
    await k.until(() => k.going.size === 2);
    k.runner.stop();
    await k.runner.settled();
    assert.deepEqual([k.states(a, b), [...k.paused].sort(), [...k.line.waiting].sort()], [["waiting", "waiting"], [a, b].sort(), [`change:${a}`, `change:${b}`].sort()]);
  } finally { k.close(); }
});

test("a small computer makes fewer at once, and paused everything begins nothing", async () => {
  assert.deepEqual([4, 8, 16, 64].map((gb) => mostAtOnce(gb * 1024 ** 3)), [1, 2, 3, 3]);
  const k = kit(1);
  try {
    const a = k.ask("a", "x/a"), b = k.ask("b", "x/b");
    await k.until(() => k.going.has(a));
    k.line.hold(new Date().toISOString());
    k.finish(a);
    await k.runner.settled();
    assert.deepEqual(k.states(a, b), ["ready", "waiting"]);
    k.line.hold(null);
    k.runner.next();
    await k.until(() => k.going.has(b));
    k.finish(b);
    await k.runner.settled();
  } finally { k.close(); }
});

test("the part that builds makes three at once, each on its own copy, and rests only the one that is named", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-side-door-"));
  mkdirSync(join(root, "bin")); mkdirSync(join(root, "top"));
  // It writes what it was told in its own copy, and one that was told to wait does so.
  buildingTool(join(root, "bin"), `used("edit"); fs.writeFileSync("a.txt", /Say (\\w+)/.exec(SAID)[1] + "\\n"); if (/slowly/.test(SAID)) await new Promise((ok) => setTimeout(ok, 60_000)); words("Done.");`);
  writeFileSync(join(root, "top", "a.txt"), "one\n");
  spawnSync("tar", ["-czf", join(root, "c.tgz"), "-C", root, "top"]);
  const code = readFileSync(join(root, "c.tgz")).toString("base64"), token = "w".repeat(40);
  writeFileSync(join(root, "token"), token, { mode: 0o600 });
  const open = { files: () => ["/usr/bin/env"], packages: () => ["/usr/bin/env"], checks: () => ["/usr/bin/env"] };
  const server = await startDoor({ token, tools: TOOLS, folders: [join(root, "bin"), "/usr/bin", "/bin"], walls: open });
  try {
    const door = new DoorClient({ AGNTI_AI_DOOR_URL: `http://127.0.0.1:${server.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(root, "token") });
    const at: Record<string, () => void> = {}, begun = (id: string) => new Promise<void>((ok) => { at[id] = ok; });
    const build = async (id: string, ask: string): Promise<any> => {
      for await (const e of door.build({ id, tool: AI.slice("tool:".length), model: MODEL, ask, earlier: null, code, start: [], checks: null }, new AbortController().signal)) { if (e.kind === "did") at[id]?.(); if (e.kind === "done") return e.result; }
    };
    const slow = begun("slow"), other = begun("other");
    const a = build("slow", "Say alpha, slowly"), b = build("other", "Say beta, slowly");
    await Promise.all([slow, other]);
    await assert.rejects(build("slow", "Say it twice"), { why: "busy" }, "the same one is not begun twice");
    assert.equal((await build("quick", "Say gamma")).files[0].text, "gamma\n");
    assert.equal(await door.pauseBuild("slow"), true);
    const rested = await a;
    assert.deepEqual([rested.short, rested.files[0].text], ["paused", "alpha\n"]);
    let over = false;
    void b.then(() => { over = true; });
    await new Promise((ok) => setTimeout(ok, 300));
    assert.equal(over, false, "the other one was not asked to rest");
    await door.pauseBuild("other");
    assert.equal((await b).files[0].text, "beta\n");
  } finally { await server.close(); rmSync(root, { recursive: true, force: true }); }
});
