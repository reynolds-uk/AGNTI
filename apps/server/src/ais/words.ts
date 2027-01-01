// What went wrong with an AI, in words for the owner. What a company's server says to a key is never shown, because it may
// repeat a part of that key. What a company's own tool says is, once the door has taken out what could be private.
import { CHANGE_MOST, READ_MOST } from "../../../../packages/shared/src/ai-use.ts";
import { ModelError } from "../model/client.ts";
import { DoorError } from "./door-client.ts";
import { OverLimit } from "./meter.ts";
import { opensAt } from "./opens.ts";
import { atWhen } from "./use.ts";

const DOOR: Record<string, (name: string) => string> = {
  "signed-out": (n) => `${n} is not signed in. Sign in under Your AIs.`,
  "free-used": (n) => `${n} is not signed in to your plan. It used the small free allowance it gives everybody, and that has run out. Sign in under Your AIs.`,
  limit: (n) => `${n} says a limit has been reached. Try again later, or pick another AI under Your AIs.`,
  "too-much": (n) => `${n} had taken as much of your plan as ${CHANGE_MOST} questions and was not done, so it was stopped. Ask for a smaller change, or part of it.`,
  "read-too-much": (n) => `${n} had taken as much of your plan as ${READ_MOST} questions and had no answer yet, so it was stopped. Ask about a smaller part of the code.`,
  "cannot-read-code": (n) => `${n} can't be kept to the code alone on this computer, so it was shown none of it. Work, New change says why. Pick another AI for this question.`,
  "code-unreadable": () => "The project's code could not be unpacked, or is too large.",
  "no-room": () => "There is not enough room on the disk for the project's code.",
  model: (n) => `${n} does not offer that model on your plan. Pick another under Your AIs.`,
  "needs-model": (n) => `Choose one of the models of your ${n} plan under Your AIs. Without one, its tool would use a free model, and those may keep what you type.`,
  trouble: (n) => `${n}'s company could not be reached, or is too busy just now. That is over soon, most times.`,
  "used-a-tool": (n) => `${n} tried to do something on the computer instead of answering, so it was stopped.`,
  timeout: (n) => `${n} took too long to answer.`,
  empty: (n) => `${n} gave no answer.`,
  "not-installed": (n) => `${n}'s own tool is not installed on this computer.`,
  busy: () => "Several other answers are still being written. Try again in a moment.",
  closed: () => "The part of AGNTI that talks to your subscriptions is not running.",
  lost: (n) => `The part of AGNTI that talks to your subscriptions ended while ${n} was at work. Try again.`,
  "not-set-up": () => "The part of AGNTI that talks to your subscriptions is not set up.",
};

export const UNFINISHED = {
  cut: (name: string): string => `${name} stopped before the end, because the answer was longer than it may write at once. Ask for a shorter one.`,
  held: (name: string): string => `${name}'s own filter held its answer back. Ask in other words, or ask another AI.`,
};

/** Whether a company answers that what was paid for is used up. Some say so where others say that a key is wrong. */
export function usedUp(e: unknown): e is ModelError {
  return e instanceof ModelError && (e.status === 429 || e.status === 402 || (e.status === 403 && /no_providers_available|used up|credit|quota|usage limit/i.test(e.detail)));
}

export function failureWords(e: unknown, name: string, now = new Date()): string {
  if (e instanceof DoorError) {
    // Its company named the time: then that is what there is to know, and its own offer to buy more is left out.
    const opens = e.why === "limit" && e.said !== null ? opensAt(e.said, now) : null;
    if (opens !== null) return `${name}'s limit is reached. It opens ${atWhen(opens, now)}.`;
    const words = (DOOR[e.why] ?? ((n: string) => `${n} could not answer.`))(name);
    // Without its name nobody could say what has to change.
    if (e.why === "used-a-tool" && e.said !== null) return `${words} It reached for "${e.said.replace(/"/g, "'")}".`;
    if (e.why === "not-understood" || (e.why === "failed" && /unknown (configuration field|option|argument|flag)/i.test(e.said ?? ""))) return `${name}'s own program is of a version that this AGNTI does not fit yet, so it answers nothing. That is AGNTI's fault and not yours. Look for a newer AGNTI, and use another AI until then.${e.said === null ? "" : ` It said: "${e.said.replace(/"/g, "'")}"`}`;
    return e.said !== null && (e.why === "limit" || e.why === "failed" || e.why === "model" || e.why === "trouble") ? `${words} It said: "${e.said.replace(/"/g, "'")}"` : words;
  }
  if (e instanceof OverLimit) return e.words;
  if (e instanceof ModelError) {
    if (e.why !== null) return UNFINISHED[e.why](name);
    if (e.kind === "timeout") return `${name} took too long to answer.`;
    if (e.kind === "unreachable") return `${name} could not be reached.`;
    if (e.kind === "bad-reply") return `${name}'s answer could not be read.`;
    if (usedUp(e) && e.status !== 429) return `${name} says that what your plan or credit gives is used up. Try again later, or pick another AI under Your AIs.`;
    if (e.status === 401 || e.status === 403) return `${name} refused the key.`;
    if (e.status === 402) return `${name} says there is no credit left.`;
    if (e.status === 404) return `${name} does not know that model, or the address is wrong.`;
    if (e.status === 429) return `${name} says you have reached its limit, or have no credit. Look at your account there.`;
    if (e.status !== null && e.status >= 500) return `${name} has a problem of its own. Try again later.`;
    return `${name} refused the request.`;
  }
  return `${name} could not answer.`;
}
