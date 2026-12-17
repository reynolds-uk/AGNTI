import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { ModelError } from "../src/model/client.ts";
import type { chatOnce } from "../src/model/client.ts";
import { runQuestionSet } from "../src/chat/question-set.ts";

const env = { AGNTI_MODEL: "test-model" };

function makeRecord(dir: string): void {
  const store = new RecordStore({
    path: join(dir, "record.sqlite"),
    now: () => "2026-01-01T00:00:00.000Z",
  });
  const roofSource = store.addSource({ kind: "conversation", title: "Roof repair", locator: "roof.txt" });
  store.save({
    kind: "note",
    text: "The north roof was mended on the fifth of May.",
    origin: "said",
    sourceId: roofSource,
  });
  const gardenSource = store.addSource({ kind: "conversation", title: "Greenhouse log", locator: "garden.txt" });
  store.save({
    kind: "note",
    text: "The greenhouse tomatoes were planted in spring.",
    origin: "said",
    sourceId: gardenSource,
  });
  store.close();
}

function questionFrom(messages: { role: string; content: string }[]): string {
  const prompt = messages[messages.length - 1].content;
  const marker = "Question: ";
  const at = prompt.lastIndexOf(marker);
  return at >= 0 ? prompt.slice(at + marker.length) : prompt;
}

test("three questions give three sections with their sources", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-qset-"));
  try {
    const dataDir = join(root, "data");
    mkdirSync(dataDir);
    makeRecord(dataDir);
    const questionsFile = join(root, "questions.txt");
    writeFileSync(
      questionsFile,
      [
        "# the owner's questions",
        "When was the north roof mended?",
        "Where were the greenhouse tomatoes planted?",
        "What was planted in the greenhouse?",
        "",
      ].join("\n"),
    );
    const outFile = join(root, "report.md");
    const ask: typeof chatOnce = async (_settings, messages) => {
      const question = questionFrom(messages);
      if (question.includes("north roof")) return "The north roof was mended in May [1].";
      if (question.includes("tomatoes")) return "The tomatoes were planted in spring [1].";
      return "Tomatoes were planted in the greenhouse [1].";
    };

    const result = await runQuestionSet({ questionsFile, dataDir, outFile, env, ask });

    assert.deepEqual(result, { asked: 3, answered: 3, failed: 0 });
    const report = readFileSync(outFile, "utf8");
    assert.equal((report.match(/^## Question \d+/gm) ?? []).length, 3);
    assert.match(report, /When was the north roof mended\?/);
    assert.match(report, /The north roof was mended in May/);
    assert.match(report, /Where were the greenhouse tomatoes planted\?/);
    assert.match(report, /The tomatoes were planted in spring/);
    assert.match(report, /What was planted in the greenhouse\?/);
    assert.match(report, /Roof repair/);
    assert.match(report, /Greenhouse log/);
    assert.match(report, /\*\*Time taken:\*\* \d+ ms/);
    assert.equal(statSync(outFile).mode & 0o777, 0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a failing answer is recorded and the rest carry on", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-qset-"));
  try {
    const dataDir = join(root, "data");
    mkdirSync(dataDir);
    makeRecord(dataDir);
    const questionsFile = join(root, "questions.txt");
    writeFileSync(
      questionsFile,
      [
        "When was the north roof mended?",
        "Where were the greenhouse tomatoes planted?",
        "What was planted in the greenhouse?",
        "",
      ].join("\n"),
    );
    const outFile = join(root, "report.md");
    const ask: typeof chatOnce = async (_settings, messages) => {
      const question = questionFrom(messages);
      if (question.includes("tomatoes")) {
        throw new ModelError("timeout", "model did not answer within 10 ms");
      }
      return "An answer [1].";
    };

    const result = await runQuestionSet({ questionsFile, dataDir, outFile, env, ask });

    assert.deepEqual(result, { asked: 3, answered: 2, failed: 1 });
    const report = readFileSync(outFile, "utf8");
    assert.match(report, /the model did not answer: model did not answer within 10 ms/);
    assert.match(report, /## Question 3/);
    assert.equal((report.match(/An answer \[1\]\./g) ?? []).length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an existing out file is refused", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-qset-"));
  try {
    const dataDir = join(root, "data");
    mkdirSync(dataDir);
    makeRecord(dataDir);
    const questionsFile = join(root, "questions.txt");
    writeFileSync(questionsFile, "When was the north roof mended?\n");
    const outFile = join(root, "report.md");
    writeFileSync(outFile, "keep me");

    let called = false;
    const ask: typeof chatOnce = async () => {
      called = true;
      return "An answer [1].";
    };

    await assert.rejects(
      () => runQuestionSet({ questionsFile, dataDir, outFile, env, ask }),
      /already exists/,
    );
    assert.equal(called, false);
    assert.equal(readFileSync(outFile, "utf8"), "keep me");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a questions file inside a git working copy is refused", async (t) => {
  const git = spawnSync("git", ["--version"], { encoding: "utf8" });
  if (git.status !== 0) {
    t.skip("git is not available");
    return;
  }
  const root = mkdtempSync(join(tmpdir(), "agnti-qset-"));
  try {
    const repo = join(root, "repo");
    mkdirSync(repo);
    const init = spawnSync("git", ["init"], { cwd: repo, encoding: "utf8" });
    assert.equal(init.status, 0);
    const questionsFile = join(repo, "questions.txt");
    writeFileSync(questionsFile, "When was the north roof mended?\n");
    const dataDir = join(root, "data");
    mkdirSync(dataDir);
    makeRecord(dataDir);
    const outFile = join(root, "report.md");
    const ask: typeof chatOnce = async () => "unused";

    await assert.rejects(
      () => runQuestionSet({ questionsFile, dataDir, outFile, env, ask }),
      /outside any repository/,
    );
    assert.equal(existsSync(outFile), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
