// When a job runs by itself: once, the next time it is that late, or every day, on weekdays, once a week or once a month, at a time on this computer's own clock.
export const EVERY = ["once", "day", "weekday", "week", "month"] as const;
export interface StandingRule {
  every: (typeof EVERY)[number];
  /** 0 is Sunday for a week; 1 to 28 for a month, so that every month has it. Null for the others. */
  day: number | null;
  hour: number; minute: number;
}

const whole = (v: unknown, from: number, to: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= from && v <= to;

export function readRule(v: { every?: unknown; day?: unknown; hour?: unknown; minute?: unknown }): StandingRule | string {
  if (!EVERY.includes(v.every as StandingRule["every"])) return "Choose how often it runs.";
  const every = v.every as StandingRule["every"];
  if (!whole(v.hour, 0, 23) || !whole(v.minute, 0, 59)) return "Choose the time it runs.";
  if (every === "week" && !whole(v.day, 0, 6)) return "Choose the day of the week.";
  if (every === "month" && !whole(v.day, 1, 28)) return "Choose a day from the 1st to the 28th.";
  return { every, day: every === "week" || every === "month" ? (v.day as number) : null, hour: v.hour, minute: v.minute };
}

/** The first time after `after`. A time that the clocks skip in spring is taken an hour later. */
export function nextTime(rule: StandingRule, after: Date): Date {
  for (let i = 0; i <= 32; i++) {
    const at = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i, rule.hour, rule.minute);
    const weekday = at.getDay();
    const fits = rule.every === "day" || rule.every === "once" || (rule.every === "weekday" ? weekday > 0 && weekday < 6 : rule.every === "week" ? weekday === rule.day : at.getDate() === rule.day);
    if (fits && at.getTime() > after.getTime()) return at;
  }
  throw new Error("a rule that never comes round");
}

const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** "Every Monday at 07:00", "On the 1st of each month at 08:30" */
export function ruleWords(r: StandingRule): string {
  const time = `${String(r.hour).padStart(2, "0")}:${String(r.minute).padStart(2, "0")}`;
  if (r.every === "once") return `Once, at ${time}`;
  const when = r.every === "day" ? "Every day" : r.every === "weekday" ? "Every weekday" : r.every === "week" ? `Every ${WEEK[r.day ?? 0]}` : `On the ${ordinal(r.day ?? 1)} of each month`;
  return `${when} at ${time}`;
}
