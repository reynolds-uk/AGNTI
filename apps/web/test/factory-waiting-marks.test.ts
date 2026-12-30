import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getFactoryMarks } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import {
  markBadge,
  parseFactoryMarks,
  waitingFromReply,
  waitingMarksCount,
  waitingMarksWords,
  waitingView,
} from "../src/factory-waiting-model.ts";
import type { FactoryWaiting, FactoryWaitingMark } from "../src/factory-waiting-model.ts";
import { states } from "../src/gallery/factory-data.ts";
import { onSignedOut } from "../src/signed-out.ts";

const AT = "2026-12-26T10:00:00.000Z";

function change(task: string, overrides: Partial<FactoryWaiting["changes"][number]> = {}): FactoryWaiting["changes"][number] {
  return {
    task,
    at: "2026-12-26T09:30:00.000Z",
    files: 1,
    added: 3,
    removed: 1,
    paths: ["apps/web/src/factory-waiting.tsx"],
    closed: false,
    ...overrides,
  };
}

function waiting(tasks: string[]): FactoryWaiting {
  const changes = tasks.map((task) => change(task));
  return {
    total: changes.length,
    files: changes.length,
    added: changes.length * 3,
    removed: changes.length,
    changes,
  };
}

function mark(task: string, value: string | null, note = ""): FactoryWaitingMark {
  return { task, mark: value as FactoryWaitingMark["mark"], note, markedAt: AT };
}

function reply(body: unknown, status = 200): FetchLike {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
}

test("each row carries its mark badge, a note-only row says Note, and an unmarked row has none", () => {
  assert.equal(markBadge("looks-right", ""), "Looks right");
  assert.equal(markBadge("set-aside", ""), "Set aside");
  assert.equal(markBadge("needs-a-reader", ""), "Needs a reader");
  assert.equal(markBadge(null, "Only a note."), "Note");
  assert.equal(markBadge(null, "   "), null);
  assert.equal(markBadge(null, ""), null);

  const view = waitingView(
    waiting(["T1-a", "T2-b", "T3-c", "T4-d", "T5-e"]),
    [
      mark("T1-a", "looks-right"),
      mark("T2-b", "set-aside"),
      mark("T3-c", "needs-a-reader"),
      mark("T4-d", null, "Wait for the measurements."),
      mark("T9-gone", "looks-right"),
    ],
  );
  assert.ok(view);
  const byTask = new Map(view.rows.map((row) => [row.task, row]));
  assert.equal(byTask.get("T1-a")?.badge, "Looks right");
  assert.equal(byTask.get("T1-a")?.mark, "looks-right");
  assert.equal(byTask.get("T2-b")?.badge, "Set aside");
  assert.equal(byTask.get("T3-c")?.badge, "Needs a reader");
  assert.equal(byTask.get("T4-d")?.badge, "Note");
  assert.equal(byTask.get("T5-e")?.badge, null);
  assert.equal(byTask.get("T9-gone"), undefined);
});

test("the first line counts looks right, set aside and not read, ignoring marks for changes no longer waiting", () => {
  assert.equal(
    waitingMarksWords(12, 5, 1),
    "12 changes waiting: 5 look right, 1 set aside, 6 not read",
  );
  assert.equal(
    waitingMarksWords(1, 1, 0),
    "1 change waiting: 1 looks right, 0 set aside, 0 not read",
  );

  const tasks = Array.from({ length: 12 }, (_, index) => `T-${index + 1}`);
  const marks: FactoryWaitingMark[] = [
    mark("T-1", "looks-right"),
    mark("T-2", "looks-right"),
    mark("T-3", "looks-right"),
    mark("T-4", "looks-right"),
    mark("T-5", "looks-right"),
    mark("T-6", "set-aside"),
    mark("T-7", "needs-a-reader"),
    mark("T-8", null, "Only a note."),
    mark("T-old", "looks-right"),
  ];
  const view = waitingView(waiting(tasks), marks);
  assert.ok(view);
  assert.equal(view.words, "12 changes waiting: 5 look right, 1 set aside, 6 not read");
  assert.equal(view.sentence, view.words);
  assert.deepEqual(waitingMarksCount(12, waiting(tasks).changes, marks), {
    looksRight: 5,
    setAside: 1,
    notRead: 6,
  });
});

test("without readable marks the list keeps its old sentence and shows no badges", () => {
  const value = waiting(["T1-a", "T2-b"]);
  const old = waitingView(value);
  assert.ok(old);
  assert.equal(old.words, "2 changes touching 2 files are waiting to be applied.");
  assert.equal(old.rows.every((row) => row.badge === null && row.mark === null), true);

  const unavailable = waitingView(value, null);
  assert.deepEqual(unavailable, old);

  const fromReply = waitingFromReply({ on: true, status: { waiting: value } as never }, null);
  assert.equal(fromReply?.words, old.words);
  assert.equal(fromReply?.rows.every((row) => row.badge === null), true);
});

test("marks are asked for with one encoded route and malformed or unreadable replies give plain states", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({
      kept: true,
      marks: [{ task: "T1-a", mark: "looks-right", note: "", markedAt: AT }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  assert.deepEqual(await getFactoryMarks(fetchFn), {
    kind: "ok",
    marks: [{ task: "T1-a", mark: "looks-right", note: "", markedAt: AT }],
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/factory/changes");
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[0]?.init.credentials, "same-origin");

  assert.deepEqual(
    await getFactoryMarks(reply({ kept: false, marks: [] })),
    { kind: "unset" },
  );
  assert.deepEqual(
    await getFactoryMarks(reply({ error: "Reviewing changes is not set up." }, 409)),
    { kind: "not-set-up" },
  );
  assert.deepEqual(
    await getFactoryMarks(reply({ error: "The marks file cannot be read." }, 500)),
    { kind: "failed", reason: "The marks file cannot be read." },
  );
  assert.deepEqual(
    await getFactoryMarks(async () => {
      throw new TypeError("Failed to fetch");
    }),
    { kind: "offline" },
  );
  const notJson: FetchLike = async () => new Response("plain words", { status: 200 });
  assert.deepEqual(await getFactoryMarks(notJson), {
    kind: "failed",
    reason: "The answer from AGNTI could not be read. Try again.",
  });
});

test("a malformed marks list is refused, never thrown, and a 401 signs out", async () => {
  const good = { task: "T1-a", mark: "looks-right", note: "", markedAt: AT };
  const bad: unknown[] = [
    null,
    [],
    "reply",
    { kept: "yes", marks: [] },
    { kept: true, marks: {} },
    { kept: true, marks: [null] },
    { kept: true, marks: [{ ...good, task: "" }] },
    { kept: true, marks: [{ ...good, mark: "approved" }] },
    { kept: true, marks: [{ ...good, note: 7 }] },
    { kept: true, marks: [{ ...good, note: "x".repeat(501) }] },
    { kept: true, marks: [{ ...good, markedAt: "yesterday" }] },
    { kept: true, marks: [good, good] },
  ];
  for (const value of bad) {
    assert.equal(parseFactoryMarks(value), null, JSON.stringify(value).slice(0, 100));
    assert.deepEqual(
      await getFactoryMarks(reply(value)),
      { kind: "failed", reason: "The answer from AGNTI could not be read. Try again." },
      JSON.stringify(value).slice(0, 100),
    );
  }

  let signedOutCalls = 0;
  const stop = onSignedOut(() => { signedOutCalls += 1; });
  try {
    await assert.rejects(
      getFactoryMarks(reply({ error: "Please sign in again." }, 401)),
      { message: "Please sign in again." },
    );
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test("the gallery Changes waiting state shows a mix of marks and the counting line", () => {
  const state = states.find((item) => item.state === "Changes waiting");
  assert.ok(state);
  const replyValue = state.replies["GET /api/factory/changes"];
  assert.ok(replyValue && "status" in replyValue && replyValue.status === 200);
  const parsed = parseFactoryMarks(replyValue.body);
  assert.ok(parsed);
  assert.equal(parsed.kept, true);
  const factoryReply = state.replies["GET /api/factory"];
  assert.ok(factoryReply && "status" in factoryReply && factoryReply.status === 200);
  const body = factoryReply.body as { status: { waiting: unknown } };
  const view = waitingView(body.status.waiting, parsed.marks);
  assert.ok(view);
  assert.equal(view.words, "12 changes waiting: 5 look right, 1 set aside, 6 not read");
  const badges = new Set(view.rows.map((row) => row.badge));
  assert.equal(badges.has("Looks right"), true);
  assert.equal(badges.has("Set aside"), true);
  assert.equal(badges.has("Needs a reader"), true);
  assert.equal(badges.has("Note"), true);
  assert.equal(badges.has(null), true);
});

test("the waiting rows draw badges, the sheet reads marks on open and again when the review sheet closes", () => {
  const waitingSource = readFileSync(new URL("../src/factory-waiting.tsx", import.meta.url), "utf8");
  assert.match(waitingSource, /marks\?: readonly FactoryWaitingMark\[\] \| null/);
  assert.match(waitingSource, /waitingFromReply\(reply, marks\)/);
  assert.match(waitingSource, /row\.badge !== null && <Tag>\{row\.badge\}<\/Tag>/);
  assert.match(waitingSource, /<Tag>Needs a reader<\/Tag>/);

  const factorySource = readFileSync(new URL("../src/factory.tsx", import.meta.url), "utf8");
  assert.match(factorySource, /getFactoryMarks/);
  assert.match(factorySource, /<FactoryWaiting reply=\{reply\} marks=\{marks\}/);
  assert.match(factorySource, /\[open, marksReload\]/);
  assert.match(factorySource, /setMarksReload\(\(count\) => count \+ 1\)/);
  assert.doesNotMatch(factorySource, /setInterval\([^)]*marks/i);
  assert.doesNotMatch(factorySource, /useLive<[^>]*Marks/);
});
