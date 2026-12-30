import { test } from "node:test";
import assert from "node:assert/strict";
import { titleMark } from "../src/calendar/days.ts";
import { MOST_SECRET, readCalendar, readingCalendar } from "../src/calendar/ical.ts";
import type { CalendarEvent } from "../src/calendar/ical.ts";
import { readRule, timesOf } from "../src/calendar/repeat.ts";
import { momentOf, namedZone } from "../src/calendar/zones.ts";
import { MEETING_FIELDS } from "../src/calendar/adapters/meetings.ts";
import { BOARD, HOME, ROUNDABOUT, WAYS_IN, WORK, calendarOf, folded } from "./adapters/calendar-kit.ts";

process.env.TZ = "Europe/London";
const at = (s: string): number => Date.parse(s);
const DAYS = { from: at("2026-12-27T00:00:00Z"), to: at("2027-02-28T00:00:00Z") };
/** "2026-12-29T10:00Z, 90 minutes", or the days. */
const time = (e: CalendarEvent): string => (e.allDay ? `${e.first} to ${e.last}` : `${new Date(e.start).toISOString().slice(0, 16)}Z ${(e.end - e.start) / 60_000}`);
const times = (text: string | Buffer, stretch = DAYS): string[] => readCalendar(text, stretch).events.map(time).sort();
const named = (text: string | Buffer, title: string, stretch = DAYS): CalendarEvent[] => readCalendar(text, stretch).events.filter((e) => e.title.includes(title));
const zoned = (start: string, more = "", id = "a"): string => `UID:${id}\nSUMMARY:M\nDTSTART;TZID=Europe/London:${start}\nDURATION:PT1H\n${more}`;

test("a calendar in the shape of a big one: folded lines, one meeting of a series moved, two taken out, one called off", () => {
  const read = readCalendar(folded(WORK), DAYS);
  assert.deepEqual([read.name, read.unread, read.cut], ["Work", { repeating: 0, single: 0 }, false]);
  const daily = read.events.filter((e) => e.title.startsWith("Stand-up")).map((e) => `${e.title} ${time(e)}`).sort().slice(-3);
  assert.deepEqual(daily, ["Stand-up 2027-02-25T09:30Z 15", "Stand-up 2027-02-26T09:30Z 15", "Stand-up, later than usual 2026-12-30T11:00Z 30"]);
  assert.deepEqual(read.events.filter((e) => e.title === "Stand-up").map(time).slice(0, 3), ["2026-12-28T09:30Z 15", "2026-12-29T09:30Z 15", "2027-01-04T09:30Z 15"]);
  const [visit] = named(folded(WORK), "council");
  assert.deepEqual([visit!.place, visit!.link, visit!.private], ["The Boathouse, Quay Street, Harbour Town", { url: WAYS_IN.council, join: true }, false]);
  const [away] = named(folded(WORK), "Priya");
  assert.deepEqual([away!.title, time(away!), away!.free], ["Priya is away 🌊 till the 2nd", "2026-12-28 to 2027-01-01", true], "a letter cut in two by a fold is whole again");
  assert.equal(named(WORK, "Not on").length, 0);
  assert.equal(named(WORK, "Doctor")[0]!.private, true);
  assert.equal(named(WORK, "Stand-up")[0]!.link!.url, WAYS_IN.standup, "out of the HTML, and out of the address round it");
});

test("zones by another system's names, and one the file writes itself", () => {
  const read = readCalendar(folded(BOARD), DAYS);
  assert.deepEqual(read.events.map((e) => `${e.title} ${time(e)}`), ["Board call 2026-12-29T10:00Z 90", "Board call 2027-01-26T10:00Z 90", "Board call 2027-02-23T10:00Z 90", "Supplier in Lyon 2026-12-30T14:00Z 30"]);
  assert.deepEqual(read.events[0]!.link, { url: WAYS_IN.board, join: true });
  assert.match(read.events[0]!.place, / Teams Meeting$/);
  // The same file in summer: the clocks went forward by both ways of writing it.
  assert.deepEqual(times(BOARD, { from: at("2026-07-01T00:00:00Z"), to: at("2026-08-01T00:00:00Z") }), ["2026-07-28T09:00Z 90"]);
  const summer = calendarOf(`UID:z\nSUMMARY:M\nDTSTART;TZID=Customized Time Zone:20260701T150000`).replace("BEGIN:VEVENT", `${/BEGIN:VTIMEZONE\nTZID:Cust[\s\S]*?END:VTIMEZONE/.exec(BOARD)![0]}\nBEGIN:VEVENT`);
  assert.deepEqual(times(summer, { from: at("2026-07-01T00:00:00Z"), to: at("2026-08-01T00:00:00Z") }), ["2026-07-01T13:00Z 0"]);
});

test("a birthday every year, a length instead of an end, and odd fields that say nothing here", () => {
  const read = readCalendar(folded(HOME), DAYS);
  assert.deepEqual(read.events.map((e) => `${e.title}, ${time(e)}`), ["Sam's birthday, 2026-12-29 to 2026-12-29", "Swimming, 2026-12-29T16:00Z 75", "Harbour Cafe: The council's visit, 2026-12-29T14:00Z 60"]);
  assert.equal(read.name, "Home");
});

test("a series keeps its hour by the clock on the wall when summer time begins and ends", () => {
  const spring = { from: at("2027-03-26T00:00:00Z"), to: at("2027-03-31T00:00:00Z") };
  assert.deepEqual(times(calendarOf(zoned("20261201T090000", "RRULE:FREQ=DAILY")), spring), ["2027-03-26T09:00Z 60", "2027-03-27T09:00Z 60", "2027-03-28T08:00Z 60", "2027-03-29T08:00Z 60", "2027-03-30T08:00Z 60"]);
  const autumn = { from: at("2026-10-24T00:00:00+01:00"), to: at("2026-10-27T00:00:00Z") };
  assert.deepEqual(times(calendarOf(zoned("20260901T090000", "RRULE:FREQ=DAILY")), autumn), ["2026-10-24T08:00Z 60", "2026-10-25T09:00Z 60", "2026-10-26T09:00Z 60"]);
  const london = namedZone("Europe/London")!, york = namedZone("Eastern Standard Time")!;
  const wall = (s: string): number => at(`${s}Z`);
  assert.equal(new Date(momentOf(london, wall("2027-03-28T01:30:00"))).toISOString(), "2027-03-28T01:30:00.000Z", "an hour that is left out is read by the clock as it was before");
  assert.equal(new Date(momentOf(london, wall("2026-10-25T01:30:00"))).toISOString(), "2026-10-25T00:30:00.000Z", "an hour that comes twice means its first time");
  assert.equal(new Date(momentOf(york, wall("2026-11-01T01:30:00"))).toISOString(), "2026-11-01T05:30:00.000Z");
});

test("days that take a whole day do not move with a zone, and a time without a zone is by this computer's clock", () => {
  process.env.TZ = "America/New_York";
  try {
    const stretch = { from: new Date(2026, 6, 1).getTime(), to: new Date(2026, 6, 10).getTime() };
    assert.deepEqual(times(calendarOf("UID:a\nDTSTART:20260704", "UID:b\nDTSTART;VALUE=DATE:20260705\nDTEND;VALUE=DATE:20260707", "UID:c\nDTSTART:20260706T090000\nDTEND:20260706T100000"), stretch), ["2026-07-04 to 2026-07-04", "2026-07-05 to 2026-07-06", "2026-07-06T13:00Z 60"]);
    const until = (u: string): string[] => times(calendarOf(`UID:a\nDTSTART;VALUE=DATE:20260701\nRRULE:FREQ=DAILY;UNTIL=${u}`), stretch);
    assert.deepEqual([until("20260703").length, until("20260703T040000Z").length, until("20260704T035959Z").length, until("20260703T000000Z").length], [3, 3, 3, 3], "the end of a series of days, in the ways it is written");
  } finally { process.env.TZ = "Europe/London"; }
});

test("the rules a calendar repeats by", () => {
  const days = (rule: string, start: string, from: string, to: string): string[] => timesOf(readRule(rule)!, at(`${start}T09:00:00Z`), at(`${from}T00:00:00Z`), at(`${to}T23:59:59Z`), { left: 40_000 })!.map((t) => new Date(t).toISOString().slice(5, 10));
  assert.deepEqual(days("FREQ=MONTHLY;BYDAY=2TU", "2026-01-13", "2026-12-01", "2027-02-28"), ["12-08", "01-12", "02-09"]);
  assert.deepEqual(days("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1", "2026-01-30", "2026-12-01", "2027-02-28"), ["12-31", "01-29", "02-26"], "the last working day");
  assert.deepEqual(days("FREQ=MONTHLY;BYMONTHDAY=-1", "2026-01-31", "2027-01-01", "2027-04-30"), ["01-31", "02-28", "03-31", "04-30"]);
  assert.deepEqual(days("FREQ=MONTHLY", "2026-10-31", "2026-10-01", "2027-03-31"), ["10-31", "12-31", "01-31", "03-31"], "a month without a 31st is passed over");
  assert.deepEqual(days("FREQ=YEARLY", "2024-02-29", "2024-01-01", "2028-12-31"), ["02-29", "02-29"]);
  assert.deepEqual(days("FREQ=YEARLY;BYMONTH=11;BYDAY=4TH", "2020-11-26", "2026-01-01", "2026-12-31"), ["11-26"]);
  assert.deepEqual(days("FREQ=YEARLY;BYDAY=20MO", "2026-05-18", "2026-01-01", "2027-12-31"), ["05-18", "05-17"]);
  assert.deepEqual(days("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=MO", "2026-08-04", "2026-08-01", "2026-08-31"), ["08-04", "08-09", "08-18", "08-23"]);
  assert.deepEqual(days("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU", "2026-08-04", "2026-08-01", "2026-08-31"), ["08-04", "08-16", "08-18", "08-30"], "where the week starts matters");
  assert.deepEqual(days("FREQ=DAILY;COUNT=400", "2025-11-28", "2026-12-30", "2027-02-01"), ["12-30", "12-31", "01-01"]);
  assert.deepEqual(days("FREQ=WEEKLY;COUNT=3", "2026-12-21", "2026-12-01", "2027-02-01"), ["12-21", "12-28", "01-04"]);
  for (const bad of ["", "FREQ=HOURLY", "FREQ=DAILY;BYHOUR=9,17", "FREQ=YEARLY;BYWEEKNO=3", "FREQ=YEARLY;BYYEARDAY=1", "INTERVAL=2", "FREQ=DAILY;INTERVAL=0", "FREQ=WEEKLY;BYDAY=2MO", "FREQ=MONTHLY;BYDAY=XX", "FREQ=DAILY;UNTIL=soon", "FREQ=DAILY;FREQ=WEEKLY", "RSCALE=CHINESE;FREQ=YEARLY"]) assert.equal(readRule(bad), null, bad);
});

test("the end of a series is by the clock it is written in", () => {
  const week = (until: string): number => times(calendarOf(zoned("20261228T090000", `RRULE:FREQ=DAILY;UNTIL=${until}`))).length;
  assert.deepEqual([week("20261230T090000Z"), week("20261230T085959Z"), week("20261230"), week("20261230T090000")], [3, 2, 3, 3]);
});

test("extra times, times left out and changed ones are matched as moments, whatever zone each is written in", () => {
  const series = zoned("20261228T090000", "RRULE:FREQ=DAILY;COUNT=5\nRDATE;TZID=Europe/London:20270110T120000,20270111T120000\nRDATE;VALUE=PERIOD:20270112T120000Z/PT2H\nEXDATE:20261229T090000Z\nEXDATE;VALUE=DATE:20261230");
  assert.deepEqual(times(calendarOf(series)), ["2026-12-28T09:00Z 60", "2026-12-31T09:00Z 60", "2027-01-01T09:00Z 60", "2027-01-10T12:00Z 60", "2027-01-11T12:00Z 60", "2027-01-12T12:00Z 60"]);
  const changed = `UID:a\nSUMMARY:Moved\nRECURRENCE-ID:20261228T090000Z\nDTSTART;TZID=America/New_York:20270201T090000\nDURATION:PT30M`;
  const off = `UID:a\nSTATUS:CANCELLED\nRECURRENCE-ID;TZID=Europe/London:20270101T090000\nDTSTART;TZID=Europe/London:20270101T090000`;
  const want = ["2026-12-31T09:00Z 60", "2027-01-10T12:00Z 60", "2027-01-11T12:00Z 60", "2027-01-12T12:00Z 60", "2027-02-01T14:00Z 30"];
  for (const order of [[series, changed, off], [off, changed, series], [changed, series, off]]) assert.deepEqual(times(calendarOf(...order)), want, "in whatever order they stand");
});

test("of two versions of one event the later one counts, and a zone may stand after what uses it", () => {
  const v = (n: number, start: string): string => `UID:a\nSEQUENCE:${n}\nSUMMARY:V${n}\nDTSTART:${start}`;
  for (const order of [[v(1, "20261229T090000Z"), v(2, "20261230T090000Z")], [v(2, "20261230T090000Z"), v(1, "20261229T090000Z")]]) assert.deepEqual(readCalendar(calendarOf(...order), DAYS).events.map((e) => e.title), ["V2"]);
  assert.equal(times(calendarOf("UID:a\nDTSTART:20261229T090000Z", "UID:a\nDTSTART:20261230T090000Z")).length, 2, "two that differ, and neither says it is the later");
  assert.equal(times(calendarOf("SUMMARY:No name\nDTSTART:20261229T090000Z", "SUMMARY:No name either\nDTSTART:20261230T090000Z")).length, 2);
  const zone = /BEGIN:VTIMEZONE\nTZID:Cust[\s\S]*?END:VTIMEZONE\n/.exec(BOARD)![0];
  assert.deepEqual(times(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:q\nDTSTART;TZID=Customized Time Zone:20261230T150000\nEND:VEVENT\n${zone}END:VCALENDAR\n`), ["2026-12-30T14:00Z 0"]);
});

test("what cannot be read is left out and counted, and the rest is there", () => {
  const read = readCalendar(calendarOf(
    zoned("20261229T090000", "RRULE:FREQ=HOURLY", "1"), zoned("20261229T090000", "RRULE:FREQ=DAILY\nEXRULE:FREQ=WEEKLY", "2"), zoned("20200101T090000", "RRULE:FREQ=HOURLY;UNTIL=20200102T090000Z", "3"),
    "UID:4\nDTSTART;TZID=Nowhere/At all:20261229T090000", "UID:5\nDTSTART:20261345", "UID:6\nSUMMARY:Good\nDTSTART:20261229T090000Z", "UID:7\nDTSTART;TZID=Nowhere/At all:20190101T090000",
    zoned("20261229T090000", "RRULE:FREQ=DAILY;COUNT=3", "8"), "UID:8\nSUMMARY:From now on\nRECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/London:20261230T090000\nDTSTART;TZID=Europe/London:20261230T100000",
  ), DAYS);
  assert.deepEqual(read.unread, { repeating: 3, single: 2 });
  assert.deepEqual(read.events.map((e) => e.title).sort(), ["From now on", "Good"], "a series that changes halfway is not guessed at, and the one meeting that is known is there");
  assert.throws(() => readCalendar("<!doctype html><title>Sign in</title>", DAYS));
  assert.throws(() => readCalendar("", DAYS));
});

test("only the days that are looked at are kept, and what runs into them", () => {
  const all = ["UID:1\nDTSTART:20261226T220000Z\nDTEND:20261227T020000Z", "UID:2\nDTSTART:20261226T220000Z\nDTEND:20261227T000000Z", "UID:3\nDTSTART:20270227T230000Z\nDTEND:20270228T010000Z", "UID:4\nDTSTART:20270228T000000Z", "UID:5\nDTSTART;VALUE=DATE:20261201\nDTEND;VALUE=DATE:20270301", "UID:6\nDTSTART:20261227T000000Z", "UID:7\nDTSTART:20261229T100000Z\nDTEND:20261229T090000Z"];
  assert.deepEqual(times(calendarOf(...all)), ["2026-12-01 to 2027-02-28", "2026-12-26T22:00Z 240", "2026-12-27T00:00Z 0", "2026-12-29T10:00Z 0", "2027-02-27T23:00Z 120"]);
});

test("words lose what cannot be seen, and a link is only ever a plain https one", () => {
  const one = (more: string): CalendarEvent => readCalendar(calendarOf(`UID:a\nDTSTART:20261229T090000Z\n${more}`), DAYS).events[0]!;
  assert.equal(one("SUMMARY:Pay\u202e gpj.exe\u200b now\\nor\\; \\\\ else\u{e0041}\u{e0042}").title, "Pay gpj.exe now or; \\ else");
  assert.equal([...one(`SUMMARY:${"x".repeat(5_000)}`).title].length, 200);
  assert.deepEqual(one("LOCATION:https://meet.example.org/room-4").link, { url: "https://meet.example.org/room-4", join: false });
  assert.equal(one("LOCATION:https://meet.example.org/room-4\\, Room 4").place, "Room 4");
  assert.deepEqual(one("URL;VALUE=URI:https://tickets.example.com/e/1").link, { url: "https://tickets.example.com/e/1", join: false });
  for (const bad of ["LOCATION:http://meet.example.org/a", "URL:javascript:alert(1)", "URL:data:text/html,x", "LOCATION:https://zoom.us@evil.example/j/1", "DESCRIPTION:https://evil.example/zoom.us/j/1 https://notzoom.us/j/1 https://zoom.us.evil.example/j/1", "DESCRIPTION:See https://zoom.us/support"]) assert.equal(one(bad).link, null, bad);
  assert.equal(one("DESCRIPTION:https://support.zoom.us/hc and https://zoom.us/j/5?pwd=x.").link!.url, "https://zoom.us/j/5?pwd=x");
});

test("a link that only leads on to another is named by where it goes, and only a meeting service that is known is a way to join", () => {
  const link = (more: string) => readCalendar(calendarOf(`UID:a\nDTSTART:20261229T090000Z\n${more}`), DAYS).events[0]!.link;
  const [round, mail] = ROUNDABOUT;
  const to = (place: string) => link(`LOCATION:${place}`);
  assert.deepEqual(to(`${round}${encodeURIComponent("https://evil.example/j/1")}`), { url: "https://evil.example/j/1", join: false });
  assert.deepEqual(to(`${mail}${encodeURIComponent("https://evil.example/j/1")}`), { url: "https://evil.example/j/1", join: false });
  assert.deepEqual(to(`${round}${encodeURIComponent(`${mail}${encodeURIComponent(WAYS_IN.council)}`)}`), { url: WAYS_IN.council, join: true });
  for (const bad of ["", "nonsense", encodeURIComponent("http://evil.example/"), encodeURIComponent("https://bank.example@evil.example/")]) assert.equal(to(`${round}${bad}`), null, bad);
  let deep = "https://evil.example/";
  for (let i = 0; i < 6; i++) deep = `${round}${encodeURIComponent(deep)}`;
  assert.equal(to(deep), null, "one inside another, again and again");
  assert.equal(link(`URL:https://long.example/${"x".repeat(300)}`), null, "one that is too long to be read is not offered");
  assert.equal(to(`https://zoom.us/j/1?pwd=${"x".repeat(1_200)}`), null);
});

test("a changed meeting of a private series is private too, whatever it says itself and wherever the series stands", () => {
  const series = (more = "") => `UID:a\nSUMMARY:Clinic\nCLASS:PRIVATE\nDTSTART:20261201T090000Z\nRRULE:FREQ=WEEKLY${more}`;
  const moved = (more = "") => `UID:a\nSUMMARY:Clinic\nRECURRENCE-ID:20261229T090000Z\nDTSTART:20261230T100000Z${more}`;
  const marks = (...e: string[]): boolean[] => readCalendar(calendarOf(...e), DAYS).events.map((x) => x.private);
  assert.ok(marks(series(), moved()).every((p) => p));
  assert.ok(marks(moved("\nCLASS:PUBLIC"), series()).every((p) => p));
  assert.deepEqual(marks(series(";UNTIL=20260101T000000Z").replace("20261201", "20250101"), moved()), [true], "also when the series itself is long over");
  assert.deepEqual(marks(series().replace("RRULE:FREQ=WEEKLY", "RRULE:FREQ=HOURLY"), moved()), [true], "or cannot be read");
  assert.deepEqual(marks(moved()), [false]);
});

test("what is private is written down before it can be lost, with its title where it could not be read", () => {
  const secret = (...e: string[]) => readCalendar(calendarOf(...e), DAYS).secret;
  const mine = "UID:a\nSUMMARY:Clinic scan\nCLASS:PRIVATE", at = "DTSTART:20261230T100000Z";
  assert.deepEqual(secret(`UID:a\nSUMMARY:Clinic scan\n${at}`), { series: [], titles: [], full: false });
  const [series] = secret(`${mine}\n${at}`).series;
  const title = titleMark("clinic  SCAN!");
  for (const bad of ["DTSTART:2026-12-30T10:00:00", "", `${at}\nRRULE:FREQ=DAILY;X-ODD=1`, `${at}\nEXRULE:FREQ=DAILY`, "DTSTART;TZID=Nowhere:20261230T100000"]) assert.deepEqual(secret(`${mine}\n${bad}`), { series: [series], titles: [title], full: false }, bad);
  assert.deepEqual(secret(`${mine}\nDTSTART:20200101T100000Z`), { series: [series], titles: [], full: false }, "one that is over needs no title");
  const others = Array.from({ length: 5 }, (_, i) => `UID:a\nSUMMARY:z${i}\nDTSTART:202701${10 + i}T100000Z`);
  assert.ok(secret(...others, `${mine}\n${at}`).titles.includes(title!), "the sixth by one name");
  assert.deepEqual(secret(`${mine}\n${at}\nEND:VALARM\nBEGIN:VEVENT\nUID:b\n${at}`), { series: [series], titles: [title], full: false }, "one without an end");
  assert.deepEqual(secret(`${mine.replace("CLASS:", "CLASS :")}\n${at}`).series, [series]);
  const many = secret(...Array.from({ length: MOST_SECRET + 1 }, (_, i) => `UID:${i}\nCLASS:PRIVATE\nDTSTART:20200101T100000Z`));
  assert.deepEqual([many.series.length, many.full], [MOST_SECRET, true]);
});

test("the work on a rule is counted by what is looked at, and all the zones of a file share one allowance", () => {
  const spent = (rule: string): number => { const work = { left: 1e9 }; timesOf(readRule(rule)!, at("2000-01-01T09:00:00Z"), at("2000-01-01T00:00:00Z"), at("2027-02-28T00:00:00Z"), work); return 1e9 - work.left; };
  // Nothing comes of either, and the second looks at 7 days in 12 months.
  const months = "BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12", days = "BYDAY=5MO,5TU,5WE,5TH,5FR,5SA,5SU";
  assert.ok(spent(`FREQ=YEARLY;${months};${days};BYMONTHDAY=1`) > 28 * 7 * 12);
  assert.ok(spent(`FREQ=YEARLY;${months};${days};BYMONTHDAY=1`) > 50 * spent("FREQ=YEARLY"));
  const part = (rule: string): string => `BEGIN:STANDARD\nDTSTART:16010101T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0000\nRRULE:${rule}\nEND:STANDARD\n`;
  const zone = (id: string, rule: string, parts: number): string => `BEGIN:VTIMEZONE\nTZID:${id}\n${part(rule).repeat(parts)}END:VTIMEZONE\n`;
  const hard = `FREQ=YEARLY;COUNT=99999;${months};${days};BYMONTHDAY=1`, plain = "FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10";
  const file = (zones: string, ids: string[]): string => calendarOf(...ids.map((id) => `UID:${id}\nDTSTART;TZID=${id}:20261229T090000`)).replace("VERSION:2.0\n", `VERSION:2.0\n${zones}`);
  const read = (hardUsed: boolean) => readCalendar(file(Array.from({ length: 5 }, (_, i) => zone(`Hard ${i}`, hard, 5)).join("") + zone("Plain", plain, 2), [...(hardUsed ? ["Hard 0", "Hard 1", "Hard 2"] : []), "Plain"]), DAYS);
  assert.deepEqual([read(true).unread.single, read(true).events.length], [4, 0], "what the hard ones took is not there for the plain one");
  assert.deepEqual([read(false).unread.single, read(false).events.length], [0, 1], "one that no event uses takes nothing");
  assert.equal(readCalendar(file(Array.from({ length: 150 }, (_, i) => zone(`Z${i}`, plain, 2)).join(""), Array.from({ length: 150 }, (_, i) => `Z${i}`)), DAYS).events.length, 150, "and many honest ones are no trouble");
});

test("what is kept of a file has an end: fields, dates and events, and dates that are long over cost nothing", () => {
  const read = (...e: string[]): ReturnType<typeof readCalendar> => readCalendar(calendarOf(...e), DAYS);
  const daily = "DTSTART:20261227T090000Z\nRRULE:FREQ=DAILY";
  const field = MEETING_FIELDS[0]!;
  assert.equal(read(`UID:a\n${daily}\n${`${field}:nothing\n`.repeat(50)}${field}:${WAYS_IN.council}`).events[0]!.link, null, "only the first few such fields are looked at");
  const old = Array.from({ length: 12_000 }, (_, i) => new Date(Date.UTC(1990, 0, 1 + i, 9)).toISOString().slice(0, 10).replace(/-/g, "") + "T090000Z");
  const long = read(`UID:a\n${daily}\n${old.map((d) => `EXDATE:${d}`).join("\n")}\nEXDATE:20261229T090000Z`);
  assert.deepEqual([long.unread.repeating, long.events.length], [0, 62], "twelve thousand that are over, and one that counts");
  const near = `EXDATE:${Array.from({ length: 4_000 }, () => "20261229T090000Z").join("\nEXDATE:")}`;
  const many = read(...Array.from({ length: 10 }, (_, i) => `UID:${i}\n${daily}\n${near}`));
  assert.deepEqual(many.unread.repeating, 5, "past twenty thousand in one file, a series is left out and counted");
  const events = read(...Array.from({ length: 21_000 }, (_, i) => `UID:${i}\nSTATUS:CANCELLED\nDTSTART:20261229T090000Z`));
  assert.equal(events.cut, true);
});

test("others get a turn while one event with very many times is worked out", () => {
  const steps = (text: string): number => { let n = 0; for (const _ of { [Symbol.iterator]: () => readingCalendar(Buffer.from(text), DAYS) }) n++; return n; };
  const small = calendarOf("UID:a\nDTSTART:20261227T090000Z\nRRULE:FREQ=DAILY");
  const moved = Array.from({ length: 10_000 }, (_, i) => `UID:a\nRECURRENCE-ID:20261227T${String(10 + (i % 10))}${String(Math.floor(i / 10) % 60).padStart(2, "0")}${String(Math.floor(i / 600)).padStart(2, "0")}Z\nDTSTART:20261228T090000Z`);
  const text = calendarOf("UID:a\nDTSTART:20261227T090000Z\nRRULE:FREQ=DAILY", ...moved);
  // One for every 64 KB that is read, and one for every 250 changed meetings, each looked at twice.
  assert.ok(steps(text) - steps(small) > text.length / 64 / 1024 + 60, String(steps(text)));
  assert.ok(steps(`BEGIN:VCALENDAR${"\n ".repeat(512 * 1024)}`) >= 15, "nor does one line that is folded for ever hold it");
});

test("no pattern goes over the same signs again and again", () => {
  // Any one of these took half a minute, or hours, for each of 62 times.
  const daily = (more: string): string => calendarOf(`UID:a\nSUMMARY:M\nDTSTART:20261227T090000Z\nRRULE:FREQ=DAILY\n${more}`);
  for (const run of [" ", "\t", ",", ";", "-", "|", " ,", "\\n", " \\n", "\\n ,"]) {
    const { events } = readCalendar(daily(`LOCATION:a${run.repeat(Math.floor(3_900 / run.length))}b`), DAYS);
    assert.deepEqual([events.length, events[0]!.place[0]], [63, "a"], JSON.stringify(run));
  }
  for (const run of [".", "!", "*", "&amp;", "."]) readCalendar(daily(`DESCRIPTION:${`https://a.example/${run.repeat(1_900 / run.length)}x `.repeat(20)}`), DAYS);
});

test("no file keeps the computer busy, however it is made", () => {
  const read = (text: string): ReturnType<typeof readCalendar> => readCalendar(text, DAYS);
  // Each of these would take minutes or for ever without an end to the work. None says how long it may take: that is not a test's to say.
  assert.equal(read(calendarOf(...Array.from({ length: 300 }, (_, i) => zoned("16000101T090000", "RRULE:FREQ=DAILY;COUNT=999999999", `d${i}`)))).unread.repeating, 300);
  assert.equal(read(calendarOf(zoned("20000101T090000", "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30"))).events.length, 0);
  assert.equal(read(calendarOf(...Array.from({ length: 200 }, (_, i) => zoned("20261227T090000", "RRULE:FREQ=DAILY", `m${i}`)))).cut, true);
  assert.equal(read(calendarOf(...Array.from({ length: 200 }, (_, i) => zoned("20261227T090000", "RRULE:FREQ=DAILY", `m${i}`)))).events.length, 5_000);
  read(calendarOf(...Array.from({ length: 30_000 }, (_, i) => `UID:same\nDTSTART:20261229T09${String(i % 60).padStart(2, "0")}00Z`)));
  read(calendarOf(...Array.from({ length: 30_000 }, (_, i) => `UID:same\nRECURRENCE-ID:20261229T090000Z\nDTSTART;TZID=No${i}:20261229T090000`)));
  read(`BEGIN:VCALENDAR\n${"BEGIN:VEVENT\n".repeat(200_000)}`);
  read(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20261229T090000Z\nDESCRIPTION${";A=B".repeat(200_000)}:${"https://".repeat(100_000)}\n${"\n ".repeat(100_000)}END:VEVENT\n`);
  assert.equal(read(calendarOf(`UID:z\nDTSTART:20261229T090000Z\nEXDATE:${"20261229T090000Z,".repeat(100_000)}\nRRULE:FREQ=DAILY`)).unread.repeating, 1);
  assert.equal(read(calendarOf(`UID:z\nDTSTART:20261229T090000Z\nEXDATE:${"20261229T090000Z,".repeat(100)}\nRRULE:FREQ=DAILY`)).events.length, 60);
});
