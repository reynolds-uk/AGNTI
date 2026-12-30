// A second try after a lost answer carries the number of the first, and nothing on the device tells what was written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSaveIds, SAVE_IDS_KEY } from "../src/save-id.ts";

const device = () => { const items = new Map<string, string>(); return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } }; };
const numbers = () => { let n = 0; return () => `number-${++n}`; };
const NOTE = { text: "Ring the glazier about the window", kind: "note" };

test("the same words keep their number until the answer has come, also after the app was closed", () => {
  const d = device();
  const make = numbers();
  const first = createSaveIds(d, () => 1_000, make);
  assert.equal(first.of(NOTE), "number-1");
  assert.equal(first.of({ ...NOTE }), "number-1");
  assert.equal(first.of({ ...NOTE, text: "Ring the glazier" }), "number-2");
  const opened = createSaveIds(d, () => 2_000, make);
  assert.equal(opened.of(NOTE), "number-1");
  opened.done(NOTE);
  assert.equal(createSaveIds(d, () => 3_000, make).of(NOTE), "number-3");
});

test("a number that AGNTI has forgotten is not used again", () => {
  const d = device();
  const make = numbers();
  createSaveIds(d, () => 0, make).of(NOTE);
  assert.equal(createSaveIds(d, () => 25 * 60 * 60 * 1000, make).of(NOTE), "number-2");
});

test("the device gets no words, nothing of a confidential note, and nothing past a sign-out", () => {
  const d = device();
  const ids = createSaveIds(d, () => 0, numbers());
  const secret = { ...NOTE, text: "A secret", confidential: true };
  assert.equal(ids.of(secret), ids.of(secret));
  assert.equal(d.items.size, 0);
  ids.of(NOTE);
  assert.doesNotMatch(d.items.get(SAVE_IDS_KEY)!, /Ring|glazier/);
  ids.leaveDevice();
  assert.equal(d.items.size, 0);
  assert.equal(ids.of(NOTE), "number-2", "the open page can still send it again");
  ids.forget();
  assert.equal(ids.of(NOTE), "number-3");
});

test("broken or blocked storage does not stop a save", () => {
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
  const ids = createSaveIds(blocked, () => 0, numbers());
  assert.equal(ids.of(NOTE), "number-1");
  assert.equal(ids.of(NOTE), "number-1");
  ids.done(NOTE);
  assert.equal(ids.of(NOTE), "number-2");
  const d = device(); d.items.set(SAVE_IDS_KEY, '[null, {"mark": 3}]');
  assert.equal(createSaveIds(d, () => 0, numbers()).of(NOTE), "number-1");
});

test("a note that was tried openly and then made confidential keeps the number of that try, and leaves nothing on the device", () => {
  for (const open of [NOTE, { ...NOTE, confidential: false }, { ...NOTE, projectId: 4 }]) {
    for (const closedApp of [false, true]) {
      const d = device(), make = numbers(), ids = createSaveIds(d, () => 0, make);
      const id = ids.of(open);
      assert.equal(d.items.size, 1);
      const now = closedApp ? createSaveIds(d, () => 0, make) : ids, closed = { ...NOTE, confidential: true };
      assert.equal(now.of(closed), id);
      assert.equal(now.of(closed), id);
      assert.equal(d.items.size, 0);
      now.done(closed);
      assert.notEqual(now.of(closed), id, "the answer came: the same words again are a new note");
    }
  }
});
