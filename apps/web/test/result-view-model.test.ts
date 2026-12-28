import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RESULT_FAILED_WORD,
  RESULT_KEEP_LABEL,
  RESULT_KEPT_WORD,
  RESULT_OFFLINE_WHY,
  RESULT_PASSED_WORD,
  RESULT_START_AGAIN_LABEL,
  RESULT_STOPPED_WORD,
  RESULT_UNDO_LABEL,
  RESULT_WHAT_IT_USED,
  keepResultLine,
  resultMeasure,
  resultNoteText,
  resultRestart,
  resultTone,
  resultView,
} from "../src/result-model.ts";
import type { ResultViewJob } from "../src/result-model.ts";
import { states } from "../src/gallery/job-detail-data.ts";

const now = new Date(2026, 11, 25, 12, 0, 0);

function job(overrides: Partial<ResultViewJob> = {}): ResultViewJob {
  return {
    title: "Check the porch paint",
    lane: "research",
    status: "passed",
    verdict: "The paint match is satin black.",
    spentPence: 210,
    budgetPence: 800,
    startedAt: "2026-12-25T09:00:00.000Z",
    endedAt: "2026-12-25T09:12:00.000Z",
    ...overrides,
  };
}

test("a passed result reads in order with its verdict tone, text blocks, measure, spend and sources", () => {
  const view = resultView(job({
    result: [
      "The paint matches the front door.",
      "",
      "- Satin finish",
      "- One coat covers the rail",
      "",
      "```",
      "porch + rail = 2",
      "```",
    ].join("\n"),
    sources: [
      {
        n: 2,
        id: 12,
        kind: "decision",
        text: "Use satin black on the front door.",
        origin: "said",
        source: { title: "Front door paint", locator: "front-door.md, line 4", kind: "note" },
        passage: "Satin black was chosen.",
        at: "2026-12-20T09:00:00.000Z",
      },
      {
        n: 1,
        id: 11,
        kind: "note",
        text: "The porch rail is narrow.",
        origin: "checked",
        source: { title: "Porch measurements", locator: null, kind: "conversation" },
        passage: null,
        at: "2026-12-19T09:00:00.000Z",
      },
    ],
  }), now);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.equal(view.status, "passed");
  assert.equal(view.badge, "Passed");
  assert.equal(view.tone, "ok");
  assert.equal(view.verdictLine, RESULT_PASSED_WORD);
  assert.equal(view.leadLine, RESULT_PASSED_WORD);
  assert.equal(view.reasonLine, null);
  assert.equal(view.emptyResult, false);
  assert.deepEqual(view.blocks.map((block) => block.kind), ["paragraph", "list", "code"]);
  assert.equal(view.blocks[0]?.kind === "paragraph" && view.blocks[0].text, "The paint matches the front door.");
  assert.deepEqual(view.blocks[1]?.kind === "list" && view.blocks[1].items, ["Satin finish", "One coat covers the rail"]);
  assert.equal(view.blocks[2]?.kind === "code" && view.blocks[2].text, "porch + rail = 2");
  assert.equal(view.measure, "16 words · 1 minute to read");
  assert.equal(view.spendLine, "Spent £2.10 of £8.00");
  assert.equal(view.restart, null);
  assert.equal(view.sources.length, 2);
  assert.deepEqual(view.sources.map((source) => source.n), [1, 2]);
  assert.equal(view.sources[0]?.title, "Porch measurements");
  assert.equal(view.sources[0]?.kindWords, "Note");
  assert.equal(view.sources[0]?.canOpen, true);
  assert.equal(view.sources[0]?.id, 11);
  assert.equal(view.sources[1]?.title, "Front door paint");
  assert.equal(view.sources[1]?.kindWords, "Decision");
  assert.equal(view.sources[1]?.dateWords, "the 20th");
  assert.equal(view.sources[1]?.locator, "front-door.md, line 4");
  assert.equal(RESULT_WHAT_IT_USED, "What it used");
  assert.equal(RESULT_KEEP_LABEL, "Keep in my record");
  assert.equal(RESULT_UNDO_LABEL, "Undo");
  assert.equal(RESULT_OFFLINE_WHY, "You're offline");
});

test("a failed job leads with one plain why line and offers Start again prefilled", () => {
  const view = resultView(job({
    status: "failed",
    lane: "build",
    title: "Draft the snagging list",
    ask: "Draft the snagging list for the new porch and list the open items.",
    budgetPence: 450,
    verdict: "The workshop could not be reached.\nIt did not answer in time.",
    spentPence: 0,
  }), now);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.equal(view.status, "failed");
  assert.equal(view.badge, "Failed");
  assert.equal(view.tone, "danger");
  assert.equal(view.verdictLine, RESULT_FAILED_WORD);
  assert.equal(view.leadLine, "The workshop could not be reached. It did not answer in time.");
  assert.equal(view.reasonLine, view.leadLine);
  assert.equal(view.emptyResult, true);
  assert.equal(view.measure, null);
  assert.deepEqual(view.restart, {
    title: "Draft the snagging list",
    ask: "Draft the snagging list for the new porch and list the open items.",
    lane: "build",
    pounds: "4.5",
  });
});

test("a stopped job says why in plain words even with no verdict and keeps the ask it was given", () => {
  const view = resultView(job({
    status: "stopped",
    title: "Check the front door colour",
    ask: "",
    budgetPence: 0,
    verdict: null,
    spentPence: 150,
  }), now);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.equal(view.status, "stopped");
  assert.equal(view.badge, "Stopped");
  assert.equal(view.tone, "neutral");
  assert.equal(view.verdictLine, RESULT_STOPPED_WORD);
  assert.equal(view.leadLine, "You stopped this job before it finished.");
  assert.equal(view.spendLine, "Spent £1.50 of £0.00");
  assert.deepEqual(view.restart, {
    title: "Check the front door colour",
    ask: "Check the front door colour",
    lane: "research",
    pounds: "0",
  });
  const approved = resultView(job({ status: "stopped", verdict: "Not approved in time" }), now);
  assert.equal(approved?.leadLine, "Not approved in time.");
});

test("an explicit result on a failed job is shown after the why line unless it repeats the why line", () => {
  const shown = resultView(job({
    status: "failed",
    verdict: "The workshop could not be reached",
    result: "The answer could not be read back.",
  }), now);
  assert.equal(shown?.leadLine, "The workshop could not be reached.");
  assert.equal(shown?.resultText, "The answer could not be read back.");
  assert.equal(shown?.emptyResult, false);

  const repeated = resultView(job({
    status: "failed",
    verdict: "The workshop could not be reached.",
    result: "The workshop could not be reached",
  }), now);
  assert.equal(repeated?.emptyResult, true);
  assert.equal(repeated?.resultText, "");
});

test("sources keep only readable entries, sort by number and mark whether the item reader can open them", () => {
  const view = resultView(job({
    sources: [
      null as never,
      42 as never,
      {
        n: 3,
        id: 0,
        kind: "custom",
        title: "  A source with no item  ",
        at: "not a date",
        source: { kind: "web", title: "  " },
      },
      {
        n: 2,
        id: 8,
        kind: "commitment",
        source: { title: "Roof repair promise", locator: "notes.md, line 2", kind: "file" },
        passage: "Book the scaffold by Friday.",
        at: "2026-12-24T09:00:00.000Z",
      },
      {
        n: 1,
        id: 7,
        kind: "fact",
        text: "The roof is slate.",
        origin: "checked",
        source: { title: "Roof survey", locator: null, kind: "conversation" },
        at: "2026-12-23T09:00:00.000Z",
      },
    ] as never,
  }), now);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.deepEqual(view.sources.map((source) => source.n), [1, 2, 3]);
  assert.equal(view.sources[0]?.kindWords, "Fact");
  assert.equal(view.sources[0]?.answer.origin, "checked");
  assert.equal(view.sources[0]?.canOpen, true);
  assert.equal(view.sources[1]?.kindWords, "Promise");
  assert.equal(view.sources[2]?.title, "A source with no item");
  assert.equal(view.sources[2]?.kindWords, "Web page");
  assert.equal(view.sources[2]?.canOpen, false);
  assert.equal(view.sources[2]?.dateWords, "");
});

test("the readable measure counts words and minutes and the note text stays under the record limit", () => {
  assert.equal(resultMeasure(""), null);
  assert.equal(resultMeasure("   "), null);
  assert.equal(resultMeasure("one"), "1 word · 1 minute to read");
  assert.equal(resultMeasure(Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ")), "200 words · 1 minute to read");
  assert.equal(resultMeasure(Array.from({ length: 201 }, (_, i) => `word${i}`).join(" ")), "201 words · 2 minutes to read");
  assert.equal(resultMeasure("  two   words  "), "2 words · 1 minute to read");

  const long = "x".repeat(25_000);
  assert.equal(resultNoteText(long).length, 20_000);
  assert.equal(resultNoteText("  short  "), "short");
  assert.equal(resultNoteText(42), "");
});

test("the result keeps a note only when it has words and says where the note went", () => {
  const passed = resultView(job({ verdict: "Found three suppliers." }), now);
  assert.equal(passed?.canKeep, true);
  assert.equal(passed?.keepText, "Found three suppliers.");
  const empty = resultView(job({ verdict: null, result: "" }), now);
  assert.equal(empty?.canKeep, false);
  assert.equal(empty?.keepText, "");
  assert.equal(keepResultLine("Kitchen refit"), `${RESULT_KEPT_WORD} in Kitchen refit.`);
  assert.equal(keepResultLine("  "), `${RESULT_KEPT_WORD}.`);
  assert.equal(keepResultLine(42), `${RESULT_KEPT_WORD}.`);
  assert.equal(resultTone("passed"), "ok");
  assert.equal(resultTone("failed"), "danger");
  assert.equal(resultTone("stopped"), "neutral");
});

test("start again is offered only for a failed or stopped job and reads the exact budget in pounds", () => {
  assert.equal(resultRestart(job({ status: "passed", ask: "Do it." })), null);
  assert.deepEqual(resultRestart(job({
    status: "failed",
    title: "  Retry me  ",
    ask: "  Retry the task.  ",
    lane: "build",
    budgetPence: 5000,
  })), { title: "Retry me", ask: "Retry the task.", lane: "build", pounds: "50" });
  assert.equal(resultRestart(job({ status: "stopped", budgetPence: 123 }))?.pounds, "1.23");
  assert.equal(RESULT_START_AGAIN_LABEL, "Start again");
});

test("the gallery's long result and kept result carry the document, sources and project", () => {
  const longState = states.find((state) => state.state === "Finished, long result");
  const keptState = states.find((state) => state.state === "Kept in the record");
  assert.ok(longState);
  assert.ok(keptState);
  const longBody = longState.replies["GET /api/jobs/job-garden-room"];
  const keptReplies = keptState.replies;
  assert.ok(longBody && !("wait" in longBody) && !("fail" in longBody));
  if (!longBody || "wait" in longBody || "fail" in longBody) throw new Error("expected long result data");
  const longJob = (longBody.body as { job: ResultViewJob & { result: string }; sources: ResultJobSources }).job;
  const longSources = (longBody.body as { sources: ResultJobSources }).sources;
  const longView = resultView({ ...longJob, sources: longSources }, now);
  assert.ok(longView);
  if (!longView) throw new Error("expected long view");
  assert.ok(longView.resultText.length > 250);
  assert.ok(longView.blocks.some((block) => block.kind === "list"));
  assert.ok(longView.blocks.some((block) => block.kind === "code"));
  assert.ok(longView.measure !== null && longView.measure.includes("to read"));
  assert.deepEqual(longView.sources.map((source) => source.n), [1, 2]);
  assert.equal(longView.restart, null);

  const jobReply = keptReplies["GET /api/jobs/job-porch-paint"];
  const saveReply = keptReplies["POST /api/records"];
  assert.ok(jobReply && !("wait" in jobReply) && !("fail" in jobReply));
  assert.ok(saveReply && !("wait" in saveReply) && !("fail" in saveReply));
  if (!jobReply || "wait" in jobReply || "fail" in jobReply) throw new Error("expected kept job data");
  if (!saveReply || "wait" in saveReply || "fail" in saveReply) throw new Error("expected saved reply");
  const keptJob = (jobReply.body as { job: ResultViewJob & { projectId: number; projectName: string } }).job;
  const keptView = resultView({ ...keptJob, sources: (jobReply.body as { sources?: ResultJobSources }).sources }, now);
  assert.ok(keptView?.canKeep);
  assert.equal(keepResultLine(keptJob.projectName), "Kept in the record in Kitchen refit.");
  assert.equal(saveReply.status, 201);
  assert.equal((saveReply.body as { undoUntil: string }).undoUntil.length > 0, true);
});

interface ResultJobSources {
  n: number;
  id: number;
  kind: string;
  text: string;
  origin: string;
  source: { title: string; locator: string | null; kind: string };
  passage: string | null;
  at: string;
}

test("unfinished or malformed jobs give no result view and the call leaves the job unchanged", () => {
  assert.equal(resultView(job({ status: "running" }), now), null);
  assert.equal(resultView(job({ status: "needs-you" }), now), null);
  assert.equal(resultView(null as never, now), null);
  const input = job({
    result: "First paragraph.\n\n- One\n- Two",
    sources: [{
      n: 1,
      id: 5,
      kind: "note",
      text: "A note",
      origin: "said",
      source: { title: "A note", locator: null, kind: "conversation" },
      passage: null,
      at: "2026-12-24T09:00:00.000Z",
    }],
  });
  const snapshot = structuredClone(input);
  const first = resultView(input, now);
  const second = resultView(input, now);
  assert.deepEqual(first, second);
  assert.deepEqual(input, snapshot);
});
