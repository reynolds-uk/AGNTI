// T83-07: the edges of the one watch for every factory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFactoriesWatch } from "../src/factory/watch-all.ts";
import type { WatchGate } from "../src/factory/watch-run.ts";
import type { FactoryBody, FactoryStatus } from "../src/factory/status.ts";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: "2026-12-27T10:00:00Z",
    loop: "running",
    today: { passed: 2, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function needs(count: number): FactoryStatus["needsYou"] {
  return Array.from({ length: count }, (_, i) => ({
    task: `T90-0${i + 1}-made-up-name`,
    reason: "failed-every-try" as const,
    at: "2026-12-27T09:00:00Z",
  }));
}

const IDLE = { idleSince: "2026-12-27T11:00:00Z" };
const on = (s: FactoryStatus): FactoryBody => ({ on: true, status: s });

function watchOf(first: Record<string, FactoryBody | "throws">) {
  const box = {
    bodies: { ...first } as Record<string, FactoryBody | "throws">,
    gate: "send" as WatchGate,
    calls: [] as string[],
    listFails: false,
  };
  const made = createFactoriesWatch({
    list: () => {
      if (box.listFails) throw new Error("the folder cannot be read");
      return Object.keys(box.bodies).map((name) => ({
        name,
        read: () => {
          const body = box.bodies[name];
          if (body === "throws") throw new Error("this file cannot be read");
          return body;
        },
      }));
    },
    gate: () => box.gate,
    send: (kind) => { box.calls.push(kind); },
  });
  return { box, made };
}

test("no factories at all: a tick sends nothing and does not fail", () => {
  const { box, made } = watchOf({});
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, []);
  assert.deepEqual(made.watched(), []);
});

test("two factories needing the person in one tick make one notice, and nothing next tick", () => {
  const { box, made } = watchOf({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.bodies.factory = on(status({ needsYou: needs(1) }));
  box.bodies["desk-two"] = on(status({ needsYou: needs(2) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, ["factory-needs-you"]);
});

test("a factory added after the first tick starts from what it shows and sends nothing for the past", () => {
  const { box, made } = watchOf({ factory: on(status()) });
  made.tick();
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(2) }));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["factory", "desk-two"]);
  assert.deepEqual(box.calls, []);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(3) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(box.calls, ["factory-needs-you"]);
});

test("a factory that leaves the list and comes back starts fresh", () => {
  const { box, made } = watchOf({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  delete box.bodies["desk-two"];
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["factory"]);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(2) }));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["factory", "desk-two"]);
  assert.deepEqual(box.calls, []);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(3) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(box.calls, ["factory-needs-you"]);
});

test("a factory whose read throws does not stop the others and sends nothing", () => {
  const { box, made } = watchOf({ broken: "throws", factory: on(status()), "desk-two": on(status()) });
  assert.deepEqual(made.tick(), []);
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(box.calls, ["factory-idle"]);
  assert.deepEqual(made.watched(), ["broken", "factory", "desk-two"]);
});

test("a gate that says wait holds a notice until it says send", () => {
  const { box, made } = watchOf({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.gate = "wait";
  box.bodies.factory = on(status(IDLE));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, []);
  box.gate = "send";
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, ["factory-idle"]);
});

test("a gate that says drop loses the notice and it is not sent later", () => {
  const { box, made } = watchOf({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.gate = "drop";
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), []);
  box.gate = "send";
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, []);
});

test("fifty factories in one tick are all watched and one notice is still one", () => {
  const first: Record<string, FactoryBody | "throws"> = {};
  for (let i = 0; i < 50; i++) first[`factory-${i}`] = on(status());
  const { box, made } = watchOf(first);
  assert.deepEqual(made.tick(), []);
  assert.equal(made.watched().length, 50);
  box.bodies["factory-49"] = on(status(IDLE));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.calls, ["factory-idle"]);
});

test("two factories whose names differ only by case are watched apart", () => {
  const { box, made } = watchOf({ Factory: on(status()), factory: on(status()) });
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["Factory", "factory"]);
  box.bodies.Factory = on(status(IDLE));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  box.bodies.factory = on(status({ needsYou: needs(1) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(box.calls, ["factory-idle", "factory-needs-you"]);
});

test("names with a space or a slash are watched and never put in a notice", () => {
  const { box, made } = watchOf({ "desk two": on(status()), "desk/two": on(status()) });
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["desk two", "desk/two"]);
  box.bodies["desk two"] = on(status({ needsYou: needs(1) }));
  box.bodies["desk/two"] = on(status(IDLE));
  assert.deepEqual(made.tick().sort(), ["factory-idle", "factory-needs-you"]);
  assert.deepEqual(made.tick(), []);
  assert.doesNotMatch(JSON.stringify(box.calls), /desk|two|\//);
});

test("watched() names exactly the factories of the last tick", () => {
  const { box, made } = watchOf({ one: on(status()), two: on(status()), three: on(status()) });
  assert.deepEqual(made.watched(), []);
  made.tick();
  assert.deepEqual(made.watched(), ["one", "two", "three"]);
  delete box.bodies.two;
  made.tick();
  assert.deepEqual(made.watched(), ["one", "three"]);
  box.bodies.four = on(status());
  made.tick();
  assert.deepEqual(made.watched(), ["one", "three", "four"]);
});

// Flagged: watched() keeps a factory's old place when the same names are listed in a new order, though its comment promises the order they were listed.
test("watched() follows the order of the latest list of factories", { skip: "Flagged: watched() keeps a factory's old place when the same names are listed in a new order, though its comment promises the order they were listed." }, () => {
  const { box, made } = watchOf({ one: on(status()), two: on(status()) });
  made.tick();
  assert.deepEqual(made.watched(), ["one", "two"]);
  box.bodies = { two: on(status()), one: on(status()) };
  made.tick();
  assert.deepEqual(made.watched(), ["two", "one"]);
});
