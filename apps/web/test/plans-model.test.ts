// What is left of a plan, in words, and what is made of an answer that is not whole.
import test from "node:test";
import assert from "node:assert/strict";
import { leftWords, readPlans, routesComes, routesLine, silentWords, tellsWords } from "../src/plans-model.ts";
import { PLANS, PLANS_ON } from "../src/gallery/ais-data.ts";

const now = new Date(2026, 11, 31, 10);
const at = (d: number, h: number): string => new Date(2026, 11, d, h).toISOString();

test("what is left is said with the time it starts again", () => {
  assert.equal(leftWords({ left: 0.584, window: "week", resets: at(31, 15) }, now), "58% left until 15:00");
  assert.equal(leftWords({ left: 0.1, window: "week", resets: at(32, 9) }, now), "10% left until tomorrow at 09:00");
  assert.equal(leftWords({ left: 0.1, window: "week", resets: at(35, 9) }, now), "10% left until the 4th of January at 09:00");
  assert.equal(leftWords({ left: 0.1, window: "5 hours", resets: null }, now), "10% left of the 5 hours");
  assert.equal(leftWords({ left: 0.1, window: null, resets: null }, now), "10% left of the plan");
  assert.equal(leftWords({ until: at(31, 15) }, now), "At its limit. It opens at 15:00");
  assert.equal(leftWords({ until: null }, now), "At its limit");
});

test("the row says how Routes stands, in every state", () => {
  assert.equal(routesLine(PLANS, now), "Routes is left out");
  assert.equal(routesLine({ ...PLANS, routes: { ...PLANS.routes, on: true, waits: true } }, now), "Comes with your first plan");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, at: at(31, 9) } }, now), "Routes looked at 09:00. You keep 20%");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, installing: true } }, now), "Routes is being put in");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, reached: false } }, now), "Routes could not be asked");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, at: null } }, now), "Routes has not been asked yet");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, at: null, silent: "it did not finish within 30 seconds" } }, now), "Routes gave no answer");
  assert.equal(routesLine({ ...PLANS_ON, routes: { ...PLANS_ON.routes, at: null, asking: true } }, now), "Routes is looking");
  assert.equal(silentWords("it said: no such file."), "Routes gave no answer: it said: no such file. Until it does, AGNTI learns of a limit when it meets one.");
  assert.equal(tellsWords(["A", "B"]), " Today it can tell for A and B.");
  assert.equal(tellsWords([]), "");
  assert.match(routesComes(["A", "B"]), /^With A or B comes Routes, a free program from routes\.sh\./);
});

test("an answer that is not whole is not guessed at", () => {
  for (const v of [null, {}, { routes: {}, left: {} }, { routes: {}, left: {}, keep: 20 }]) assert.equal(readPlans(v), null);
  assert.deepEqual(readPlans(JSON.parse(JSON.stringify(PLANS_ON))), PLANS_ON);
  assert.deepEqual(readPlans({ ...PLANS, left: { a: { left: "half" }, b: 3, c: { left: 0.5, resets: "never" } } })!.left, { a: { until: null }, c: { left: 0.5, window: null, resets: null } });
});
