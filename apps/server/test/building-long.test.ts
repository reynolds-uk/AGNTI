// A big job: it goes on by itself where it was cut off, waits for its plan to open, and knows when to stop and ask the owner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UseBook } from "../src/ais/use.ts";
import { DoorError } from "../src/ais/door-client.ts";
import { BuildRunner } from "../src/building/runner.ts";
import { buildingRoute } from "../src/building/routes.ts";
import type { BuildDeps } from "../src/building/runner.ts";
import { BuildStore } from "../src/building/store.ts";
import type { Change } from "../src/building/store.ts";
import { WorkLine } from "../src/work/line.ts";
import { LONG_MOST, LONG_TURNS, QUESTION } from "../../../packages/shared/src/ai-use.ts";

const file = (text: string) => [{ path: "a.txt", change: "changed", text }];
const done = (text: string, more: object = {}) => ({ files: file(text), checks: [], words: "Done.", rounds: 1, short: null, problems: [], left: [], ...more });
const cut = (text: string, why: string, said = "") => done(text, { words: "", short: "paused", because: `${why}\n${said}` });

/** Each try takes the next of `goes`: a result, or what it fails with. */
function kit(goes: (object | Error)[], took = QUESTION) {
  const root = mkdtempSync(join(tmpdir(), "agnti-long-"));
  mkdirSync(join(root, "top"));
  writeFileSync(join(root, "top", "a.txt"), "one\n");
  spawnSync("tar", ["-czf", join(root, "c.tgz"), "-C", root, "top"]);
  const code = readFileSync(join(root, "c.tgz"));
  const time = { at: new Date(2026, 11, 31, 18, 0) }, told: string[] = [], given: { start: string[]; begun: boolean }[] = [];
  const now = (): string => time.at.toISOString();
  const use = new UseBook(root, () => time.at);
  const door = {
    pauseBuild: async () => true,
    async *build(o: { start: { text: string }[]; begun?: boolean }) {
      given.push({ start: o.start.map((f) => f.text), begun: o.begun === true });
      yield { kind: "took", took: { in: took, cached: 0, out: 0 } };
      const next = goes.shift()!;
      if (next instanceof Error) throw next;
      yield { kind: "done", result: next };
    },
  };
  const host = { head: async () => "c".repeat(40), mayWrite: async () => {}, code: async () => code };
  const deps = (builds: BuildStore, line: WorkLine) => ({ builds, line, use, door, host, most: 1, now, tell: (went: string, c: Change) => { told.push(`${went}: ${c.state}`); }, may: async () => ({ ok: true }) }) as unknown as BuildDeps;
  const builds = new BuildStore(root), line = new WorkLine(null), runner = new BuildRunner(deps(builds, line));
  const ask = async (long: boolean): Promise<string> => {
    const c = builds.add({ projectId: 1, title: "big", ask: "big", earlier: null, repo: "sam/shop", branch: "main", commit: null, ai: "tool:one", aiName: "One", model: null, state: "waiting", step: "", round: 0, did: 0, startedAt: now(), endedAt: null, files: [], diff: null, checks: [], words: "", problems: [], left: [], problem: null, url: null, seen: false, ...(long ? { long } : {}) } as Omit<Change, "id">);
    runner.ask(c);
    await runner.settled();
    return c.id;
  };
  const later = async (minutes: number): Promise<void> => { time.at = new Date(time.at.getTime() + minutes * 60_000); runner.next(); await runner.settled(); };
  const again = () => { const b = new BuildStore(root); return { builds: b, runner: new BuildRunner(deps(b, line)) }; };
  return { root, time, use, told, given, builds, line, runner, ask, later, again, close: () => rmSync(root, { recursive: true, force: true }) };
}

test("a big job whose plan is used up waits until it opens and goes on from what it had, and the owner is told once, at the end", async () => {
  const k = kit([cut("half\n", "limit", "You've hit your usage limit. Try again at 7:11 PM."), done("whole\n")]);
  try {
    const id = await k.ask(true);
    let c = k.builds.get(id)!;
    assert.deepEqual([c.state, c.problem], ["paused", "One's limit is reached. It opens at 19:11. What it had done is kept. It goes on by itself at 19:11."]);
    assert.deepEqual([k.told, c.seen], [[], true], "nobody is called for what goes on by itself");
    await k.later(30);
    assert.equal(k.given.length, 1, "not before its time");
    // It is kept through a restart.
    const r = k.again();
    k.time.at = new Date(2026, 11, 31, 19, 12);
    r.runner.next();
    await r.runner.settled();
    c = r.builds.get(id)!;
    assert.deepEqual([c.state, c.files[0]!.text, c.onAt, c.problem], ["ready", "whole\n", undefined, null]);
    assert.deepEqual([k.given[1], k.told, c.took], [{ start: ["half\n"], begun: true }, ["ready: ready"], 2]);
  } finally { k.close(); }
});

test("one that ran out of time goes on at once, but not when it got no further", async () => {
  const k = kit([cut("1\n", "timeout"), cut("2\n", "timeout"), cut("2\n", "timeout")]);
  try {
    const id = await k.ask(true);
    for (let i = 0; i < 4; i++) await k.later(1);
    const c = k.builds.get(id)!;
    assert.deepEqual([k.given.length, c.state, c.onAt, k.told], [3, "paused", undefined, ["failed: paused"]]);
    assert.match(c.problem!, /It got no further this time/);
  } finally { k.close(); }
});

test("it stops for the owner after so many goes, or after so much of the plan; and carrying on begins the count anew", async () => {
  const many = kit(Array.from({ length: 3 * LONG_TURNS }, (_, i) => cut(`${i}\n`, "timeout")));
  try {
    const id = await many.ask(true);
    for (let i = 0; i < LONG_TURNS + 3; i++) await many.later(1);
    assert.equal(many.given.length, LONG_TURNS + 1);
    assert.match(many.builds.get(id)!.problem!, /for as long as it may, and took about as much as 9 questions/);
    many.runner.ask({ ...many.builds.get(id)!, turns: 0, spent: 0 }, true);
    for (let i = 0; i < LONG_TURNS + 3; i++) await many.later(1);
    assert.equal(many.given.length, 2 * (LONG_TURNS + 1));
  } finally { many.close(); }
  const dear = kit([cut("1\n", "too-much"), cut("2\n", "too-much"), cut("3\n", "too-much"), cut("4\n", "too-much")], 100 * QUESTION);
  try {
    await dear.ask(true);
    for (let i = 0; i < 4; i++) await dear.later(1);
    assert.equal(dear.given.length, LONG_MOST / 100);
  } finally { dear.close(); }
});

test("without that choice, or when its plan opens in days, it waits for the owner; and Pause all holds it", async () => {
  const plain = kit([cut("1\n", "limit", "Try again at 7:11 PM.")]);
  try {
    const id = await plain.ask(false);
    await plain.later(180);
    assert.deepEqual([plain.given.length, plain.builds.get(id)!.onAt, plain.told], [1, undefined, ["failed: paused"]]);
  } finally { plain.close(); }
  const days = kit([new DoorError("limit", "Usage limit reached. Try again in 4 days.")]);
  try {
    const id = await days.ask(true), c = days.builds.get(id)!;
    assert.deepEqual([c.state, c.onAt, days.told], ["paused", undefined, ["failed: paused"]]);
    assert.match(c.problem!, /It goes on when you say so/);
  } finally { days.close(); }
  const held = kit([cut("1\n", "limit", "Try again at 7:11 PM."), done("2\n")]);
  try {
    const id = await held.ask(true);
    held.line.hold(held.time.at.toISOString());
    await held.later(180);
    assert.equal(held.given.length, 1);
    held.line.hold(null);
    await held.later(1);
    assert.equal(held.builds.get(id)!.state, "ready");
  } finally { held.close(); }
});

test("what the plan's owner keeps for himself is kept: a big job waits for that as well", async () => {
  const k = kit([cut("1\n", "timeout"), done("2\n")]);
  try {
    k.use.plan = () => ({ ok: false, words: "", waitMs: 3 * 3_600_000 });
    const id = await k.ask(true);
    await k.later(60);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state], [1, "paused"]);
    await k.later(125);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state], [1, "paused"], "it is looked at again when its time has come");
    k.use.plan = () => ({ ok: true });
    await k.later(181);
    assert.equal(k.builds.get(id)!.state, "ready");
  } finally { k.close(); }
});

// Fault: after trouble, or a limit that had opened again, it went on into what the owner keeps.
test("what the owner keeps holds whatever cut it off, and Stop holds for one that would go on by itself", async () => {
  const k = kit([cut("1\n", "trouble"), done("2\n")]);
  try {
    k.use.plan = () => ({ ok: false, words: "", waitMs: 3_600_000 });
    const id = await k.ask(true);
    await k.later(15);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state], [1, "paused"]);
    k.use.plan = () => ({ ok: true });
    assert.notEqual(k.builds.get(id)!.onAt, undefined);
    const d = { ...k, now: () => k.time.at.toISOString(), store: { getProject: () => null }, door: null } as never;
    await buildingRoute(d, "POST", `/api/building/${id}/stop`, (async () => ({})) as never);
    await k.later(600);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state, k.builds.get(id)!.onAt], [1, "paused", undefined]);
  } finally { k.close(); }
});

test("the owner can leave it paused, and carry on later: it is still a big job then", async () => {
  const k = kit([cut("1\n", "limit", "Try again at 7:11 PM."), cut("2\n", "timeout"), done("3\n")]);
  try {
    const id = await k.ask(true);
    const d = { ...k, now: () => k.time.at.toISOString(), store: { getProject: () => null }, door: null } as never;
    const reply = await buildingRoute(d, "POST", `/api/building/${id}/pause`, (async () => ({})) as never);
    assert.equal(reply?.status, 200);
    await k.later(600);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state, k.builds.get(id)!.onAt], [1, "paused", undefined]);
    k.runner.ask(k.builds.get(id)!, true);
    await k.runner.settled();
    await k.later(1);
    assert.deepEqual([k.given.length, k.builds.get(id)!.state], [3, "ready"]);
  } finally { k.close(); }
});

test("when the AI's company has trouble, what was done is kept, and a big job tries again in ten minutes", async () => {
  const k = kit([cut("1\n", "trouble", "API Error: 529 Overloaded"), new DoorError("trouble", "Connection dropped"), done("2\n")]);
  try {
    const id = await k.ask(true), c = k.builds.get(id)!;
    assert.deepEqual([c.state, c.files.length, c.problem], ["paused", 1, "One's company could not be reached, or is too busy just now. That is over soon, most times. It said: \"API Error: 529 Overloaded\" What it had done is kept. It goes on by itself at 18:10."]);
    await k.later(5);
    assert.equal(k.given.length, 1);
    await k.later(6); // again, before it had done anything more
    assert.deepEqual([k.given.length, k.builds.get(id)!.state, k.builds.get(id)!.files[0]!.text], [2, "paused", "1\n"]);
    await k.later(11);
    assert.deepEqual([k.builds.get(id)!.state, k.told], ["ready", ["ready: ready"]]);
  } finally { k.close(); }
  const plain = kit([cut("1\n", "trouble", "Overloaded")]);
  try {
    const id = await plain.ask(false);
    await plain.later(60);
    assert.deepEqual([plain.given.length, plain.builds.get(id)!.state, plain.builds.get(id)!.files.length], [1, "paused", 1], "an ordinary change keeps what it had, and waits for the owner");
  } finally { plain.close(); }
});
