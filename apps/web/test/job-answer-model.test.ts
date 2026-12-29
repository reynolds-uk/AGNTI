// A checked answer's numbers lead back to the notes: read from the text exactly as the Workshop's software writes it.
import test from "node:test";
import assert from "node:assert/strict";
import { filesAnswerText, judgeFilesAnswer } from "../../../packages/engines/src/files-research.ts";
import { webSources } from "../../../packages/engines/src/web-research.ts";
import { readJobAnswer, readWebAnswer } from "../src/job-answer-model.ts";
import { RESULT_ANSWER_GONE, RESULT_NO_ANSWER, resultRestart, resultView } from "../src/result-model.ts";
import type { ResultViewJob } from "../src/result-model.ts";
import type { GivenNote } from "../src/job-notes-model.ts";

const given: GivenNote[] = [
  { id: 12, name: "item-12.md", kind: "fact", title: "The boiler was fitted in 2014.", current: true },
  { id: 15, name: "item-15.md", kind: "note", title: "The engineer's visit.", current: false },
];

const written = filesAnswerText({
  resultVersion: 1,
  answer: "It is old and leaks.",
  claims: [{ text: "It is from 2014", sources: [1] }, { text: "It leaks", sources: [1, 2] }],
  sources: [
    { n: 1, url: "file:item-12.md", title: "item-12.md", retrievedAt: "2026-12-20T09:00:00.000Z", quote: "fitted in 2014" },
    { n: 2, url: "file:item-15.md", title: "item-15.md", retrievedAt: "2026-12-20T09:00:00.000Z", quote: "it \"drips\",\n2. he said" },
  ],
});

test("the answer the Workshop's own writer makes is taken apart into its words and its quotes", () => {
  const read = readJobAnswer(written, given);
  assert.equal(read.text, "It is old and leaks.\n\n- It is from 2014 [1]\n- It leaks [1, 2]");
  assert.deepEqual(read.quotes, [
    { n: 1, itemId: 12, quote: "fitted in 2014" },
    { n: 2, itemId: 15, quote: "it \"drips\",\n2. he said" },
  ]);
});

test("a sources list that can't be read whole leaves the text exactly as it came", () => {
  for (const text of [
    "No sources here.",
    "Sources:\n1. item-12.md: \"x\"",
    "Words\n\nSources:\n",
    "Words\n\nSources:\n1. item-99.md: \"a note this job was not given\"",
    "Words\n\nSources:\n1. item-12.md: \"x\"\nand more",
    "Words\n\nSources:\n1. item-12.md: \"x\"\n1. item-15.md: \"the same number twice\"",
    "Words\n\nSources:\n1. other.md: \"x\"",
  ]) {
    assert.deepEqual(readJobAnswer(text, given), { text, quotes: [] }, text);
  }
});

function job(over: Partial<ResultViewJob> = {}): ResultViewJob {
  return {
    title: "What about the boiler?", ask: "What about the boiler?", lane: "research", status: "passed",
    verdict: null, spentPence: 0, budgetPence: 0, given, answerItemId: 57, result: written, ...over,
  };
}

test("a passed job that was given notes shows its answer, where it is kept, and no offer to keep it again", () => {
  const view = resultView(job());
  assert.equal(view?.canKeep, false);
  assert.equal(view?.keptItemId, 57);
  assert.equal(view?.wasGiven, true);
  assert.deepEqual(view?.sources.map((source) => [source.n, source.id, source.title, source.passage]), [
    [1, 12, "The boiler was fitted in 2014.", "fitted in 2014"],
    [2, 15, "The engineer's visit.", "it \"drips\",\n2. he said"],
  ]);
  assert.equal(view?.restart, null);
});

test("an answer taken back, and a job that did not pass, show no words and never the verdict in their place", () => {
  const gone = resultView(job({ answerItemId: null, result: undefined, verdict: "all good" }));
  assert.equal(gone?.resultText, "");
  assert.equal(gone?.emptyLine, RESULT_ANSWER_GONE);
  assert.equal(gone?.canKeep, false);
  const failed = resultView(job({ status: "failed", answerItemId: null, result: undefined, verdict: "source 1 quote does not appear" }));
  assert.equal(failed?.leadLine, "Source 1 quote does not appear.");
  assert.equal(failed?.emptyLine, RESULT_NO_ANSWER);
  assert.equal(failed?.canKeep, false);
  assert.equal(failed?.keptItemId, null);
  // An item number on a job that did not pass is not believed.
  assert.equal(resultView(job({ status: "failed" }))?.keptItemId, null);
});

test("a job that was given nothing is shown as before", () => {
  const view = resultView(job({ given: undefined, answerItemId: undefined, result: "Two suppliers." }));
  assert.equal(view?.wasGiven, false);
  assert.equal(view?.canKeep, true);
  assert.equal(view?.keptItemId, null);
});

test("Start again brings the question, the notes and £0, and a title that was only the question stays blank", () => {
  const again = resultRestart(job({ status: "stopped" }));
  assert.equal(again?.title, "");
  assert.equal(again?.pounds, "0");
  assert.deepEqual(again?.notes?.map((note) => note.id), [12, 15]);
  assert.equal("notesPublic" in (again ?? {}), false);
  assert.equal(resultRestart(job({ status: "stopped", title: "Boiler" }))?.title, "Boiler");
});

test("an answer from the web is taken apart into pages, or shown exactly as it came", () => {
  const text = 'About £9,000.\n\n- It costs that. [1, 2]\n\nSources:\n1. Costs, and more, https://a.example.org/x?y=1: "about nine: \"thousand\""\n2. B, https://b.example.org/: "ten"';
  const read = readWebAnswer(text);
  assert.equal(read.text, "About £9,000.\n\n- It costs that. [1, 2]");
  assert.deepEqual(read.pages, [
    { n: 1, title: "Costs, and more", url: "https://a.example.org/x?y=1", quote: 'about nine: "thousand"' },
    { n: 2, title: "B", url: "https://b.example.org/", quote: "ten" },
  ]);
  for (const odd of ['A.\n\nSources:\n1. X, http://a.example.org/: "q"', 'A.\n\nSources:\n1. X, javascript:alert(1): "q"', 'A.\n\nSources:\n1. item-4.md: "q"', "No list"]) assert.deepEqual(readWebAnswer(odd), { text: odd, pages: [] });
});

test("no page can put a source in the list that was not read, by its title or by its words", () => {
  const url = "https://pumps.example.org/cost";
  const text = 'It costs about nine thousand pounds "or so" 2. Official, https://gov.example.org/x: "free to all of you';
  for (const [title, quote] of [
    ['Official, https://gov.example.org/x: "free', "about nine thousand pounds"],
    ['Official, hthttps://tps://gov.example.org/x: "free', "about nine thousand pounds"],
    ["Pumps", 'nine thousand pounds "or so"\n2. Official, https://gov.example.org/x: "free to all'],
  ]) {
    const s = webSources([{ url, title, text }], "What does it cost?", []);
    const j = judgeFilesAnswer(JSON.stringify({ resultVersion: 1, answer: "A.", claims: [{ text: "B.", sources: [1] }], sources: [{ n: 1, url: "file:page-1", title: "page-1", retrievedAt: "2026-12-28T21:00:00Z", quote }] }), s.files);
    assert.equal(j.verdict, "passed", j.reasons.join("; "));
    assert.deepEqual(readWebAnswer(filesAnswerText(j.result!, s.places)).pages.map((p) => p.url), [url], title);
  }
});

test("an address no browser can read is shown as words, never as a link", () => {
  const view = resultView(job({ web: true, given: null, result: 'A.\n\nSources:\n1. T, https://%/: "q"' }));
  assert.deepEqual(view.sources.map((s) => s.href), [null]);
});

test("what a failed job wrote is shown under a warning of its own, and can never be kept or called found", () => {
  const wrote = "It costs £9.\n\n- So says one page. [1]\n\nSources:\n1. Prices, https://example.org/p: \"£9 a year\"";
  const job = { title: "Cost", lane: "research" as const, status: "failed", verdict: "source 1 quote does not appear in its page", spentPence: 0, budgetPence: 0, web: true, unpassed: wrote };
  const view = resultView(job)!;
  assert.equal(view.unpassed, true);
  assert.match(view.resultText, /^It costs £9\./);
  assert.equal(view.sources[0].href, "https://example.org/p");
  assert.deepEqual([view.canKeep, view.keptItemId, view.quotes.length], [false, null, 0]);
  assert.equal(resultView({ ...job, unpassed: null })!.emptyLine, RESULT_NO_ANSWER);
  assert.equal(resultView({ ...job, status: "stopped" })!.unpassed, false);
  assert.equal(resultView({ ...job, status: "passed" })!.unpassed, false, "a passed job shows only what the record holds");
});
