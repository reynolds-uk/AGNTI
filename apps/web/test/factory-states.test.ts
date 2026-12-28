// Design pass for what the factory is building: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed body lines from text-sm to text-md.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the offline Reload to a disabled design-system Button with its reason; Retry and Reload use Button and show loading at once.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error, offline: changed by adding factorySurface and drawing every state from it.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already; controls and rows come from the design system and gaps are at least 8 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through Sheet, Button and ListRow.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the live-region announcement; names and list markup were already there.
// 9. On a desk the surface uses the side-panel width; on a phone it respects the safe areas: changed by adding the bottom safe-area spacer on phones; desk width comes from Sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after a delay.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain offline and empty words; dates stay in the model through dates.ts.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FACTORY_EMPTY_BODY,
  FACTORY_EMPTY_TITLE,
  FACTORY_ERROR_TITLE,
  FACTORY_LOADING_LABEL,
  FACTORY_OFFLINE_BODY,
  FACTORY_OFFLINE_TITLE,
  FACTORY_OFFLINE_WHY,
  FACTORY_OFF_WORDS,
  factorySurface,
  headlineWords,
  surfaceAnnouncement,
} from "../src/factory-model.ts";
import type {
  FactoryReply,
  FactoryStatus,
  FactorySurfaceInput,
  FactoryTask,
} from "../src/factory-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const NOW = new Date(Date.parse(UPDATED) + 60 * 60 * 1000);

function task(id: string, state: FactoryTask["state"] = "waiting", title = `Task ${id}`): FactoryTask {
  return { id, title, state };
}

function status(tasks: FactoryTask[] = [], overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks,
    ...overrides,
  };
}

function input(overrides: Partial<FactorySurfaceInput> = {}): FactorySurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    reply: null,
    now: NOW,
    ...overrides,
  };
}

function statusReply(tasks: FactoryTask[] = []): FactoryReply {
  return { on: true, status: status(tasks) };
}

test("no reply while online is loading, even before the request flag is set", () => {
  const beforeStart = factorySurface(input());
  assert.deepEqual(beforeStart, { kind: "loading", label: FACTORY_LOADING_LABEL });

  const loading = factorySurface(input({ loading: true }));
  assert.deepEqual(loading, { kind: "loading", label: FACTORY_LOADING_LABEL });
});

test("a factory that is off has its own state and words", () => {
  const state = factorySurface(input({ reply: { on: false } }));

  assert.deepEqual(state, { kind: "off", words: FACTORY_OFF_WORDS });
  assert.equal(FACTORY_OFF_WORDS, "The factory is off.");
});

test("a problem reply shows the problem words and what to check", () => {
  const problem = "the factory file is not valid JSON";
  const state = factorySurface(input({ reply: { on: true, problem } }));

  assert.equal(state.kind, "problem");
  if (state.kind !== "problem") throw new Error("expected a problem");
  assert.equal(state.problem, problem);
  assert.match(state.check, /AGNTI_FACTORY_FILE/);
  assert.match(state.check, /Record machine/);
});

test("a failed request is the error state with the plain reason", () => {
  const reason = "The Record machine did not answer.";
  const state = factorySurface(input({ error: reason }));

  assert.deepEqual(state, { kind: "error", title: FACTORY_ERROR_TITLE, reason });
});

test("a status with no tasks is the empty state with a sentence and a next step", () => {
  const state = factorySurface(input({ reply: statusReply([]) }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, FACTORY_EMPTY_TITLE);
  assert.equal(state.body, FACTORY_EMPTY_BODY);
  assert.equal(state.view.groups.length, 0);
  assert.match(state.title, /^[A-Z]/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
});

test("a status with one task is the one-item state with its group", () => {
  const only = task("T30-01", "running", "Design pass");
  const state = factorySurface(input({ reply: statusReply([only]) }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.groups.length, 1);
  assert.deepEqual(state.view.groups[0].tasks, [only]);
});

test("a status with many tasks is the many-items state in state order", () => {
  const tasks = [
    task("p1", "passed"),
    task("r1", "running"),
    task("w1", "waiting"),
    task("f1", "failed"),
  ];
  const state = factorySurface(input({ reply: statusReply(tasks) }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.view.groups.map((group) => group.state), ["running", "waiting", "failed", "passed"]);
  assert.equal(state.view.groups.reduce((n, group) => n + group.tasks.length, 0), 4);
});

test("offline wins and says so with the reason the network button is disabled", () => {
  const states = [
    factorySurface(input({ online: false })),
    factorySurface(input({ online: false, loading: true })),
    factorySurface(input({ online: false, error: "Network is down." })),
    factorySurface(input({ online: false, reply: statusReply([task("t1")]) })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, FACTORY_OFFLINE_TITLE);
    assert.equal(state.body, FACTORY_OFFLINE_BODY);
    assert.equal(state.why, FACTORY_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.doesNotMatch(state.body, /!/);
  }
});

test("loading moves to each other state", () => {
  const loading = factorySurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<FactorySurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["off", { loading: false, reply: { on: false } }, "off"],
    ["problem", { loading: false, reply: { on: true, problem: "the file is missing" } }, "problem"],
    ["empty", { loading: false, reply: statusReply([]) }, "empty"],
    ["one", { loading: false, reply: statusReply([task("t1")]) }, "one"],
    ["many", { loading: false, reply: statusReply([task("t1"), task("t2", "passed")]) }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = factorySurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading: Partial<FactorySurfaceInput> = {
    loading: true,
    reply: statusReply([task("t1")]),
  };
  assert.equal(factorySurface(input(backToLoading)).kind, "loading");
});

test("the live region announces loading, loaded, off and offline, leaving errors and problems to alerts", () => {
  assert.equal(surfaceAnnouncement(factorySurface(input({ loading: true }))), FACTORY_LOADING_LABEL);
  assert.equal(surfaceAnnouncement(factorySurface(input({ reply: statusReply([]) }))), "What's being built loaded.");
  assert.equal(surfaceAnnouncement(factorySurface(input({ reply: statusReply([task("t1")]) }))), "What's being built loaded.");
  assert.equal(surfaceAnnouncement(factorySurface(input({ reply: statusReply([task("t1"), task("t2")]) }))), "What's being built loaded.");
  assert.equal(surfaceAnnouncement(factorySurface(input({ reply: { on: false } }))), FACTORY_OFF_WORDS);
  assert.equal(surfaceAnnouncement(factorySurface(input({ online: false }))), "You're offline.");
  assert.equal(surfaceAnnouncement(factorySurface(input({ error: "No answer." }))), "");
  assert.equal(surfaceAnnouncement(factorySurface(input({ reply: { on: true, problem: "Bad file." } }))), "");
});

test("the overview carries the freshness line, loop and today counts with the task list", () => {
  const stale = status([task("t1")], {
    updatedAt: "2026-12-18T17:00:00Z",
    loop: "paused",
    today: { passed: 4, failed: 1 },
  });
  const state = factorySurface(input({ reply: { on: true, status: stale } }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.fresh.warning, true);
  assert.match(state.view.fresh.words, /This may be out of date\./);
  assert.equal(state.view.loopWords, "The loop is paused");
  assert.equal(state.view.today.words, "Today: 4 passed, 1 failed");
});

test("the first line says whether the loop is working, what it is on and how old the news is", () => {
  const running = task("r1", "running", "Order the wall tiles for the hallway");
  const reply = { on: true as const, status: status([running]) };
  const state = factorySurface(input({ reply }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(
    state.view.headline,
    "The loop is running on Order the wall tiles for the hallway · Updated 1 hour ago",
  );
  assert.equal(state.view.firstLine, state.view.headline);
  assert.equal(state.view.summary, state.view.headline);
  assert.match(state.view.headline, /^The loop is running on Order the wall tiles/);
  assert.match(state.view.headline, /· Updated 1 hour ago$/);
});

test("the headline names several running tasks, the next waiting task, or none", () => {
  const first = task("r1", "running", "First task");
  const second = task("r2", "running", "Second task");
  assert.equal(headlineWords(status([first, second])), "The loop is running on First task and 1 more");

  const waiting = task("w1", "waiting", "Waiting task");
  assert.equal(headlineWords(status([waiting])), "The loop is running, next: Waiting task");
  assert.equal(headlineWords(status([])), "The loop is running on no task");
  assert.equal(
    headlineWords(status([first], { loop: "paused" })),
    "The loop is paused on First task",
  );
  assert.equal(headlineWords(status([], { loop: "stopped" })), "The loop is stopped");
});

test("group headings count exactly the rows they show", () => {
  const tasks = [
    task("p1", "passed"),
    task("p2", "passed"),
    task("f1", "failed"),
    task("r1", "running"),
  ];
  const state = factorySurface(input({ reply: statusReply(tasks) }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  for (const group of state.view.groups) {
    assert.equal(group.tasks.length, tasks.filter((item) => item.state === group.state).length);
  }
  assert.equal(
    state.view.groups.reduce((total, group) => total + group.tasks.length, 0),
    tasks.length,
  );
});

const source = readFileSync(new URL("../src/factory.tsx", import.meta.url), "utf8");

test("the factory surface lists its design fixes at the top in at most eight lines", () => {
  const lines = source.split("\n").slice(0, 12).filter((line) => line.startsWith("// Design:"));
  assert.ok(lines.length >= 1);
  assert.ok(lines.length <= 8);
});

test("the factory surface lets the model choose its parts and draws one missing details line", () => {
  assert.match(source, /factoryParts\(/);
  assert.match(source, /hasPart\("running"\)/);
  assert.match(source, /hasPart\("waiting"\)/);
  assert.match(source, /hasPart\("recent"\)/);
  assert.match(source, /hasPart\("held"\)/);
  assert.match(source, /hasPart\("usage"\)/);
  assert.match(source, /parts\.missing && <p[^>]*>\{MISSING_DETAILS_WORDS\}<\/p>/);
  assert.match(source, /<StatusSummary view=\{view\} \/>/);
  assert.doesNotMatch(source, />\{NOT_AVAILABLE_YET\}<\/p>/);
});

test("the factory surface wraps titles, uses quiet single-row empty and offline states and has one primary New task action", () => {
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
  assert.match(source, /SectionHeader title="Running"/);
  assert.match(source, /SectionHeader[\s\S]{0,80}title="Waiting"/);
  assert.match(source, /SectionHeader title="Recent"/);
  assert.match(source, /SectionHeader[\s\S]{0,80}title="Held"/);
  assert.match(source, /\{state\.kind === "empty" && \([\s\S]*?<ListGroup label="Being built">[\s\S]*?<ListRow[\s\S]*?state\.body[\s\S]*?look="quiet"/);
  assert.match(source, /\{state\.kind === "offline" && \([\s\S]*?<ListGroup label="Being built">[\s\S]*?<ListRow[\s\S]*?state\.body/);
  assert.match(source, /view\.doing/);
  assert.match(source, /view\.usageLine/);
  assert.match(source, /NEW_TASK_LABEL/);
  assert.match(source, /setNewTaskOpen\(true\)/);
  assert.match(source, /SENT_TO_INBOX_WORDS/);
  assert.match(source, /ShowAll/);
  assert.doesNotMatch(source, /look="primary"/);
});
