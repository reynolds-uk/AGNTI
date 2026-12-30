// The standing jobs the app offers to begin with are asked in words that bring every promise and decision along.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { OUTSIDE_WORDS_OF_NOTES, wholePicture } from "../src/chat/whole-picture.ts";
import { STARTERS } from "../../web/src/standing-model.ts";

// Fault: "across everything I run" was taken for the subject of the question. No note is about that, so the AI was told of none.
test("each job on the notes that is offered is told what is promised and what was decided", () => {
  const now = new Date("2026-12-29T08:00:00.000Z");
  const store = new RecordStore({ path: ":memory:", now: () => now.toISOString() });
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    const projectId = store.addProject("Harbour Cafe", "work");
    store.save({ kind: "commitment", text: "Call the glazier today", origin: "said", sourceId });
    store.save({ kind: "decision", text: "No delivery before April", origin: "said", sourceId, projectId });
    for (const s of STARTERS.filter((x) => x.form.web !== true)) {
      const { text } = wholePicture(store, { question: s.ask, projectId: null, who: { id: "tool:harbour", name: "Harbour", model: null, notes: true }, words: OUTSIDE_WORDS_OF_NOTES, now });
      assert.match(text, /Call the glazier today/, s.ask);
      assert.match(text, /No delivery before April/, s.ask);
    }
  } finally { store.close(); }
});
