import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runResearchJob } from "../src/research-job.ts";
import type { ResearchDeps } from "../src/research-job.ts";

const PROMPT = "What colour is the sky?";
const URL = "https://example.org/sky";

function source(n: number, url: string, quote: string) {
  return {
    n,
    url,
    title: "Sky notes",
    retrievedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    quote,
  };
}

function cleanResult() {
  return {
    resultVersion: 1,
    answer: "The sky is blue.",
    claims: [{ text: "The sky is blue.", sources: [1] }],
    sources: [source(1, URL, "The sky is blue.")],
  };
}

function setup(
  t: { after: (fn: () => void) => void },
  options: {
    result?: string;
    pages?: Record<string, string>;
    run?: { timedOut: boolean; overBudget: boolean };
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-research-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const deps: ResearchDeps = {
    async runEngine(prompt) {
      assert.equal(prompt, PROMPT);
      if (options.result !== undefined) {
        writeFileSync(join(dir, "RESULT.md"), options.result);
      }
      return options.run ?? { timedOut: false, overBudget: false };
    },
    async fetchPages(urls) {
      const pages = options.pages ?? {};
      const out: Record<string, string> = {};
      for (const url of urls) {
        if (Object.prototype.hasOwnProperty.call(pages, url)) out[url] = pages[url];
      }
      return out;
    },
  };

  return { dir, deps };
}

test("a clean result passes", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: "The sky is blue. It is a clear day." },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "passed",
    reasons: [],
    answer: "The sky is blue.",
  });
});

test("no result file fails", async (t) => {
  const { dir, deps } = setup(t, { pages: { [URL]: "The sky is blue. It is a clear day." } });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "failed");
  assert.deepEqual(out.reasons, ["no result was written"]);
  assert.equal(out.answer, null);
});

test("bad JSON fails", async (t) => {
  const { dir, deps } = setup(t, { result: "{ not json" });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "failed");
  assert.equal(out.reasons.length, 1);
  assert.match(out.reasons[0], /not valid JSON/);
  assert.equal(out.answer, null);
});

test("a quote not found on its page fails", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: "The sea is green today." },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "failed");
  assert.deepEqual(out.reasons, ["source 1 quote does not appear in its page"]);
  assert.equal(out.answer, "The sky is blue.");
});

test("a warning gives needs-you", async (t) => {
  const other = "https://example.org/other";
  const result = cleanResult();
  result.sources.push(source(2, other, "Grass is green."));

  const { dir, deps } = setup(t, {
    result: JSON.stringify(result),
    pages: {
      [URL]: "The sky is blue. It is a clear day.",
      [other]: "Grass is green. It grows in spring.",
    },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "needs-you");
  assert.deepEqual(out.reasons, ["source 2 is not cited by any claim"]);
  assert.equal(out.answer, "The sky is blue.");
});

test("a time-out fails", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: "The sky is blue. It is a clear day." },
    run: { timedOut: true, overBudget: false },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "failed");
  assert.deepEqual(out.reasons, ["the job ran past its time limit"]);
  assert.equal(out.answer, null);
});
