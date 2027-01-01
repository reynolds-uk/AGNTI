// Tests for the words check: one rule at a time, in small files in the temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./words-check.mjs", import.meta.url));

function runTool(files) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-words-check-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const run = spawnSync(process.execPath, [TOOL, "--src", dir], { encoding: "utf8" });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const component = (body) => `export function Sample({ onAct }: { onAct: () => void }) {\n  return (\n${body}\n  );\n}\n`;

test("a clean file has no findings and exits 0", () => {
  const run = runTool({
    "Clean.tsx": component(`    <div>
      <h1>Save your work</h1>
      <button type="button" onClick={onAct}>Save changes</button>
      <button type="button" onClick={onAct}>Sign in with Face ID</button>
      <p>Loading…</p>
      <p>Due on Monday 5 October</p>
      <p>Nothing needs you.</p>
    </div>`),
    "clean-model.ts": 'export const CLEAN_TITLE = "Your projects";\n',
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an exclamation mark is reported with file and line", () => {
  const run = runTool({
    "Loud.tsx": component(`    <div>
      <p>All done!</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Loud\.tsx:4:/);
  assert.match(run.stdout, /exclamation mark/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a button in title case is reported", () => {
  const run = runTool({
    "ButtonCase.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Save Changes</button>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /ButtonCase\.tsx:4:/);
  assert.match(run.stdout, /title case in a button/);
});

test("a heading in title case is reported", () => {
  const run = runTool({
    "HeadingCase.tsx": component(`    <div>
      <h2>Your New Projects</h2>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /HeadingCase\.tsx:4:/);
  assert.match(run.stdout, /title case in a heading/);
});

test("names, days and months do not count towards title case", () => {
  const run = runTool({
    "Names.tsx": component(`    <div>
      <h2>Face ID for AGNTI</h2>
      <button type="button" onClick={onAct}>Set up Touch ID</button>
      <h3>Due in December on Monday</h3>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("banned words are reported", () => {
  const run = runTool({
    "Banned.tsx": component(`    <div>
      <p>Please try again.</p>
      <p>Oops, that did not work.</p>
      <p>The note was saved successfully.</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Banned\.tsx:4:.*please/);
  assert.match(run.stdout, /Banned\.tsx:5:.*oops/);
  assert.match(run.stdout, /Banned\.tsx:6:.*successfully/);
  assert.match(run.stdout, /3 findings/);
});

test("a vague failure phrase with no reason is reported, with a reason is not", () => {
  const run = runTool({
    "Vague.tsx": component(`    <div>
      <p>Something went wrong.</p>
      <p>Error occurred.</p>
      <p>Invalid code.</p>
      <p>Something went wrong while saving the brief.</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Vague\.tsx:4:.*something went wrong/);
  assert.match(run.stdout, /Vague\.tsx:5:.*error occurred/);
  assert.match(run.stdout, /Vague\.tsx:6:.*invalid/);
  assert.doesNotMatch(run.stdout, /Vague\.tsx:7:/);
  assert.match(run.stdout, /3 findings/);
});

test("a button ending with a full stop is reported", () => {
  const run = runTool({
    "StopButton.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Open the project.</button>
      <p>A sentence in a paragraph is fine.</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /StopButton\.tsx:4:/);
  assert.match(run.stdout, /button text ends with a full stop/);
  assert.match(run.stdout, /1 finding\b/);
});

test("the less common ellipsis form is reported, whichever it is", () => {
  const tripleMajority = runTool({
    "Dots.tsx": component(`    <div>
      <p>Loading...</p>
      <p>Saving...</p>
      <p>Working...</p>
      <p>Waiting…</p>
    </div>`),
  });
  assert.equal(tripleMajority.status, 1);
  assert.match(tripleMajority.stdout, /Dots\.tsx:7:.*use "\.\.\." not "…"/);
  assert.match(tripleMajority.stdout, /1 finding\b/);

  const singleMajority = runTool({
    "Single.tsx": component(`    <div>
      <p>Loading…</p>
      <p>Saving…</p>
      <p>Working…</p>
      <p>Waiting...</p>
    </div>`),
  });
  assert.equal(singleMajority.status, 1);
  assert.match(singleMajority.stdout, /Single\.tsx:7:.*use "…" not "\.\.\."/);
  assert.match(singleMajority.stdout, /1 finding\b/);
});

test("mixing sign in and log in is reported", () => {
  const run = runTool({
    "SignIn.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Sign in</button>
      <button type="button" onClick={onAct}>Log in</button>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"sign in" and "log in" are both used for one thing/);
  assert.match(run.stdout, /SignIn\.tsx:5:/);
  assert.doesNotMatch(run.stdout, /SignIn\.tsx:4:/, "only the word the app does not use");
});

test("mixing sign out and log out is reported", () => {
  const run = runTool({
    "SignOut.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Sign out</button>
      <p>Use Log out to leave.</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"sign out" and "log out" are both used for one thing/);
});

test("mixing stop and cancel for a running job is reported", () => {
  const run = runTool({
    "JobButtons.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Stop job</button>
      <button type="button" onClick={onAct}>Cancel job</button>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"stop" and "cancel" are both used for a running job/);
});

test("mixing delete and remove is reported", () => {
  const run = runTool({
    "Delete.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Delete note</button>
      <button type="button" onClick={onAct}>Remove note</button>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"delete" and "remove" are both used for one thing/);
});

test("mixing project and workspace is reported", () => {
  const run = runTool({
    "Project.tsx": component(`    <div>
      <h2>Your projects</h2>
      <h3>Workspace settings</h3>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"project" and "workspace" are both used for one thing/);
});

test("mixing note and memory is reported", () => {
  const run = runTool({
    "Note.tsx": component(`    <div>
      <p>Each note is kept.</p>
      <p>A memory stays in the record.</p>
    </div>`),
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /"note" and "memory" are both used for one thing/);
});

test("model and words files are checked, including string values of labels and titles", () => {
  const run = runTool({
    "sample-model.ts": 'export const SAMPLE_TITLE = "Save Your Work";\nexport const SAMPLE_ACTION = "Try again.";\n',
    "sample-words.ts": 'export const SAMPLE_REASON = "Please wait.";\n',
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /sample-model\.ts:1:.*title case in a heading/);
  assert.match(run.stdout, /sample-model\.ts:2:.*button text ends with a full stop/);
  assert.match(run.stdout, /sample-words\.ts:1:.*banned word "please"/);
  assert.match(run.stdout, /3 findings/);
});

test("a single wording for each pair is allowed", () => {
  const run = runTool({
    "Consistent.tsx": component(`    <div>
      <button type="button" onClick={onAct}>Sign in</button>
      <button type="button" onClick={onAct}>Sign out</button>
      <button type="button" onClick={onAct}>Stop job</button>
      <button type="button" onClick={onAct}>Delete note</button>
      <p>Your projects keep each note.</p>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});
