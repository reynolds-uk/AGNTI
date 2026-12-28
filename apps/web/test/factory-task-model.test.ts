import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_FACTORY_TASK_FORM,
  checkFactoryTask,
  nextTaskId,
  parseTaskLines,
  previewTaskFile,
  taskErrorField,
  taskErrorsFromServer,
  taskFileText,
} from "../src/factory-task-model.ts";
import type { FactoryTaskBody, FactoryTaskForm } from "../src/factory-task-model.ts";

const NOW = new Date("2026-12-25T09:00:00Z");

function form(overrides: Partial<FactoryTaskForm> = {}): FactoryTaskForm {
  return {
    title: "Queue a task from AGNTI",
    goal: "Write one task file so the factory can pick it up.",
    doneLooksLike: "A task file waits in the inbox.\nThe list shows its name and title.",
    mayTouch: "apps/server/src/factory/inbox.ts\napps/server/src/factory/new-file.ts",
    newPaths: ["apps/server/src/factory/new-file.ts"],
    doneWhen: "node --test apps/server/test/factory-inbox.test.ts\nnode tools/docs-links.mjs --strict",
    ...overrides,
  };
}

function body(overrides: Partial<FactoryTaskBody> = {}): FactoryTaskBody {
  return {
    title: "Queue a task from AGNTI",
    goal: "Write one task file so the factory can pick it up.",
    doneLooksLike: ["A task file waits in the inbox.", "The list shows its name and title."],
    mayTouch: ["apps/server/src/factory/inbox.ts", "apps/server/src/factory/new-file.ts"],
    doneWhen: ["node --test apps/server/test/factory-inbox.test.ts", "node tools/docs-links.mjs --strict"],
    ...overrides,
  };
}

test("a valid form is accepted and blank lines around the text are left out", () => {
  const checked = checkFactoryTask(form({
    title: "  Queue a task  ",
    doneLooksLike: "\nA task file waits.\n\nThe list shows it.\n",
    mayTouch: "\napps/server/src/factory/inbox.ts\n\n",
    doneWhen: "node --test apps/server/test/factory-inbox.test.ts\n",
  }));

  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error("expected the form to be accepted");
  assert.equal(checked.body.title, "Queue a task");
  assert.deepEqual(checked.body.doneLooksLike, ["A task file waits.", "The list shows it."]);
  assert.deepEqual(checked.body.mayTouch, ["apps/server/src/factory/inbox.ts"]);
  assert.deepEqual(checked.body.doneWhen, ["node --test apps/server/test/factory-inbox.test.ts"]);
  assert.deepEqual(parseTaskLines("  one  \n\n two "), ["one", "two"]);
});

test("the preview is exactly the task file the inbox writes, with the next id and the new tick", () => {
  const expected = [
    "# TA-20261225-001: Queue a task from AGNTI",
    "",
    "Write one task file so the factory can pick it up.",
    "",
    "1. A task file waits in the inbox.",
    "2. The list shows its name and title.",
    "",
    "**May touch:** `apps/server/src/factory/inbox.ts`, `apps/server/src/factory/new-file.ts` (new)",
    "",
    "**Done when:**",
    "```",
    "node --test apps/server/test/factory-inbox.test.ts",
    "node tools/docs-links.mjs --strict",
    "```",
    "",
  ].join("\n");

  assert.equal(taskFileText(body(), "TA-20261225-001", ["apps/server/src/factory/new-file.ts"]), expected);
  assert.equal(previewTaskFile(form(), NOW), expected);
});

test("the preview id is the next number for the UTC date and skips held files", () => {
  assert.equal(nextTaskId([], NOW), "TA-20261225-001");
  assert.equal(
    nextTaskId([
      "TA-20261225-001-first.md",
      "HOLD-TA-20261225-002-second.md",
      "TA-20261224-009-yesterday.md",
    ], NOW),
    "TA-20261225-003",
  );
  assert.equal(nextTaskId(["TA-20261225-009-ninth.md"], new Date("2026-12-25T23:59:59Z")), "TA-20261225-010");
  assert.equal(nextTaskId(["TA-20261225-001-first.md"], new Date("2026-12-26T00:00:00Z")), "TA-20261226-001");
});

test("the preview follows the fields and the new tick as they change", () => {
  const base = previewTaskFile(form(), NOW, ["TA-20261225-001-first.md"]);
  assert.match(base, /^# TA-20261225-002: Queue a task from AGNTI\n/);
  assert.match(base, /`apps\/server\/src\/factory\/new-file\.ts` \(new\)/);

  const changed = previewTaskFile(form({
    title: "Another task",
    doneLooksLike: "Only one line.",
    mayTouch: "apps/web/src/factory.tsx",
    newPaths: [],
    doneWhen: "test -f apps/web/src/factory.tsx",
  }), NOW, ["TA-20261225-001-first.md"]);
  assert.match(changed, /^# TA-20261225-002: Another task\n/);
  assert.match(changed, /1\. Only one line\./);
  assert.match(changed, /\*\*May touch:\*\* `apps\/web\/src\/factory\.tsx`\n/);
  assert.match(changed, /\*\*Done when:\*\*\n```\ntest -f apps\/web\/src\/factory\.tsx\n```\n$/);
  assert.doesNotMatch(changed, /\(new\)/);
  assert.deepEqual(EMPTY_FACTORY_TASK_FORM.newPaths, []);
});

test("missing or empty fields are refused beside each field", () => {
  const checked = checkFactoryTask(EMPTY_FACTORY_TASK_FORM);
  assert.equal(checked.ok, false);
  if (checked.ok) throw new Error("expected the empty form to be refused");
  assert.equal(checked.errors.title, "Title must not be empty.");
  assert.equal(checked.errors.goal, "Goal must not be empty.");
  assert.equal(checked.errors.doneLooksLike, "Done looks like must have at least 1 line.");
  assert.equal(checked.errors.mayTouch, "A task must touch at least 1 path.");
  assert.equal(checked.errors.doneWhen, "Done when must have at least 1 line.");
});

test("two stars together or a backtick are refused in title, goal and done looks like", () => {
  const cases: Array<[Partial<FactoryTaskForm>, "title" | "goal" | "doneLooksLike", string]> = [
    [{ title: "Tidy **this** page" }, "title", "Title must be plain words, without two stars together or a backtick."],
    [{ goal: "Use a `marker` here." }, "goal", "Goal must be plain words, without two stars together or a backtick."],
    [{ doneLooksLike: "A **bold** claim." }, "doneLooksLike", "Done looks like must be plain words, without two stars together or a backtick."],
  ];
  for (const [overrides, field, message] of cases) {
    const result = checkFactoryTask(form(overrides));
    assert.equal(result.ok, false);
    if (result.ok) throw new Error("expected the form to be refused");
    assert.equal(result.errors[field], message);
  }
});

test("a path in a closed place or outside the allowed shape is refused", () => {
  const closed = checkFactoryTask(form({ mayTouch: "apps/helper/run.ts" }));
  assert.equal(closed.ok, false);
  if (closed.ok) throw new Error("expected a closed path to be refused");
  assert.equal(closed.errors.mayTouch, "A path may not touch a closed place.");

  const cases: Array<[string, string]> = [
    ["/etc/passwd", "A path must be relative, not absolute."],
    ["../outside.md", "A path must not contain .."],
    ["apps/server/src/a`b.ts", "A path must not contain a backtick or a newline."],
    ["apps/server/src/a b.ts", "A path may use only letters, digits, dots, dashes, underscores, slashes and stars."],
    ["packs/other/readme.md", "A path may not touch a closed place."],
    ["apps/web/src/tokens.css", "A path may not touch a closed place."],
  ];
  for (const [path, message] of cases) {
    const result = checkFactoryTask(form({ mayTouch: path }));
    assert.equal(result.ok, false, path);
    if (result.ok) throw new Error(`expected ${path} to be refused`);
    assert.equal(result.errors.mayTouch, message, path);
  }

  assert.equal(checkFactoryTask(form({ mayTouch: "packs/sample/readme.md" })).ok, true);
});

test("done when lines accept the four allowed shapes and refuse the rest", () => {
  const allowed = [
    "node --test apps/server/test/factory-inbox.test.ts",
    "node tools/docs-links.mjs --strict",
    "test -f apps/server/src/factory/inbox.ts",
    'grep -q "The factory inbox" docs/site/src/content/docs/run/factory-file.md',
  ];
  assert.equal(checkFactoryTask(form({ doneWhen: allowed.join("\n") })).ok, true);

  const refused = [
    "rm -rf build",
    "node --test ../outside.test.ts",
    "node tools/../escape.mjs",
    "test -f /etc/passwd",
    "grep -q words docs/factory.md",
    "node tools/docs-links.mjs --strict; echo done",
    "echo $HOME",
  ];
  for (const line of refused) {
    const result = checkFactoryTask(form({ doneWhen: line }));
    assert.equal(result.ok, false, line);
    if (result.ok) throw new Error(`expected ${line} to be refused`);
    assert.equal(result.errors.doneWhen, "A Done-when line must be node --test <paths>, node tools/<name>.mjs [flags], test -f <path> or grep -q <quoted words> <path>, without ; | & > < $ or a backtick.");
  }
});

test("too many paths, too many checks and too many characters are refused", () => {
  const manyPaths = Array.from({ length: 31 }, (_, index) => `apps/web/src/file-${index}.ts`).join("\n");
  const paths = checkFactoryTask(form({ mayTouch: manyPaths }));
  assert.equal(paths.ok, false);
  if (paths.ok) throw new Error("expected too many paths to be refused");
  assert.equal(paths.errors.mayTouch, "A task may touch at most 30 paths.");

  const manyChecks = Array.from({ length: 9 }, () => "test -f package.json").join("\n");
  const checks = checkFactoryTask(form({ doneWhen: manyChecks }));
  assert.equal(checks.ok, false);
  if (checks.ok) throw new Error("expected too many checks to be refused");
  assert.equal(checks.errors.doneWhen, "A task may have at most 8 Done-when lines.");

  const long = checkFactoryTask(form({ goal: "a".repeat(6001) }));
  assert.equal(long.ok, false);
  if (long.ok) throw new Error("expected a long task to be refused");
  assert.equal(long.errors.form, "A task may have at most 6,000 characters in all.");
});

test("a server refusal is put beside the field it is about, or on the form when it is about the whole task", () => {
  assert.equal(taskErrorField("Title must not be empty."), "title");
  assert.equal(taskErrorField("Goal must be one line of plain text."), "goal");
  assert.equal(taskErrorField("Done looks like must have at least 1 line."), "doneLooksLike");
  assert.equal(taskErrorField("A path may not touch a closed place."), "mayTouch");
  assert.equal(taskErrorField("A task may touch at most 30 paths."), "mayTouch");
  assert.equal(taskErrorField("A Done-when line must be one plain shell line."), "doneWhen");
  assert.equal(taskErrorField("A task may have at most 8 Done-when lines."), "doneWhen");
  assert.equal(taskErrorField("The factory inbox already has 20 tasks waiting."), "form");
  assert.equal(taskErrorField("The factory inbox is not set up."), "form");

  assert.deepEqual(taskErrorsFromServer("A path may not touch a closed place."), {
    mayTouch: "A path may not touch a closed place.",
  });
  assert.deepEqual(taskErrorsFromServer("The factory inbox is not set up."), {
    form: "The factory inbox is not set up.",
  });
  assert.deepEqual(taskErrorsFromServer("   "), { form: "The task could not be sent." });
});
