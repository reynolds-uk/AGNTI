import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { when } from "../src/dates.ts";
import { getFactory } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import {
  MAX_NEEDS_YOU,
  NEEDS_ROW_LIMIT,
  idleSinceWords,
  needsFromReply,
  needsView,
  needsYouWords,
  parseIdleSince,
  parseNeedsYou,
  reasonWords,
} from "../src/factory-needs-model.ts";
import type { FactoryNeed, FactoryNeedReason } from "../src/factory-needs-model.ts";
import type { FactoryStatus } from "../src/factory-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const AT = "2026-12-18T19:20:00Z";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 1, failed: 1 },
    tasks: [{ id: "T80-01", title: "First task", state: "failed" }],
    ...overrides,
  };
}

function need(overrides: Partial<FactoryNeed> = {}): FactoryNeed {
  return { task: "T80-01", reason: "failed-every-try", at: AT, ...overrides };
}

function replyFetch(body: unknown): FetchLike {
  return async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
}

test("idleSince keeps only readable ISO times and clock times, dropping wrong types", () => {
  for (const value of ["2026-12-18T19:20:00Z", "2026-12-18T19:20:00+02:00", "21:07", "9:05", "21:07:30"]) {
    assert.equal(parseIdleSince(value), value);
  }
  for (const value of [
    42,
    null,
    undefined,
    "",
    "   ",
    " 21:07 ",
    "not-a-time",
    "24:00",
    "21:60",
    "2026-02-30T10:00:00Z",
    ["21:07"],
    {},
  ]) {
    assert.equal(parseIdleSince(value), null, JSON.stringify(value));
  }
});

test("needsYou keeps the four reasons, drops bad entries and unknown inner fields", () => {
  const valid: FactoryNeed[] = [
    need(),
    need({ task: "T80-02", reason: "refused-when-joined", at: "21:07" }),
    need({ task: "T80-03.name_ok-x", reason: "stopped-by-the-time-limit", at: "2026-12-18T19:22:00Z" }),
    need({ task: "T80-04", reason: "held", at: "2026-12-18T19:23:00Z" }),
  ];
  const invalid: unknown[] = [
    null,
    "entry",
    [],
    need({ task: "" }),
    need({ task: "   " }),
    need({ task: "a/b" }),
    need({ task: "a b" }),
    need({ task: "." }),
    need({ task: ".." }),
    need({ task: "T80-01!" }),
    need({ task: "T" + "x".repeat(121) }),
    need({ reason: "failed" as FactoryNeedReason }),
    need({ reason: 1 as unknown as FactoryNeedReason }),
    need({ at: "not-a-time" }),
    need({ at: "24:00" }),
    need({ at: 21 as unknown as string }),
  ];
  const raw = [...valid, ...invalid, { ...need({ task: "T80-05" }), note: "drop me" }];
  assert.deepEqual(parseNeedsYou(raw), [...valid, need({ task: "T80-05" })]);
  assert.equal(JSON.stringify(parseNeedsYou(raw)).includes("drop me"), false);
});

test("a malformed needsYou list is dropped and one past thirty entries is refused", () => {
  for (const value of [null, "none", {}, undefined, 7]) {
    assert.equal(parseNeedsYou(value), null, JSON.stringify(value));
  }
  const full = Array.from({ length: MAX_NEEDS_YOU }, (_, index) =>
    need({ task: `T80-${String(index).padStart(3, "0")}` }));
  assert.equal(parseNeedsYou(full)?.length, MAX_NEEDS_YOU);
  assert.equal(parseNeedsYou([...full, need({ task: "T80-099" })]), null);
  assert.deepEqual(parseNeedsYou([need({ task: "bad name" })]), []);
});

test("each reason has plain words and the lead sentence counts singular and plural", () => {
  assert.equal(reasonWords("failed-every-try"), "Failed every try");
  assert.equal(reasonWords("refused-when-joined"), "Did not fit with the others");
  assert.equal(reasonWords("stopped-by-the-time-limit"), "Ran out of time");
  assert.equal(reasonWords("held"), "Held");
  assert.equal(needsYouWords(1), "1 task will not run again by itself.");
  assert.equal(needsYouWords(3), "3 tasks will not run again by themselves.");
});

test("the view leads with the count and gives each row its task, reason words and when", () => {
  const view = needsView(status({
    needsYou: [
      need({ task: "T80-01", reason: "failed-every-try", at: AT }),
      need({ task: "T80-02", reason: "held", at: "21:07" }),
    ],
  }));
  assert.ok(view);
  assert.equal(view.lead, "2 tasks will not run again by themselves.");
  assert.deepEqual(view.rows, [
    { task: "T80-01", reason: "Failed every try", when: when(new Date(AT)) },
    { task: "T80-02", reason: "Held", when: "21:07" },
  ]);
});

test("nothing needing a person and a valid idleSince gives the idle sentence", () => {
  const clock = needsView(status({ idleSince: "05:24" }));
  assert.deepEqual(clock, { lead: "Idle since 05:24. Nothing is waiting.", rows: [] });

  const dated = needsView(status({ idleSince: AT }));
  assert.ok(dated);
  assert.equal(dated.lead, `Idle since ${when(new Date(AT))}. Nothing is waiting.`);
  assert.equal(idleSinceWords("05:24"), "Idle since 05:24. Nothing is waiting.");

  const noNeeds = needsView(status({ idleSince: "05:24", needsYou: [] }));
  assert.equal(noNeeds?.lead, "Idle since 05:24. Nothing is waiting.");

  const withNeeds = needsView(status({
    idleSince: "05:24",
    needsYou: [need()],
  }));
  assert.equal(withNeeds?.lead, "1 task will not run again by itself.");
});

test("neither field, or only malformed fields, leaves the view empty", () => {
  assert.equal(needsView(status()), null);
  assert.equal(needsView(status({ idleSince: "not-a-time", needsYou: [need({ task: "bad name" })] })), null);
  assert.equal(needsFromReply(null), null);
  assert.equal(needsFromReply({ on: false }), null);
  assert.equal(needsFromReply({ on: true, problem: "The file is not valid JSON." }), null);
  assert.ok(needsFromReply({ on: true, status: status({ idleSince: "05:24" }) }));
});

test("getFactory keeps valid idleSince and needsYou and drops malformed fields on their own", async () => {
  const good = need();
  const expected = {
    on: true as const,
    status: status({ idleSince: AT, needsYou: [good] }),
  };
  assert.deepEqual(
    await getFactory(replyFetch({ on: true, status: status({ idleSince: AT, needsYou: [good, { task: "bad name" }] }) })),
    expected,
  );

  const bad = await getFactory(replyFetch({
    on: true,
    status: status({ idleSince: "25:00", needsYou: "none" as unknown as FactoryNeed[] }),
  }));
  assert.equal(bad.on, true);
  if (!bad.on || !("status" in bad)) throw new Error("expected a status");
  assert.equal("idleSince" in bad.status, false);
  assert.equal("needsYou" in bad.status, false);
});

test("the new component leads the sheet with ten rows at most and a Show all button", () => {
  const component = readFileSync(new URL("../src/factory-needs.tsx", import.meta.url), "utf8");
  const factory = readFileSync(new URL("../src/factory.tsx", import.meta.url), "utf8");
  assert.equal(NEEDS_ROW_LIMIT, 10);
  assert.match(component, /SectionHeader title="Needs you"/);
  assert.match(component, /<ListGroup label="Needs you">/);
  assert.match(component, /NEEDS_ROW_LIMIT/);
  assert.match(component, /Show all/);
  assert.match(component, /view\.lead/);
  assert.match(component, /row\.reason/);
  assert.match(factory, /<FactoryNeeds reply=\{reply\} \/>/);
  const at = factory.indexOf("<FactoryNeeds reply={reply} />");
  assert.ok(at >= 0);
  assert.ok(at < factory.indexOf("surfaceAnnouncement(state)"));
});
