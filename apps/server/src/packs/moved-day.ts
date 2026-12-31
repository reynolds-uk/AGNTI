// Whether two lines are the same promise with another day: "Review pricing by the 5th of January" and "… by the 7th of January".
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY = "mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?";
/** The words that a day is written with. */
const OF_A_DAY = new RegExp(`^(?:${MONTH}|${WEEKDAY}|\\d{1,2}(?:st|nd|rd|th)?|(?:19|20|21)\\d\\d|['\u2019]\\d\\d|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}([/.-])\\d{1,2}(?:\\1(?:\\d{4}|\\d\\d))?|the|of|by|on|before|due|this|next|today|tonight|tomorrow|end|week|month|year)$`, "i");
const NUMBER = /^\d{1,2}(?:st|nd|rd|th)?$/i;
const LEADS_TO_A_DAY = /^(?:by|on|before|due)$/i;

const wordsIn = (text: string): string[] => text.trim().split(/\s+/).map((word) => word.replace(/^[(["]+|[.,;:!?)\]"]+$/g, "")).filter((word) => word !== "");

/** Up to the first word of a day: two lines that differ only in their day begin alike. */
export function startOf(text: string): string {
  const words = wordsIn(text), first = words.findIndex((word) => OF_A_DAY.test(word));
  return (first === -1 ? words : words.slice(0, first)).join(" ").toLowerCase();
}

/** One day and nothing that is counted: in "Order 5 boxes by the 6th" the 5 is no day. */
function isADay(words: readonly string[]): boolean {
  return words.length > 0 && words.every((word) => OF_A_DAY.test(word)) && words.filter((word) => NUMBER.test(word)).length <= 1
    && !words.some((word, at) => NUMBER.test(word) && LEADS_TO_A_DAY.test(words[at + 1] ?? ""));
}

export function onlyTheDay(before: string, after: string): boolean {
  const a = wordsIn(before), b = wordsIn(after);
  const alike = (x: string | undefined, y: string | undefined) => x !== undefined && x.toLowerCase() === y?.toLowerCase();
  let start = 0;
  while (start < a.length && alike(a[start], b[start])) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && alike(a.at(-1 - end), b.at(-1 - end))) end++;
  return isADay(a.slice(start, a.length - end)) && isADay(b.slice(start, b.length - end));
}
