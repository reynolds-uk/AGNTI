// The Today polish: true promise groups, a clock-aware brief headline, true counts and quiet rows.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  TODAY_GROUP_COMING_UP,
  TODAY_GROUP_DUE,
  TODAY_GROUP_NO_DATE,
  todayGroups,
  todayLines,
} from "../src/today-model.ts";
import type { TodayInput } from "../src/today-model.ts";
import { briefView } from "../src/brief-model.ts";
import type { Brief } from "../src/brief-model.ts";
import { frameCounts, frameModel } from "../src/frame-model.ts";
import type { FrameInput } from "../src/frame-model.ts";

const NOW = new Date(2026, 11, 16, 12, 0, 0);

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("Due holds only promises due by today, Coming up holds the next seven days and No date folds the rest", () => {
  const commitments = [
    { id: 1, text: "Pay the deposit", due: "2026-12-14" },
    { id: 2, text: "Send the quote", due: "2026-12-16" },
    { id: 3, text: "Book the surveyor", due: "2026-12-17" },
    { id: 4, text: "Order the boards", due: "2026-12-23" },
    { id: 5, text: "Plan the loft", due: "2026-12-24" },
    { id: 6, text: "Ring the timber yard", due: null },
    { id: 7, text: "Dig the footings", due: null },
  ];
  const lines = todayLines({ approvals: [], jobs: [], commitments } as TodayInput, NOW);
  const groups = todayGroups(lines);

  assert.deepEqual(groups.map((group) => group.title), [
    TODAY_GROUP_DUE,
    TODAY_GROUP_COMING_UP,
    TODAY_GROUP_NO_DATE,
  ]);
  assert.deepEqual(groups.map((group) => group.lines.length), [2, 2, 2]);
  assert.deepEqual(groups[0]?.lines.map((line) => line.key), [
    "commitment-1",
    "commitment-2",
  ]);
  assert.equal(groups[0]?.lines[0]?.overdue, true);
  assert.equal(groups[0]?.lines[1]?.detail, "Due today");
  assert.deepEqual(groups[1]?.lines.map((line) => line.key), [
    "commitment-3",
    "commitment-4",
  ]);
  assert.equal(groups[1]?.quiet, true);
  assert.equal(groups[2]?.folded, true);
  assert.deepEqual(groups[2]?.lines.map((line) => line.key), [
    "commitment-6",
    "commitment-7",
  ]);
  assert.equal(groups.reduce((sum, group) => sum + group.lines.length, 0), 6);
  assert.equal(lines.some((line) => line.key === "commitment-5"), false);
});

test("the brief headline follows the clock it is read at, morning to noon to six", () => {
  const brief = (headline: string): Brief => ({
    headline,
    sections: [{ title: "Work", lines: ["One"] }],
    madeAt: new Date(2026, 11, 17, 7, 0).toISOString(),
  });
  const at = (hours: number, minutes: number) => new Date(2026, 11, 17, hours, minutes);

  const morning = brief("3 things need you this morning.");
  assert.equal(briefView(morning, at(11, 59)).headline, "3 things need you this morning.");
  assert.equal(briefView(morning, at(12, 0)).headline, "3 things need you this afternoon.");
  assert.equal(briefView(morning, at(17, 59)).headline, "3 things need you this afternoon.");
  assert.equal(briefView(morning, at(18, 0)).headline, "3 things need you this evening.");
  assert.equal(briefView(morning, at(19, 31)).headline, "3 things need you this evening.");

  const noTime = brief("Two things are waiting.");
  for (const now of [at(9, 0), at(15, 0), at(21, 0)]) {
    assert.equal(briefView(noTime, now).headline, "Two things are waiting.");
  }
  assert.equal(briefView(brief("Nothing needs you this evening."), at(8, 0)).headline, "Nothing needs you this morning.");
});

test("Today and the navigation count only promises due today or overdue", () => {
  const now = new Date(2026, 11, 16, 9, 0);
  const today = {
    approvals: [],
    jobs: [],
    stuck: [],
    commitments: [
      { id: 1, text: "Overdue", due: "2026-12-15" },
      { id: 2, text: "Today", due: "2026-12-16" },
      { id: 3, text: "Tomorrow", due: "2026-12-17" },
      { id: 4, text: "No date", due: null },
    ],
  };

  assert.deepEqual(frameCounts(today, now), { today: 2 });
  const groups = todayGroups(todayLines(today as TodayInput, now));
  assert.deepEqual(groups.map((group) => [group.title, group.lines.length]), [
    [TODAY_GROUP_DUE, 2],
    [TODAY_GROUP_COMING_UP, 1],
    [TODAY_GROUP_NO_DATE, 1],
  ]);

  const input: FrameInput = {
    signedIn: true,
    tab: "today",
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: "/today",
    counts: frameCounts(today, now),
  };
  const view = frameModel(input);
  assert.equal(view.kind, "app");
  if (view.kind !== "app") throw new Error("expected the app frame");
  const tab = view.nav.find((item) => item.tab === "today");
  assert.equal(tab?.badge, "2");
  assert.equal(tab?.count, 2);
});

test("a promise row wraps its title, has one round tick control and no chevron or inline Later button", () => {
  const today = [
    source("screens/Today.tsx"),
    source("screens/today-rows.tsx"),
    source("screens/today-sheets.tsx"),
  ].join("\n");
  const row = today.slice(today.indexOf("function TodayRow"), today.indexOf("function PromiseGroupHeader"));
  assert.match(row, /line-clamp-2/);
  assert.match(row, /promiseDoneLabel\(line\.title\)/);
  assert.match(row, /rounded-pill/);
  assert.match(row, /<Check\b/);
  assert.doesNotMatch(row, /ChevronRight/);
  assert.doesNotMatch(row, /PROMISE_LATER_LABEL/);
  assert.doesNotMatch(row, /PROMISE_DONE_LABEL/);
  assert.equal((today.match(/\{PROMISE_LATER_LABEL\}/g) ?? []).length, 1);
  assert.match(today, /PROMISE_ACTIONS_TITLE/);
  assert.match(today, /PROMISE_OPEN_LABEL/);
  assert.match(today, /folded/);
  assert.match(today, /openGroups/);
});

test("the navigation badge sits on the icon's corner on phone and desk", () => {
  const app = source("App.tsx");
  const tabs = app.slice(app.indexOf("export function FrameTabs"), app.indexOf("export function FrameSideNav"));
  const side = app.slice(app.indexOf("export function FrameSideNav"), app.indexOf("export function FramePreview"));
  for (const part of [tabs, side]) {
    assert.match(part, /<span className="relative inline-flex shrink-0">[\s\S]*?<Icon\b[\s\S]*?NavBadge[\s\S]*?<\/span>/);
    assert.doesNotMatch(part, /xl:static/);
    assert.doesNotMatch(part, /absolute right-2 top-1/);
  }
});
