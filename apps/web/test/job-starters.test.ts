import test from "node:test";
import assert from "node:assert/strict";
import {
  JOB_STARTERS,
  STARTER_BLANK,
  STARTERS_LINE,
  STARTER_NOTHING_LABEL,
  blankIn,
  projectSummaryForm,
  starterCapWords,
  starterFill,
  starterForm,
  starterLine,
} from "../src/job-starters.ts";
import { checkNewJob, newJobCapLine, poundsError } from "../src/new-job-model.ts";
import { money } from "../src/dates.ts";

test("the starters are a small plain list with unique ids and names", () => {
  assert.ok(JOB_STARTERS.length >= 3);
  assert.ok(JOB_STARTERS.length <= 8);
  const ids = JOB_STARTERS.map((starter) => starter.id);
  const names = JOB_STARTERS.map((starter) => starter.name);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(names).size, names.length);
  for (const starter of JOB_STARTERS) {
    assert.match(starter.id, /^[a-z][a-z0-9-]*$/);
    assert.match(starter.name, /^[A-Z][^!?]*$/);
    assert.ok(starter.name.length > 0 && starter.name.length <= 120, starter.name);
    assert.ok(starter.comesBack.length > 0 && !/[\r\n]/.test(starter.comesBack), starter.name);
    assert.match(starter.comesBack, /\.$/);
    assert.doesNotMatch(starter.comesBack, /!/);
  }
});

test("each starter is a kind the server accepts and passes the new-job check", () => {
  for (const starter of JOB_STARTERS) {
    assert.ok(starter.lane === "research" || starter.lane === "build", starter.name);
    assert.equal(poundsError(starter.pounds), undefined, starter.name);
    if (starter.lane === "research") continue;
    assert.ok(Number(starter.pounds) > 0, starter.name);
    const checked = checkNewJob(starterForm(starter));
    assert.equal(checked.ok, true, starter.name);
    if (checked.ok) {
      assert.equal(checked.body.title, starter.name);
      assert.equal(checked.body.ask, starter.ask);
      assert.equal(checked.body.lane, starter.lane);
      assert.ok(checked.body.budgetPence > 0 && checked.body.budgetPence <= 5000, starter.name);
    }
  }
});

test("every research starter spends nothing, asks one line and starts once it has notes and the person's word", () => {
  const research = JOB_STARTERS.filter((starter) => starter.lane === "research");
  assert.ok(research.length > 0);
  for (const starter of research) {
    assert.equal(starter.pounds, "0", starter.name);
    assert.doesNotMatch(starter.ask, /[\r\n]/, starter.name);
    const form = starterForm(starter);
    assert.equal(form.title, "", "the title comes from the question");
    assert.equal(checkNewJob(form).ok, false, `${starter.name} must not start as it is`);
    const ask = starter.ask.replace(STARTER_BLANK, "the boiler");
    const notes = [{ id: 3, title: "The boiler", kindWords: "Note", chars: 10, problem: null }];
    assert.equal(checkNewJob({ ...form, notes, notesPublic: true }).ok, false, "the blank is still there");
    const checked = checkNewJob({ ...form, ask, notes, notesPublic: true });
    assert.equal(checked.ok, true, starter.name);
    if (checked.ok) {
      assert.equal(checked.body.budgetPence, 0);
      assert.equal(checked.body.title, ask);
      assert.ok(ask.length <= 500);
    }
  }
});

test("Research from my notes is the first starter and asks one question", () => {
  assert.equal(JOB_STARTERS[0]?.name, "Research from my notes");
  assert.equal(JOB_STARTERS[0]?.ask, "What do my notes say about ___?");
});

test("a new job from a project's page is the project summary with the name in its blank", () => {
  const form = projectSummaryForm("Kitchen $& refit");
  assert.equal(form.lane, "research");
  assert.equal(form.ask, "Summarise the project Kitchen $& refit in a few lines and list what is still open.");
  assert.equal(blankIn(form.ask), null);
  assert.deepEqual(blankIn("Say ___ now"), { start: 4, end: 7 });
});

test("each ask has one blank to fill and the blank range selects it", () => {
  for (const starter of JOB_STARTERS) {
    assert.ok(starter.ask.includes(STARTER_BLANK), starter.name);
    assert.equal(starter.ask.split(STARTER_BLANK).length - 1, 1, starter.name);
    const filled = starterFill(starter);
    assert.deepEqual(filled.form, starterForm(starter));
    assert.equal(filled.form.title, starter.lane === "research" ? "" : starter.name);
    assert.equal(filled.form.ask, starter.ask);
    assert.ok(filled.blank.start >= 0 && filled.blank.end > filled.blank.start, starter.name);
    assert.equal(filled.form.ask.slice(filled.blank.start, filled.blank.end), STARTER_BLANK);
    assert.equal(filled.form.ask.slice(filled.blank.start, filled.blank.end).length, STARTER_BLANK.length);
  }
});

test("each starter line says what comes back, its kind and its cap in plain money", () => {
  for (const starter of JOB_STARTERS) {
    const line = starterLine(starter);
    const pence = Math.round(Number(starter.pounds) * 100);
    assert.ok(line.includes(starter.comesBack), starter.name);
    assert.ok(line.includes(starter.lane === "build" ? "Build" : "Research"), starter.name);
    assert.ok(line.includes(starterCapWords(starter)), starter.name);
    assert.equal(starterCapWords(starter), pence === 0 ? "spends nothing" : `stops at ${money(pence)}`, starter.name);
    assert.doesNotMatch(line, /[\r\n!]/);
  }
});

test("the cap words and cap line use the same plain money words", () => {
  for (const starter of JOB_STARTERS.filter((item) => Number(item.pounds) > 0)) {
    const pence = Math.round(Number(starter.pounds) * 100);
    assert.equal(starterCapWords(starter), `stops at ${money(pence)}`);
    assert.equal(newJobCapLine(starter.pounds), `Stops at ${money(pence)}.`);
    assert.equal(newJobCapLine(starter.pounds)?.toLowerCase(), `${starterCapWords(starter)}.`);
  }
});

test("the starter sheet words are plain sentence case and the start-from-nothing label is quiet and clear", () => {
  assert.match(STARTERS_LINE, /^[A-Z][^!?]*\.$/);
  assert.equal(STARTER_NOTHING_LABEL, "Start from nothing");
  assert.doesNotMatch(`${STARTERS_LINE} ${STARTER_NOTHING_LABEL}`, /!/);
});

test("a starter with no blank still fills a safe form and selects nothing", () => {
  const stranger = { ...JOB_STARTERS[0], ask: "Summarise the open questions." };
  const filled = starterFill(stranger);
  assert.equal(filled.form.ask, stranger.ask);
  assert.deepEqual(filled.blank, { start: 0, end: 0 });
});
