import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  factoriesView,
  moreFactoriesWords,
  rememberChosenFactory,
} from "../src/factories-model.ts";
import type { DeviceStore } from "../src/device-store.ts";
import {
  getFactory,
  getFactoryChange,
  getFactoryMarks,
  getFactoryTasks,
  holdFactoryTask,
  putFactoryMark,
  releaseFactoryTask,
  sendFactoryTask,
  setActiveFactory,
} from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function running(name: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name,
    on: true,
    loop: "running",
    updatedAt: "2026-12-26T21:00:00Z",
    running: 0,
    waiting: 0,
    needsYou: 0,
    ...overrides,
  };
}

function memoryStore(): DeviceStore {
  const items = new Map<string, string>();
  return {
    getItem(key: string) {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      items.set(key, value);
    },
  };
}

async function settle(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // Only the request address matters here.
  }
}

test("the picker lists every factory with its line, a tick on the chosen one, more and the folder problem", () => {
  const picker = source("factory-picker.tsx");
  assert.match(picker, /if \(!view\.picker\) return null/);
  assert.match(picker, /view\.factories\.find\(\(factory\) => factory\.name === view\.chosen\)/);
  assert.match(picker, /chosen\.name/);
  assert.match(picker, /chosen\.line/);
  assert.match(picker, /<ListGroup label=\{FACTORY_PICKER_LABEL\}>/);
  assert.match(picker, /<ListRow/);
  assert.match(picker, /factory\.name === view\.chosen/);
  assert.match(picker, /<Check aria-hidden/);
  assert.match(picker, /Chosen/);
  assert.match(picker, /moreFactoriesWords\(view\.more\)/);
  assert.match(picker, /view\.problem !== null/);
  assert.equal((picker.match(/view\.problem/g) ?? []).length >= 1, true);
  assert.equal((picker.match(/moreWords !== null/g) ?? []).length, 1);
  assert.match(picker, /min-h-tap/);
  assert.match(picker, /aria-expanded=\{open\}/);
  assert.match(picker, /focus-visible:-outline-offset-2/);
});

test("the picker model keeps names as written and only appears with two or more factories", () => {
  const longName = "a".repeat(41);
  const store = memoryStore();
  rememberChosenFactory(longName, store);
  const view = factoriesView({
    factories: [running(longName, { running: 2 }), running("beta", { needsYou: 1 })],
    more: 4,
    problem: null,
  }, store);
  assert.equal(view.picker, true);
  assert.equal(view.chosen, longName);
  assert.equal(view.factories[0]?.name, longName);
  assert.equal(view.factories[0]?.line, "Working: 2 running");
  assert.equal(moreFactoriesWords(view.more), "4 more factories.");

  const one = factoriesView({
    factories: [running("alpha"), running("beta")],
    more: 0,
    problem: null,
  });
  assert.equal(one.picker, true);
  assert.equal(factoriesView({ factories: [running("alpha")], more: 0, problem: null }).picker, false);
});

test("the sheet sends the chosen factory name into its status, tasks, marks, holds, releases and change requests", () => {
  const factory = source("factory.tsx");
  assert.match(factory, /getFactories\(\)/);
  assert.match(factory, /factoriesView\(factoriesReply, chosenName\)/);
  assert.match(factory, /rememberChosenFactory\(name\)/);
  assert.match(factory, /<FactoryPicker view=\{view\} onChoose=\{onChoose\}/);
  assert.match(factory, /getFactory\(undefined, factory\)/);
  assert.match(factory, /getFactoryTasks\(undefined, factory\)/);
  assert.match(factory, /getFactoryMarks\(undefined, factory\)/);
  assert.match(factory, /holdFactoryTask\(name, undefined, factory\)/);
  assert.match(factory, /releaseFactoryTask\(name, undefined, factory\)/);
  assert.match(factory, /<ChangeOpenSheet[^>]*factory=\{factory\}/);
  assert.match(factory, /setActiveFactory\(factory\)/);
  assert.match(factory, /const key = view\.picker \? `factory:\$\{view\.chosen\}` : "factory:single"/);
  assert.match(factory, /<FactorySheet key=\{key\}/);

  const change = source("change-open.tsx");
  assert.match(change, /getFactoryChange\(task, undefined, factory\)/);
  assert.match(change, /putFactoryMark\(taskName, next\.mark, next\.note, undefined, factory\)/);
});

test("calls that do not name a factory use the sheet's chosen factory, and an explicit null keeps the default route", async () => {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls.push(url);
    throw new TypeError("no network in this test");
  };
  const query = "?factory=desk-two";
  try {
    setActiveFactory("desk-two");
    await settle(getFactory(fetchFn));
    await settle(getFactoryTasks(fetchFn));
    await settle(sendFactoryTask({ title: "One" } as never, fetchFn));
    await settle(holdFactoryTask("TA-1.md", fetchFn));
    await settle(releaseFactoryTask("TA-1.md", fetchFn));
    await settle(getFactoryChange("TA-1", fetchFn));
    await settle(getFactoryMarks(fetchFn));
    await settle(putFactoryMark("TA-1", "looks-right", "", fetchFn));
    assert.deepEqual(calls, [
      `/api/factory${query}`,
      `/api/factory/tasks${query}`,
      `/api/factory/tasks${query}`,
      `/api/factory/tasks/TA-1.md/hold${query}`,
      `/api/factory/tasks/TA-1.md/release${query}`,
      `/api/factory/changes/TA-1${query}`,
      `/api/factory/changes${query}`,
      `/api/factory/changes/TA-1/mark${query}`,
    ]);

    calls.length = 0;
    await settle(getFactory(fetchFn, null));
    await settle(sendFactoryTask({ title: "One" } as never, fetchFn, null));
    assert.deepEqual(calls, ["/api/factory", "/api/factory/tasks"]);

    calls.length = 0;
    setActiveFactory("Not A Name");
    await settle(getFactory(fetchFn));
    assert.deepEqual(calls, ["/api/factory"]);
  } finally {
    setActiveFactory(null);
  }
});
