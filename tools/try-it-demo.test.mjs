// Shape and printed suggestions of the invented try-it week.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueDate } from "../packages/shared/src/due.ts";
import { routeFromAddress } from "../apps/web/src/route-model.ts";
import { CAPTURE_KEY, SHORTCUTS } from "../apps/web/src/keys.ts";
import { PALETTE_CAPTURE_COMMAND } from "../apps/web/src/palette-model.ts";
import { demoData } from "./try-it-demo.mjs";
import { thingsToTry } from "./try-it.mjs";

const KINDS = new Set(["fact", "decision", "commitment", "note"]);

test("demoData has three made-up projects with different amounts and times relative to now", () => {
  const now = new Date("2026-12-25T10:00:00.000Z");
  const demo = demoData(now);
  assert.equal(demo.today, "2026-12-25");
  assert.deepEqual(
    demo.projects.map((project) => project.name),
    ["Building firm's week", "Family's week", "Holiday plans"],
  );
  const totals = demo.projects.map((project) => project.items.length);
  assert.ok(totals[0] !== totals[1], "the projects hold different amounts");

  for (const project of demo.projects) {
    assert.ok(project.items.length > 0);
    for (const item of project.items) {
      assert.ok(KINDS.has(item.kind), item.kind);
      assert.equal(typeof item.text, "string");
      assert.ok(item.text.trim().length > 0);
      const saved = Date.parse(item.savedAt);
      assert.ok(Number.isFinite(saved));
      assert.ok(saved <= now.getTime(), "items are saved at or before now");
    }
    const recent = project.items.filter((item) => now.getTime() - Date.parse(item.savedAt) <= 2 * 24 * 60 * 60 * 1000);
    assert.ok(recent.length >= 3, `${project.name} has changes in the last two days`);
  }
  const lastDay = demo.projects
    .flatMap((project) => project.items)
    .filter((item) => now.getTime() - Date.parse(item.savedAt) <= 24 * 60 * 60 * 1000);
  assert.ok(lastDay.length >= 3, "at least three changes in the last day for Since you last looked");
  assert.ok(lastDay.some((item) => item.kind === "note"), "at least one recent note");
});

test("demoData promises are one overdue, two due today and two later, with matching due days", () => {
  for (const iso of ["2026-12-25T10:00:00.000Z", "2026-01-01T00:30:00.000Z", "2026-12-31T23:30:00.000Z"]) {
    const now = new Date(iso);
    const demo = demoData(now);
    assert.equal(demo.promises.length, 5);
    const dates = [];
    for (const promise of demo.promises) {
      assert.ok(["Building firm's week", "Family's week"].includes(promise.project));
      assert.ok(KINDS.has("commitment"));
      assert.ok(Number.isFinite(Date.parse(promise.savedAt)));
      const computed = dueDate(promise.text, new Date(promise.savedAt), "Europe/London");
      assert.equal(computed, promise.due, `${iso}: ${promise.text}`);
      assert.match(
        promise.text,
        /\b\d{1,2}(?:st|nd|rd|th)\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/,
        `ordinal date in: ${promise.text}`,
      );
      assert.doesNotMatch(
        promise.text,
        /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/,
        `date without an ordinal in: ${promise.text}`,
      );
      dates.push(promise.due);
    }
    assert.equal(dates.filter((due) => due < demo.today).length, 1, "one overdue");
    assert.equal(dates.filter((due) => due === demo.today).length, 2, "two due today");
    assert.equal(dates.filter((due) => due > demo.today).length, 2, "two later");
  }
});

test("demoData holds a decision that supersedes an older one and a chain that moves to Holiday plans", () => {
  const now = new Date("2026-12-25T10:00:00.000Z");
  const demo = demoData(now);
  assert.ok(Array.isArray(demo.supersedes));
  assert.ok(demo.supersedes.length >= 2);
  for (const entry of demo.supersedes) {
    const steps = entry.steps ?? [
      { kind: entry.oldKind, text: entry.oldText, savedAt: entry.oldSavedAt, project: entry.project },
      { kind: entry.newKind, text: entry.newText, savedAt: entry.newSavedAt, project: entry.project },
    ];
    assert.ok(steps.length >= 2);
    for (let i = 1; i < steps.length; i++) {
      const old = steps[i - 1];
      const next = steps[i];
      assert.equal(old.kind, "decision");
      assert.equal(next.kind, "decision");
      assert.ok(old.text.length > 0);
      assert.ok(next.text.length > 0);
      assert.notEqual(old.text, next.text);
      assert.ok(Date.parse(old.savedAt) < Date.parse(next.savedAt));
      assert.ok(Date.parse(next.savedAt) <= now.getTime());
    }
  }
  const moved = demo.supersedes.find((entry) => Array.isArray(entry.steps));
  assert.ok(moved);
  assert.equal(moved.steps.length, 3);
  assert.equal(moved.steps[0].project, "Family's week");
  assert.equal(moved.steps[1].project, "Family's week");
  assert.equal(moved.steps[2].project, "Holiday plans");
});

test("demoData holds a long item and a short note for the item reader, one schedule and a changed setting", () => {
  const now = new Date("2026-12-25T10:00:00.000Z");
  const demo = demoData(now);
  const items = demo.projects.flatMap((project) => project.items);
  const long = items.filter((item) => item.text.length >= 400);
  assert.ok(long.length >= 1, "a long item to read");
  const shortNotes = items.filter((item) => item.kind === "note" && item.text.length <= 50);
  assert.ok(shortNotes.length >= 1, "a short note to read");

  assert.equal(demo.schedule.title, "Plan next week's jobs");
  assert.equal(demo.schedule.lane, "research");
  assert.ok(Array.isArray(demo.settings));
  const changed = demo.settings.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS");
  assert.ok(changed);
  assert.equal(changed.value, "900");
  assert.ok(Number.isFinite(Date.parse(changed.changedAt)));
});

test("thingsToTry is at most eight short lines and every address is one the app routes", () => {
  const lines = thingsToTry();
  assert.ok(Array.isArray(lines));
  assert.ok(lines.length > 0 && lines.length <= 8, `${lines.length} lines`);
  assert.ok(
    lines.includes('Account sheet, "Factory", then open a change under "Waiting to be applied" for "Review a change"'),
    "names the made-up factory",
  );
  for (const line of lines) {
    assert.equal(typeof line, "string");
    assert.ok(line.trim().length > 0 && line.length <= 100, `short line: ${line}`);
  }
  const addresses = lines.flatMap((line) => line.match(/(?:^|\s)(\/[a-z][a-z0-9/-]*)/g) ?? []);
  const paths = addresses.map((match) => match.trim());
  assert.deepEqual(
    [...paths].sort(),
    ["/projects", "/today"],
  );
  for (const path of paths) {
    assert.notEqual(routeFromAddress(path).kind, "not-found", path);
  }
});

test("thingsToTry names keys and controls that exist in the code", () => {
  const text = thingsToTry().join("\n");
  const search = SHORTCUTS.find((shortcut) => shortcut.id === "search");
  assert.ok(search);
  assert.equal(search.steps[0].key, "k");
  assert.equal(search.steps[0].mod, true);
  assert.ok(text.includes("⌘K") && text.includes("Ctrl+K"));
  assert.ok(text.includes("command palette"));
  assert.ok(text.includes(CAPTURE_KEY) && text.includes("Add a note"));
  assert.equal(PALETTE_CAPTURE_COMMAND.label, "Add a note");
  assert.ok(text.includes('"Correct"') && text.includes('"Project"'));
  assert.ok(text.includes('"Marked wrong"') && text.includes('"Settled"'));
  assert.ok(text.includes('"Confidential"') && text.includes('"On"'));
  assert.ok(text.includes('"Rename"') && text.includes('"Project:"'));
  assert.ok(text.includes('"Waiting to be applied"') && text.includes('"Review a change"'));
});
