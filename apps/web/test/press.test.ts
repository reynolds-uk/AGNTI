import assert from "node:assert/strict";
import { test } from "node:test";
import { pressWatch } from "../src/press.ts";

function page() {
  const on = new Map<string, (event: { target: unknown }) => void>();
  const later: (() => void)[] = [];
  const win = { addEventListener: (type: string, run: (event: { target: unknown }) => void) => { on.set(type, run); } };
  const after = pressWatch(win, (run) => { later.push(run); });
  return { after, fire: (type: string, target: unknown = win) => on.get(type)!({ target }), settle: () => { while (later.length > 0) later.shift()!(); } };
}

test("with nothing pressed, leaving the field is acted on at once", () => {
  const p = page();
  const told: boolean[] = [];
  p.after((waited) => told.push(waited));
  assert.deepEqual(told, [false]);
});

test("while a button is pressed, nothing moves until its click has been given", () => {
  const p = page();
  const told: boolean[] = [];
  p.fire("pointerdown"); p.fire("mousedown");
  p.after((waited) => told.push(waited));
  p.fire("pointerup"); p.fire("mouseup");
  assert.deepEqual(told, [], "the click comes next, so not yet");
  p.settle();
  assert.deepEqual(told, [true]);
  p.after((waited) => told.push(waited));
  assert.deepEqual(told, [true, false], "the press is over");
});

test("on a phone the field is left between the finger lifting and the click", () => {
  const p = page();
  const told: boolean[] = [];
  p.fire("pointerdown"); p.fire("pointerup"); p.fire("mousedown");
  p.after((waited) => told.push(waited));
  p.fire("mouseup");
  assert.deepEqual(told, []);
  p.settle();
  assert.deepEqual(told, [true]);
});

test("a press that is taken away, by a scroll or by leaving the window, does not hold the box open", () => {
  for (const end of ["pointercancel", "blur", "dragend"]) {
    const p = page();
    const told: boolean[] = [];
    p.fire("pointerdown");
    p.after((waited) => told.push(waited));
    p.fire(end); p.settle();
    assert.deepEqual(told, [true], end);
  }
});

test("the field's own blur, in the middle of a long press, does not end it", () => {
  const p = page();
  const told: boolean[] = [];
  p.fire("pointerdown"); p.fire("mousedown");
  p.fire("blur", { a: "field" });
  p.after((waited) => told.push(waited));
  p.settle();
  assert.deepEqual(told, [], "the button is still down");
  p.fire("mouseup"); p.settle();
  assert.deepEqual(told, [true]);
});
