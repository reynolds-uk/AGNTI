import { test } from "node:test";
import assert from "node:assert/strict";
import { webQuestionForm } from "../src/job-starters.ts";
import { MAX_QUESTION, newJobSurface } from "../src/new-job-model.ts";

test("a question from Chat becomes a job that reads the web, spends nothing and is ready to start", () => {
  const form = webQuestionForm("  What does a .com cost\n to renew? ");
  assert.deepEqual(form, { title: "", ask: "What does a .com cost to renew?", lane: "research", pounds: "0", reads: "web" });
  assert.notEqual(newJobSurface({ online: true, starting: false, failure: null, form }).kind, "error");
  assert.equal(webQuestionForm(`${"word ".repeat(300)}`).ask.length <= MAX_QUESTION, true, "a long one is cut to what a job may ask");
});
