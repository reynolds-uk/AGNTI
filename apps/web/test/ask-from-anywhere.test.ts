// The find box: what is typed before it stands is kept, a question goes to Chat once, and a page opens with what it showed last.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxOpening, holdKey, takeKeys } from "../src/early-keys.ts";
import { askAtOnce, onQuestion, takeQuestion, waitingQuestion } from "../src/ask-at-once.ts";
import { forgetPages, keepPage, keptPage } from "../src/kept-pages.ts";

test("letters typed while the box is on its way are held for it, and no others", () => {
  assert.equal(holdKey("n"), false, "no box is opening");
  boxOpening(true);
  assert.deepEqual(["w", "h", "x", "Backspace", "o", " ", "🙂", "Shift", "ArrowDown", "Enter"].map(holdKey), [true, true, true, true, true, true, true, false, false, false]);
  assert.equal(takeKeys(), "who 🙂");
  assert.deepEqual([holdKey("n"), takeKeys()], [false, ""]);
  boxOpening(true); holdKey("a"); boxOpening(false);
  assert.deepEqual([holdKey("b"), takeKeys()], [false, ""], "a box that never came keeps nothing");
});

test("a question is asked once, by whoever shows Chat first", () => {
  let heard = 0;
  const off = onQuestion(() => { heard++; });
  askAtOnce("   ");
  assert.deepEqual([heard, waitingQuestion()], [0, null]);
  askAtOnce(" Who can help? ");
  assert.deepEqual([heard, waitingQuestion(), takeQuestion(), takeQuestion()], [1, "Who can help?", "Who can help?", null]);
  off();
  askAtOnce("Again");
  assert.deepEqual([heard, takeQuestion()], [1, "Again"]);
});

test("a page is there at once the second time, and nothing is left after signing out", () => {
  assert.equal(keptPage("mail"), null);
  keepPage("mail", { n: 1 });
  assert.deepEqual(keptPage("mail"), { n: 1 });
  keepPage("mail", null);
  assert.equal(keptPage("mail"), null);
  keepPage("mail", { n: 2 });
  forgetPages();
  assert.equal(keptPage("mail"), null);
});
