import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/factory-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactories, getFactory, getFactoryTasks } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import {
  factoriesView,
  factoryLine,
  moreFactoriesWords,
  parseFactoriesReply,
} from "../src/factories-model.ts";
import type { FactoriesReply } from "../src/factories-model.ts";
import { factorySurface } from "../src/factory-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const NOW = new Date("2026-12-26T08:00:00.000Z");
const FACTORY_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

const NEW_STATE_NAMES = [
  "Two factories, first chosen",
  "Two factories, second chosen",
  "Three factories, list open",
  "A factory with a problem",
  "Twenty factories with three more",
  "Factories folder unreadable",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing factory gallery state: ${name}`);
  return found;
}

function standIn(state: GalleryState): FetchLike {
  return (url, init) => fetchFromGallery(state.replies, url, init);
}

function listReplyOf(state: GalleryState): Reply {
  const reply = state.replies["GET /api/factories"];
  if (!reply) throw new Error(`${state.state}: missing GET /api/factories`);
  return reply;
}

function factoriesOf(state: GalleryState): FactoriesReply {
  const reply = listReplyOf(state);
  assert.equal("status" in reply, true, state.state);
  if (!("status" in reply)) throw new Error(`${state.state}: expected a reply`);
  assert.equal(reply.status, 200, state.state);
  const parsed = parseFactoriesReply(reply.body);
  if (!parsed) throw new Error(`${state.state}: expected a factories reply`);
  return parsed;
}

test("the factory gallery lists the new multi-factory states with plain notes and made-up names", () => {
  for (const name of NEW_STATE_NAMES) {
    const state = stateNamed(name);
    assert.equal(state.surface, "Factory", name);
    assert.equal(typeof state.note, "string", name);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, name);
    assert.doesNotMatch(state.note ?? "", /!/, name);
    assert.ok(state.replies["GET /api/factories"], name);
    if (state.chosenFactory !== undefined) {
      assert.match(state.chosenFactory, FACTORY_NAME_PATTERN, name);
      assert.ok(
        state.replies[`GET /api/factory?factory=${state.chosenFactory}`],
        `${name}: chosen factory status`,
      );
      assert.ok(
        state.replies[`GET /api/factory/tasks?factory=${state.chosenFactory}`],
        `${name}: chosen factory tasks`,
      );
    }
    for (const entry of factoriesOf(state).factories) {
      assert.match(entry.name, FACTORY_NAME_PATTERN, name);
    }
  }
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);
});

test("two factories are listed in name order and the first chosen shows cloud-runner's own status and tasks", async () => {
  const state = stateNamed("Two factories, first chosen");
  const list = factoriesOf(state);
  assert.deepEqual(list.factories.map((entry) => entry.name), ["cloud-runner", "desk-two"]);
  assert.equal(list.more, 0);
  assert.equal(list.problem, null);
  assert.equal(state.chosenFactory, "cloud-runner");

  const view = factoriesView(list, state.chosenFactory);
  assert.equal(view.picker, true);
  assert.equal(view.chosen, "cloud-runner");
  assert.deepEqual(view.factories, [
    { name: "cloud-runner", line: "Working: 2 running" },
    { name: "desk-two", line: "Working: 1 running" },
  ]);

  const reply = await getFactory(standIn(state), "cloud-runner");
  assert.equal(reply.on, true);
  if (!reply.on || !("status" in reply)) throw new Error("expected cloud-runner status");
  assert.equal(reply.status.loop, "running");
  assert.equal(reply.status.running?.length, 2);
  assert.ok(reply.status.tasks.some((task) => task.id === "quote-kitchen"));

  const inbox = await getFactoryTasks(standIn(state), "cloud-runner");
  assert.equal(inbox.kind, "ok");
  if (inbox.kind !== "ok") throw new Error("expected cloud-runner inbox");
  assert.deepEqual(inbox.tasks.map((task) => task.title), ["Paint the hallway"]);
});

test("two factories with the second chosen show desk-two's own status and tasks", async () => {
  const state = stateNamed("Two factories, second chosen");
  const list = factoriesOf(state);
  assert.deepEqual(list.factories.map((entry) => entry.name), ["cloud-runner", "desk-two"]);
  assert.equal(state.chosenFactory, "desk-two");

  const view = factoriesView(list, state.chosenFactory);
  assert.equal(view.picker, true);
  assert.equal(view.chosen, "desk-two");

  const reply = await getFactory(standIn(state), "desk-two");
  assert.equal(reply.on, true);
  if (!reply.on || !("status" in reply)) throw new Error("expected desk-two status");
  assert.equal(reply.status.loop, "running");
  assert.equal(reply.status.today.passed, 4);
  assert.ok(reply.status.tasks.some((task) => task.id === "family-meals"));
  const surface = factorySurface({
    online: true,
    loading: false,
    error: null,
    reply,
    now: NOW,
  });
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected desk-two status view");
  assert.equal(surface.view.doing, "Working: 1 running, 1 waiting, 2 passed.");

  const inbox = await getFactoryTasks(standIn(state), "desk-two");
  assert.equal(inbox.kind, "ok");
  if (inbox.kind !== "ok") throw new Error("expected desk-two inbox");
  assert.deepEqual(
    inbox.tasks.map((task) => task.title),
    ["Write the shopping list for the weekend"],
  );
});

test("three factories show the list open with a tick on the chosen one", async () => {
  const state = stateNamed("Three factories, list open");
  assert.equal(state.pickerOpen, true);
  const list = factoriesOf(state);
  assert.deepEqual(
    list.factories.map((entry) => entry.name),
    ["cloud-runner", "desk-two", "garden-room"],
  );
  assert.equal(list.more, 0);
  assert.equal(list.problem, null);

  const view = factoriesView(list, state.chosenFactory);
  assert.equal(view.picker, true);
  assert.equal(view.chosen, "desk-two");
  assert.equal(view.factories.length, 3);
  assert.equal(view.factories.find((factory) => factory.name === "garden-room")?.line, "Stopped");
  assert.equal(moreFactoriesWords(view.more), null);

  const reply = await getFactory(standIn(state), "desk-two");
  assert.equal(reply.on, true);
  if (!reply.on || !("status" in reply)) throw new Error("expected desk-two status");
  assert.equal(reply.status.tasks.length, 4);
});

test("one factory with a status file problem shows its problem line and problem state", async () => {
  const state = stateNamed("A factory with a problem");
  const list = factoriesOf(state);
  const problemEntry = list.factories.find((entry) => entry.name === "desk-two");
  assert.ok(problemEntry && problemEntry.on && "problem" in problemEntry);
  if (!problemEntry || !problemEntry.on || !("problem" in problemEntry)) {
    throw new Error("expected a factory with a problem");
  }
  assert.doesNotMatch(problemEntry.problem, /!/);
  assert.equal(factoryLine(problemEntry), problemEntry.problem);

  const view = factoriesView(list, state.chosenFactory);
  assert.equal(view.chosen, "desk-two");
  assert.equal(view.factories.find((factory) => factory.name === "desk-two")?.line, problemEntry.problem);

  const reply = await getFactory(standIn(state), "desk-two");
  const surface = factorySurface({
    online: true,
    loading: false,
    error: null,
    reply,
    now: NOW,
  });
  assert.equal(surface.kind, "problem");
  if (surface.kind !== "problem") throw new Error("expected a problem state");
  assert.equal(surface.problem, problemEntry.problem);
  assert.match(surface.check, /AGNTI_FACTORY_FILE/);
});

test("twenty factories are listed with three more and the list stays in name order", () => {
  const state = stateNamed("Twenty factories with three more");
  assert.equal(state.pickerOpen, true);
  const list = factoriesOf(state);
  assert.equal(list.factories.length, 20);
  assert.equal(list.more, 3);
  assert.equal(list.problem, null);
  const names = list.factories.map((entry) => entry.name);
  assert.deepEqual(names, [...names].sort());
  assert.equal(new Set(names).size, 20);
  assert.ok(names.includes("cloud-runner"));
  assert.ok(names.includes("desk-two"));

  const view = factoriesView(list, state.chosenFactory);
  assert.equal(view.picker, true);
  assert.equal(view.chosen, state.chosenFactory);
  assert.equal(view.more, 3);
  assert.equal(moreFactoriesWords(view.more), "3 more factories.");
  assert.equal(list.factories.every((entry) => factoryLine(entry).length > 0), true);
});

test("when the factories folder cannot be read the single factory still shows", async () => {
  const state = stateNamed("Factories folder unreadable");
  const list = factoriesOf(state);
  assert.deepEqual(list.factories, []);
  assert.equal(list.more, 0);
  assert.equal(typeof list.problem, "string");
  assert.doesNotMatch(list.problem ?? "", /!/);
  assert.equal(state.chosenFactory, undefined);

  const view = factoriesView(list);
  assert.equal(view.picker, false);
  assert.equal(view.chosen, "factory");
  assert.equal(view.factories.length, 1);
  assert.equal(view.factories[0]?.name, "factory");
  assert.equal(view.factories[0]?.line, list.problem);
  assert.equal(view.problem, list.problem);

  const reply = await getFactory(standIn(state));
  assert.equal(reply.on, true);
  if (!reply.on || !("status" in reply)) throw new Error("expected the single factory status");
  assert.equal(reply.status.tasks.length, 6);
  const inbox = await getFactoryTasks(standIn(state));
  assert.equal(inbox.kind, "ok");
  if (inbox.kind === "ok") assert.deepEqual(inbox.tasks, []);
});

test("in every multi-factory state the chosen factory's line agrees with the status under it", async () => {
  const multi = states.filter(
    (state) => state.replies["GET /api/factories"] !== undefined && state.chosenFactory !== undefined,
  );
  assert.equal(multi.length, 5);
  for (const state of multi) {
    const list = factoriesOf(state);
    const view = factoriesView(list, state.chosenFactory);
    const entry = list.factories.find((item) => item.name === view.chosen);
    const chosenLine = view.factories.find((factory) => factory.name === view.chosen)?.line;
    assert.ok(entry, state.state);
    assert.ok(chosenLine, state.state);

    const reply = await getFactory(standIn(state), state.chosenFactory ?? null);
    const surface = factorySurface({
      online: true,
      loading: false,
      error: null,
      reply,
      now: NOW,
    });
    if (surface.kind === "problem") {
      assert.equal(entry.on && "problem" in entry ? entry.problem : null, surface.problem, state.state);
      assert.equal(chosenLine, surface.problem, state.state);
      continue;
    }
    if (surface.kind !== "empty" && surface.kind !== "one" && surface.kind !== "many") {
      throw new Error(`${state.state}: expected a status surface, got ${surface.kind}`);
    }
    const doing = surface.view.doing;
    if (chosenLine === "Idle") {
      assert.equal(doing, "Idle: nothing is waiting.", state.state);
      assert.ok(entry.on && !("problem" in entry), state.state);
      if (entry.on && !("problem" in entry)) {
        assert.equal(entry.loop, "running", state.state);
        assert.equal(entry.running, 0, state.state);
        assert.equal(entry.waiting, 0, state.state);
        assert.equal(entry.needsYou, 0, state.state);
      }
      continue;
    }
    if (chosenLine.startsWith("Working: ")) {
      const words = /^Working: (\d+) running, (\d+) waiting, (\d+) passed\.$/.exec(doing);
      assert.ok(words, `${state.state}: ${doing}`);
      assert.equal(chosenLine, `Working: ${words[1]} running`, state.state);
      assert.ok(entry.on && !("problem" in entry), state.state);
      if (entry.on && !("problem" in entry)) {
        assert.equal(entry.loop, "running", state.state);
        assert.equal(entry.running, Number(words[1]), state.state);
        assert.equal(entry.waiting, Number(words[2]), state.state);
      }
      continue;
    }
    if (chosenLine === "Stopped") {
      assert.equal(doing, "Stopped.", state.state);
      continue;
    }
    throw new Error(`${state.state}: unexpected chosen line ${chosenLine}`);
  }
});

test("the entries draw the real factory sheet and drive the picker only when the state asks", () => {
  const source = readFileSync(
    fileURLToPath(new URL("../src/gallery/factory-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/factory\.tsx"/);
  assert.match(source, /<BeingBuiltSheet\b/);
  assert.match(source, /function PreparedFactory/);
  assert.match(source, /function AutoOpenPicker/);
  assert.match(source, /state\.chosenFactory/);
  assert.match(source, /state\.pickerOpen === true/);
  assert.match(source, /rememberChosenFactory/);
  assert.doesNotMatch(source, /\bfetch\(/);
});
