// What AGNTI gets ready by itself: the model a tool begins with, what a page shows at once, and what it says runs here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aisView, suggested } from "../src/ais/routes.ts";
import type { AiDeps } from "../src/ais/routes.ts";
import { AiStore } from "../src/ais/store.ts";
import { Meter } from "../src/ais/meter.ts";
import { DoorClient } from "../src/ais/door-client.ts";
import type { DoorState, DoorTool } from "../src/ais/door-client.ts";
import { runningParts } from "../src/settings/running.ts";
import type { RunningFacts } from "../src/settings/running.ts";

const tool = (more: Partial<DoorTool> = {}): DoorTool => ({
  id: "tool-a", name: "Tool A", company: "A company", installed: true, signedIn: true, billed: "plan", plan: null, models: [], needsModel: true, page: null, note: null, builds: true, here: true, buildsNot: null,
  signIn: { how: "here" }, signsOut: false, installer: null, installing: false, installWrong: null, ...more,
} as unknown as DoorTool);
const facts = { goes: (_: string, models: readonly string[]) => Object.fromEntries(models.flatMap((m, i) => (m.startsWith("x/") ? [] : [[m, (i + 1) * 100]]))), of: () => null, ends: () => null, price: () => null } as unknown as NonNullable<AiDeps["facts"]>;

test("a model of this computer is chosen by its size, one of a plan by how far the plan goes, and nothing by guess", () => {
  const here = (...models: string[]) => suggested({ facts }, tool({ models }))?.model;
  assert.deepEqual([here("small:4b", "big:27b", "mid-12b-it"), here("plain"), here("gemma4:e4b", "qwen:1.7b")], ["big:27b", "plain", "qwen:1.7b"]);
  const plan = (...models: string[]) => suggested({ facts }, tool({ here: false, models }));
  assert.deepEqual([plan("a/one", "a/two", "x/three"), plan("x/one"), plan()], [{ model: "a/two", why: "furthest" }, null, null]);
  assert.equal(suggested({ facts }, tool({ needsModel: false, models: ["a:7b"] })), null);
  assert.equal(suggested({}, tool({ here: false, models: ["a"] })), null);
});

test("a tool that needs a model is given one as soon as it is signed in, and the owner's own choice is kept", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-ready-")), store = new AiStore(dir);
  let door: DoorState = { state: "open", tools: [tool({ signedIn: false, models: ["a:4b", "b:12b"] })] };
  const deps = { store, facts, meter: new Meter(dir, () => new Date(), () => 0, () => true), now: () => "2027-01-01T10:00:00.000Z", ownModel: () => ({ settings: null, offReason: "off" }), door: { look: async () => door } as unknown as DoorClient } as AiDeps;
  const model = async (): Promise<string | null> => { await aisView(deps); return store.get().tools["tool-a"]?.model ?? null; };
  try {
    assert.equal(await model(), null, "nothing for one that isn't signed in");
    door = { state: "open", tools: [tool({ models: ["a:4b", "b:12b"] })] };
    assert.equal(await model(), "b:12b");
    store.change((s) => { s.tools["tool-a"]!.model = "a:4b"; });
    assert.equal(await model(), "a:4b");
    door = { state: "open", tools: [tool({ models: ["b:12b"] })] };
    assert.equal(await model(), "b:12b", "the one that was chosen is gone");
    // One of a company that may read the notes waits for its owner: its models differ in how long they keep what they are sent.
    store.change((s) => { s.tools["tool-a"]!.notes = true; });
    door = { state: "open", tools: [tool({ here: false, models: ["a/one", "a/two"] })] };
    assert.equal(await model(), "b:12b");
    assert.equal((await aisView(deps)).ais.find((a) => a.id === "tool:tool-a")!.state, "needs-model");
    store.change((s) => { s.tools["tool-a"]!.notes = false; });
    assert.equal(await model(), "a/two");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a page is told at once what the tools said last, and whoever acts on them asks anew", async () => {
  const d = new DoorClient({});
  assert.deepEqual([d.known(), await d.lately()], [{ state: "not-set-up" }, { door: { state: "not-set-up" }, old: false }]);
  const open = new DoorClient({}), own = open as unknown as { setUp: boolean; last: { at: number; state: DoorState } | null };
  Object.defineProperty(own, "setUp", { value: true });
  const first: DoorState = { state: "open", tools: [tool()] }, second: DoorState = { state: "open", tools: [] };
  let asked = 0, now = first;
  open.look = async () => { asked++; await null; own.last = { at: performance.now(), state: now }; return now; };
  assert.equal(open.known(), null, "nobody has said anything yet, and nobody waits for it");
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual([asked, open.known(), (await open.lately()).old], [1, first, false]);
  now = second;
  own.last = { at: performance.now() - 60_000, state: first };
  assert.deepEqual([await open.lately(), await open.lately()], [{ door: first, old: true }, { door: second, old: false }]);
  own.last = { at: performance.now() - 2 * 60 * 60_000, state: first };
  assert.deepEqual(await open.lately(), { door: second, old: false }, "what is hours old is not shown");
  now = { state: "open", tools: [tool({ installing: true })] };
  await open.look();
  const was = asked;
  await open.lately();
  assert.equal(asked, was + 1, "one that is being put in changes from moment to moment");
});

test("the page of what runs here is read from the parts themselves", () => {
  const facts: RunningFacts = { record: "ok", notes: 1, door: null, own: { model: null, answers: null }, routes: { on: true, here: false, at: null }, calendars: { count: 0, bad: 0 }, mailboxes: { count: 0, bad: 0 }, code: { key: false, projects: 0 }, speech: false, recordings: 0, copies: { age: null, disk: null, diskAge: null }, devices: 0, otherApps: false, second: { configured: false, reachable: null } };
  const state = (f: Partial<RunningFacts>): Record<string, string> => Object.fromEntries(runningParts({ ...facts, ...f }).map((p) => [p.key, p.state]));
  assert.deepEqual(state({}), { app: "on", ais: "on", local: "off", accounts: "off", meetings: "off", code: "off", backups: "off", notices: "off", apps: "off" });
  const all = runningParts({ ...facts, notes: 40, door: { state: "open", tools: [tool({ name: "One" }), tool({ name: "Two" }), tool({ name: "Out", signedIn: false })] }, own: { model: "small:4b", answers: true }, routes: { on: true, here: true, at: null }, calendars: { count: 2, bad: 1 }, mailboxes: { count: 1, bad: 1 }, code: { key: true, projects: 2 }, speech: true, recordings: 3, copies: { age: 0.2, disk: "My disk", diskAge: 0.2 }, devices: 2, otherApps: true, second: { configured: true, reachable: false } });
  const line = (key: string): string => all.find((p) => p.key === key)!.line;
  assert.deepEqual(all.filter((p) => p.state !== "on").map((p) => p.key), ["accounts", "second"]);
  assert.deepEqual([line("ais"), line("accounts"), line("notices")], ["One and Two are here", "1 mailbox and 2 calendars connected, 2 not read just now", "On 2 devices"]);
  assert.deepEqual([state({ door: { state: "closed" } }).ais, state({ own: { model: "a", answers: false } }).local, state({ record: "problem" }).app], ["trouble", "trouble", "trouble"]);
  const copies = (age: number | null, disk: string | null, diskAge: number | null): string[] => { const p = runningParts({ ...facts, copies: { age, disk, diskAge } }).find((x) => x.key === "backups")!; return [p.state, p.line]; };
  assert.deepEqual([copies(5.2, null, null), copies(0.1, "My disk", 9), copies(0.1, "My disk", null), copies(0.1, null, null)[0]], [["trouble", "No copy was made for 5 days"], ["trouble", "No copy was made on My disk for 9 days"], ["trouble", "There is no copy on My disk yet"], "on"]);
  for (const p of [...all, ...runningParts(facts)]) assert.doesNotMatch(p.line, /\.$/, "a row ends without a stop");
});
