// The Rename a project sheet: when Save is allowed, each refusal, the API call,
// the page reply update and the remembered Add a note project name.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PROJECT_RENAME_DUPLICATE_REASON,
  PROJECT_RENAME_EMPTY_WHY,
  PROJECT_RENAME_LIMIT,
  PROJECT_RENAME_OFFLINE_BODY,
  PROJECT_RENAME_OFFLINE_WHY,
  PROJECT_RENAME_SAVING_WHY,
  PROJECT_RENAME_TOO_LONG_WHY,
  PROJECT_RENAME_UNCHANGED_WHY,
  cleanProjectRename,
  projectRenameAnnouncement,
  projectRenameErrorMessage,
  projectRenameName,
  projectRenameSurface,
} from "../src/project-rename-model.ts";
import {
  parseProjectPageReply,
  projectPageHeader,
  projectPageTabTitle,
  renameProjectInPageReply,
} from "../src/project-page-model.ts";
import {
  CAPTURE_DRAFT_KEY,
  CAPTURE_LAST_PROJECT_KEY,
  loadCaptureDraft,
  loadLastProject,
  renameCaptureProject,
} from "../src/capture-model.ts";
import type { CaptureStorage } from "../src/capture-model.ts";
import { api } from "../src/api.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function memoryStorage(seed: Record<string, string> = {}): CaptureStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

const NOW = new Date(2026, 11, 27, 12, 0, 0);

test("Save is allowed only for a changed name from 1 to 80 characters, trimmed", () => {
  assert.equal(projectRenameName("Kitchen refit", "Kitchen").ok, true);
  assert.equal(projectRenameName("  Kitchen refit  ", "Kitchen").clean, "Kitchen refit");
  assert.equal(projectRenameName("n".repeat(80), "Kitchen").ok, true);
  assert.equal(projectRenameName("🚀".repeat(80), "Kitchen").ok, true);
  assert.equal(projectRenameName("Name\u0000 here", "Kitchen").clean, "Name here");
  assert.equal(cleanProjectRename(null), "");
  assert.equal(cleanProjectRename(42), "");
});

test("an unchanged, empty or over 80 character name is refused with its plain reason", () => {
  const unchanged = projectRenameName("Kitchen", "Kitchen");
  assert.equal(unchanged.ok, false);
  assert.equal(unchanged.problem, "unchanged");
  assert.equal(unchanged.why, PROJECT_RENAME_UNCHANGED_WHY);
  assert.equal(projectRenameName("  Kitchen  ", "Kitchen").problem, "unchanged");

  const empty = projectRenameName("   ", "Kitchen");
  assert.equal(empty.ok, false);
  assert.equal(empty.problem, "empty");
  assert.equal(empty.why, PROJECT_RENAME_EMPTY_WHY);
  assert.equal(empty.why, "Enter a name first");

  const long = projectRenameName("n".repeat(PROJECT_RENAME_LIMIT + 1), "Kitchen");
  assert.equal(long.ok, false);
  assert.equal(long.problem, "too_long");
  assert.equal(long.length, 81);
  assert.equal(long.why, PROJECT_RENAME_TOO_LONG_WHY);
  const longEmoji = projectRenameName("🚀".repeat(81), "Kitchen");
  assert.equal(longEmoji.length, 81);
  assert.equal(longEmoji.problem, "too_long");
});

test("the surface keeps Save off offline and while saving with the reason shown", () => {
  const offline = projectRenameSurface({
    online: false,
    originalName: "Kitchen",
    name: "Pantry",
  });
  assert.equal(offline.kind, "offline");
  assert.equal(offline.canSave, false);
  assert.equal(offline.why, PROJECT_RENAME_OFFLINE_WHY);
  assert.equal(offline.body, PROJECT_RENAME_OFFLINE_BODY);
  assert.equal(offline.name, "Pantry");
  assert.equal(projectRenameAnnouncement(offline), "You're offline.");

  const saving = projectRenameSurface({
    online: true,
    originalName: "Kitchen",
    name: "Pantry",
    saving: true,
  });
  assert.equal(saving.kind, "saving");
  assert.equal(saving.canSave, false);
  assert.equal(saving.why, PROJECT_RENAME_SAVING_WHY);
  assert.equal(saving.body, null);
  assert.equal(projectRenameAnnouncement(saving), "Saving the name");

  const ready = projectRenameSurface({
    online: true,
    originalName: "Kitchen",
    name: "Pantry",
  });
  assert.equal(ready.kind, "ready");
  assert.equal(ready.canSave, true);
  assert.equal(ready.why, null);
  assert.equal(ready.cleanName, "Pantry");
  assert.equal(projectRenameAnnouncement(ready), "");

  const refused = projectRenameSurface({
    online: true,
    originalName: "Kitchen",
    name: "Pantry",
    failure: `  ${PROJECT_RENAME_DUPLICATE_REASON}  `,
  });
  assert.equal(refused.canSave, true);
  assert.equal(refused.name, "Pantry");
  assert.equal(refused.failure, "A project with that name already exists.");
});

test("a failed save keeps the server's own words and falls back plainly", () => {
  assert.equal(
    projectRenameErrorMessage(new Error(PROJECT_RENAME_DUPLICATE_REASON)),
    "A project with that name already exists.",
  );
  assert.equal(projectRenameErrorMessage(new Error("   ")), "The project could not be renamed. Try again.");
  assert.equal(projectRenameErrorMessage("No answer."), "No answer.");
  assert.equal(projectRenameErrorMessage(null), "The project could not be renamed. Try again.");
});

test("renaming asks PUT /api/projects/:id with the trimmed name and reads the reply", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown; headers: unknown }> = [];
  let answer: { status: number; body: unknown } = { status: 200, body: { id: 7, name: "Pantry" } };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      headers: init?.headers,
    });
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const reply = await api.renameProject(7, "  Pantry  ");
    assert.deepEqual(reply, { id: 7, name: "Pantry" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "/api/projects/7");
    assert.equal(calls[0]?.method, "PUT");
    assert.deepEqual(calls[0]?.body, { name: "  Pantry  " });

    answer = { status: 409, body: { error: PROJECT_RENAME_DUPLICATE_REASON } };
    await assert.rejects(
      () => api.renameProject(7, "Kitchen"),
      (error: unknown) => error instanceof Error
        && error.message === "A project with that name already exists.",
    );

    answer = { status: 200, body: { id: 7 } };
    await assert.rejects(() => api.renameProject(7, "Pantry"), /The answer from AGNTI could not be read\./);
  } finally {
    globalThis.fetch = original;
  }
});

test("a page reply renamed in place keeps its groups, counts and items and leaves the tab title fixed", () => {
  const reply = {
    project: {
      id: 7,
      name: "Kitchen",
      life: "work",
      counts: { fact: 1, decision: 0, commitment: 0, note: 0 },
      total: 1,
    },
    due: [{ id: 1, text: "Order tiles.", due: "2027-01-02" }],
    recent: [{
      id: 2,
      kind: "fact",
      text: "The wall is stone.",
      importedAt: "2026-12-27T09:00:00.000Z",
      source: { title: "Notes" },
    }],
    jobs: { running: [], waiting: [] },
    lastChanged: "2026-12-27T09:00:00.000Z",
  };
  const next = renameProjectInPageReply(reply, "  Pantry  ");
  const parsed = parseProjectPageReply(next);
  assert.ok(parsed);
  assert.equal(parsed.project.name, "Pantry");
  assert.equal(parsed.due.length, 1);
  assert.equal(parsed.recent.length, 1);
  assert.equal(parsed.recent[0]?.text, "The wall is stone.");
  assert.equal(reply.project.name, "Kitchen", "the old reply is left alone");
  assert.equal(renameProjectInPageReply(reply, "Kitchen"), reply);
  assert.equal(projectPageHeader(parsed.project, NOW).name, "Pantry");
  assert.equal(projectPageTabTitle(), "Project · AGNTI");
});

test("renaming a project updates the remembered draft note project and the last project on the device", () => {
  const storage = memoryStorage({
    [CAPTURE_DRAFT_KEY]: JSON.stringify({
      text: "Measure the shelves.",
      kind: "note",
      projectId: 7,
      projectName: "Kitchen",
      due: "",
    }),
    [CAPTURE_LAST_PROJECT_KEY]: JSON.stringify({ id: 7, name: "Kitchen" }),
  });
  renameCaptureProject(7, "Pantry", storage);
  const draft = loadCaptureDraft(storage);
  assert.equal(draft.text, "Measure the shelves.");
  assert.equal(draft.projectId, 7);
  assert.equal(draft.projectName, "Pantry");
  assert.deepEqual(loadLastProject(storage), { id: 7, name: "Pantry" });

  const other = memoryStorage({
    [CAPTURE_DRAFT_KEY]: JSON.stringify({
      text: "Measure the shelves.",
      kind: "note",
      projectId: 9,
      projectName: "Roof",
      due: "",
    }),
    [CAPTURE_LAST_PROJECT_KEY]: JSON.stringify({ id: 9, name: "Roof" }),
  });
  renameCaptureProject(7, "Pantry", other);
  assert.equal(loadCaptureDraft(other).projectName, "Roof");
  assert.deepEqual(loadLastProject(other), { id: 9, name: "Roof" });
});

test("the project page and sheet wire the quiet Rename action, the save and the fixed tab title", () => {
  const page = source("project-page.tsx");
  assert.match(page, /import \{ ChevronLeft, MessageSquare, Plus, Search \} from "lucide-react"/);
  assert.match(page, /<IconButton icon=\{Search\} label=\{PROJECT_PAGE_FIND_ARIA_LABEL\}/);
  assert.match(page, /<Button look="quiet" label=\{PROJECT_RENAME_LABEL\}[\s\S]*?\{PROJECT_RENAME_LABEL\}/);
  assert.match(page, /document\.title = PROJECT_PAGE_TAB_TITLE/);
  assert.doesNotMatch(page, /projectPageTabTitle\(pageName\)/);
  assert.match(page, /renameProjectInPageReply\(current, clean\)/);
  assert.match(page, /renameCaptureProject\(id, clean\)/);
  assert.match(page, /<ProjectRenameSheet[\s\S]*?open=\{renameOpen\}/);
  assert.match(page, /onRenamed=\{renamed\}/);

  const sheet = source("project-rename.tsx");
  assert.match(sheet, /api\.renameProject\(project\.id, checked\.clean\)/);
  assert.match(sheet, /setFailure\(projectRenameErrorMessage\(error\)\)/);
  assert.match(sheet, /title=\{PROJECT_RENAME_TITLE\}/);
  assert.match(sheet, /PROJECT_RENAME_SAVE_LABEL/);
  assert.match(sheet, /PROJECT_RENAME_CANCEL_LABEL/);
  assert.match(sheet, /error=\{surface\.failure\}/);
  assert.doesNotMatch(sheet, /maxLength/);
});
