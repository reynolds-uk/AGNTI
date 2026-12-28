// How the New job sheet and a job's sheet are put together for a job that reads notes, read from their source.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { capitalFirst } from "../src/capital-first.ts";
import { verdictCard } from "../src/job-detail-model.ts";
import { BUILD_LINE, newJobSurface } from "../src/new-job-model.ts";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

test("a sentence from a machine starts with a capital, and a name in front is left alone", () => {
  assert.equal(capitalFirst("not sent: item 12"), "Not sent: item 12");
  assert.equal(capitalFirst("stopped"), "Stopped");
  assert.equal(capitalFirst("agnti-priv mint: over-cap"), "agnti-priv mint: over-cap");
  assert.equal(capitalFirst("item-12.md is gone"), "item-12.md is gone");
  assert.equal(capitalFirst("£3 left"), "£3 left");
  assert.equal(capitalFirst(""), "");
  const card = verdictCard({
    title: "Boiler", status: "failed", lastStep: null, spentPence: 0, budgetPence: 0, startedAt: null, endedAt: null,
    verdict: "the workshop could not be reached: helper is unreachable",
  }, new Date("2026-12-20T09:00:00.000Z"));
  assert.equal(card.sentence, "The workshop could not be reached: helper is unreachable.");
  const refused = newJobSurface({
    online: true, starting: false, failure: "item 12 was taken back: it cannot be sent",
    form: { title: "", ask: "", lane: "research", pounds: "" },
  });
  assert.equal(refused.kind === "error" && refused.reason, "Item 12 was taken back: it cannot be sent");
});

test("the sheet starts afresh each time it opens or closes, and a change of kind takes the word off", () => {
  const sheet = source("new-job.tsx");
  assert.match(sheet, /if \(wasOpen\.current === open\) return;\s+wasOpen\.current = open;\s+clear\(\);/);
  assert.match(sheet, /tellNotes\(\{ type: "open", chosen: next\?\.notes \}\);/);
  assert.match(sheet, /tellNotes\(\{ type: "unsay" \}\);/);
});

test("a chosen note is read in place, never through the reader that keeps a copy on the device", () => {
  const notes = source("job-notes.tsx");
  const row = notes.slice(notes.indexOf("function ChosenRow("), notes.indexOf("export function NotesToRead("));
  assert.match(row, /getItem\(note\.id\)/);
  assert.doesNotMatch(row, /openItem/);
  assert.doesNotMatch(source("new-job.tsx"), /item-reader/);
  assert.doesNotMatch(source("item-api.ts"), /localStorage|keepLastGood/);
});

test("research is numbered, has no money field, and shows the switch only once there are notes", () => {
  const sheet = source("new-job.tsx");
  assert.match(sheet, /<StepLabel n=\{1\}/);
  assert.match(sheet, /<NotesToRead n=\{3\}/);
  assert.match(sheet, /\{!web && notes\.chosen\.length > 0 && \(\s*<PublicSwitch n=\{4\}/);
  assert.match(sheet, /\{research \? \(\s*<div[\s\S]*?NOTES_SPEND_LINE[\s\S]*?\) : \([\s\S]*?label="Most it may spend \(£\)"/);
});

test("a finished job on Work opens the same sheet as any other, so its answer can be read there", () => {
  const work = source("screens/Work.tsx");
  assert.equal([...work.matchAll(/<JobDetailSheet /g)].length, 1);
  assert.match(work, /<JobDetailSheet key=\{selected\?\.id \?\? "none"\} job=\{selected\} open=\{selected !== null\}/);
});

test("a result waits for the job to be read, lists what it was given and starts again in the New job sheet", () => {
  const detail = source("job-detail.tsx");
  assert.match(detail, /\{ended && live\.data !== null && \(/);
  assert.match(detail, /<GivenNotes given=\{detailJob\.given\}/);
  assert.match(detail, /<NewJobSheet again open=\{restartOpen\}/);
  const result = source("result-view.tsx");
  assert.match(result, /\{!view\.wasGiven && \(\s*<section aria-label=\{RESULT_WHAT_IT_USED\}>/);
  assert.match(result, /view\.keptItemId !== null && \(/);
  assert.doesNotMatch(result, /checkNewJob|startJob/);
});

test("a job that may spend nothing and spent nothing draws an empty bar", () => {
  assert.match(source("work.tsx"), /budget > 0 \? Math\.min\(1, spent \/ budget\) : spent > 0 \? 1 : 0/);
});

// Fault: on a desk New job and a job's sheet opened under the Work page, because nothing laid the two side by side.
test("on a desk an open sheet stands beside Work and a project's page, not under it", () => {
  for (const name of ["screens/Work.tsx", "project-page.tsx"]) {
    assert.match(source(name), /<div className="lg:flex \[&>main\]:min-w-0">\s*<Page title=/, name);
  }
});

test("Build says that nothing can run it, in the place research says where its answer goes, and only once", () => {
  assert.equal(BUILD_LINE, "Nothing can run a build job yet. AGNTI only keeps it in Work.");
  const sheet = source("new-job.tsx");
  assert.match(sheet, /const line = research \? \(again \? RESEARCH_AGAIN_LINE : RESEARCH_LINE\) : BUILD_LINE;/);
  assert.match(sheet, /const showWorkshopLine = workshopLine !== null && \(stage === "choose" \|\| research\);/);
  assert.match(sheet, /state\.kind !== "offline" && showWorkshopLine && \(/);
});
