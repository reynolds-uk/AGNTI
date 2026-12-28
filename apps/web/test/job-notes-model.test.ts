// The notes a job may read and the person's word that they are public: the rules, tried every way they can change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_FILE_CHARS, MAX_FILES, MAX_TOTAL_CHARS } from "../../../packages/engines/src/files-research.ts";
import { checkStart, MAX_QUESTION as SERVER_QUESTION } from "../../server/src/jobs/start.ts";
import {
  MAX_NOTES,
  MAX_NOTES_CHARS,
  MAX_NOTE_CHARS,
  NOTES_MISSING,
  NOTES_NOT_PUBLIC,
  NOTES_SAY_AGAIN,
  NOTES_TOO_LONG,
  NOTES_TOO_MANY,
  NOTES_UNSENDABLE,
  NOTE_BAD_CHARACTERS,
  NOTE_GONE,
  NOTE_NOT_CURRENT,
  NOTE_NOT_READABLE,
  NOTE_TOO_LONG,
  chooseLabel,
  givenNotes,
  givenRow,
  mayOffer,
  noteFromHit,
  notesAnnouncement,
  notesFromGiven,
  notesProblem,
  notesReducer,
  openNotes,
} from "../src/job-notes-model.ts";
import type { ChosenNote, NotesAction, NotesState } from "../src/job-notes-model.ts";
import {
  MAX_QUESTION,
  QUESTION_BLANK,
  QUESTION_MISSING,
  QUESTION_ONE_LINE,
  checkNewJob,
  questionCount,
  questionLine,
  titleFromQuestion,
} from "../src/new-job-model.ts";
import type { NewJobForm } from "../src/new-job-model.ts";
import type { Hit } from "../src/api.ts";

function note(id: number, over: Partial<ChosenNote> = {}): ChosenNote {
  return { id, title: `Note ${id}`, kindWords: "Note", chars: 100, problem: null, ...over };
}

function hit(id: number, text: string, extra: Record<string, unknown> = {}): Hit {
  return {
    item: {
      id, kind: "fact", text, origin: "said", passage: null, importedAt: "2026-12-20T09:00:00.000Z", retractedAt: null,
      source: { title: "Said in AGNTI", locator: null, kind: "conversation" }, ...extra,
    } as Hit["item"],
    match: "words",
  };
}

const say = (state: NotesState): NotesState => notesReducer(state, { type: "say", isPublic: true });

test("the word starts off whatever the sheet opens with, and an earlier word never comes back", () => {
  assert.deepEqual(openNotes(), { chosen: [], saidPublic: false, takenOff: false });
  assert.equal(openNotes([note(1), note(2)]).saidPublic, false);
  const said = say(openNotes([note(1)]));
  assert.equal(said.saidPublic, true);
  assert.equal(notesReducer(said, { type: "open", chosen: said.chosen }).saidPublic, false);
  const smuggled = { ...note(1), saidPublic: true, notesPublic: true } as ChosenNote;
  assert.equal(openNotes([smuggled]).saidPublic, false);
});

test("any change to the notes turns the word off, and only the word itself turns it on", () => {
  const said = say(openNotes([note(1), note(2)]));
  for (const action of [
    { type: "add", note: note(3) },
    { type: "take-out", id: 1 },
    { type: "open", chosen: [note(1), note(2)] },
    { type: "unsay" },
    { type: "say", isPublic: false },
  ] as NotesAction[]) {
    assert.equal(notesReducer(said, action).saidPublic, false, action.type);
  }
  // Nothing changed, so the word still stands for exactly these notes.
  assert.equal(notesReducer(said, { type: "add", note: note(2) }), said);
  assert.equal(notesReducer(said, { type: "take-out", id: 99 }), said);
  // Out and in again is a change, even though the list ends the same.
  const back = notesReducer(notesReducer(said, { type: "take-out", id: 2 }), { type: "add", note: note(2) });
  assert.equal(back.saidPublic, false);
});

test("over thousands of random presses the word is on only straight after a press on it, with notes there", () => {
  let seed = 7;
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let state = openNotes();
  for (let i = 0; i < 20_000; i += 1) {
    const id = 1 + next(14);
    const action = ([
      { type: "add", note: note(id) },
      { type: "take-out", id },
      { type: "say", isPublic: true },
      { type: "say", isPublic: false },
      { type: "unsay" },
      { type: "open", chosen: [note(id)] },
    ] as NotesAction[])[next(6)]!;
    const after = notesReducer(state, action);
    if (after.saidPublic) {
      assert.ok(after.chosen.length > 0);
      if (!state.saidPublic) assert.deepEqual(action, { type: "say", isPublic: true });
      else assert.deepEqual(after.chosen, state.chosen);
    }
    assert.ok(after.chosen.length <= MAX_NOTES);
    assert.equal(new Set(after.chosen.map((item) => item.id)).size, after.chosen.length);
    state = after;
  }
});

test("the word can't be given about no notes, and only a real true gives it", () => {
  assert.equal(say(openNotes()).saidPublic, false);
  const some = openNotes([note(1)]);
  for (const value of ["true", 1, {}, null, undefined]) {
    assert.equal(notesReducer(some, { type: "say", isPublic: value as boolean }).saidPublic, false);
  }
  assert.equal(notesReducer(say(some), { type: "take-out", id: 1 }).takenOff, false);
});

test("the person is told when the switch went off with a change, until they answer it", () => {
  const changed = notesReducer(say(openNotes([note(1)])), { type: "add", note: note(2) });
  assert.equal(changed.takenOff, true);
  assert.equal(notesAnnouncement(changed), `2 notes chosen. ${NOTES_SAY_AGAIN}`);
  assert.equal(say(changed).takenOff, false);
  assert.equal(notesAnnouncement(openNotes([note(1)])), "1 note chosen.");
  assert.equal(notesAnnouncement(openNotes()), "No notes chosen.");
  assert.equal(notesReducer(openNotes([note(1)]), { type: "add", note: note(2) }).takenOff, false);
  assert.equal(chooseLabel(0), "Choose notes");
  assert.equal(chooseLabel(9), "Choose more notes");
  assert.equal(chooseLabel(10), "Change these notes");
});

test("the app's limits are the Workshop's and the server's own", () => {
  assert.equal(MAX_NOTES, MAX_FILES);
  assert.equal(MAX_NOTE_CHARS, MAX_FILE_CHARS);
  assert.equal(MAX_NOTES_CHARS, MAX_TOTAL_CHARS);
  assert.equal(MAX_QUESTION, SERVER_QUESTION);
});

test("a chosen note holds its first line and its length, never the rest of its words", () => {
  const chosen = noteFromHit(hit(12, "\n  The first line.  \nThe secret second line."));
  assert.equal(chosen.title, "The first line.");
  assert.equal(chosen.kindWords, "Fact");
  assert.doesNotMatch(JSON.stringify(chosen), /secret/);
  assert.equal(noteFromHit(hit(1, "x".repeat(300))).title.length, 120);
  assert.equal(noteFromHit(hit(1, `${"x".repeat(118)}😀 more`)).title, `${"x".repeat(118)}…`);
  assert.equal(noteFromHit(hit(1, "x".repeat(MAX_NOTE_CHARS))).problem, null);
  assert.equal(noteFromHit(hit(1, "x".repeat(MAX_NOTE_CHARS + 1))).problem, NOTE_TOO_LONG);
  assert.equal(noteFromHit(hit(1, "a\u0007b")).problem, NOTE_BAD_CHARACTERS);
});

test("a confidential, taken-back or replaced result is never offered, even if the server sent one", () => {
  assert.equal(mayOffer(hit(1, "Fine")), true);
  assert.equal(mayOffer(hit(1, "Fine", { confidential: false, supersededBy: null })), true);
  assert.equal(mayOffer(hit(1, "No", { confidential: true })), false);
  assert.equal(mayOffer(hit(1, "No", { retractedAt: "2026-12-20T09:00:00.000Z" })), false);
  assert.equal(mayOffer(hit(1, "No", { supersededBy: 4 })), false);
});

test("the notes are refused in plain words when there are none, too many, too much or one that can't go", () => {
  assert.equal(notesProblem([]), NOTES_MISSING);
  assert.equal(notesProblem([note(1)]), null);
  assert.equal(notesProblem(Array.from({ length: 11 }, (_, i) => note(i + 1))), NOTES_TOO_MANY);
  assert.equal(notesProblem([note(1, { chars: 20_000 }), note(2, { chars: 20_000 })]), null);
  assert.equal(notesProblem([note(1, { chars: 20_000 }), note(2, { chars: 20_000 }), note(3, { chars: 1 })]), NOTES_TOO_LONG);
  assert.equal(notesProblem([note(1, { problem: NOTE_NOT_CURRENT })]), NOTES_UNSENDABLE);
});

const form: NewJobForm = {
  title: "", ask: "What do my notes say about the boiler?", lane: "research", pounds: "18", notes: [note(12), note(15)], notesPublic: true,
};

test("a research job is sent with its notes by number, the person's word and nothing to spend, and the server takes it", () => {
  const checked = checkNewJob(form);
  assert.deepEqual(checked, {
    ok: true,
    body: {
      title: "What do my notes say about the boiler?", lane: "research", ask: "What do my notes say about the boiler?",
      budgetPence: 0, items: [12, 15], itemsPublic: true,
    },
  });
  if (checked.ok) assert.equal(checkStart(JSON.parse(JSON.stringify(checked.body))).ok, true);
});

test("a research job with notes never starts without the word, whatever stands in its place", () => {
  for (const value of [false, undefined, null, 1, "true", {}]) {
    const checked = checkNewJob({ ...form, notesPublic: value as boolean });
    assert.deepEqual(checked, { ok: false, errors: { notesPublic: NOTES_NOT_PUBLIC } });
  }
});

test("a research job with no notes never starts, and a build job never carries notes", () => {
  assert.deepEqual(checkNewJob({ ...form, notes: [] }), { ok: false, errors: { notes: NOTES_MISSING } });
  assert.deepEqual(checkNewJob({ ...form, notes: undefined }), { ok: false, errors: { notes: NOTES_MISSING } });
  const build = checkNewJob({ ...form, title: "Build it", lane: "build", pounds: "2" });
  assert.deepEqual(build, { ok: true, body: { title: "Build it", lane: "build", ask: form.ask, budgetPence: 200 } });
});

test("the question is one line of at most 500 characters, with its blank filled in", () => {
  const ask = (value: string) => {
    const checked = checkNewJob({ ...form, ask: value });
    return checked.ok ? null : checked.errors.ask;
  };
  assert.equal(ask("  "), QUESTION_MISSING);
  assert.equal(ask("What do my notes say about ___?"), QUESTION_BLANK);
  assert.equal(ask("One\ntwo"), QUESTION_ONE_LINE);
  assert.equal(ask("q".repeat(500)), null);
  assert.equal(ask("q".repeat(501)), QUESTION_ONE_LINE);
  assert.equal(questionLine("One  \r\n\n two\nthree"), "One two three");
  assert.equal(questionCount("q".repeat(399)), null);
  assert.equal(questionCount("q".repeat(412)), "412 of 500");
});

test("a blank title takes the question, cut at a word to a length the server takes", () => {
  assert.equal(titleFromQuestion("Short?"), "Short?");
  const long = titleFromQuestion("What is left to do on the house ".repeat(10));
  assert.ok(long.length <= 120);
  assert.match(long, /\w…$/);
  assert.ok(titleFromQuestion("x".repeat(300)).length <= 120);
  assert.equal(titleFromQuestion(`${"x".repeat(118)}${"😀".repeat(5)}`), `${"x".repeat(118)}…`);
  const own = checkNewJob({ ...form, title: " Boiler " });
  assert.equal(own.ok && own.body.title, "Boiler");
});

test("what a job was given is read safely, and each row says what is no longer true of it", () => {
  assert.equal(givenNotes(undefined), null);
  assert.equal(givenNotes("12"), null);
  const given = givenNotes([
    { id: 12, name: "item-12.md", kind: "fact", title: "The boiler", current: true },
    { id: 15, name: "item-15.md", kind: "note", title: "The quote", current: false },
    { id: 16, name: "item-16.md", kind: null, title: null, current: false },
    { id: "17" }, null, { id: 0 },
  ]);
  assert.deepEqual(given?.map((row) => row.id), [12, 15, 16]);
  const rows = (given ?? []).map(givenRow);
  assert.deepEqual(rows.map((row) => [row.title, row.kindWords, row.since, row.canOpen]), [
    ["The boiler", "Fact", null, true],
    ["The quote", "Note", NOTE_NOT_CURRENT, true],
    [NOTE_NOT_READABLE, "", null, false],
  ]);
});

test("Start again carries the same notes, says which can no longer go, and never carries the word", () => {
  const given = givenNotes([
    { id: 12, kind: "fact", title: "The boiler", current: true },
    { id: 15, kind: "note", title: "The quote", current: false },
    { id: 16, kind: null, title: null, current: false },
  ]) ?? [];
  const notes = notesFromGiven(given);
  assert.deepEqual(notes.map((item) => [item.id, item.problem]), [[12, null], [15, NOTE_NOT_CURRENT], [16, NOTE_GONE]]);
  assert.equal(openNotes(notes).saidPublic, false);
  assert.equal(notesProblem(notes), NOTES_UNSENDABLE);
});

function source(name: string): string {
  return readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
}

test("one press alone gives the word: no other file, prop or start value can", () => {
  const files = ["new-job.tsx", "job-notes.tsx", "choose-notes.tsx", "job-detail.tsx", "result-view.tsx", "result-model.ts", "lazy.tsx", "App.tsx"];
  const senders = files.flatMap((name) => [...source(name).matchAll(/type: "say"/g)].map(() => name));
  assert.deepEqual(senders, ["job-notes.tsx"]);
  assert.match(source("job-notes.tsx"), /tell\(\{ type: "say", isPublic: value === "on" \}\)/);
  assert.match(source("new-job-model.ts"), /form: Omit<NewJobForm, "notesPublic">;/);
  assert.match(source("new-job.tsx"), /notesPublic: notes\.saidPublic/);
  assert.match(source("new-job.tsx"), /useReducer\(notesReducer, initial\?\.form\.notes, openNotes\)/);
  // A box the browser knows could be ticked again by the browser itself on a reload.
  assert.doesNotMatch(source("job-notes.tsx"), /type="checkbox"/);
});

test("nothing on the path writes to the browser's storage or keeps a search", () => {
  for (const name of [
    "new-job.tsx", "new-job-model.ts", "job-notes.tsx", "job-notes-model.ts",
    "choose-notes.tsx", "choose-notes-model.ts", "job-answer-model.ts",
  ]) {
    assert.doesNotMatch(source(name), /localStorage|sessionStorage|searchStore|recentSearchStore|keepLastGood|device-store|console\./, name);
  }
});
