// Why a job did not pass, in a reader's words. The checks and the workshop write their reasons for the engine and the log;
// the record keeps those as they are, and only the screen puts them another way. A reason not known here is shown as it is.

const NOT_CHECKABLE = "Its answer did not come back in a form that can be checked.";

const SAYINGS: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/^a claim gives a figure that is not in the file it names: (.+)$/, (m) => `It gives ${m[1]}, and the source it names for that does not say so.`],
  [/^the answer gives a figure that is in none of the files: (.+)$/, (m) => `It gives ${m[1]}, and nothing it read says so.`],
  [/^source (\d+) quote does not appear in its page$/, (m) => `It quotes words that are not in source ${m[1]}.`],
  [/^source (\d+) quote is too short to show anything$/, (m) => `Its quote from source ${m[1]} is too short to show anything.`],
  [/^source (\d+) (?:names a file that was not supplied|has no fetched page for)\b/, (m) => `Its source ${m[1]} is one it was never given.`],
  [/^the words point at \[(\d+)\], and no source has that number$/, (m) => `It points at source ${m[1]}, and there is no source ${m[1]}.`],
  [/^claim cites number (\d+) with no source: /, (m) => `It rests on source ${m[1]}, and there is no source ${m[1]}.`],
  [/^(?:needs you: )?claim has no sources: (.+)$/, (m) => `One of its points has no source: ${m[1]}`],
  [/^(?:needs you: )?source (\d+) is not cited by any claim$/, (m) => `It lists source ${m[1]} and never uses it.`],
  [/^more than one source has (number|url) /, (m) => `Two of its sources have the same ${m[1] === "url" ? "address" : "number"}.`],
  [/^the answer (?:holds no JSON$|is not valid JSON: )/, () => NOT_CHECKABLE],
  [/^\$[^\s:]*: /, () => NOT_CHECKABLE],
  [/^the job ran past its time limit$/, () => "It ran out of time."],
  [/^the engine gave no answer$/, () => "It gave no answer."],
  [/^the engine ended early: /, () => "It stopped before it had finished."],
  [/^the engine failed: engine exited$/, () => "It stopped before it had finished."],
  [/^the engine failed: (.+)$/, (m) => `It could not go on: ${m[1]}`],
  [/^the Record side stopped renewing the lease$/, () => "The two machines lost touch for too long, so the job was ended."],
  [/^the workshop could not be reached\b/, () => "The machine that runs jobs could not be reached."],
  [/^the stop was not verified\b/, () => "It could not be confirmed that everything the job started has stopped."],
];

/** The most reasons said in full. The rest are counted. */
const MOST = 3;

/** One reason, as a sentence without its last full stop where it had none. */
export function plainReason(reason: string): string {
  const line = reason.trim();
  for (const [pattern, say] of SAYINGS) {
    const m = pattern.exec(line);
    if (m !== null) return say(m);
  }
  return line;
}

/** A job's reasons, each said once. */
export function plainReasons(verdict: string | null | undefined): string[] {
  if (typeof verdict !== "string") return [];
  return [...new Set(verdict.split("; ").map(plainReason).filter((line) => line !== ""))];
}

/** All of a job's reasons as one short piece of text, or "" when it gave none. */
export function plainVerdict(verdict: string | null | undefined): string {
  const all = plainReasons(verdict);
  const said = all.slice(0, MOST).map((line) => {
    const start = line.charAt(0).toUpperCase() + line.slice(1);
    return /[.!?]$/.test(start) ? start : `${start}.`;
  });
  const more = all.length - said.length;
  if (more > 0) said.push(more === 1 ? "There is one more reason." : `There are ${more} more reasons.`);
  return said.join(" ");
}
