// Tests for the glossary check: one rule at a time, in small files in the temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./glossary-check.mjs", import.meta.url));

function runTool(files, args = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-glossary-check-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    const run = spawnSync(process.execPath, [TOOL, "--src", dir, ...args], { encoding: "utf8" });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runDocsTool(files, args = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-glossary-docs-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    const run = spawnSync(process.execPath, [TOOL, "--docs", dir, ...args], { encoding: "utf8" });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const component = (body) => `export function Sample({ onAct }: { onAct: () => void }) {\n  return (\n${body}\n  );\n}\n`;

test("a clean file with chosen words has no findings and exits 0", () => {
  const run = runTool({
    "Clean.tsx": component(`    <div>
      <h1>Your record</h1>
      <p>Each item stays in the pack and the sample project.</p>
      <p>Your worker starts a job, and the brief is ready.</p>
      <p>Ask the model, approve the approval, keep the schedule.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings in 0 files/);
});

test("every glossary row reports the wrong word and the word to use", () => {
  const samples = [
    ["task", "task", "job"],
    ["a run", "run", "job"],
    ["mission", "mission", "job"],
    ["ticket", "ticket", "job"],
    ["agent", "agent", "worker"],
    ["bot", "bot", "worker"],
    ["assistant", "assistant", "worker"],
    ["entry", "entry", "item"],
    ["database", "database", "record"],
    ["vault", "vault", "record"],
    ["knowledge base", "knowledge base", "record"],
    ["workspace", "workspace", "project"],
    ["collection", "collection", "project"],
    ["bundle", "bundle", "pack"],
    ["permission request", "permission request", "approval"],
    ["authorisation", "authorisation", "approval"],
    ["sign-off", "sign-off", "approval"],
    ["cron", "cron", "schedule"],
    ["routine", "routine", "schedule"],
    ["automation", "automation", "schedule"],
    ["recurring job", "recurring job", "schedule"],
    ["digest", "digest", "brief"],
    ["LLM", "LLM", "model"],
    ["AI model", "AI model", "model"],
  ];
  const lines = samples.map(([screen]) => `      <p>${screen}</p>`).join("\n");
  const run = runTool({ "Bad.tsx": component(`    <div>\n${lines}\n    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  for (const [, found, use] of samples) {
    assert.match(run.stdout, new RegExp(`Bad\\.tsx:\\d+: "${found}" -> use "${use}"`, "i"));
  }
  assert.match(run.stdout, new RegExp(`${samples.length} findings in 1 file`));
});

test("whole words only: a bad word inside a longer word is not a finding", () => {
  const run = runTool({
    "Whole.tsx": component(`    <div>
      <p>The missionary used a taskbar and an agentic robotic crone with digestion in a spaceship.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings in 0 files/);
});

test("any case and ordinary plurals are found", () => {
  const run = runTool({
    "Plural.tsx": component(`    <div>
      <p>Tasks for Agents and Databases are in Workspaces and Bundles.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /"Tasks" -> use "job"/i);
  assert.match(run.stdout, /"Agents" -> use "worker"/i);
  assert.match(run.stdout, /"Databases" -> use "record"/i);
  assert.match(run.stdout, /"Workspaces" -> use "project"/i);
  assert.match(run.stdout, /"Bundles" -> use "pack"/i);
});

for (const [word, sentence] of [
  ["folder", "Open the folder."],
  ["space", "This space holds items."],
  ["spaces", "Names use spaces."],
  ["summary", "Read the summary."],
  ["report", "Send the report."],
  ["reports", "The screen reports an error."],
  ["node", "Pick a node."],
  ["document", "Open the document."],
  ["import", "The import is ready."],
  ["engine", "The engine starts."],
  ["memory", "The memory keeps everything."],
]) {
  test(`${word} is no longer a finding`, () => {
    const run = runTool({
      "Ordinary.tsx": component(`    <div>
      <p>${sentence}</p>
    </div>`),
    });
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.match(run.stdout, /0 findings in 0 files/);
  });
}

test("a price followed by runs is a verb and not a finding", () => {
  const run = runTool({
    "Budget.tsx": component(`    <div>
      <p>£0 runs without asking.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings in 0 files/);
});

test("the Factory screen's files may use task, and other words are still found there", () => {
  const run = runTool({
    "factory-task.tsx": component(`    <div>
      <p>Start a task and ask an agent.</p>
    </div>`),
    "Factory.tsx": component(`    <div>
      <p>One more task.</p>
    </div>`),
    "work.tsx": component(`    <div>
      <p>Start a task.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.doesNotMatch(run.stdout, /factory-task\.tsx:\d+: "task"/i);
  assert.doesNotMatch(run.stdout, /Factory\.tsx:\d+: "task"/i);
  assert.match(run.stdout, /factory-task\.tsx:4: "agent" -> use "worker"/);
  assert.match(run.stdout, /work\.tsx:4: "task" -> use "job"/);
});

test("run as a verb is not found, but a noun run is", () => {
  const run = runTool({
    "Run.tsx": component(`    <div>
      <p>Run now</p>
      <p>Running the job</p>
      <p>Run the brief</p>
      <p>A run started</p>
      <p>The run failed</p>
      <p>This run stopped</p>
      <p>2 runs</p>
      <p>No runs yet</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.doesNotMatch(run.stdout, /Run\.tsx:4:/);
  assert.doesNotMatch(run.stdout, /Run\.tsx:5:/);
  assert.doesNotMatch(run.stdout, /Run\.tsx:6:/);
  for (const line of [7, 8, 9, 10, 11]) {
    assert.match(run.stdout, new RegExp(`Run\\.tsx:${line}: "runs?" -> use "job"`));
  }
  assert.match(run.stdout, /5 findings in 1 file/);
});

test("the gallery's made-up files are left out", () => {
  const run = runTool({
    "gallery/fake.tsx": component(`    <div>
      <p>A task for an agent with a database.</p>
    </div>`),
    "gallery/fake-model.ts": 'export const FAKE_TITLE = "The workspace";\n',
    "real.tsx": component(`    <div>
      <p>A task.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.doesNotMatch(run.stdout, /gallery/);
  assert.match(run.stdout, /real\.tsx:4: "task" -> use "job"/);
  assert.match(run.stdout, /1 finding in 1 file/);
});

test("the counts line gives findings and files, and the default always exits 0", () => {
  const run = runTool({
    "One.tsx": component(`    <div>
      <p>A task and a task.</p>
    </div>`),
    "Two.tsx": component(`    <div>
      <p>An agent.</p>
    </div>`),
    "Clean.tsx": component(`    <div>
      <p>A job for a worker.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout.trimEnd().split("\n").at(-1), /^3 findings in 2 files$/);
});

test("--strict exits 1 with a finding and 0 without one", () => {
  const bad = runTool({
    "Bad.tsx": component(`    <div>
      <p>A task.</p>
    </div>`),
  }, ["--strict"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /Bad\.tsx:4: "task" -> use "job"/);
  assert.match(bad.stdout, /1 finding in 1 file/);

  const clean = runTool({
    "Clean.tsx": component(`    <div>
      <p>A job.</p>
    </div>`),
  }, ["--strict"]);
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /0 findings in 0 files/);
});

test("--json prints the findings as JSON, and --strict still sets the exit code", () => {
  const files = {
    "Bad.tsx": component(`    <div>
      <p>A task for an agent.</p>
    </div>`),
  };
  const run = runTool(files, ["--json"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const parsed = JSON.parse(run.stdout);
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], { file: "Bad.tsx", line: 4, found: "task", use: "job" });
  assert.deepEqual(parsed[1], { file: "Bad.tsx", line: 4, found: "agent", use: "worker" });
  assert.doesNotMatch(run.stdout, /findings? in \d+ files?/);

  const strict = runTool(files, ["--json", "--strict"]);
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stdout).length, 2);
});

test("words and model files are read, but code names and other files are not", () => {
  const run = runTool({
    "sample-words.ts": 'export const SAMPLE_ERROR = "The task failed.";\nconst task = "ok";\n',
    "sample-model.ts": 'export const SAMPLE_LABEL = "Open workspace";\n',
    "helper.ts": 'export const HIDDEN = "A task in a plain file";\n',
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /sample-words\.ts:1: "task" -> use "job"/);
  assert.match(run.stdout, /sample-model\.ts:1: "workspace" -> use "project"/);
  assert.doesNotMatch(run.stdout, /helper\.ts/);
  assert.doesNotMatch(run.stdout, /sample-words\.ts:2/);
});

test("--docs finds a glossary slip in page prose", () => {
  const run = runDocsTool({
    "use/page.md": [
      "---",
      "title: The task",
      "---",
      "",
      "# The record",
      "",
      "A task for an agent in prose.",
      "",
    ].join("\n"),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.doesNotMatch(run.stdout, /page\.md:2:/);
  assert.match(run.stdout, /use\/page\.md:7: "task" -> use "job"/);
  assert.match(run.stdout, /use\/page\.md:7: "agent" -> use "worker"/);
  assert.match(run.stdout, /2 findings in 1 file/);
});

test("--docs skips front matter, fences, backticks, link addresses and heading anchors", () => {
  const run = runDocsTool({
    "quiet.md": [
      "---",
      "title: A task in front matter",
      "---",
      "",
      "## A heading {#task}",
      "",
      "The `task` word, a [guide](/use/task/) and [anchor](#task).",
      "",
      "```text",
      "A task and an agent in a fence.",
      "```",
      "",
      "Read <https://example.com/task>.",
      "",
    ].join("\n"),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings in 0 files/);
  assert.doesNotMatch(run.stdout, /"task"/);
});

test("--docs reports no findings for a page with none and ignores other files", () => {
  const run = runDocsTool({
    "nested/clean.md": "A job for a worker in the project pack.\n",
    "notes.txt": "A task in a text file.\n",
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings in 0 files/);
});

test("--docs exits 0 with findings unless --strict is given", () => {
  const files = { "bad.md": "A task.\n" };
  const loose = runDocsTool(files);
  assert.equal(loose.status, 0, loose.stderr + loose.stdout);
  assert.match(loose.stdout, /bad\.md:1: "task" -> use "job"/);
  const strict = runDocsTool(files, ["--strict"]);
  assert.equal(strict.status, 1, strict.stderr + strict.stdout);
  assert.match(strict.stdout, /bad\.md:1: "task" -> use "job"/);
});

test("--docs on a folder that does not exist says so plainly and exits 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-glossary-docs-"));
  try {
    const missing = join(dir, "missing");
    const run = spawnSync(process.execPath, [TOOL, "--docs", missing], { encoding: "utf8" });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /docs folder does not exist/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
