import { test } from "node:test";
import assert from "node:assert/strict";
import { askFirst, countWords, doWords, elapsed, ended, endedWords, groups, isOnce, mainDo, metaWords, moved, openWords, todayWork, workLine } from "../src/work-list-model.ts";
import { parseWork } from "../../../packages/shared/src/work-item.ts";
import type { WorkItem } from "../../../packages/shared/src/work-item.ts";

const NOW = new Date(2026, 11, 30, 10, 0);
const item = (more: Partial<WorkItem> = {}): WorkItem => ({ key: "change:a", kind: "change", title: "Shorter form", project: null, state: "working", line: "x", bad: false, by: null, seconds: null, at: null, opens: "/build/a", can: [], ...more });

test("work is divided by how it stands, in the order it matters, and empty groups are left out", () => {
  const g = groups([item({ state: "done" }), item({ state: "repeat" }), item({ state: "next" }), item(), item({ state: "stopped" }), item({ state: "you" })]);
  assert.deepEqual([g.going.map((x) => x.title), g.standing.map((x) => [x.title, x.items.length])], [["For you", "Working", "Next"], [["Set for later", 1], ["Finished", 2]]]);
  assert.equal(countWords([item(), item(), item({ state: "you" })], false), "2 working, 1 for you.");
  assert.equal(countWords([item({ state: "repeat" })], false), "Nothing is being done now.");
  assert.equal(countWords([item({ state: "paused" })], true), "Everything is paused. 1 paused.");
});

test("the button on a row is what is done most, and only what can be done", () => {
  assert.deepEqual(mainDo(item({ can: ["pause", "more", "stop"] })), ["pause", "stop"]);
  assert.deepEqual(mainDo(item({ can: ["stop"] })), ["stop"]);
  assert.deepEqual(mainDo(item({ state: "paused", can: ["go", "away"] })), ["go"]);
  assert.deepEqual(mainDo(item({ kind: "standing", state: "repeat", can: ["now", "go", "end"] })), ["go"]);
  assert.deepEqual(mainDo(item({ state: "you", can: ["away"] })), [], "one that is ready is looked at first");
  assert.deepEqual(mainDo(item({ state: "you", bad: true, can: ["again", "away"] })), ["again"]);
  assert.deepEqual(mainDo(item({ kind: "job", state: "you", bad: true, can: ["away"] })), ["away"]);
  assert.deepEqual([doWords(item({ state: "next" }), "stop"), doWords(item(), "stop"), doWords(item({ kind: "standing" }), "go"), doWords(item({ state: "you" }), "away"), doWords(item({ state: "done" }), "away")], ["Take out of the line", "Stop", "Let it run", "Throw away", "Put away"]);
  assert.deepEqual([openWords(item({ state: "you" })), openWords(item({ kind: "standing", state: "you" })), openWords(item({ kind: "compare", state: "you" }))], ["Look at it", "Read it", "Choose"]);
});

test("what can't be brought back is asked about first, and nothing else is", () => {
  assert.match(askFirst(item({ state: "you" }), "away")!.body, /is not kept/);
  assert.equal(askFirst(item({ kind: "standing" }), "end")!.action, "End it");
  for (const [i, w] of [[item(), "stop"], [item(), "pause"], [item({ state: "failed" }), "away"], [item({ kind: "job", state: "you" }), "away"]] as const) assert.equal(askFirst(i, w), null);
});

test("moving up and down says before which one it goes", () => {
  const line = ["a", "b", "c"].map((k) => item({ key: k }));
  assert.deepEqual([moved(line, "b", -1), moved(line, "a", 1), moved(line, "b", 1), moved(line, "a", -1), moved(line, "c", 1), moved(line, "x", 1)], [{ before: "a" }, { before: "c" }, { before: null }, null, null, null]);
});

test("time and who are said shortly", () => {
  assert.deepEqual([elapsed(38), elapsed(252), elapsed(75_800), elapsed(200_000)], ["38s", "4m 12s", "21h 3m", "2 days"]);
  assert.equal(metaWords(item({ project: { id: 1, name: "Cafe" }, by: "Strong AI", state: "repeat", can: ["now", "pause"], at: new Date(2027, 0, 4, 7).toISOString() }), NOW), "Cafe, Strong AI, next on Monday the 4th at 07:00");
  assert.equal(metaWords(item({ state: "done", at: new Date(2026, 11, 29, 16).toISOString() }), NOW), "Yesterday at 16:00");
});

test("what ended is told, and what the owner stopped or asked in Chat is not", () => {
  const before = ["a", "b", "c", "d"].map((key) => item({ key })).concat(item({ key: "chat:1", kind: "chat" }));
  const now = [item({ key: "a", state: "you" }), item({ key: "b", state: "stopped" }), item({ key: "c", state: "paused", bad: true }), item({ key: "d" }), item({ key: "e", state: "you" })];
  assert.deepEqual(ended(before, now).map((i) => i.key), ["a", "c"]);
  assert.deepEqual([endedWords(now[0]!), endedWords(now[2]!)], ["Shorter form is ready", "Shorter form is paused"]);
});

test("Today shows what is stuck first, then what moves, and says how much more there is", () => {
  const t = todayWork({ held: null, items: [item({ key: "1" }), item({ key: "2", state: "next" }), item({ key: "3", kind: "job", state: "you", bad: true }), item({ key: "4", state: "you" })] });
  assert.deepEqual([t.rows.map((i) => i.key), t.more, t.yours.length], [["3", "4", "1"], "1 more on Work", 2]);
  assert.deepEqual(todayWork({ held: null, items: [item({ kind: "job", state: "you" })] }).rows, [], "a yes stands at the top of Today already");
  assert.deepEqual(todayWork(null), { rows: [], more: "", yours: [] });
});

test("a list that cannot be read is not a list, and a row that leads out of AGNTI leads nowhere", () => {
  assert.equal(parseWork({}), null);
  const v = parseWork({ held: null, items: [{ ...item(), opens: "//elsewhere.example/x" }, { ...item(), opens: "javascript:1" }, { ...item(), state: "odd" }, { ...item(), can: ["stop", "burn"] }, 5] })!;
  assert.deepEqual(v.items.map((i) => [i.opens, i.can]), [[null, []], [null, []], ["/build/a", ["stop"]]]);
});

test("what a check wrote for the log is put in a reader's words, and what a person is told is left as it is", () => {
  const raw = "needs you: source 3 is not cited by any claim; needs you: source 4 is not cited by any claim";
  assert.equal(workLine(item({ kind: "job", state: "failed", line: raw })), "It lists source 3 and never uses it. It lists source 4 and never uses it.");
  assert.equal(workLine(item({ kind: "change", state: "failed", line: raw })), raw);
  assert.equal(workLine(item({ kind: "job", state: "you", line: "Waits for your yes." })), "Waits for your yes.");
  assert.deepEqual([isOnce(item({ line: "Once, at 18:49." })), isOnce(item({ line: "Every day at 07:00." }))], [true, false]);
});
