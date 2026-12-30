// What is due goes by the day of the computer that AGNTI runs on, wherever the phone is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayThere } from "../src/day-there.ts";
import { frameCounts } from "../src/frame-counts.ts";
import { projectPageGroups } from "../src/project-page-model.ts";
import { calendarDayKey, promiseLaterRequest } from "../src/promise-actions-model.ts";
import { todayLines } from "../src/today-model.ts";
import { weekAhead } from "../src/today-needs-model.ts";

const ZONES = ["America/New_York", "Europe/London", "Asia/Tokyo", "Pacific/Auckland", "Asia/Kolkata"];
/** The phone's zone is the machine's own: the tests set it, as another phone would. */
function onPhone(zone: string, run: () => void): void {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try { run(); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
}

test("the day there is the same from every phone, at any hour and through the clock changes", () => {
  for (const at of ["2027-01-15T04:30:00Z", "2027-03-28T00:59:00Z", "2027-03-14T06:59:00Z", "2027-11-07T05:30:00Z", "2028-02-29T11:30:00Z", "2026-12-31T23:59:00Z"]) {
    for (const zone of ZONES) {
      let there = "";
      onPhone(zone, () => { there = calendarDayKey(new Date(at)); });
      for (const phone of ZONES) onPhone(phone, () => assert.equal(calendarDayKey(dayThere(new Date(at), zone)), there, `${zone} from ${phone}, ${at}`));
    }
  }
});

test("without a zone, or with one this phone does not know, it is the phone's own day", () => {
  const now = new Date();
  for (const zone of [undefined, null, "", "Nowhere/At all", 7]) assert.equal(dayThere(now, zone), now);
});

test("Today, its count, the week, the project and Later all go by the day there", () => {
  // Half past four in the morning in London on the 15th; still the evening of the 14th in New York.
  const now = new Date("2027-01-15T04:30:00Z");
  const commitments = [{ id: 1, text: "Send the quote", due: "2027-01-15" }, { id: 2, text: "Ring the joiner", due: "2027-01-14" }];
  const said = (zone: string) => {
    const day = dayThere(now, zone);
    const project = { id: 1, name: "Garden", life: "work" as const, counts: { fact: 0, decision: 0, commitment: 2, note: 0 }, total: 2 };
    const reply = { project, due: commitments, recent: [], jobs: { running: [], waiting: [] }, lastChanged: "", zone };
    return {
      rows: todayLines({ approvals: [], jobs: [], commitments, zone }, now).map((l) => `${l.title}: ${l.detail}${l.overdue === true ? ", overdue" : ""}`),
      count: frameCounts({ commitments, zone }, now).today,
      week: weekAhead(commitments, day)[0]!.key,
      project: projectPageGroups(reply as unknown as Parameters<typeof projectPageGroups>[0], now)[0]!.lines.map((l) => `${l.line}${l.overdue === true ? ", overdue" : ""}`),
      yesterdayFits: promiseLaterRequest("chosen", "2027-01-14", day).ok,
    };
  };
  for (const phone of ZONES) onPhone(phone, () => {
    assert.deepEqual(said("Europe/London"), {
      rows: ["Ring the joiner: Due the 14th, overdue", "Send the quote: Due today"], count: 2, week: "2027-01-15",
      project: ["Due the 14th, overdue", "Due today"], yesterdayFits: false,
    }, phone);
    assert.deepEqual(said("America/New_York"), {
      rows: ["Ring the joiner: Due today", "Send the quote: Due the 15th"], count: 1, week: "2027-01-14",
      project: ["Due today", "Due the 15th"], yesterdayFits: true,
    }, phone);
  });
});
