// Edge tests for the words check: unusual text that must be caught, and clean
// text that must not be. Each test uses only a temp folder and removes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./words-check.mjs", import.meta.url));

function runTool(files) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-words-edge-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    const started = Date.now();
    const run = spawnSync(process.execPath, [TOOL, "--src", dir], { encoding: "utf8", timeout: 15000 });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, elapsedMs: Date.now() - started };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const component = (body) => `export function Sample({ onAct, done, ready }: { onAct: () => void; done: boolean; ready: boolean }) {\n  return (\n${body}\n  );\n}\n`;

test("an exclamation mark inside a longer sentence is reported", () => {
  const run = runTool({
    "Long.tsx": component(`    <div>
      <p>This is a longer sentence that still shouts!</p>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Long\.tsx:4:.*exclamation mark/);
});

test("an exclamation mark in an attribute or a model string is reported", () => {
  const run = runTool({
    "Other.tsx": component(`    <input aria-label="This label is a sentence that ends loudly!" />`),
    "sample-model.ts": 'export const SAMPLE_MESSAGE = "The model message is also a full sentence!";\n',
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Other\.tsx:3:.*exclamation mark/);
  assert.match(run.stdout, /sample-model\.ts:1:.*exclamation mark/);
  assert.match(run.stdout, /2 findings/);
});

// Fault: JSX inside a JavaScript expression (such as a conditional) was never scanned, so its text was missed.
test("an exclamation mark inside nested JSX in an expression is reported", () => {
  const run = runTool({
    "Nested.tsx": component(`    <div>
      <p>{ready && <span>This longer sentence was hidden!</span>}</p>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Nested\.tsx:4:.*exclamation mark/);
});

// Fault: strings inside a template interpolation were skipped, so their words were missed.
test("an exclamation mark inside a template interpolation is reported", () => {
  const run = runTool({
    "sample-model.ts": 'export const SAMPLE_MESSAGE = `Wait ${ready ? "This is a longer sentence!" : ""}`;\n',
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /sample-model\.ts:1:.*exclamation mark/);
});

test("title case with a name in the middle is reported", () => {
  const run = runTool({
    "Shape.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Save Changes with Face ID</button>
      <h2>Your New Face ID Settings</h2>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Shape\.tsx:4:.*title case in a button/);
  assert.match(run.stdout, /Shape\.tsx:5:.*title case in a heading/);
});

// Fault: JSX inside an expression was not scanned, so its title case was missed.
test("title case with a name in the middle inside nested JSX is reported", () => {
  const run = runTool({
    "NestedCase.tsx": component(`    <div>
      <h2>{ready && <span>Save Touch ID Changes</span>}</h2>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /NestedCase\.tsx:4:.*title case in a heading/);
});

// Fault: the shared global regex for the less common ellipsis kept lastIndex, so later hits were skipped.
test("more than one less common ellipsis is reported each time", () => {
  const run = runTool({
    "Dots.tsx": component(`    <div>
      <p>Loading...</p>
      <p>Saving...</p>
      <p>Working...</p>
      <p>Wait…</p>
      <p>More…</p>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Dots\.tsx:7:.*use "\.\.\." not "…"/);
  assert.match(run.stdout, /Dots\.tsx:8:.*use "\.\.\." not "…"/);
  assert.match(run.stdout, /2 findings/);
});

// Fault: a later sentence was mistaken for a reason for a vague failure phrase.
test("a vague failure phrase followed by another sentence is still reported", () => {
  const run = runTool({
    "Vague.tsx": component(`    <div>
      <p>Something went wrong. Your work was not saved anywhere.</p>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Vague\.tsx:4:.*something went wrong/);
});

test("a vague failure phrase with its reason in the same sentence is allowed", () => {
  const run = runTool({
    "Reason.tsx": component(`    <div>
      <p>Something went wrong while saving the brief.</p>
      <p>Invalid name because it is empty.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a name in a sentence, including Face ID and Face Id, is not title case", () => {
  const run = runTool({
    "Names.tsx": component(`    <div>
      <h2>Face ID</h2>
      <h2>Face ID for AGNTI</h2>
      <button type="button" onClick={onAct}>Sign in with Face ID</button>
      <button type="button" onClick={onAct}>Keep it with Face Id</button>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an exclamation mark in code such as !done is not reported", () => {
  const run = runTool({
    "Code.tsx": `export function Sample({ done }: { done: boolean }) {\n  if (!done) return null;\n  return <p>Safe words here</p>;\n}\n`,
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("comments are not reported, even with exclamation marks and banned words", () => {
  const run = runTool({
    "Notes.tsx": `// Please try again! Oops!
/* Save Changes with Face ID! */
${component(`    <div>
      {/* Wrong! Please wait... */}
      <p>Safe words here</p>
    </div>`)}`,
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

// Fault: a test id value was scanned as visible words and its exclamation mark was reported.
test("a test id, in JSX, a constant or an object key, is not reported", () => {
  const run = runTool({
    "TestId.tsx": `export const SAMPLE_TEST_ID = "Save Changes!";
export const meta = { "data-testid": "Save Changes!" };
${component(`    <div data-testid="Please Save Changes!">
      <p>Safe words here</p>
    </div>`)}`,
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a hex-looking link word and an id like #12 are not reported", () => {
  const run = runTool({
    "Link.tsx": component(`    <div>
      <a href="#section" id="#12">Section 12</a>
      <p>#section and #12 are safe in words.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an empty file exits 0 with no findings", () => {
  const run = runTool({ "Empty.tsx": "" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a file that is not code is a plain message, not a crash", () => {
  const run = runTool({ "Message.tsx": "This is just a plain message, not code. It's fine.\n" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
  assert.equal(run.stderr, "");
});

test("unclosed code does not crash the checker", () => {
  const run = runTool({ "Broken.tsx": 'export const broken = "unterminated\n<p>Please!</p>\n' });
  assert.ok(run.status === 0 || run.status === 1, run.stderr || run.stdout);
  assert.equal(run.stderr, "");
  assert.match(run.stdout, /finding/);
});

test("a folder with no .tsx file at all has no findings", () => {
  const run = runTool({ "notes.txt": "Please Save Changes!\n" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a path with spaces is reported with its path and line", () => {
  const run = runTool({
    "folder with spaces/Loud File.tsx": component(`    <div>
      <p>All done!</p>
    </div>`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /folder with spaces\/Loud File\.tsx:4:.*exclamation mark/);
  assert.match(run.stdout, /1 finding\b/);
});

test("500 files finish quickly", () => {
  const files = {};
  for (let i = 0; i < 500; i++) {
    files[`Many${String(i).padStart(3, "0")}.tsx`] = component(`    <div><p>Nothing needs you on Monday.</p></div>`);
  }
  const run = runTool(files);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
  assert.ok(run.elapsedMs < 10000, `took ${run.elapsedMs}ms`);
});
