type Ymd = { year: number; month: number; day: number };

type Match = { index: number; year: number; month: number; day: number };

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const WEEKDAY_PATTERN = WEEKDAYS.join("|");
const MONTH_PATTERN = MONTHS.join("|");

const RELATIVE_RE = /\b(today|tonight|tomorrow)\b/i;
const PREP_WEEKDAY_RE = new RegExp(
  `\\b(?:by|on)\\s+(${WEEKDAY_PATTERN})\\b`,
  "i",
);
const THIS_WEEKDAY_RE = new RegExp(`\\bthis\\s+(${WEEKDAY_PATTERN})\\b`, "i");
const NEXT_WEEKDAY_RE = new RegExp(`\\bnext\\s+(${WEEKDAY_PATTERN})\\b`, "i");
const DAY_OF_MONTH_RE = /\b(?:by|on)\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b/i;
const DAY_MONTH_RE = new RegExp(
  `\\b(?:by|on)\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\b`,
  "i",
);
const MONTH_DAY_RE = new RegExp(
  `\\b(?:by|on)\\s+(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`,
  "i",
);

function localDate(now: Date, tz: string): Ymd {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  let year = 0;
  let month = 0;
  let day = 0;
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
  }
  return { year, month, day };
}

function utcMs(d: Ymd): number {
  return Date.UTC(d.year, d.month - 1, d.day);
}

function fromUtcMs(ms: number): Ymd {
  const dt = new Date(ms);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function addDays(d: Ymd, days: number): Ymd {
  return fromUtcMs(utcMs(d) + days * 86400000);
}

function weekdayOf(d: Ymd): number {
  return new Date(utcMs(d)).getUTCDay();
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDate(year: number, month: number, day: number): boolean {
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

function iso(d: Ymd): string {
  const year = String(d.year).padStart(4, "0");
  const month = String(d.month).padStart(2, "0");
  const day = String(d.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveWeekday(
  base: Ymd,
  name: string,
  offsetWeeks: number,
): Ymd | null {
  const target = WEEKDAYS.indexOf(name.toLowerCase());
  if (target < 0) return null;
  const today = weekdayOf(base);
  let delta = (target - today + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(base, delta + offsetWeeks * 7);
}

function resolveDayOfMonth(base: Ymd, day: number): Ymd | null {
  if (day < 1 || day > 31) return null;
  let year = base.year;
  let month = base.month;
  if (day < base.day) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  if (!validDate(year, month, day)) return null;
  return { year, month, day };
}

function resolveDate(base: Ymd, day: number, monthIndex: number): Ymd | null {
  if (monthIndex < 0 || monthIndex >= 12 || day < 1 || day > 31) return null;
  const month = monthIndex + 1;
  let year = base.year;
  if (month < base.month || (month === base.month && day < base.day)) {
    year += 1;
  }
  for (let i = 0; i < 8; i++) {
    if (validDate(year + i, month, day)) {
      return { year: year + i, month, day };
    }
  }
  return null;
}

export function dueDate(
  text: string,
  now: Date,
  tz = "Europe/London",
): string | null {
  const base = localDate(now, tz);
  const candidates: Match[] = [];

  const push = (index: number, d: Ymd | null) => {
    if (d) candidates.push({ index, ...d });
  };

  const relative = RELATIVE_RE.exec(text);
  if (relative) {
    const word = relative[1].toLowerCase();
    push(relative.index, word === "tomorrow" ? addDays(base, 1) : base);
  }

  const weekdays: Array<[RegExp, number]> = [
    [PREP_WEEKDAY_RE, 0],
    [THIS_WEEKDAY_RE, 0],
    [NEXT_WEEKDAY_RE, 1],
  ];
  for (const [re, offsetWeeks] of weekdays) {
    const found = re.exec(text);
    if (!found) continue;
    push(found.index, resolveWeekday(base, found[1], offsetWeeks));
  }

  const dayOfMonth = DAY_OF_MONTH_RE.exec(text);
  if (dayOfMonth) {
    push(
      dayOfMonth.index,
      resolveDayOfMonth(base, Number(dayOfMonth[1])),
    );
  }

  const dayMonth = DAY_MONTH_RE.exec(text);
  if (dayMonth) {
    const monthIndex = MONTHS.indexOf(dayMonth[2].toLowerCase());
    push(
      dayMonth.index,
      resolveDate(base, Number(dayMonth[1]), monthIndex),
    );
  }

  const monthDay = MONTH_DAY_RE.exec(text);
  if (monthDay) {
    const monthIndex = MONTHS.indexOf(monthDay[1].toLowerCase());
    push(
      monthDay.index,
      resolveDate(base, Number(monthDay[2]), monthIndex),
    );
  }

  let first: Match | null = null;
  for (const candidate of candidates) {
    if (!first || candidate.index < first.index) first = candidate;
  }
  if (!first) return null;
  return iso({ year: first.year, month: first.month, day: first.day });
}
