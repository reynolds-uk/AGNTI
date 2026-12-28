// With no workshop set up, the New job sheet and a queued job's card say that nothing runs jobs yet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verdictCard } from "../src/job-detail-model.ts";
import type { JobDetailInput } from "../src/job-detail-model.ts";
import {
  newJobWorkshopLine,
  NO_WORKSHOP_NEW_JOB,
  NO_WORKSHOP_QUEUED,
  NO_WORKSHOP_STARTED,
  queuedWorkshopLine,
  startedToastLine,
} from "../src/workshop-model.ts";

const NOW = new Date("2026-12-20T09:00:00.000Z");
const TODAY = "It starts when a workshop is free.";

function job(status: JobDetailInput["status"]): JobDetailInput {
  return {
    title: "Plan the spring planting", status, lastStep: null, spentPence: 0, budgetPence: 0,
    startedAt: null, endedAt: null,
  };
}

function source(name: string): string {
  return readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
}

test("the New job sheet says nothing runs jobs only when System says no workshop is set up", () => {
  assert.equal(newJobWorkshopLine(false), NO_WORKSHOP_NEW_JOB);
  assert.match(NO_WORKSHOP_NEW_JOB, /^Nothing is switched on to run jobs yet\. /);
  assert.equal(newJobWorkshopLine(true), null);
  assert.equal(newJobWorkshopLine(null), null);
});

test("a queued job's card says it waits because nothing runs jobs, and keeps today's words otherwise", () => {
  const none = verdictCard(job("queued"), NOW, false);
  assert.equal(none.heading, "Waiting");
  assert.equal(none.sentence, NO_WORKSHOP_QUEUED);
  assert.equal(none.sentence, "It is waiting because nothing is switched on to run jobs yet.");
  assert.equal(verdictCard(job("queued"), NOW, true).sentence, TODAY);
  assert.equal(verdictCard(job("queued"), NOW, null).sentence, TODAY);
  assert.equal(verdictCard(job("queued"), NOW).sentence, TODAY);
});

test("no other state of a job changes its words when no workshop is set up", () => {
  for (const status of ["running", "needs-you", "passed", "failed", "stopping", "stopped"] as const) {
    assert.equal(queuedWorkshopLine(status, false), null, status);
    assert.deepEqual(verdictCard(job(status), NOW, false), verdictCard(job(status), NOW), status);
  }
});

test("the sheet draws the line before the starters and the form, and the cards read System's status", () => {
  const sheet = source("new-job.tsx");
  const line = sheet.indexOf("{workshopLine}");
  assert.ok(line > 0);
  assert.ok(line < sheet.indexOf("Pick a starter to fill in the form."));
  assert.ok(line < sheet.indexOf("Write what to do, pick the kind of work"));
  assert.match(sheet, /newJobWorkshopLine\(useWorkshopSetUp\(open && online\)\)/);

  const work = source("screens/Work.tsx");
  assert.match(work, /const workshopSetUp = useWorkshopSetUp\(canAct\);/);
  assert.match(work, /waitingLine=\{queuedWorkshopLine\(j\.status, workshopSetUp\)\}/);
  assert.match(source("work.tsx"), /job\.status === "queued" && waitingLine && !compact/);
  assert.match(source("job-detail.tsx"), /useWorkshopSetUp\(open && online && job\?\.status === "queued"\)/);
  assert.match(source("workshop-hook.ts"), /reply\.status\.workshop\.configured/);
});

// Fault: the toast after Start job said "Started" even when nothing was switched on to run jobs.
test("the toast after Start job says the job waits when no workshop is set up", () => {
  assert.equal(startedToastLine(false, false), NO_WORKSHOP_STARTED);
  assert.equal(NO_WORKSHOP_STARTED, "The job is written down and waiting.");
  assert.ok(NO_WORKSHOP_STARTED.length <= 38, "a toast is one line, cut short on a narrow phone");
  assert.equal(startedToastLine(false, true), "Started");
  assert.equal(startedToastLine(false, null), "Started");
  for (const setUp of [true, false, null]) {
    assert.equal(startedToastLine(true, setUp), "Waiting for your yes");
  }
  for (const name of ["App.tsx", "screens/Work.tsx"]) {
    assert.match(source(name), /text: startedToastLine\(waitingForYes, workshopSetUpNow\(\)\)/, name);
    assert.doesNotMatch(source(name), /"Started"/, name);
  }
});
