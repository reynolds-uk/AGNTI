// A project's own page can add a note to that project, keeps a draft for
// another project, reads again after saving, and keeps its actions compact.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PROJECT_PAGE_ADD_NOTE_LABEL, PROJECT_PAGE_FIND_LABEL } from "../src/project-page-model.ts";
import { captureRequestBody, captureStartDraft, emptyCaptureDraft } from "../src/capture-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("a project's page has a quiet action that opens Add a note for that project", () => {
  assert.equal(PROJECT_PAGE_ADD_NOTE_LABEL, "Note");
  const page = source("project-page.tsx");

  assert.match(page, /PROJECT_PAGE_ADD_NOTE_LABEL/);
  assert.match(page, /onAddNote\?: \(project: \{ id: number; name: string \}\) => void;/);
  assert.match(page, /onClick=\{\(\) => onAddNote\?\.\(project\)\}/);
  assert.match(page, /const actions = \(project: \{ id: number; name: string \}\) =>/);
  assert.match(page, /actions\(state\.project\)/);

  const row = /const actions = [\s\S]*?<div className="([^"]+)">([\s\S]*?)<\/div>/.exec(page);
  assert.ok(row, "the actions share one row");
  assert.ok(!(row[1] ?? "").split(/\s+/).includes("flex-wrap"));
  assert.match(row[2] ?? "", /look="quiet"[\s\S]*?PROJECT_PAGE_ADD_NOTE_LABEL/);
  assert.match(row[2] ?? "", /look="quiet"[\s\S]*?PROJECT_PAGE_NEW_JOB_LABEL/);
  assert.match(row[2] ?? "", /<IconButton icon=\{Search\} label=\{PROJECT_PAGE_FIND_ARIA_LABEL\}/);
  assert.doesNotMatch(row[2] ?? "", /PROJECT_RENAME_LABEL/);
  assert.equal([...(row[2] ?? "").matchAll(/look="quiet"/g)].length, 2);
  assert.match(page, /<Button look="quiet" label=\{PROJECT_RENAME_LABEL\}/);
  assert.doesNotMatch(page, /<Button[^>]*look="quiet"[^>]*className=/);
});

test("the page reads again when a note is saved without leaving the page", () => {
  const page = source("project-page.tsx");
  assert.match(page, /\.\.\.\[id, online, attempt, refreshKey\]|\[id, online, attempt, refreshKey\]/);
  assert.match(page, /refreshKey\?: number;/);

  const app = source("App.tsx");
  assert.match(app, /const \[projectRefresh, setProjectRefresh\] = useState\(0\);/);
  assert.match(app, /<ProjectPage[\s\S]*?refreshKey=\{projectRefresh\}[\s\S]*?onAddNote=\{\(project\) => openCapture\(project\)\}/);
  assert.match(app, /<CaptureSheet open=\{captureOpen\} project=\{captureProject\} start=\{captureStart\} onClose=\{closeCapture\}[\s\S]*?onSaved=\{\(\) => setProjectRefresh\(\(n\) => n \+ 1\)\}/);
});

test("the sheet starts on the project from the page but keeps a draft for another project", () => {
  const kitchen = { id: 3, name: "Kitchen refit" };
  const roof = { id: 9, name: "Roof repair" };
  assert.deepEqual(captureStartDraft(null, kitchen, roof), emptyCaptureDraft(kitchen));

  const stored = {
    text: "The slate arrived.",
    kind: "note" as const,
    projectId: roof.id,
    projectName: roof.name,
    due: "",
  };
  assert.deepEqual(captureStartDraft(stored, kitchen, roof), stored);

  const capture = source("capture.tsx");
  assert.match(capture, /project\?: CaptureProject \| null;/);
  assert.match(capture, /captureStartDraft\(loadCaptureDraft\(\), project, loadLastProject\(\)\)/);
  assert.match(capture, /firstDraft\(undefined, project\)/);
  assert.match(capture, /onSaved\?: \(saved: CaptureSaved\) => void;/);
  assert.match(capture, /onSaved\?\.\(result\)/);
});

test("saving the sheet sends its chosen project", () => {
  assert.deepEqual(captureRequestBody({
    text: "Book the joiner.",
    kind: "commitment",
    projectId: 3,
    projectName: "Kitchen refit",
  }), {
    text: "Book the joiner.",
    kind: "commitment",
    projectId: 3,
  });

  const capture = source("capture.tsx");
  assert.match(capture, /const sent = captureRequestBody\(body\);[\s\S]*?body: JSON\.stringify\(sent\)/);
  assert.match(capture, /method: "POST"/);
  assert.match(capture, /\/api\/records/);
  assert.match(capture, /if \(current\.body\.projectId === null\) \{/);
  assert.match(capture, /return saveWithProject\(current\.body\);/);
});

test("the gallery's project page states hand the new action to the real page", () => {
  const entries = source("gallery/project-page-entries.tsx");
  assert.match(entries, /onAddNote=\{\(\) => \{\}\}/);
  assert.match(source("gallery/project-page-data.ts"), /under its four actions/);
});
