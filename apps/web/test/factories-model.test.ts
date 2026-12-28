import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FACTORY,
  FACTORY_CHOICE_KEY,
  factoriesView,
  factoryLine,
  moreFactoriesWords,
  parseFactoriesReply,
  readChosenFactory,
  rememberChosenFactory,
} from "../src/factories-model.ts";
import type { FactoryListEntry } from "../src/factories-model.ts";
import type { DeviceStore } from "../src/device-store.ts";

const UPDATED = "2026-12-26T21:00:00Z";

function running(name: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name,
    on: true,
    loop: "running",
    updatedAt: UPDATED,
    running: 0,
    waiting: 0,
    needsYou: 0,
    ...overrides,
  };
}

function memoryStore(): DeviceStore & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string) {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      items.set(key, value);
    },
  };
}

test("the list reply keeps names, numbers and problems and drops extra fields", () => {
  const raw = {
    extra: "drop me",
    more: 2,
    problem: null,
    factories: [
      { ...running("alpha", { running: 2, waiting: 3, needsYou: 0 }), extra: "drop me" },
      { name: "beta", on: true, problem: "The status file cannot be read.", extra: "drop me" },
      { name: "gamma", on: false, extra: "drop me" },
    ],
  };
  const parsed = parseFactoriesReply(raw);
  assert.deepEqual(parsed, {
    factories: [
      { name: "alpha", on: true, loop: "running", updatedAt: UPDATED, running: 2, waiting: 3, needsYou: 0 },
      { name: "beta", on: true, problem: "The status file cannot be read." },
      { name: "gamma", on: false },
    ],
    more: 2,
    problem: null,
  });
  assert.equal(JSON.stringify(parsed).includes("drop me"), false);
});

test("wrong reply shapes give null from the parser", () => {
  const bad: unknown[] = [
    null,
    [],
    "reply",
    {},
    { factories: [], more: 0 },
    { factories: [], more: 0, problem: 7 },
    { factories: [], more: 0, problem: "" },
    { factories: [], more: -1, problem: null },
    { factories: [], more: 1.5, problem: null },
    { factories: "none", more: 0, problem: null },
    { factories: [null], more: 0, problem: null },
    { factories: [{ name: "Alpha", on: false }], more: 0, problem: null },
    { factories: [{ name: "alpha", on: "no" }], more: 0, problem: null },
    { factories: [{ name: "alpha", on: true }], more: 0, problem: null },
    { factories: [{ name: "alpha", on: true, problem: "" }], more: 0, problem: null },
    { factories: [running("alpha", { loop: "asleep" })], more: 0, problem: null },
    { factories: [running("alpha", { running: -1 })], more: 0, problem: null },
    { factories: [running("alpha", { waiting: 1.5 })], more: 0, problem: null },
    { factories: [running("alpha", { needsYou: "1" })], more: 0, problem: null },
    { factories: Array.from({ length: 21 }, (_, index) => running(`f-${index}`)), more: 0, problem: null },
  ];
  for (const value of bad) {
    assert.equal(parseFactoriesReply(value), null, JSON.stringify(value));
  }
});

test("each factory has one plain line for its state", () => {
  const base: FactoryListEntry = {
    name: "alpha",
    on: true,
    loop: "running",
    updatedAt: UPDATED,
    running: 0,
    waiting: 4,
    needsYou: 0,
  };
  assert.equal(factoryLine({ name: "alpha", on: false }), "Stopped");
  assert.equal(factoryLine({ ...base, running: 2 }), "Working: 2 running");
  assert.equal(factoryLine(base), "Idle");
  assert.equal(factoryLine({ ...base, loop: "stopped" }), "Stopped");
  assert.equal(factoryLine({ ...base, running: 2, needsYou: 1 }), "Needs you: 1");
  assert.equal(
    factoryLine({ name: "alpha", on: true, problem: "The status file cannot be read." }),
    "The status file cannot be read.",
  );
});

test("the picker appears only with two or more factories", () => {
  const one = factoriesView({
    factories: [running("alpha", { running: 2, waiting: 0, needsYou: 0 })],
    more: 0,
    problem: null,
  });
  assert.deepEqual(one, {
    factories: [{ name: "alpha", line: "Working: 2 running" }],
    chosen: "alpha",
    picker: false,
    more: 0,
    problem: null,
  });

  const two = factoriesView({
    factories: [
      running("alpha", { running: 2 }),
      running("beta", { needsYou: 1 }),
    ],
    more: 0,
    problem: null,
  });
  assert.deepEqual(two, {
    factories: [
      { name: "alpha", line: "Working: 2 running" },
      { name: "beta", line: "Needs you: 1" },
    ],
    chosen: "alpha",
    picker: true,
    more: 0,
    problem: null,
  });
});

test("a reply that is not the expected shape gives one factory and no picker", () => {
  for (const reply of [null, [], "reply", {}, { factories: "none", more: 0, problem: null }]) {
    assert.deepEqual(factoriesView(reply), {
      factories: [{ name: DEFAULT_FACTORY, line: "Stopped" }],
      chosen: DEFAULT_FACTORY,
      picker: false,
      more: 0,
      problem: null,
    });
  }

  assert.deepEqual(
    factoriesView({ factories: [], more: 0, problem: "The factories folder cannot be read." }),
    {
      factories: [{ name: DEFAULT_FACTORY, line: "The factories folder cannot be read." }],
      chosen: DEFAULT_FACTORY,
      picker: false,
      more: 0,
      problem: "The factories folder cannot be read.",
    },
  );
});

test("the view keeps the more count and the folder problem for the picker to say once", () => {
  const view = factoriesView({
    factories: [running("alpha"), running("beta")],
    more: 3,
    problem: "The factories folder cannot be read.",
  });
  assert.equal(view.picker, true);
  assert.equal(view.more, 3);
  assert.equal(view.problem, "The factories folder cannot be read.");
  assert.equal(moreFactoriesWords(view.more), "3 more factories.");
  assert.equal(moreFactoriesWords(1), "1 more factory.");
  assert.equal(moreFactoriesWords(0), null);
  assert.equal(moreFactoriesWords(-1), null);
  assert.equal(moreFactoriesWords(1.5), null);
  assert.equal(moreFactoriesWords(Number.NaN), null);
});

test("the chosen factory is remembered on this device", () => {
  const store = memoryStore();
  assert.equal(readChosenFactory(store), null);
  rememberChosenFactory("beta", store);
  assert.equal(store.items.get(FACTORY_CHOICE_KEY), "beta");
  assert.equal(readChosenFactory(store), "beta");

  const reply = {
    factories: [running("alpha"), running("beta")],
    more: 0,
    problem: null,
  };
  const view = factoriesView(reply, store);
  assert.equal(view.chosen, "beta");
  assert.equal(view.picker, true);

  const chosen = factoriesView(reply, "alpha", store);
  assert.equal(chosen.chosen, "alpha");
  assert.equal(factoriesView(reply, "gamma", store).chosen, "alpha");
});

test("a remembered name that is no longer listed falls back to the first", () => {
  const store = memoryStore();
  store.setItem(FACTORY_CHOICE_KEY, "gone");
  const view = factoriesView({
    factories: [running("alpha"), running("beta")],
    more: 0,
    problem: null,
  }, store);
  assert.equal(view.chosen, "alpha");
});

test("a blocked device store never throws and leaves the choice on the first", () => {
  const refused: DeviceStore = {
    getItem() {
      throw new Error("Storage is blocked.");
    },
    setItem() {
      throw new Error("Storage is blocked.");
    },
  };
  assert.doesNotThrow(() => rememberChosenFactory("beta", refused));
  assert.equal(readChosenFactory(refused), null);
  const view = factoriesView({
    factories: [running("alpha"), running("beta")],
    more: 0,
    problem: null,
  }, refused);
  assert.equal(view.chosen, "alpha");
  assert.doesNotThrow(() => rememberChosenFactory("Beta", refused));
  assert.equal(readChosenFactory(null), null);
});
