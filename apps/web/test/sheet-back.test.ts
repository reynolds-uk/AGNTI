// Going back with a sheet open closes the sheet that is on top, and the page stays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSheetBack } from "../src/sheet-back-model.ts";

const setUp = () => { const went: number[] = []; const closed: string[] = []; const back = createSheetBack({ go: (by) => went.push(by) }); return { went, closed, back, sheet: (name: string, byAddress = false) => back.add({ close: () => closed.push(name), byAddress }) }; };

test("one step back closes the top sheet alone, undoes the step, and the app hears of neither", () => {
  const { went, closed, back, sheet } = setUp();
  sheet("note");
  const away = sheet("question");
  assert.equal(back.moved(true), true);
  assert.deepEqual(closed, ["question"]);
  assert.deepEqual(went, [1]);
  assert.equal(back.moved(false), true, "the step that undoes it is not for the app either");
  away();
  assert.equal(back.moved(true), true);
  assert.deepEqual(closed, ["question", "note"]);
});

test("without a sheet, forward, and with a sheet that has its own address, the step is the app's", () => {
  const { went, closed, back, sheet } = setUp();
  assert.equal(back.moved(true), false);
  const away = sheet("note");
  assert.equal(back.moved(false), false);
  sheet("reader", true);
  assert.equal(back.moved(true), false);
  away();
  assert.deepEqual([went, closed], [[], []]);
});

test("a sheet that is taken off twice does not take another with it", () => {
  const { closed, back, sheet } = setUp();
  sheet("first");
  const away = sheet("second");
  away(); away();
  assert.equal(back.moved(true), true);
  assert.deepEqual(closed, ["first"]);
});
