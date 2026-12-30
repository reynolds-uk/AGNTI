// What went wrong with an AI, in words for the owner. What a company's server says to a key is never shown, because it may
// repeat a part of that key. What a company's own tool says is, once the door has taken out what could be private.
import { ModelError } from "../model/client.ts";
import { DoorError } from "./door-client.ts";
import { OverLimit } from "./meter.ts";

const DOOR: Record<string, (name: string) => string> = {
  "signed-out": (n) => `${n} is not signed in. Sign in under Your AIs.`,
  "free-used": (n) => `${n} is not signed in to your plan. It used the small free allowance it gives everybody, and that has run out. Sign in under Your AIs.`,
  limit: (n) => `${n} says a limit has been reached. Try again later, or pick another AI under Your AIs.`,
  model: (n) => `${n} does not offer that model on your plan. Pick another under Your AIs.`,
  "needs-model": (n) => `Choose one of the models of your ${n} plan under Your AIs. Without one, its tool would use a free model, and those may keep what you type.`,
  "used-a-tool": (n) => `${n} tried to do something on the computer instead of answering, so it was stopped.`,
  timeout: (n) => `${n} took too long to answer.`,
  empty: (n) => `${n} gave no answer.`,
  "not-installed": (n) => `${n}'s own tool is not installed on this computer.`,
  busy: () => "Two other answers are still being written. Try again in a moment.",
  closed: () => "The part of AGNTI that talks to your subscriptions is not running.",
  "not-set-up": () => "The part of AGNTI that talks to your subscriptions is not set up.",
};

export const UNFINISHED = {
  cut: (name: string): string => `${name} stopped before the end, because the answer was longer than it may write at once. Ask for a shorter one.`,
  held: (name: string): string => `${name}'s own filter held its answer back. Ask in other words, or ask another AI.`,
};

export function failureWords(e: unknown, name: string): string {
  if (e instanceof DoorError) {
    const words = (DOOR[e.why] ?? ((n: string) => `${n} could not answer.`))(name);
    return e.said !== null && (e.why === "limit" || e.why === "failed" || e.why === "model") ? `${words} It said: "${e.said.replace(/"/g, "'")}"` : words;
  }
  if (e instanceof OverLimit) return e.words;
  if (e instanceof ModelError) {
    if (e.why !== null) return UNFINISHED[e.why](name);
    if (e.kind === "timeout") return `${name} took too long to answer.`;
    if (e.kind === "unreachable") return `${name} could not be reached.`;
    if (e.kind === "bad-reply") return `${name}'s answer could not be read.`;
    if (e.status === 401 || e.status === 403) return `${name} refused the key.`;
    if (e.status === 402) return `${name} says there is no credit left.`;
    if (e.status === 404) return `${name} does not know that model, or the address is wrong.`;
    if (e.status === 429) return `${name} says you have reached its limit, or have no credit. Look at your account there.`;
    if (e.status !== null && e.status >= 500) return `${name} has a problem of its own. Try again later.`;
    return `${name} refused the request.`;
  }
  return `${name} could not answer.`;
}
