import test from "node:test";
import assert from "node:assert/strict";
import { clock, money, when } from "../src/dates.ts";
import {
  TODAY_GROUP_COMING_UP,
  TODAY_GROUP_DUE,
  TODAY_GROUP_NO_DATE,
  TODAY_GROUP_STUCK,
  TODAY_GROUP_YES,
  morePromisesWords, todayGroups,
  todayLines,
} from "../src/today-model.ts";
import type { TodayInput } from "../src/today-model.ts";
import {
  briefSectionRepeatsGroup,
  briefSurface,
  briefView,
} from "../src/brief-model.ts";
import type { Brief } from "../src/brief-model.ts";

const NOW = new Date(2026, 11, 16, 12, 0, 0);
const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * 60 * 60 * 1000).toISOString();

function busyInput(): TodayInput {
  return {
    approvals: [
      { id: "a1", jobTitle: "Order the bathroom tiles", amountPence: 6400, expiresAt: hoursFromNow(1) },
      { id: "a2", jobTitle: "Book the scaffold delivery slot", amountPence: 1800, expiresAt: hoursFromNow(3) },
    ],
    stuck: [
      { id: "s1", title: "Summarise the damp survey report", minutes: 125 },
    ],
    jobs: [
      { id: "j1", title: "Finished job", status: "passed", endedAt: hoursFromNow(-1) },
      { id: "j2", title: "Waiting job", status: "needs-you", endedAt: null },
    ],
    commitments: [
      { id: 3, text: "Book the surveyor for the garden room", due: "2026-12-19" },
      { id: 1, text: "Pay the deposit for the bathroom tiles", due: "2026-12-15" },
      { id: 2, text: "Send the revised quote to the customer", due: "2026-12-16" },
      { id: 4, text: "Ring the timber yard about the delivery slot", due: null },
    ],
  };
}

test("groups Today in named order, each with its count, and omits empty groups", () => {
  const lines = todayLines(busyInput(), NOW, 20);
  const groups = todayGroups(lines);

  assert.deepEqual(groups.map((group) => group.title), [
    TODAY_GROUP_YES,
    TODAY_GROUP_STUCK,
    TODAY_GROUP_DUE,
    TODAY_GROUP_COMING_UP,
    TODAY_GROUP_NO_DATE,
  ]);
  assert.deepEqual(groups.map((group) => group.lines.length), [2, 1, 2, 1, 1]);
  assert.deepEqual(groups.map((group) => group.id), [
    "yes",
    "stuck",
    "due",
    "coming-up",
    "no-date",
  ]);
  assert.equal(groups[0]?.lines.every((line) => line.group === "yes"), true);
  assert.equal(groups[1]?.lines.every((line) => line.group === "stuck"), true);
  assert.equal(groups[2]?.lines.every((line) => line.group === "due"), true);
  assert.equal(groups[3]?.quiet, true);
  assert.equal(groups[4]?.folded, true);

  const onlyDue = todayLines({ approvals: [], jobs: [], commitments: [
    { id: 9, text: "Send the revised quote", due: "2026-12-16" },
  ] }, NOW);
  assert.deepEqual(todayGroups(onlyDue).map((group) => group.title), [TODAY_GROUP_DUE]);
  assert.deepEqual(todayGroups([]), []);
  assert.deepEqual(todayGroups(null as unknown as []), []);
});

test("an approval row gives the job title as text and the amount as its own figure", () => {
  const lines = todayLines(busyInput(), NOW, 20);
  const approval = lines.find((line) => line.key === "approval:a1");

  assert.ok(approval);
  assert.equal(approval.title, "Order the bathroom tiles");
  assert.equal(approval.figure, money(6400));
  assert.equal(approval.detail, `By ${clock(new Date(hoursFromNow(1)))}`);
  assert.equal(approval.words.startsWith("Approve "), false);
  assert.equal(approval.words.includes("Order the bathroom tiles"), true);
  assert.equal(approval.words.includes("£64.00"), true);
  assert.equal(approval.go, "approval");
});

test("a stuck row says how long it has run and a promise row shows its due day", () => {
  const lines = todayLines(busyInput(), NOW, 20);
  const stuck = lines.find((line) => line.key === "stuck-s1");
  const overdue = lines.find((line) => line.key === "commitment-1");
  const today = lines.find((line) => line.key === "commitment-2");
  const future = lines.find((line) => line.key === "commitment-3");
  const undated = lines.find((line) => line.key === "commitment-4");

  assert.equal(stuck?.detail, "Running for 2 hours 5 minutes");
  assert.equal(overdue?.detail, "Due the 15th");
  assert.equal(overdue?.overdue, true);
  assert.equal(overdue?.words.includes("Overdue"), true);
  assert.equal(today?.detail, "Due today");
  assert.equal(today?.overdue ?? false, false);
  assert.equal(future?.detail, "Due on Saturday the 19th");
  assert.equal(undated?.detail, "No due day");
  assert.equal(undated?.overdue ?? false, false);
});

test("promises are ordered overdue first and undated last", () => {
  const lines = todayLines(busyInput(), NOW, 20).filter((line) => line.group === "due");

  assert.deepEqual(lines.map((line) => line.key), [
    "commitment-1",
    "commitment-2",
    "commitment-3",
    "commitment-4",
  ]);
  assert.equal(lines[0]?.overdue, true);
  assert.equal(lines.slice(1).some((line) => line.overdue), false);
});

test("a brief section that matches a group below is named as repeating", () => {
  const groups = [TODAY_GROUP_YES, TODAY_GROUP_STUCK, TODAY_GROUP_DUE];

  assert.equal(briefSectionRepeatsGroup("Needs your yes", groups), true);
  assert.equal(briefSectionRepeatsGroup("  needs your yes ", groups), true);
  assert.equal(briefSectionRepeatsGroup("Due today", groups), true);
  assert.equal(briefSectionRepeatsGroup("Overdue", groups), true);
  assert.equal(briefSectionRepeatsGroup("Finished since yesterday", groups), false);
  assert.equal(briefSectionRepeatsGroup("Ran by schedule", groups), false);
  assert.equal(briefSectionRepeatsGroup("Overdue", ["Needs your yes"]), false);
});

test("the brief keeps only sections the groups below do not show, and shows its time", () => {
  const madeAt = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
  const brief: Brief = {
    headline: "Three things need you this morning.",
    sections: [
      { title: "Needs your yes", lines: ["£64.00 for Order the bathroom tiles, by 13:00"] },
      { title: "Finished since yesterday", lines: ["Price the oak flooring: passed"] },
      { title: "Overdue", lines: ["Pay the deposit for the bathroom tiles"] },
    ],
    madeAt,
  };
  const view = briefView(brief, NOW, [TODAY_GROUP_YES, TODAY_GROUP_STUCK, TODAY_GROUP_DUE]);

  assert.equal(view.time, when(new Date(madeAt)));
  assert.deepEqual(view.sections.map((section) => section.title), ["Finished since yesterday"]);

  const state = briefSurface({
    online: true,
    brief,
    now: NOW,
    loading: false,
    error: null,
    groupTitles: [TODAY_GROUP_YES, TODAY_GROUP_STUCK, TODAY_GROUP_DUE],
  });
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.lines, 3);
  assert.deepEqual(state.view.sections.map((section) => section.title), ["Finished since yesterday"]);
});

test("when every brief section repeats a group only its headline and time remain", () => {
  const madeAt = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
  const brief: Brief = {
    headline: "One thing needs your yes today.",
    sections: [
      { title: "Needs your yes", lines: ["Order the bathroom tiles, £64.00"] },
    ],
    madeAt,
  };
  const state = briefSurface({
    online: true,
    brief,
    now: NOW,
    loading: false,
    error: null,
    groupTitles: [TODAY_GROUP_YES],
  });

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.headline, "One thing needs your yes today.");
  assert.equal(state.view.time, when(new Date(madeAt)));
  assert.deepEqual(state.view.sections, []);
});

test("an empty brief offers no Try again, and counts include lines beyond the first five", () => {
  const empty = briefSurface({
    online: true,
    brief: { headline: "", sections: [], madeAt: NOW.toISOString() },
    now: NOW,
    loading: false,
    error: null,
  });
  assert.equal(empty.kind, "empty");
  if (empty.kind !== "empty") throw new Error("expected empty");
  assert.equal("action" in empty, false);
  assert.equal(empty.body.includes("Try again"), false);

  const lines = ["One", "Two", "Three", "Four", "Five", "Six", "Seven"];
  const many = briefSurface({
    online: true,
    brief: {
      headline: "Seven things need you today.",
      sections: [{ title: "Work", lines }],
      madeAt: NOW.toISOString(),
    },
    now: NOW,
    loading: false,
    error: null,
  });
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.lines, 7);
  assert.equal(many.view.sections[0]?.lines.length, 5);
  assert.equal(many.view.sections[0]?.more, 2);
});

test("promises that Today does not list are counted in words", () => {
  assert.equal(morePromisesWords(10, 1240), "The newest 10 are here. The other 1,240 are in their projects, and Search finds them.");
  assert.equal(morePromisesWords(1, 1), "The newest one is here. The other one is in its project, and Search finds it.");
});
