import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runResearchJob } from "../src/research-job.ts";
import type { ResearchDeps } from "../src/research-job.ts";

const PROMPT = "What colour is the sky?";
const URL = "https://example.org/sky";
const OTHER = "https://example.org/other";
const PAGE = "The sky is blue. It is a clear day.";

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
  const dir = mkdtempSync(join(tmpdir(), "agnti-research-edges-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const prompts: unknown[] = [];
  const deps: ResearchDeps = {
    async runEngine(prompt) {
      prompts.push(prompt);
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

  return { dir, deps, prompts };
}

test("an over-budget run reports only the budget reason", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
    run: { timedOut: false, overBudget: true },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "failed",
    reasons: ["the job went over its budget"],
    answer: null,
  });
});

test("a time-out and an over-budget report both reasons in order", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    run: { timedOut: true, overBudget: true },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out.reasons, ["the job ran past its time limit", "the job went over its budget"]);
});

test("missing run flags behave as false", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
    run: {} as { timedOut: boolean; overBudget: boolean },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.verdict, "passed");
});

test("an empty prompt is passed to the engine unchanged", async (t) => {
  const { dir, deps, prompts } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
  });

  await runResearchJob({ workDir: dir, prompt: "" }, deps);
  assert.equal(prompts[0], "");
});

test("a missing prompt is passed to the engine as undefined", async (t) => {
  const { dir, deps, prompts } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
  });

  await runResearchJob({ workDir: dir } as { workDir: string; prompt: string }, deps);
  assert.equal(prompts[0], undefined);
});

test("a prompt with spaces, quotes, emoji and non-English letters is passed through", async (t) => {
  const prompt = "  Quote \"sky\" — 日本語 🌤️  ";
  const { dir, deps, prompts } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
  });

  await runResearchJob({ workDir: dir, prompt }, deps);
  assert.equal(prompts[0], prompt);
});

test("a very long prompt is passed through unchanged", async (t) => {
  const prompt = "long prompt: " + "x".repeat(5000);
  const { dir, deps, prompts } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
  });

  await runResearchJob({ workDir: dir, prompt }, deps);
  assert.equal(prompts[0], prompt);
});

test("an empty result file fails as invalid JSON", async (t) => {
  const { dir, deps } = setup(t, { result: "" });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.match(out.reasons[0], /not valid JSON/);
});

test("a JSON null result fails with the null message", async (t) => {
  const { dir, deps } = setup(t, { result: "null" });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "failed",
    reasons: ["$: must be object, not null"],
    answer: null,
  });
});

test("a JSON array result fails with the array message", async (t) => {
  const { dir, deps } = setup(t, { result: "[1, 2, 3]" });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.answer, null);
});

test("a number where the answer text is expected gives no answer", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify({ ...cleanResult(), answer: 42 }),
    pages: { [URL]: PAGE },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "failed",
    reasons: ["$.answer: must be string, not integer"],
    answer: null,
  });
});

test("an object with only an answer still returns that answer on failure", async (t) => {
  const { dir, deps } = setup(t, { result: JSON.stringify({ answer: "Just an answer" }) });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "failed",
    reasons: ["$: resultVersion is required", "$: claims is required", "$: sources is required"],
    answer: "Just an answer",
  });
});

test("out-of-order source numbers warn about the unreferenced one", async (t) => {
  const result = {
    resultVersion: 1,
    answer: "The sky is blue.",
    claims: [{ text: "The sky is blue.", sources: [2] }],
    sources: [source(2, URL, "The sky is blue."), source(1, OTHER, "Grass is green.")],
  };
  const { dir, deps } = setup(t, {
    result: JSON.stringify(result),
    pages: { [URL]: PAGE, [OTHER]: "Grass is green. It grows in spring." },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "needs-you",
    reasons: ["source 1 is not cited by any claim"],
    answer: "The sky is blue.",
  });
});

test("repeated source numbers fail", async (t) => {
  const result = {
    resultVersion: 1,
    answer: "The sky is blue.",
    claims: [{ text: "The sky is blue.", sources: [1] }],
    sources: [source(1, URL, "The sky is blue."), source(1, OTHER, "Grass is green.")],
  };
  const { dir, deps } = setup(t, {
    result: JSON.stringify(result),
    pages: { [URL]: PAGE, [OTHER]: "Grass is green. It grows in spring." },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(out, {
    verdict: "failed",
    reasons: ["more than one source has number 1"],
    answer: "The sky is blue.",
  });
});

test("an answer with spaces, quotes, emoji and non-English letters is returned unchanged", async (t) => {
  const answer = "Bleu \"sky\" — 日本語 🌤️";
  const result = {
    resultVersion: 1,
    answer,
    claims: [{ text: answer, sources: [1] }],
    sources: [source(1, URL, answer)],
  };
  const { dir, deps } = setup(t, {
    result: JSON.stringify(result),
    pages: { [URL]: `${answer} is calm.` },
  });

  const out = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.equal(out.answer, answer);
});

test("the same call twice gives the same answer", async (t) => {
  const { dir, deps } = setup(t, {
    result: JSON.stringify(cleanResult()),
    pages: { [URL]: PAGE },
  });

  const first = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  const second = await runResearchJob({ workDir: dir, prompt: PROMPT }, deps);
  assert.deepEqual(first, second);
});
