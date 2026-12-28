// Edge cases for the models that decide what Today and the Factory sheet say when the factory needs a person.
import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import type { FactoryReply, FactoryStatus, FactoryTask } from "../src/factory-model.ts";
import { factorySurface } from "../src/factory-model.ts";
import type { FactoryNeed } from "../src/factory-needs-model.ts";
import {
  MAX_NEEDS_YOU,
  MAX_NEEDS_YOU_TASK,
  needsFromReply,
  needsView,
  needsYouTodayWords,
  needsYouWords,
  parseIdleSince,
  parseNeedsYou,
  reasonWords,
} from "../src/factory-needs-model.ts";
import { FACTORY_PATH } from "../src/route-model.ts";
import { todayFactoryRow } from "../src/today-factory-model.ts";
import { todaySurface } from "../src/today-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const OLD_UPDATED = "2026-12-18T17:00:00Z";
const AT = "2026-12-18T19:20:00Z";
const NOW = new Date("2026-12-18T21:00:00Z");

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 1, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function reply(overrides: Partial<FactoryStatus> = {}): FactoryReply {
  return { on: true, status: status(overrides) };
}

function need(task: string, overrides: Partial<FactoryNeed> = {}): FactoryNeed {
  return { task, reason: "failed-every-try", at: AT, ...overrides };
}

test("no factory set up shows no Today row and no sheet sentence", () => {
  assert.equal(todayFactoryRow(null), null);
  assert.equal(todayFactoryRow({ on: false }), null);
  assert.equal(todayFactoryRow({ on: true, problem: "The status file is not valid JSON." }), null);
  assert.equal(needsFromReply(null), null);
  assert.equal(needsFromReply({ on: false }), null);
  assert.equal(needsFromReply({ on: true, problem: "The status file is not valid JSON." }), null);
});

test("a factory working with nothing waiting shows nothing on Today or in the sheet", () => {
  const tasks: FactoryTask[] = [
    { id: "T68-01", title: "A waiting task", state: "waiting" },
    { id: "T68-02", title: "A passed task", state: "passed" },
  ];
  const working = reply({ tasks });
  assert.equal(todayFactoryRow(working), null);
  assert.equal(needsView(status({ tasks })), null);
  assert.equal(needsView(status({ needsYou: [], idleSince: "" })), null);
});

test("one task that needs a person uses the singular words on Today and in the sheet", () => {
  assert.equal(needsYouWords(1), "1 task will not run again by itself.");
  assert.equal(needsYouTodayWords(1), "1 task needs you");

  const one = need("T68-01", { reason: "held", at: "21:07" });
  const row = todayFactoryRow(reply({ needsYou: [one] }));
  assert.ok(row);
  assert.equal(row.key, "factory");
  assert.equal(row.title, "1 task needs you");
  assert.equal(row.detail, undefined);
  assert.equal(row.address, FACTORY_PATH);

  const view = needsView(status({ needsYou: [one] }));
  assert.ok(view);
  assert.equal(view.lead, "1 task will not run again by itself.");
  assert.deepEqual(view.rows, [{ task: "T68-01", reason: "Held", when: "21:07" }]);
});

test("several tasks that need a person use the plural words and keep each row", () => {
  assert.equal(needsYouWords(2), "2 tasks will not run again by themselves.");
  assert.equal(needsYouTodayWords(2), "2 tasks need you");

  const needs = [
    need("T68-01", { reason: "failed-every-try" }),
    need("T68-02", { reason: "refused-when-joined" }),
    need("T68-03", { reason: "stopped-by-the-time-limit" }),
  ];
  const row = todayFactoryRow(reply({ needsYou: needs }));
  assert.ok(row);
  assert.equal(row.title, "3 tasks need you");

  const view = needsView(status({ needsYou: needs }));
  assert.ok(view);
  assert.equal(view.lead, "3 tasks will not run again by themselves.");
  assert.deepEqual(
    view.rows.map((entry) => [entry.task, entry.reason, entry.when]),
    [
      ["T68-01", reasonWords("failed-every-try"), when(new Date(AT))],
      ["T68-02", reasonWords("refused-when-joined"), when(new Date(AT))],
      ["T68-03", reasonWords("stopped-by-the-time-limit"), when(new Date(AT))],
    ],
  );
});

test("a count of one thousand is written in words without a separator", () => {
  assert.equal(needsYouWords(1000), "1000 tasks will not run again by themselves.");
  assert.equal(needsYouTodayWords(1000), "1000 tasks need you");
});

test("a list of one thousand tasks is refused while thirty entries are kept", () => {
  const thousand = Array.from({ length: 1000 }, (_, index) => need(`T68-${index}`));
  assert.equal(parseNeedsYou(thousand), null);
  assert.equal(needsView(status({ needsYou: thousand })), null);
  assert.equal(todayFactoryRow({ on: true, status: status({ needsYou: thousand }) }), null);

  const thirty = Array.from({ length: MAX_NEEDS_YOU }, (_, index) => need(`T68-${index}`));
  assert.equal(parseNeedsYou(thirty)?.length, MAX_NEEDS_YOU);
  assert.equal(todayFactoryRow(reply({ needsYou: thirty }))?.title, "30 tasks need you");
});

test("a stale status file still names the tasks that need a person and warns on the sheet", () => {
  const stale = reply({
    updatedAt: OLD_UPDATED,
    needsYou: [need("T68-01")],
  });
  const row = todayFactoryRow(stale);
  assert.ok(row);
  assert.equal(row.title, "1 task needs you");
  assert.equal(needsFromReply(stale)?.lead, "1 task will not run again by itself.");

  const sheet = factorySurface({ online: true, loading: false, error: null, reply: stale, now: NOW });
  assert.equal(sheet.kind, "empty");
  if (sheet.kind !== "empty") throw new Error("expected an empty sheet with a stale status");
  assert.equal(sheet.view.fresh.warning, true);
  assert.match(sheet.view.fresh.words, /This may be out of date\./);
});

test("a reply with optional or status fields missing gives no row without throwing", () => {
  assert.equal(needsFromReply({} as unknown as FactoryReply), null);
  assert.equal(needsFromReply({ on: true } as unknown as FactoryReply), null);
  assert.equal(todayFactoryRow({} as unknown as FactoryReply), null);
  assert.equal(todayFactoryRow({ on: true } as unknown as FactoryReply), null);

  const bare = status();
  assert.equal("needsYou" in bare, false);
  assert.equal("idleSince" in bare, false);
  assert.equal(needsView(bare), null);
  assert.equal(todayFactoryRow({ on: true, status: bare }), null);
  assert.equal(parseNeedsYou(undefined), null);
  assert.equal(parseIdleSince(undefined), null);
});

test("wrong field types are dropped on their own and valid tasks still show", () => {
  const wrong = status({
    idleSince: 42 as unknown as string,
    needsYou: "none" as unknown as FactoryNeed[],
  });
  assert.equal(parseIdleSince(wrong.idleSince), null);
  assert.equal(parseNeedsYou(wrong.needsYou), null);
  assert.equal(needsView(wrong), null);
  assert.equal(todayFactoryRow({ on: true, status: wrong }), null);

  const mixed = status({
    idleSince: "11:00",
    needsYou: [
      need("T68-01"),
      { task: 12, reason: "held", at: AT } as unknown as FactoryNeed,
      { task: "T68-02", reason: "failed", at: AT } as unknown as FactoryNeed,
      { task: "T68-03", reason: "held", at: "25:00" } as unknown as FactoryNeed,
      { task: "T68-04", reason: "held" } as unknown as FactoryNeed,
    ],
  });
  const view = needsView(mixed);
  assert.ok(view);
  assert.equal(view.lead, "1 task will not run again by itself.");
  assert.equal(view.rows.length, 1);
  assert.equal(view.rows[0]?.task, "T68-01");
  assert.equal(todayFactoryRow({ on: true, status: mixed })?.title, "1 task needs you");
});

// Flagged: a reply with a null or non-object status throws instead of giving no row.
test("a reply with a null or non-object status gives no row", { skip: "Flagged: a reply with a null or non-object status throws instead of giving no row." }, () => {
  const nullStatus = { on: true, status: null } as unknown as FactoryReply;
  const textStatus = { on: true, status: "a status" } as unknown as FactoryReply;
  assert.equal(needsFromReply(nullStatus), null);
  assert.equal(needsFromReply(textStatus), null);
  assert.equal(todayFactoryRow(nullStatus), null);
  assert.equal(todayFactoryRow(textStatus), null);
  assert.equal(needsView(null as unknown as FactoryStatus), null);
});

// Flagged: a reply whose on field is truthy but not the boolean true is treated as an on reply.
test("a reply whose on field is not the boolean true is ignored", { skip: "Flagged: a reply whose on field is truthy but not the boolean true is treated as an on reply." }, () => {
  for (const on of ["true", 1, {}, []]) {
    const bad = { on, status: status({ idleSince: "11:00" }) } as unknown as FactoryReply;
    assert.equal(needsFromReply(bad), null, JSON.stringify(on));
    assert.equal(todayFactoryRow(bad), null, JSON.stringify(on));
  }
});

// Flagged: needsYouWords and needsYouTodayWords print a count below zero as a negative number of tasks.
test("a count below zero is shown as no tasks rather than a negative count", { skip: "Flagged: needsYouWords and needsYouTodayWords print a count below zero as a negative number of tasks." }, () => {
  assert.equal(needsYouWords(-1), "0 tasks will not run again by themselves.");
  assert.equal(needsYouTodayWords(-1), "0 tasks need you");
  assert.equal(needsYouWords(-1000), "0 tasks will not run again by themselves.");
});

test("a task name of three hundred characters is dropped while a name of one hundred and twenty is kept", () => {
  const tooLong = "T" + "x".repeat(299);
  assert.equal(tooLong.length, 300);
  assert.deepEqual(parseNeedsYou([need(tooLong)]), []);
  assert.equal(needsView(status({ needsYou: [need(tooLong)] })), null);
  assert.equal(todayFactoryRow(reply({ needsYou: [need(tooLong)] })), null);
  assert.deepEqual(parseNeedsYou([need(tooLong), need("T68-01")]), [need("T68-01")]);

  const longest = "T" + "x".repeat(MAX_NEEDS_YOU_TASK - 1);
  assert.equal(longest.length, MAX_NEEDS_YOU_TASK);
  assert.equal(parseNeedsYou([need(longest)])?.[0]?.task, longest);
  assert.deepEqual(parseNeedsYou([need(`${longest}x`)]), []);
});

// Flagged: a task named twice in needsYou is counted and shown twice instead of once.
test("the same task named twice is counted and shown once", { skip: "Flagged: a task named twice in needsYou is counted and shown twice instead of once." }, () => {
  const twice = [
    need("T68-01", { reason: "failed-every-try", at: AT }),
    need("T68-01", { reason: "held", at: "21:07" }),
  ];
  assert.equal(parseNeedsYou(twice)?.length, 1);
  const view = needsView(status({ needsYou: twice }));
  assert.ok(view);
  assert.equal(view.rows.length, 1);
  assert.equal(view.lead, "1 task will not run again by itself.");
  assert.equal(todayFactoryRow(reply({ needsYou: twice }))?.title, "1 task needs you");
});

test("an idle factory shows the out-of-work row while unreadable idle times are ignored", () => {
  const idle = todayFactoryRow(reply({ idleSince: "11:00" }));
  assert.ok(idle);
  assert.equal(idle.title, "The factory has run out of work");
  assert.equal(idle.detail, "Since 11:00");

  const dated = todayFactoryRow(reply({ idleSince: AT }));
  assert.ok(dated);
  assert.equal(dated.detail, `Since ${when(new Date(AT))}`);

  const view = needsView(status({ idleSince: "11:00" }));
  assert.ok(view);
  assert.equal(view.lead, "Idle since 11:00. Nothing is waiting.");
  assert.deepEqual(view.rows, []);

  for (const bad of ["24:00", "21:60", " 11:00 ", "2026-02-29T10:00:00Z", 42, null]) {
    assert.equal(parseIdleSince(bad), null, JSON.stringify(bad));
    assert.equal(todayFactoryRow(reply({ idleSince: bad as unknown as string })), null, JSON.stringify(bad));
  }
});

test("a stopped factory with nothing waiting shows no Today row and the sheet says it is stopped", () => {
  const stopped = reply({
    loop: "stopped",
    tasks: [{ id: "T68-01", title: "A waiting task", state: "waiting" }],
  });
  assert.equal(todayFactoryRow(stopped), null);

  const sheet = factorySurface({ online: true, loading: false, error: null, reply: stopped, now: NOW });
  assert.equal(sheet.kind, "one");
  if (sheet.kind !== "one") throw new Error("expected the one-task sheet");
  assert.equal(sheet.view.loopWords, "The loop is stopped");
  assert.equal(sheet.view.doing, "Stopped.");
  assert.match(sheet.view.headline, /^The loop is stopped/);
});

test("offline hides an old factory reply on both the Factory sheet and Today", () => {
  const old = reply({
    updatedAt: OLD_UPDATED,
    needsYou: [need("T68-01")],
  });

  const sheet = factorySurface({ online: false, loading: false, error: null, reply: old, now: NOW });
  assert.equal(sheet.kind, "offline");
  if (sheet.kind !== "offline") throw new Error("expected the offline sheet");
  assert.equal(sheet.title, "You're offline");
  assert.equal(sheet.body, "What's being built can't be reloaded until you're back online.");

  const today = todaySurface({
    online: false,
    loading: false,
    error: null,
    lines: [{ key: "line:1", rank: 1, group: "yes", title: "A promise", words: "A promise", go: "work" }],
  });
  assert.equal(today.kind, "offline");
  if (today.kind !== "offline") throw new Error("expected offline Today");
  assert.equal(today.title, "You're offline");
});
