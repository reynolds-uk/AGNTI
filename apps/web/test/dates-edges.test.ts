import test from "node:test";
import assert from "node:assert/strict";
import {
  ordinal,
  clock,
  dayMonth,
  longDay,
  when,
  shortDay,
  recentDay,
  duration,
  money,
} from "../src/dates.ts";

const FORMATTERS = [clock, dayMonth, longDay, when] as const;

test("empty input gives empty words and never throws", () => {
  assert.equal(ordinal(undefined as unknown as number), "");
  assert.equal(duration(undefined as unknown as number), "");
  assert.equal(money(undefined as unknown as number), "");
  for (const format of FORMATTERS) {
    assert.doesNotThrow(() => format(undefined as unknown as Date));
    assert.equal(format(undefined as unknown as Date), "");
  }
  assert.doesNotThrow(() => shortDay(undefined as unknown as Date));
  assert.equal(shortDay(undefined as unknown as Date), "");
  assert.equal(recentDay(new Date(""), new Date(2026, 11, 16)), "");
  assert.equal(recentDay(new Date(NaN), new Date(2026, 11, 16)), "");
});

test("the largest valid date formats and one millisecond past it gives empty words", () => {
  const limit = 8_640_000_000_000_000;
  for (const ms of [limit, -limit]) {
    const day = new Date(ms);
    assert.equal(Number.isNaN(day.getTime()), false);
    for (const format of FORMATTERS) {
      const words = format(day);
      assert.ok(words.length > 0);
      assert.doesNotMatch(words, /NaN|undefined/);
    }
    const short = shortDay(day, new Date(2026, 0, 1));
    const recent = recentDay(day, new Date(2026, 0, 1));
    assert.ok(short.length > 0 && recent.length > 0);
    assert.doesNotMatch(`${short} ${recent}`, /NaN|undefined/);
  }
  for (const ms of [limit + 1, -limit - 1]) {
    const bad = new Date(ms);
    assert.equal(Number.isNaN(bad.getTime()), true);
    for (const format of FORMATTERS) assert.equal(format(bad), "");
    assert.equal(shortDay(bad, new Date(2026, 0, 1)), "");
    assert.equal(recentDay(bad, new Date(2026, 0, 1)), "");
  }
});

// Fault: date formatters threw on wrong types and wrong shapes from outside the app; they now give empty words.
test("wrong types, wrong shapes and missing fields give empty words without throwing", () => {
  const values: unknown[] = [
    null,
    undefined,
    0,
    42,
    -1,
    Number.NaN,
    Infinity,
    -Infinity,
    "",
    "2026-12-15",
    true,
    false,
    12n,
    Symbol("x"),
    {},
    [],
    () => {},
    { year: 2026 },
    { date: 15, month: 12 },
    { year: 2026, month: 11, day: 15 },
    { getTime: () => Number.NaN },
    {
      getTime: () => 0,
      getFullYear: () => 2026,
      getMonth: () => 11,
      getDate: () => 15,
      getDay: () => 2,
      getHours: () => 14,
      getMinutes: () => 32,
    },
    { getTime() { throw new Error("broken"); } },
    new String("2026"),
    Object.create(null),
  ];
  for (const value of values) {
    for (const format of FORMATTERS) {
      assert.doesNotThrow(() => format(value as Date));
      assert.equal(format(value as Date), "");
    }
    assert.doesNotThrow(() => shortDay(value as Date, new Date(2026, 11, 16)));
    assert.equal(shortDay(value as Date, new Date(2026, 11, 16)), "");
  }
});

test("recentDay refuses values that are not Date objects with a plain TypeError", () => {
  const values: unknown[] = [
    null,
    undefined,
    42,
    "2026-12-15",
    "",
    {},
    [],
    Symbol("x"),
    12n,
    Object.create(null),
  ];
  for (const value of values) {
    assert.throws(
      () => recentDay(value as Date, new Date(2026, 11, 16)),
      (error: unknown) => error instanceof TypeError && /Date/.test(error.message),
    );
  }
});

test("names such as toString and __proto__ used as keys never act as dates", () => {
  const fromJson = JSON.parse('{"__proto__":{"getHours":12},"toString":"2026-12-15"}');
  const named = { toString: () => "2026-12-15", getHours: () => 12, getMinutes: () => 30 };
  const noProto = Object.create(null);
  noProto.toString = () => "2026-12-15";
  noProto.__proto__ = { getHours: () => 12, getMinutes: () => 30 };
  const protoDate = { __proto__: new Date(2026, 11, 15, 14, 32), getTime: () => 0 };
  for (const value of [fromJson, named, noProto, protoDate]) {
    for (const format of FORMATTERS) {
      assert.doesNotThrow(() => format(value as Date));
      assert.equal(format(value as Date), "");
    }
    assert.equal(shortDay(value as Date, new Date(2026, 11, 16)), "");
  }
});

test("a real date with spoofed methods still formats from its own time", () => {
  const day = new Date(2026, 11, 15, 14, 32);
  Object.defineProperty(day, "toString", { value: () => { throw new Error("broken"); } });
  Object.defineProperty(day, "getTime", { value: () => { throw new Error("broken"); } });
  Object.defineProperty(day, "getHours", { value: () => { throw new Error("broken"); } });
  Object.defineProperty(day, "getDate", { value: () => { throw new Error("broken"); } });
  assert.equal(clock(day), "14:32");
  assert.equal(dayMonth(day), "15th December");
  assert.equal(longDay(day), "Tuesday 15th December");
  assert.equal(when(day), "15th December, 14:32");
  assert.equal(shortDay(day, new Date(2026, 11, 16)), "the 15th");
  assert.equal(recentDay(day, new Date(2026, 11, 16)), "yesterday");
});

// Fault: text with quotes, emoji or non-English letters could be echoed or crash formatters; it now gives empty words.
test("text with quotes, emoji and non-English letters is refused and never echoed", () => {
  const texts = [
    '"hello"',
    "'2026-12-15'",
    "café 日本語",
    "🙂🙂",
    "l’année dernière",
    "٢٠٢٦",
    "2026-12-15T14:32:00ZZ",
  ];
  for (const text of texts) {
    for (const format of FORMATTERS) assert.equal(format(text as unknown as Date), "");
    assert.equal(shortDay(text as unknown as Date, new Date(2026, 11, 16)), "");
    assert.equal(ordinal(text as unknown as number), "");
    assert.equal(duration(text as unknown as number), "");
    assert.equal(money(text as unknown as number), "");
  }
  const notADate = new Date('"quoted" café 日本語 🙂');
  assert.equal(Number.isNaN(notADate.getTime()), true);
  assert.equal(recentDay(notADate, new Date(2026, 11, 16)), "");
});

test("ordinals pin the listed endings from 1st to 31st", () => {
  const expected: [number, string][] = [
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [31, "31st"],
  ];
  for (const [day, words] of expected) assert.equal(ordinal(day), words, String(day));
  assert.equal(ordinal(0), "0th");
});

// Fault: ordinal turned wrong numbers into text such as "NaNth" or threw on symbols; it now gives empty words.
test("ordinal refuses wrong and out-of-range numbers without throwing", () => {
  const values: unknown[] = [
    null,
    undefined,
    "1",
    "2nd",
    true,
    {},
    [],
    Symbol("x"),
    1n,
    Number.NaN,
    Infinity,
    -Infinity,
    1.5,
    -1,
    Number.MAX_SAFE_INTEGER + 1,
    { valueOf: () => 1 },
    { toString: () => "1" },
  ];
  for (const value of values) {
    assert.doesNotThrow(() => ordinal(value as number));
    assert.equal(ordinal(value as number), "");
  }
});

test("midnight is 00:00 and the start of a new day", () => {
  assert.equal(clock(new Date(2026, 11, 16, 0, 0, 0)), "00:00");
  assert.equal(clock(new Date(2026, 11, 16, 23, 59, 59)), "23:59");
  const now = new Date(2026, 11, 17, 0, 0, 0);
  assert.equal(recentDay(new Date(2026, 11, 17, 0, 0, 0), now), "today");
  assert.equal(recentDay(new Date(2026, 11, 16, 23, 59, 59), now), "yesterday");
  assert.equal(shortDay(new Date(2026, 11, 17, 0, 0, 0), now), "the 17th");
  assert.equal(shortDay(new Date(2026, 11, 16, 23, 59, 59), now), "the 16th");
});

test("today, yesterday and tomorrow hold across midnight", () => {
  const late = new Date(2026, 11, 16, 23, 59, 59);
  assert.equal(recentDay(new Date(2026, 11, 16, 0, 0, 0), late), "today");
  assert.equal(recentDay(new Date(2026, 11, 15, 23, 59, 59), late), "yesterday");
  assert.equal(recentDay(new Date(2026, 11, 17, 0, 0, 0), late), "the 17th");
  assert.equal(shortDay(new Date(2026, 11, 17, 0, 0, 0), late), "the 17th");
  const justAfter = new Date(2026, 11, 17, 0, 0, 1);
  assert.equal(recentDay(new Date(2026, 11, 16, 23, 59, 59), justAfter), "yesterday");
  assert.equal(recentDay(new Date(2026, 11, 17, 0, 0, 0), justAfter), "today");
  assert.equal(recentDay(new Date(2026, 11, 18, 0, 0, 0), justAfter), "the 18th");
});

test("today and yesterday hold across month ends, year ends and leap day", () => {
  assert.equal(recentDay(new Date(2026, 1, 28, 23, 59), new Date(2026, 2, 1, 0, 0)), "yesterday");
  assert.equal(shortDay(new Date(2026, 2, 1, 9, 0), new Date(2026, 1, 28, 9, 0)), "1st March");
  assert.equal(recentDay(new Date(2024, 1, 29, 12, 0), new Date(2024, 2, 1, 0, 0)), "yesterday");
  assert.equal(recentDay(new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 0)), "yesterday");
  assert.equal(recentDay(new Date(2027, 0, 1, 0, 0), new Date(2026, 11, 31, 23, 59)), "1st January 2027");
  assert.equal(shortDay(new Date(2027, 0, 1, 0, 0), new Date(2026, 11, 31, 23, 59)), "1st January");
});

test("today, yesterday and tomorrow hold across clock changes", () => {
  const cases: [Date, Date, Date, string][] = [
    [new Date(2026, 2, 8, 12, 0), new Date(2026, 2, 7, 12, 0), new Date(2026, 2, 9, 12, 0), "the 9th"],
    [new Date(2026, 2, 29, 12, 0), new Date(2026, 2, 28, 12, 0), new Date(2026, 2, 30, 12, 0), "the 30th"],
    [new Date(2026, 10, 1, 12, 0), new Date(2026, 9, 31, 12, 0), new Date(2026, 10, 2, 12, 0), "the 2nd"],
    [new Date(2026, 9, 25, 12, 0), new Date(2026, 9, 24, 12, 0), new Date(2026, 9, 26, 12, 0), "the 26th"],
  ];
  for (const [today, yesterday, tomorrow, tomorrowWords] of cases) {
    assert.equal(recentDay(today, today), "today");
    assert.equal(recentDay(yesterday, today), "yesterday");
    assert.equal(recentDay(tomorrow, today), tomorrowWords);
    assert.equal(shortDay(tomorrow, today), tomorrowWords);
  }
  const before = new Date(2026, 2, 8, 0, 30);
  assert.equal(recentDay(new Date(2026, 2, 7, 23, 30), before), "yesterday");
  assert.equal(recentDay(new Date(2026, 2, 8, 23, 30), before), "today");
  assert.equal(recentDay(new Date(2026, 2, 9, 0, 30), before), "the 9th");
});

test("the 29th of February is written only in a leap year", () => {
  const leap = new Date(2024, 1, 29, 14, 32);
  assert.equal(dayMonth(leap), "29th February");
  assert.equal(longDay(leap), "Thursday 29th February");
  assert.equal(when(leap), "29th February, 14:32");
  assert.equal(recentDay(leap, new Date(2024, 2, 1, 9, 0)), "yesterday");
  assert.equal(dayMonth(new Date(2025, 1, 29)), "1st March");
});

// Fault: an invalid Date used to print text such as "NaNth undefined" and "NaN:NaN"; every formatter now returns empty words.
test("a date that is not a date gives empty words from every formatter", () => {
  const badDates = [
    new Date("not a date"),
    new Date(NaN),
    new Date(undefined as unknown as string),
    new Date("2025-13-01"),
    new Date(8_640_000_000_000_001),
  ];
  for (const bad of badDates) {
    for (const format of FORMATTERS) assert.equal(format(bad), "");
    assert.equal(shortDay(bad, new Date(2026, 11, 16)), "");
    assert.equal(recentDay(bad, new Date(2026, 11, 16)), "");
  }
});

test("one second ago and one year ago are written plainly", () => {
  const now = new Date(2026, 11, 16, 12, 0, 30);
  const oneSecondAgo = new Date(now.getTime() - 1000);
  assert.equal(duration(1000), "1s");
  assert.equal(when(oneSecondAgo), "16th December, 12:00");
  assert.equal(recentDay(oneSecondAgo, now), "today");
  const oneYearAgo = new Date(2025, 11, 16, 12, 0, 30);
  assert.equal(recentDay(oneYearAgo, now), "16th December 2025");
  assert.equal(shortDay(oneYearAgo, now), "16th December 2025");
  assert.equal(duration(365 * 24 * 60 * 60 * 1000), "8760h 00m");
});

// Fault: duration showed "NaNs" and infinite hours for bad numbers; it now gives empty words.
test("duration refuses wrong and non-finite input and handles its boundaries", () => {
  const wrong: unknown[] = [
    null,
    undefined,
    Number.NaN,
    Infinity,
    -Infinity,
    "1000",
    true,
    {},
    [],
    Symbol("x"),
    10n,
    { valueOf: () => 1000 },
  ];
  for (const value of wrong) {
    assert.doesNotThrow(() => duration(value as number));
    assert.equal(duration(value as number), "");
  }
  assert.equal(duration(0), "0s");
  assert.equal(duration(999), "0s");
  assert.equal(duration(1000), "1s");
  assert.equal(duration(59_999), "59s");
  assert.equal(duration(60_000), "1m 00s");
  assert.equal(duration(59 * 60_000 + 59_000), "59m 59s");
  assert.equal(duration(60 * 60_000), "1h 00m");
  assert.equal(duration(-5000), "0s");
  const huge = duration(Number.MAX_SAFE_INTEGER);
  assert.match(huge, /^\d+h \d{2}m$/);
  assert.doesNotMatch(huge, /NaN|Infinity|undefined/);
});

// Fault: money showed "£NaN" and "£Infinity" for bad numbers; it now gives empty words.
test("money refuses wrong and non-finite input and handles large whole pence", () => {
  const wrong: unknown[] = [
    null,
    undefined,
    Number.NaN,
    Infinity,
    -Infinity,
    "1000",
    true,
    {},
    [],
    Symbol("x"),
    10n,
    { valueOf: () => 1000 },
  ];
  for (const value of wrong) {
    assert.doesNotThrow(() => money(value as number));
    assert.equal(money(value as number), "");
  }
  assert.equal(money(0), "£0.00");
  assert.equal(money(1234), "£12.34");
  const huge = money(Number.MAX_SAFE_INTEGER);
  assert.match(huge, /^£\d+\.\d{2}$/);
  assert.doesNotMatch(huge, /NaN|Infinity|undefined/);
});

test("repeated calls give the same answer and leave the date alone", () => {
  const day = new Date(2026, 11, 15, 14, 32, 45, 123);
  const now = new Date(2026, 11, 16, 9, 0, 0);
  const before = day.getTime();
  const runs: Array<() => string> = [
    () => clock(day),
    () => dayMonth(day),
    () => longDay(day),
    () => when(day),
    () => shortDay(day, now),
    () => recentDay(day, now),
    () => ordinal(15),
    () => duration(123_456),
    () => money(1234),
  ];
  for (const run of runs) {
    const first = run();
    assert.ok(first.length > 0);
    assert.equal(run(), first);
  }
  assert.equal(day.getTime(), before);
});

// Fault: an invalid reference date made recentDay show NaN for the year; it now gives the full date.
test("an invalid reference date gives the full date instead of NaN", () => {
  const day = new Date(2026, 11, 15, 14, 32);
  const bad = new Date("not a date");
  assert.equal(shortDay(day, bad), "15th December");
  assert.equal(recentDay(day, bad), "15th December 2026");
  assert.equal(shortDay(day, null as unknown as Date), "15th December");
  assert.equal(recentDay(day, null as unknown as Date), "15th December 2026");
});
