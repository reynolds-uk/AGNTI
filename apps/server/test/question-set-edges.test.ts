import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { chatOnce } from "../src/model/client.ts";
import { runQuestionSet } from "../src/chat/question-set.ts";

const env = { AGNTI_MODEL: "test-model" };

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-question-set-edges-"));
  const questionsFile = join(dir, "questions.txt");
  const dataDir = join(dir, "data");
  const outFile = join(dir, "report.md");
  mkdirSync(dataDir, { recursive: true });
  return { dir, questionsFile, dataDir, outFile };
}

function constantAsk(text: string): typeof chatOnce {
  return async () => text;
}

test("an empty questions file is refused", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "");
    await assert.rejects(
      () =>
        runQuestionSet({
          questionsFile: w.questionsFile,
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
          ask: constantAsk("answer"),
        }),
      { message: "the questions file has no questions" },
    );
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("a questions file with only comments and blank lines is refused", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "# first comment\r\n\r\n   \r\n\t\r\n# second comment\n");
    await assert.rejects(
      () =>
        runQuestionSet({
          questionsFile: w.questionsFile,
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
          ask: constantAsk("answer"),
        }),
      { message: "the questions file has no questions" },
    );
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("exactly 20 questions are accepted", async () => {
  const w = makeWorkspace();
  try {
    const questions = Array.from({ length: 20 }, (_, i) => `Question ${i + 1}?`);
    writeFileSync(w.questionsFile, questions.join("\n"));
    const result = await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("answer"),
    });
    assert.deepEqual(result, { asked: 20, answered: 20, failed: 0 });
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("21 real questions are refused even with comments and blank lines", async () => {
  const w = makeWorkspace();
  try {
    const lines = ["# heading", ""];
    for (let i = 1; i <= 21; i++) {
      lines.push(`Question ${i}?`, "");
    }
    writeFileSync(w.questionsFile, lines.join("\r\n"));
    await assert.rejects(
      () =>
        runQuestionSet({
          questionsFile: w.questionsFile,
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
          ask: constantAsk("answer"),
        }),
      { message: "a question set holds at most 20 questions" },
    );
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("CRLF lines are trimmed and comments are left out of the report", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "# note\r\n\r\n  First?  \r\n# skip\r\n\tSecond?\t\r\n");
    await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("ok"),
    });
    const report = readFileSync(w.outFile, "utf8");
    assert.equal(report.match(/^## Question /gm)?.length, 2);
    assert.ok(report.includes("**Question:** First?"));
    assert.ok(report.includes("**Question:** Second?"));
    assert.ok(!report.includes("note"));
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("quotes, emoji and non-English letters survive trimmed", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, '  "What" did café ☕ ask?  \n');
    await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk('  "Yes," she said — 日本語 ☕  '),
    });
    const report = readFileSync(w.outFile, "utf8");
    assert.ok(report.includes('**Question:** "What" did café ☕ ask?'));
    assert.ok(report.includes('**Answer:** "Yes," she said — 日本語 ☕'));
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("a very long question is kept in full", async () => {
  const w = makeWorkspace();
  try {
    const longQuestion = `${"a".repeat(10000)}?`;
    writeFileSync(w.questionsFile, `${longQuestion}\n`);
    await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("answer"),
    });
    const report = readFileSync(w.outFile, "utf8");
    assert.ok(report.includes(`**Question:** ${longQuestion}`));
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("repeated and out-of-order questions stay in their original order", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "Zebra?\nAlpha?\nZebra?\n");
    const result = await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("answer"),
    });
    const report = readFileSync(w.outFile, "utf8");
    const firstZebra = report.indexOf("**Question:** Zebra?");
    const alpha = report.indexOf("**Question:** Alpha?");
    const lastZebra = report.lastIndexOf("**Question:** Zebra?");
    assert.ok(firstZebra !== -1 && firstZebra < alpha && alpha < lastZebra);
    assert.deepEqual(result, { asked: 3, answered: 3, failed: 0 });
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("the same call twice gives the same result and report", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "Steady?\nAgain?\n");
    const secondOut = join(w.dir, "report-two.md");
    const now = () => 1_700_000_000_000;
    const first = await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("same"),
      now,
    });
    const second = await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: secondOut,
      env,
      ask: constantAsk("same"),
      now,
    });
    assert.deepEqual(first, second);
    assert.equal(readFileSync(w.outFile, "utf8"), readFileSync(secondOut, "utf8"));
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("an error that is not a ModelError is passed through and writes no report", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "Break?\n");
    const ask: typeof chatOnce = async () => {
      throw new Error("the ask broke");
    };
    await assert.rejects(
      () =>
        runQuestionSet({
          questionsFile: w.questionsFile,
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
          ask,
        }),
      { name: "Error", message: "the ask broke" },
    );
    assert.equal(existsSync(w.outFile), false);
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("a clock that goes backwards reports 0 ms", async () => {
  const w = makeWorkspace();
  try {
    writeFileSync(w.questionsFile, "When?\n");
    let calls = 0;
    const now = () => (calls++ === 0 ? 1000 : 900);
    await runQuestionSet({
      questionsFile: w.questionsFile,
      dataDir: w.dataDir,
      outFile: w.outFile,
      env,
      ask: constantAsk("now"),
      now,
    });
    const report = readFileSync(w.outFile, "utf8");
    assert.ok(report.includes("**Time taken:** 0 ms"));
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("a missing questionsFile is a TypeError", async () => {
  const w = makeWorkspace();
  try {
    await assert.rejects(
      () =>
        runQuestionSet({
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
        } as never),
      TypeError,
    );
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("null options are a TypeError", async () => {
  const w = makeWorkspace();
  try {
    await assert.rejects(() => runQuestionSet(null as never), TypeError);
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("a number where a path is expected is a TypeError", async () => {
  const w = makeWorkspace();
  try {
    await assert.rejects(
      () =>
        runQuestionSet({
          questionsFile: 42,
          dataDir: w.dataDir,
          outFile: w.outFile,
          env,
        } as never),
      TypeError,
    );
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});

test("an array where options are expected is a TypeError", async () => {
  const w = makeWorkspace();
  try {
    await assert.rejects(() => runQuestionSet([] as never), TypeError);
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});
