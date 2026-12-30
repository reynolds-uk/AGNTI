import { test } from "node:test";
import assert from "node:assert/strict";
import { allDayWords, clockWords, daysFrom, dayHeading, eventLink, eventWords, oldWords, parseCalendars, parseDays, placesOf, readWords, seenWords, shareBody, unreadWords, untilWords, whenWords } from "../src/calendar-model.ts";
import type { DayEvent } from "../src/calendar-model.ts";
import { firstDayRows } from "../src/first-day-model.ts";
import { routeFromPath } from "../src/route-model.ts";

const at = (h: number, m = 0): number => new Date(2026, 11, 29, h, m).getTime();
const event = (from: number, to: number, more: Partial<DayEvent> = {}): DayEvent => ({ title: "M", place: "", allDay: false, from: "09:00", to: "10:00", start: from, end: to, free: false, link: null, calendars: [], ...more });

test("what is over, what is on and what is next, and nothing that leaves the owner free is either", () => {
  const day = [event(at(8), at(9)), event(at(9), at(11)), event(at(9, 30), at(10, 30), { free: true }), event(at(10), at(12)), event(at(14), at(15), { free: true }), event(at(16), at(17)), event(at(18), at(19))];
  assert.deepEqual(placesOf(day, at(10)), ["over", "on", "later", "on", "later", "next", "later"]);
  assert.deepEqual(placesOf([event(at(9), at(10)), event(at(10), at(10))], at(10)), ["over", "on"], "one that ends now is over, and one that is a moment is on for a minute");
  assert.deepEqual(placesOf([event(at(10), at(10))], at(10, 1)), ["over"]);
});

test("a meeting says how long, until when, or how long till then", () => {
  const e = event(at(14), at(15, 30), { to: "15:30" });
  assert.deepEqual([eventWords(e, "later", at(9)), eventWords(e, "on", at(14, 20)), eventWords(e, "next", at(13, 22))], ["1 hour 30 minutes", "Now, until 15:30", "Next, in 38 minutes, for 1 hour 30 minutes"]);
  assert.equal(eventWords(event(at(0), at(6), { from: null, to: "06:00", free: true }), "later", at(9)), "From the day before, until 06:00, marked as free");
  assert.equal(eventWords(event(at(9), at(9), { free: true }), "later", at(8)), "Marked as free");
  assert.deepEqual([untilWords(10_000), untilWords(80 * 60_000), untilWords(5.2 * 3_600_000)], ["in 1 minute", "in 1 hour 20 minutes", "in 5 hours"]);
});

test("a link is drawn only when it is plain https, with the host out of the address itself", () => {
  assert.deepEqual(eventLink({ url: "https://meet.example.org/a", host: "bank.example", join: true }), { url: "https://meet.example.org/a", host: "meet.example.org", join: true });
  for (const url of ["http://a.example", "javascript:alert(1)", "https://bank.example@evil.example/", "nonsense", 7]) assert.equal(eventLink({ url, join: true }), null, String(url));
});

test("a day that holds more than is shown says how many", () => {
  const day = event(0, 0, { allDay: true, title: "Away" });
  assert.equal(allDayWords({ events: [day, event(at(9), at(10))], more: { allDay: 40, timed: 3 } }), "Away, and 40 more");
  assert.equal(allDayWords({ events: [{ ...day, title: "x".repeat(200) }], more: { allDay: 1, timed: 0 } }), `${"x".repeat(60)}…, and 1 more`);
  assert.equal(eventLink({ url: `https://a.example/${"x".repeat(400)}`, join: false }), null, "nobody reads an address of that length");
});

test("how it was read, what is not shown, and what is old", () => {
  const now = new Date(2026, 11, 29, 12);
  const ago = (h: number): string => new Date(now.getTime() - h * 3_600_000).toISOString();
  assert.deepEqual(readWords({ readAt: ago(1), problem: null }, now), { words: "Read today at 11:00.", bad: false });
  assert.deepEqual(readWords({ readAt: ago(60), problem: "It took too long to answer." }, now), { words: "It took too long to answer. What you see is from the 27th at 00:00.", bad: true });
  const none = { repeating: 0, single: 0 };
  assert.deepEqual([unreadWords({ unread: none, cut: false }), unreadWords({ unread: { repeating: 3, single: 0 }, cut: false }), unreadWords({ unread: { repeating: 1, single: 2 }, cut: true })], [null, "3 repeating events could not be read.", "1 repeating event and 2 single events could not be read. There is more in it than AGNTI can show."]);
  const c = (name: string, hours: number, problem: string | null) => ({ id: name, name, readAt: ago(hours), problem, unread: none, cut: false });
  assert.equal(oldWords({ calendars: [c("Work", 0.2, "x"), c("Home", 30, null)] }, now), null, "a hiccup is not worth a word");
  assert.equal(oldWords({ calendars: [c("Work", 14, "x"), c("Home", 0.1, null)] }, now), "Work can't be read now. What you see is from yesterday at 22:00.");
  assert.match(oldWords({ calendars: [c("Work", 14, "x"), c("Home", 15, "x")] }, now)!, /^Your calendars can't be read now\./);
});

test("who may see a calendar is said with the names of those it goes to", () => {
  assert.match(seenWords(false, ["A"]), /No company is sent anything/);
  assert.match(seenWords(true, []), /No AI of a company may read your notes/);
  assert.equal(seenWords(true, ["A", "B"]), "A and B are told of it with your questions.");
  assert.match(shareBody(["A"]), /For now that is A\. Events that one of your calendars marks as private are left out\./);
});

test("days and times are said as people say them, and by whose clock", () => {
  assert.deepEqual([dayHeading("2026-12-29", "2026-12-29"), dayHeading("2027-01-05", "2026-12-29")], [{ name: "Today", more: "Tuesday 29th December" }, { name: "Tuesday 5th January", more: "" }]);
  assert.deepEqual([whenWords("2026-12-30", "2026-12-29", { from: "14:00" }), whenWords("2027-01-05", "2026-12-29", { from: null })], ["Tomorrow at 14:00", "Tuesday 5th January"]);
  const now = new Date(2026, 11, 29);
  assert.equal(clockWords(-now.getTimezoneOffset(), now), null);
  assert.match(clockWords(-now.getTimezoneOffset() + 300, now)!, /It is 5 hours ahead of this device\./);
});

test("a reply is read whole or not at all, and one kept on this device is read the same way", () => {
  const reply = { today: "2026-12-29", offset: 0, calendars: [{ id: "a", name: "Work", readAt: null, problem: null }], days: [{ date: "2026-12-29", events: [{ title: "", allDay: false, from: "09:00", to: "x", start: "2026-12-29T09:00:00Z", end: "2026-12-29T10:00:00Z", link: { url: "https://meet.example.org/a", join: true } }] }] };
  const view = parseDays(reply)!;
  assert.deepEqual([view.days[0]!.events[0]!.title, view.days[0]!.events[0]!.to], ["No title", null]);
  assert.deepEqual(parseDays(JSON.parse(JSON.stringify(view))), view);
  for (const bad of [null, {}, { ...reply, days: [{ date: "soon", events: [] }] }, { ...reply, calendars: null }]) assert.equal(parseDays(bad), null);
  // Kept on a phone since yesterday, or left open past midnight: a day that is over is never shown as today.
  const two = { ...view, days: [{ date: "2026-12-29", events: [], more: { allDay: 0, timed: 0 } }, { date: "2026-12-30", events: [], more: { allDay: 0, timed: 0 } }] };
  const on = (iso: string, offset = 0) => { const d = daysFrom({ ...two, offset }, new Date(iso)); return [d.today, d.days.map((x) => x.date), d.evening]; };
  assert.deepEqual(on("2026-12-29T17:59:00Z"), ["2026-12-29", ["2026-12-29", "2026-12-30"], false]);
  assert.deepEqual(on("2026-12-29T17:59:00Z", 60), ["2026-12-29", ["2026-12-29", "2026-12-30"], true]);
  assert.deepEqual(on("2026-12-30T07:00:00Z"), ["2026-12-30", ["2026-12-30"], false]);
  assert.deepEqual(on("2027-01-02T07:00:00Z"), ["2027-01-02", [], false]);
  assert.equal(parseCalendars({}), null);
  assert.equal(parseCalendars({ calendars: [{ id: "a", name: "Work", shared: "yes" }] })!.calendars[0]!.shared, false);
});

test("its page has an address under Today, and the first steps offer it only when it is known whether there is one", () => {
  const route = routeFromPath("/calendar");
  assert.deepEqual([route.kind, route.kind === "tab" && route.tab, routeFromPath("/calendars").kind], ["tab", "today", "not-found"]);
  assert.equal(firstDayRows({}).some((r) => r.key === "calendar"), false);
  assert.deepEqual(firstDayRows({ hasCalendar: false }).filter((r) => r.key === "calendar").map((r) => [r.done, r.optional, r.go]), [[false, true, "calendar"]]);
});
