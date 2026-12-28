import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import type { FactoryReply, FactoryStatus } from "../src/factory-model.ts";
import { needsView } from "../src/factory-needs-model.ts";
import { FACTORY_PATH } from "../src/route-model.ts";
import { TODAY_FACTORY_GROUP, todayFactoryRow } from "../src/today-factory-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const AT = "2026-12-18T19:20:00Z";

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

function need(task: string) {
  return { task, reason: "failed-every-try" as const, at: AT };
}

test("the Factory group has its own plain title and the row opens /factory", () => {
  assert.equal(TODAY_FACTORY_GROUP, "Factory");
  const row = todayFactoryRow(reply({ needsYou: [need("T53-01")] }));
  assert.ok(row);
  assert.equal(row.key, "factory");
  assert.equal(row.address, FACTORY_PATH);
  assert.equal(FACTORY_PATH, "/factory");
});

test("three tasks that will not run again by themselves need you", () => {
  const row = todayFactoryRow(reply({
    needsYou: [need("T53-01"), need("T53-02"), need("T53-03")],
  }));
  assert.ok(row);
  assert.equal(row.title, "3 tasks need you");
  assert.equal(row.detail, undefined);
});

test("one task that will not run again by itself uses the singular", () => {
  const row = todayFactoryRow(reply({ needsYou: [need("T53-01")] }));
  assert.ok(row);
  assert.equal(row.title, "1 task needs you");
  assert.equal(row.detail, undefined);
});

test("an idle factory with nothing waiting has run out of work with its quiet since time", () => {
  const row = todayFactoryRow(reply({ idleSince: "11:00" }));
  assert.ok(row);
  assert.equal(row.title, "The factory has run out of work");
  assert.equal(row.detail, "Since 11:00");

  const dated = todayFactoryRow(reply({ idleSince: AT }));
  assert.ok(dated);
  assert.equal(dated.detail, `Since ${when(new Date(AT))}`);
});

test("needing you wins when the factory is idle too", () => {
  const row = todayFactoryRow(reply({
    idleSince: "11:00",
    needsYou: [need("T53-01"), need("T53-02")],
  }));
  assert.ok(row);
  assert.equal(row.title, "2 tasks need you");
  assert.equal(row.detail, undefined);

  const view = needsView(status({ idleSince: "11:00", needsYou: [need("T53-01"), need("T53-02")] }));
  assert.equal(view?.lead, "2 tasks will not run again by themselves.");
});

test("nothing when the factory is not set up, its status cannot be read, or all is well", () => {
  assert.equal(todayFactoryRow(null), null);
  assert.equal(todayFactoryRow({ on: false }), null);
  assert.equal(todayFactoryRow({ on: true, problem: "The status file is not valid JSON." }), null);
  assert.equal(todayFactoryRow(reply()), null);
  assert.equal(todayFactoryRow(reply({ needsYou: [] })), null);
  assert.equal(todayFactoryRow(reply({ idleSince: "not-a-time" })), null);
});

test("the today row uses the same idle time as the Factory sheet lead line", () => {
  const value = "2026-12-18T19:20:00Z";
  const sheet = needsView(status({ idleSince: value }));
  const row = todayFactoryRow(reply({ idleSince: value }));
  assert.ok(sheet);
  assert.ok(row);
  assert.equal(sheet.lead, `Idle since ${when(new Date(value))}. Nothing is waiting.`);
  assert.equal(row.detail, `Since ${when(new Date(value))}`);
});
