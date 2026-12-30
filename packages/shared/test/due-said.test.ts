// The ways people write a day, each read on more than one day of the week and the month.
import assert from "node:assert/strict";
import test from "node:test";
import { dueDate } from "../src/due.ts";

/** Noon of a day on this computer's clock. */
const on = (key: string): Date => new Date(`${key}T12:00:00`);
const all = (saved: string, cases: [string, string | null][]): void => {
  for (const [text, day] of cases) assert.equal(dueDate(text, on(saved)), day, `"${text}", saved on ${saved}`);
};

test("a day and its month, in every usual order", () => {
  all("2026-01-07", [
    ["Pay the invoice by the 5th of December", "2026-12-05"],
    ["by the 5th December", "2026-12-05"],
    ["by 5th of December", "2026-12-05"],
    ["by the 5 of December.", "2026-12-05"],
    ["by December the 5th", "2026-12-05"],
    ["by 5 Dec", "2026-12-05"],
    ["by 5 Dec. at the latest", "2026-12-05"],
    ["on Sept 3rd", "2026-09-03"],
    ["by the 9th of Febuary", "2026-02-09"],
    ["the rent is due the 5th of March", "2026-03-05"],
    ["by the 5th of January", "2026-01-05"],
    ["by the 7th of January", "2026-01-07"],
  ]);
});

test("a year that is given is the year that counts", () => {
  all("2026-01-07", [
    ["Send the quote by 5 December 2027", "2027-12-05"],
    ["by the 5th of December 2027", "2027-12-05"],
    ["by the 5th of December, 2027.", "2027-12-05"],
    ["by December 5th, 2027", "2027-12-05"],
    ["by December 5, 2027", "2027-12-05"],
    ["by December 5 2027", "2027-12-05"],
    ["by 5 December '27", "2027-12-05"],
    ["by 5 December in 2028", "2028-12-05"],
    ["by the 5th of December next year", "2027-12-05"],
    ["by 5th January 2026", "2026-01-05"],
    ["by 29 February 2028", "2028-02-29"],
  ]);
});

test("figures only are read with the day first", () => {
  all("2026-01-07", [
    ["Move out on 5/12/2027", "2027-12-05"],
    ["on 05.12.2027", "2027-12-05"],
    ["by 5-12-2027", "2027-12-05"],
    ["by 5/12/27", "2027-12-05"],
    ["by 2027-12-05", "2027-12-05"],
    ["by Sunday 5/12/2027", "2027-12-05"],
    // The 25th month: written the other way round, so nobody can tell what else is.
    ["on 12/25/2027", null],
    ["by 31/4/2027", null],
    ["Cut the costs by 1/2", null],
    ["Cut the costs by 1/2 by Friday", "2026-01-09"],
    ["Move to version by 1.2.3", null],
  ]);
});

test("a weekday with its date", () => {
  all("2026-12-29", [
    ["by Friday the 8th", "2027-01-08"],
    ["by Friday, the 8th of January", "2027-01-08"],
    ["by Fri 8th Jan", "2027-01-08"],
    ["by Friday 8 January 2027", "2027-01-08"],
    ["this Friday the 1st", "2027-01-01"],
    ["next Friday, the 8th", "2027-01-08"],
    ["by Friday 8th", "2027-01-08"],
    // The 7th is a Thursday: one of the two is a slip, and nobody can tell which.
    ["by Friday the 7th", null],
    ["by Friday 8 January 2028", null],
  ]);
});

test("a word that is not understood gives no day and not another one", () => {
  all("2026-01-07", [
    ["by the 5th of Decmber", null],
    ["by the 5th Decmber", null],
    ["by the 29th of February 2027", null],
    ["by the 31st of November", null],
    ["by the 5th of those", null],
    ["Meet on the 5th floor", null],
    ["Meet on the 5th floor by Friday", "2026-01-09"],
    ["Hand in by the 3rd draft", null],
    ["by Friday last week", null],
    ["by Monday after next", null],
    ["on Friday last", null],
    ["Ask Sam to sit on sun loungers", null],
  ]);
});

test("the day of a month that is named by its place", () => {
  all("2026-01-20", [
    ["by the 25th of this month", "2026-01-25"],
    ["by the 25th of the month", "2026-01-25"],
    ["by the 25th of next month", "2026-02-25"],
    ["by the 5th next month", "2026-02-05"],
    ["next month, on the 25th", "2026-02-25"],
    ["by the 30th of next month", null],
    ["by the 5th of this month", "2026-01-05"],
  ]);
  all("2026-12-29", [["by the 5th of next month", "2027-01-05"], ["by the 5th", "2027-01-05"]]);
});

test("the end of a month or a year", () => {
  all("2027-02-10", [
    ["by the end of the month", "2027-02-28"],
    ["by the end of this month", "2027-02-28"],
    ["before the end of next month", "2027-03-31"],
    ["by the end of January", "2028-01-31"],
    ["at the end of April", "2027-04-30"],
    ["by the end of February 2028", "2028-02-29"],
    ["by end of year", "2027-12-31"],
    ["by the end of next year", "2028-12-31"],
    ["by the end of the week", null],
  ]);
  all("2026-12-31", [["by the end of the month", "2026-12-31"], ["by the end of next month", "2027-01-31"]]);
  all("2028-01-31", [["by the end of next month", "2028-02-29"], ["tomorrow", "2028-02-01"]]);
});

test("next, this and by, said on every day of a week", () => {
  // The 4th of January 2027 is a Monday.
  const week = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
  // The day that carries a name in the week that starts next Monday.
  for (const saved of week) all(saved, [["next Monday", "2027-01-11"], ["next Friday", "2027-01-15"], ["by next Sunday", "2027-01-17"], ["on Friday next week", "2027-01-15"], ["next week, by Friday", "2027-01-15"]]);
  all("2027-01-08", [
    ["this Friday", "2027-01-08"], ["by this Friday", "2027-01-08"], ["on Friday this week", "2027-01-08"],
    ["by Friday", "2027-01-15"], ["by Friday week", "2027-01-22"],
  ]);
  all("2027-01-04", [
    ["by Monday", "2027-01-11"], ["this Monday", "2027-01-04"], ["by Friday week", "2027-01-15"],
    ["a week on Friday", "2027-01-15"], ["a week tomorrow", "2027-01-12"], ["tomorrow week", "2027-01-12"],
    ["two weeks on Friday", "2027-01-22"], ["a fortnight today", "2027-01-18"],
    ["the day after tomorrow", "2027-01-06"],
  ]);
});

test("a due day written out in full at the end is the one that counts", () => {
  all("2026-12-29", [
    ["Ring Ann about Monday's visit on Friday. Due 5th December 2027", "2027-12-05"],
    ["Ring Ann on Friday. Due 27th December 2026.", "2026-12-27"],
    ["Pay the first half on Friday and the rest by 5 December 2027", "2027-01-01"],
  ]);
});

test("May the month and may the word", () => {
  all("2026-01-07", [
    ["by the 5th May", "2026-05-05"], ["by 5th may", "2026-05-05"], ["The parcel due by the 5th may be late", "2026-02-05"], ["by May 5", "2026-05-05"], ["by May", null],
  ]);
});

test("a time that cannot be read gives no day", () => {
  assert.equal(dueDate("by the 5th of December", new Date(Number.NaN)), null);
  assert.equal(dueDate("tomorrow", new Date(Number.NaN)), null);
});

test("today is the day on this computer, and in a named place the day there", () => {
  for (const [hour, minute] of [[0, 0], [0, 30], [2, 30], [12, 0], [23, 59]]) {
    // The night the clocks go forward in much of Europe, and an ordinary one.
    for (const [m, d] of [[3, 28], [6, 30], [12, 31]]) {
      const at = new Date(2027, m! - 1, d, hour, minute);
      const key = (days: number): string => {
        const x = new Date(2027, m! - 1, d! + days, 12);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
      };
      assert.equal(dueDate("today", at), key(0));
      assert.equal(dueDate("tomorrow", at), key(1));
    }
  }
  const at = new Date("2027-01-15T04:30:00Z");
  assert.equal(dueDate("today", at, "Europe/London"), "2027-01-15");
  assert.equal(dueDate("today", at, "America/New_York"), "2027-01-14");
});

test("before a day means the day before it, and never one that has gone", () => {
  all("2026-12-29", [
    ["Tell the printer we are leaving before the 12th of January", "2027-01-11"],
    ["Pay it before Friday", "2026-12-31"],
    ["before the 5th", "2027-01-04"],
    ["Send it before the 29th", null],
    ["before we open", null],
    ["Finish before the end of the month", "2026-12-31"],
    ["Ask before tomorrow", "2026-12-30"],
  ]);
});
