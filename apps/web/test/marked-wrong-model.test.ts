import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { when } from "../src/dates.ts";
import { closeFeedback, getOpenFeedback } from "../src/feedback-api.ts";
import type { OpenFeedback } from "../src/feedback-api.ts";
import {
  MARKED_WRONG_EMPTY_BODY,
  MARKED_WRONG_EMPTY_TITLE,
  MARKED_WRONG_ERROR_REASON,
  MARKED_WRONG_ERROR_TITLE,
  MARKED_WRONG_LOADING_LABEL,
  MARKED_WRONG_OFFLINE_BODY,
  MARKED_WRONG_OFFLINE_TITLE,
  MARKED_WRONG_OFFLINE_WHY,
  MARKED_WRONG_RETRY_LABEL,
  MARKED_WRONG_SETTLE_LABEL,
  MARKED_WRONG_SETTLED_STATUS,
  MARKED_WRONG_SETTLING_LABEL,
  MARKED_WRONG_TITLE,
  MARKED_WRONG_TO_SETTLE_TITLE,
  markedWrongAction,
  markedWrongAnnouncement,
  markedWrongFirstLine,
  markedWrongKindWord,
  markedWrongRows,
  markedWrongSpokenLabel,
  markedWrongSurface,
  settleMarkedWrongList,
} from "../src/marked-wrong-model.ts";
import {
  accountRowsWithMarkedWrong,
  accountSheetRows,
  MARKED_WRONG_ROW,
} from "../src/account-rows-model.ts";
import { PALETTE_COMMANDS, filterPalette, paletteRows } from "../src/palette-model.ts";
import { states } from "../src/gallery/marked-wrong-data.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

function note(
  id: number,
  kind: OpenFeedback["kind"],
  about: string | null,
  text: string | null,
  createdAt: string,
): OpenFeedback {
  return { id, kind, about, note: text, createdAt };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const EARLIER = new Date(2026, 11, 14, 9, 5);
const MIDDLE = new Date(2026, 11, 15, 14, 32);
const LATER = new Date(2026, 11, 16, 18, 0);

const UNSORTED: OpenFeedback[] = [
  note(1, "answer", "the first question", "It said white.", EARLIER.toISOString()),
  note(3, "screen", "the Work screen", "It hid a job.", LATER.toISOString()),
  note(2, "job", "Price the roof", "It was cheap.", MIDDLE.toISOString()),
];

test("the list surface has plain states for loading, error, offline and empty", () => {
  const loading = markedWrongSurface({ online: true, loading: true, error: null, notes: null });
  assert.deepEqual(loading, { kind: "loading", label: MARKED_WRONG_LOADING_LABEL });

  const failed = markedWrongSurface({
    online: true,
    loading: false,
    error: "The server could not be reached.",
    notes: null,
  });
  assert.deepEqual(failed, {
    kind: "error",
    title: MARKED_WRONG_ERROR_TITLE,
    reason: "The server could not be reached.",
    retryLabel: MARKED_WRONG_RETRY_LABEL,
  });
  const blank = markedWrongSurface({ online: true, loading: false, error: "  ", notes: null });
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, MARKED_WRONG_ERROR_REASON);

  const offline = markedWrongSurface({ online: false, loading: false, error: null, notes: null });
  assert.deepEqual(offline, {
    kind: "offline",
    title: MARKED_WRONG_OFFLINE_TITLE,
    body: MARKED_WRONG_OFFLINE_BODY,
    why: MARKED_WRONG_OFFLINE_WHY,
  });

  const empty = markedWrongSurface({ online: true, loading: false, error: null, notes: [] });
  assert.deepEqual(empty, {
    kind: "empty",
    title: MARKED_WRONG_EMPTY_TITLE,
    body: MARKED_WRONG_EMPTY_BODY,
  });
  assert.equal(MARKED_WRONG_EMPTY_TITLE, "Nothing is marked wrong.");
  assert.equal(
    MARKED_WRONG_EMPTY_BODY,
    "When an answer or a job is wrong, say so with This was wrong. It is kept here until you settle it.",
  );
});

test("the list is newest first and shows one word for each kind", () => {
  const rows = markedWrongRows(UNSORTED);
  assert.deepEqual(rows.map((row) => row.id), [3, 2, 1]);
  assert.deepEqual(rows.map((row) => row.kindWord), ["Screen", "Job", "Answer"]);
  assert.deepEqual(rows.map((row) => row.kind), ["screen", "job", "answer"]);
  assert.equal(markedWrongKindWord("answer"), "Answer");
  assert.equal(markedWrongKindWord("job"), "Job");
  assert.equal(markedWrongKindWord("screen"), "Screen");
  assert.equal(rows[1]?.about, "Price the roof");
  assert.equal(rows[1]?.note, "It was cheap.");
  assert.equal(rows[1]?.when, when(MIDDLE));
  assert.equal(rows[0]?.when, when(LATER));
  assert.equal(rows[2]?.when, when(EARLIER));
});

test("a row keeps about and note when present and leaves empty ones out", () => {
  const rows = markedWrongRows([
    note(4, "answer", "  ", "  ", MIDDLE.toISOString()),
    note(5, "job", "Fix the tap", "It broke.", MIDDLE.toISOString()),
  ]);
  assert.equal(rows.find((row) => row.id === 4)?.about, null);
  assert.equal(rows.find((row) => row.id === 4)?.note, null);
  assert.equal(rows.find((row) => row.id === 5)?.about, "Fix the tap");
  assert.equal(rows.find((row) => row.id === 5)?.note, "It broke.");
});

test("the list state carries the rows, and a loaded list stays a list when offline", () => {
  const list = markedWrongSurface({ online: true, loading: false, error: null, notes: UNSORTED });
  assert.equal(list.kind, "list");
  if (list.kind !== "list") throw new Error("expected list");
  assert.deepEqual(list.notes.map((row) => row.id), [3, 2, 1]);
  assert.equal(markedWrongAnnouncement(list), "Marked wrong loaded.");
  assert.equal(markedWrongAnnouncement(markedWrongSurface({
    online: true, loading: true, error: null, notes: null,
  })), MARKED_WRONG_LOADING_LABEL);
  assert.equal(markedWrongAnnouncement(markedWrongSurface({
    online: false, loading: false, error: null, notes: null,
  })), "You're offline.");

  const offlineButLoaded = markedWrongSurface({
    online: false, loading: false, error: null, notes: UNSORTED,
  });
  assert.equal(offlineButLoaded.kind, "list");
  assert.deepEqual(markedWrongAction({ online: false, settling: false }), {
    kind: "offline",
    label: MARKED_WRONG_SETTLE_LABEL,
    disabled: true,
    why: MARKED_WRONG_OFFLINE_WHY,
  });
});

test("the list header says To settle with a count only while the list is drawn", () => {
  assert.equal(MARKED_WRONG_TITLE, "Marked wrong");
  assert.equal(MARKED_WRONG_TO_SETTLE_TITLE, "To settle");
  const sheet = source("marked-wrong.tsx");
  assert.match(
    sheet,
    /state\.kind === "list" && \(\s*<SectionHeader title=\{MARKED_WRONG_TO_SETTLE_TITLE\} count=\{state\.notes\.length\} \/>\s*\)/,
  );
  assert.doesNotMatch(sheet, /<SectionHeader[^>]*MARKED_WRONG_TITLE/);
  assert.match(sheet, /<ListGroup label=\{MARKED_WRONG_TITLE\}>/);
});

test("the settle button says what it does and names the note in its spoken name", () => {
  assert.equal(MARKED_WRONG_SETTLE_LABEL, "Mark as settled");
  assert.equal(MARKED_WRONG_SETTLING_LABEL, "Settling");
  assert.equal(MARKED_WRONG_SETTLED_STATUS, "Settled. It is kept in your record.");

  assert.equal(
    markedWrongFirstLine({ about: "Price the roof", note: "It used the old price." }),
    "Price the roof",
  );
  assert.equal(
    markedWrongFirstLine({ about: null, note: "\n  First line  \nSecond line" }),
    "First line",
  );
  assert.equal(markedWrongFirstLine({ about: "  ", note: "Only note" }), "Only note");
  assert.equal(markedWrongFirstLine({ about: null, note: null }), "");

  assert.equal(
    markedWrongSpokenLabel("Mark as settled", { about: "Price the roof", note: "It used the old price." }),
    "Mark as settled: Price the roof",
  );
  assert.equal(
    markedWrongSpokenLabel("Settling", { about: null, note: "It hid a job." }),
    "Settling: It hid a job.",
  );
  assert.equal(markedWrongSpokenLabel("Mark as settled", { about: null, note: null }), "Mark as settled");

  const sheet = source("marked-wrong.tsx");
  assert.match(sheet, /const spoken = markedWrongSpokenLabel\(action\.label, note\);/);
  assert.match(sheet, /const buttonLabel = action\.kind === "ready" \? spoken : `\$\{spoken\}\. \$\{action\.why\}`;/);
  assert.match(sheet, /label=\{buttonLabel\}/);
});

test("one note's Mark as settled button is ready, says it is settling, or says why it cannot online", () => {
  assert.deepEqual(markedWrongAction({ online: true, settling: false }), {
    kind: "ready",
    label: MARKED_WRONG_SETTLE_LABEL,
    disabled: false,
    why: null,
  });
  assert.equal(MARKED_WRONG_SETTLE_LABEL, "Mark as settled");
  const settling = markedWrongAction({ online: true, settling: true });
  assert.equal(settling.kind, "settling");
  assert.equal(settling.label, MARKED_WRONG_SETTLING_LABEL);
  assert.equal(settling.disabled, true);
  assert.equal(settling.why.length > 0, true);
  assert.deepEqual(markedWrongAction({ online: false, settling: false }), {
    kind: "offline",
    label: MARKED_WRONG_SETTLE_LABEL,
    disabled: true,
    why: MARKED_WRONG_OFFLINE_WHY,
  });
});

test("settling one note removes only that note and leaves the rest in order", () => {
  const start = markedWrongRows(UNSORTED);
  const left = settleMarkedWrongList(start, 2);
  assert.deepEqual(left.map((row) => row.id), [3, 1]);
  assert.deepEqual(start.map((row) => row.id), [3, 2, 1], "the old list is not changed");
  assert.deepEqual(settleMarkedWrongList(left, 3).map((row) => row.id), [1]);
  assert.deepEqual(settleMarkedWrongList([], 1), []);
  assert.equal(MARKED_WRONG_SETTLED_STATUS, "Settled. It is kept in your record.");
});

test("the account row sits after Workers and keeps the sheet's exact line", () => {
  assert.equal(MARKED_WRONG_ROW.title, "Marked wrong");
  assert.equal(MARKED_WRONG_ROW.line, "What you said was wrong, until it is settled.");
  assert.equal(MARKED_WRONG_ROW.id, "marked-wrong");
  const rows = accountRowsWithMarkedWrong(accountSheetRows({ desk: false, install: false }));
  assert.deepEqual(
    rows.map((row) => row.id),
    ["system", "appearance", "notices", "schedules", "model-rules", "workers", "marked-wrong", "device"],
  );
  assert.deepEqual(accountRowsWithMarkedWrong(accountSheetRows({ jobs: false })).map((row) => row.id), ["system", "appearance", "notices", "marked-wrong", "device"], "and after Notices where there are none");
  const sheet = source("account-sheet.tsx");
  assert.match(sheet, /row === "marked-wrong"/);
  assert.match(sheet, /accountRowsWithMarkedWrong\(rows\)/);
  assert.match(sheet, /<MarkedWrong \/>/);
});

test("the sheet loads lazily when opened, like model rules", () => {
  const lazy = source("lazy.tsx");
  assert.match(lazy, /import\("\.\/marked-wrong\.tsx"\)/);
  assert.match(lazy, /export function MarkedWrong\(\)/);
  assert.match(lazy, /useLazyModule\(loadMarkedWrong, true\)/);
  const app = source("App.tsx");
  assert.match(app, /if \(action\.type === "marked-wrong"\) \{ setAccountRow\("marked-wrong"\); return; \}/);
  const sheet = source("marked-wrong.tsx");
  assert.match(sheet, /line-clamp-3/);
  assert.match(sheet, /break-words/);
  assert.match(sheet, /role="status"/);
  assert.match(sheet, /refused\[note\.id\]/);
});

test("the palette offers Marked wrong and runs its action", () => {
  const command = PALETTE_COMMANDS.find((item) => item.id === "marked-wrong");
  assert.ok(command);
  assert.equal(command.label, "Marked wrong");
  assert.deepEqual(command.action, { type: "marked-wrong" });
  assert.equal(filterPalette("marked wrong")[0]?.id, "marked-wrong");
  const rows = paletteRows("marked wrong");
  assert.equal(rows[0]?.action.type, "marked-wrong");
});

test("the API reads the open notes newest first and settles one with an empty object", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    if (init.method === "GET") {
      return jsonResponse({
        open: [{
          id: 7,
          kind: "answer",
          about: "the total",
          note: "It was wrong.",
          createdAt: MIDDLE.toISOString(),
          closedAt: null,
        }],
      }, 200);
    }
    return jsonResponse({ closed: true, closedAt: LATER.toISOString() }, 200);
  };
  const open = await getOpenFeedback(fetchFn);
  assert.deepEqual(open, [
    note(7, "answer", "the total", "It was wrong.", MIDDLE.toISOString()),
  ]);
  await closeFeedback(7, fetchFn);
  assert.equal(calls[0]?.url, "/api/feedback");
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[1]?.url, "/api/feedback/7/close");
  assert.equal(calls[1]?.init.method, "POST");
  assert.equal(calls[1]?.init.body, "{}");
  const headers = calls[1]?.init.headers as Record<string, string>;
  assert.equal(headers["X-AGNTI"], "1");
  assert.equal(headers["Content-Type"], "application/json");

  await assert.rejects(
    closeFeedback(9, async () => jsonResponse({ error: "no such note" }, 404)),
    { message: "That note is not here any more." },
  );
  await assert.rejects(
    getOpenFeedback(async () => jsonResponse({ open: [{ id: 1, kind: "other" }] }, 200)),
    { message: "The answer from AGNTI could not be read. Try again." },
  );
});

test("the gallery covers every state of Marked wrong with its own replies", () => {
  assert.equal(states.every((state) => state.surface === "Marked wrong"), true);
  assert.deepEqual(states.map((state) => state.state), [
    "Loading",
    "Empty",
    "Three notes",
    "A long note",
    "Settling one",
    "The server refused",
    "Could not load",
    "Offline",
  ]);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);
  assert.deepEqual(states.filter((state) => state.lead === true).map((state) => state.state), ["Three notes"]);
  for (const state of states) {
    assert.match(state.note, /^[A-Z].*\.$/);
    assert.doesNotMatch(state.note, /!/);
  }

  const list = states.find((state) => state.state === "Three notes")?.replies["GET /api/feedback"];
  assert.ok(list && "status" in list && list.status === 200);
  const open = (list.body as { open: { kind: string }[] }).open;
  assert.deepEqual(open.map((entry) => entry.kind), ["answer", "job", "screen"]);

  const long = states.find((state) => state.state === "A long note")?.replies["GET /api/feedback"];
  assert.ok(long && "status" in long && long.status === 200);
  const longNote = (long.body as { open: { note: string }[] }).open[0];
  assert.ok(longNote && longNote.note.length > 300);

  const settling = states.find((state) => state.state === "Settling one");
  assert.equal(settling?.settle, true);
  assert.ok(settling && "wait" in settling.replies["POST /api/feedback/33/close"]!);

  const refused = states.find((state) => state.state === "The server refused")?.replies["POST /api/feedback/34/close"];
  assert.ok(refused && "status" in refused && refused.status === 404);
  assert.deepEqual(refused.body, { error: "no such note" });

  const failed = states.find((state) => state.state === "Could not load")?.replies["GET /api/feedback"];
  assert.ok(failed && "status" in failed && failed.status === 500);
  const offline = states.find((state) => state.state === "Offline")?.replies["GET /api/feedback"];
  assert.ok(offline && "fail" in offline);

  const entries = source("gallery/marked-wrong-entries.tsx");
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\.\/marked-wrong\.tsx"/);
  assert.match(entries, /<MarkedWrong \/>/);
  assert.match(entries, /<Sheet open title=\{MARKED_WRONG_TITLE\}/);
  assert.match(entries, /button\.click\(\)/);
});
