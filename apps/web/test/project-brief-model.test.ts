import { test } from "node:test";
import assert from "node:assert/strict";
import { madeWords, parseBrief, writerWords } from "../src/project-brief-model.ts";
import type { BriefView } from "../src/project-brief-model.ts";

const brief = (o: Partial<BriefView> = {}): BriefView => ({ state: "ready", lines: [], by: "Harbour AI", madeAt: "2026-12-28T10:00:00", notes: 39, talks: 1, since: 0, readable: true, problem: null, writer: { name: "Harbour AI", outside: true, instead: null }, off: null, ...o });

test("a brief is read with care: a line that is not one is left out, and a reply without one is none", () => {
  const b = parseBrief({ ...brief(), lines: [{ part: "now", text: "A", items: [3, "x", 0] }, { part: "gossip", text: "B" }, { part: "next", text: "" }, null], writer: { name: "" }, notes: -1 })!;
  assert.deepEqual([b.lines, b.writer, b.notes], [[{ part: "now", text: "A", items: [3] }], null, 0]);
  for (const v of [undefined, null, {}, { state: "odd", lines: [] }, { state: "ready" }]) assert.equal(parseBrief(v), null);
});

test("who writes it and where the notes go is said before it is asked for", () => {
  assert.equal(writerWords(brief()), "Harbour AI writes it, so the project's notes go to Harbour AI. Confidential notes are left out.");
  assert.equal(writerWords(brief({ writer: { name: "Local AI", outside: false, instead: null } })), "The local AI writes it, and nothing leaves your computer.");
  assert.match(writerWords(brief({ writer: { name: "Local AI", outside: false, instead: "Harbour AI" } })), /^Harbour AI may not read your notes, so the local AI writes this, and less well\./);
  assert.equal(writerWords(brief({ writer: null, off: "Choose an AI." })), "Choose an AI.");
});

test("when it was written, by whom and from what is one plain line", () => {
  const now = new Date("2026-12-29T09:00:00");
  assert.equal(madeWords(brief(), now), "Written yesterday by Harbour AI from 39 notes and 1 question you asked.");
  assert.equal(madeWords(brief({ madeAt: "2026-12-29T08:00:00", by: "Local AI", notes: 1, talks: 0, since: 1 }), now), "Written today by the local AI from 1 note. 1 thing is new since.");
  assert.equal(madeWords(brief({ madeAt: "2026-12-20T08:00:00", since: 4 }), now), "Written on the 20th by Harbour AI from 39 notes and 1 question you asked. 4 things are new since.");
  assert.equal(madeWords(brief({ madeAt: null })), "");
});
