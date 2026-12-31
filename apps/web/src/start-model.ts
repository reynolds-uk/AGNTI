// The first set-up: who answers, what it may read, what the owner runs, and what comes next. No React here.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import type { Ai, Ais } from "./ais-api.ts";
import { aiState, aiUsable, offersSignIn, triedWords } from "./ais-model.ts";

export const START_PATH = "/start";
export const START_TITLE = "Set up AGNTI";
export type StartStep = "who" | "read" | "what" | "next";

/** Every step there can be. The bar at the top shows all of them from the start, so that it never grows under somebody's eyes. */
export const ALL_STEPS: readonly StartStep[] = ["who", "read", "what", "next"];
/** The steps for this owner. An AI on the owner's own computer reads the notes anyway, so nothing is asked about it. */
export function startSteps(chosen: Pick<Ai, "kind"> | null): StartStep[] {
  return chosen !== null && chosen.kind !== "local" ? ["who", "read", "what", "next"] : ["who", "what", "next"];
}
export const chosenAi = (ais: Ais | null): Ai | null => { const ai = ais?.ais.find((a) => a.id === ais.chat) ?? null; return ai !== null && aiUsable(ai) ? ai : null; };

/** What works already first, then the rest in the order they came: the plans, one on the owner's own computer, and those with a key. */
export const inOrder = (ais: readonly Ai[]): Ai[] => [...ais].sort((a, b) => Number(aiUsable(b)) - Number(aiUsable(a)) || Number(a.kind !== "tool") - Number(b.kind !== "tool"));

/** Whether it is connected: it can be asked, and nothing says that it does not answer. */
export const isConnected = (ai: Ai): boolean => aiUsable(ai) && ai.state !== "failing" && !(ai.state === "untried" && offersSignIn(ai));

export const readyTitle = (n: number): string => (n === 1 ? "Ready" : "Ready. Which one answers you?");
export const moreTitle = (ready: number): string => (ready === 0 ? "Connect one, or several" : "Connect more, as many as you like");
/** Under one that is connected: what AGNTI knows of it, and not what it hopes. */
export function readyLine(ai: Ai, trying: boolean): { words: string; bad: boolean } {
  if (trying) return { words: "Asking it one word, to see that it answers", bad: false };
  if (ai.resting !== undefined) return { words: aiState(ai).words, bad: false };
  if (ai.state === "failing") return { words: "It did not answer", bad: true };
  if (ai.kind === "local") return { words: ai.model === null ? "On your own computer" : `${ai.model}, on your own computer`, bad: false };
  if (ai.state === "ready" && ai.tried?.ok === true) return { words: triedWords(ai.tried).replace(/\.$/, ""), bad: false };
  return { words: ai.billed === "use" ? "Connected. Billed for each use" : ai.kind === "tool" ? "Signed in already, on the computer AGNTI runs on" : "Connected", bad: false };
}

/** Under each one that is not connected yet: what AGNTI found, or what it takes, in the owner's terms. */
export function startAiLine(ai: Ai): string {
  const program = ai.program ?? "Its program";
  if (ai.installing === true) return ai.kind === "local" ? "Being set up" : "Installing";
  if (ai.kind === "local") {
    if (ai.state !== "off") return "Free, and nothing leaves the computer AGNTI runs on";
    return ai.found === "models" ? `Free. ${program} is running here: choose one of its models` : ai.found === "no-model" ? `Free. ${program} is running here, and needs a model`
      : ai.found === "closed" ? `Free. ${program} is on this computer, and closed` : "Free and private. Not set up on this computer yet";
  }
  if (ai.state === "failing") return "It did not answer";
  if (ai.kind === "key") return aiState(ai).words;
  if (ai.state === "sign-in") return "Its program is here. Sign in with the plan you pay for";
  if (ai.state === "needs-model") return "Signed in. Choose a model";
  return "Uses the plan you already pay for";
}
/** What the press beside it does. */
export function connectWord(ai: Ai): string {
  if (ai.kind === "local") return ai.found === "models" ? "Choose" : "Set up";
  if (ai.kind === "key" || ai.state === "failing") return "Look";
  return ai.state === "sign-in" || (ai.state === "untried" && offersSignIn(ai)) ? "Sign in" : ai.state === "needs-model" ? "Choose" : "Connect";
}
/** The way there for a company's AI. */
export function connectSteps(ai: Ai, trying: boolean): { words: string; done: boolean; now: boolean }[] {
  const names = ["Its program", "Sign in", ...(ai.needsModel === true ? ["A model"] : []), "One word, to check"];
  const at = trying || aiUsable(ai) ? names.length - 1 : ai.state === "sign-in" ? 1 : ai.state === "needs-model" ? 2 : 0;
  return names.map((words, i) => ({ words, done: i < at, now: i === at }));
}

export const MOST_NAMES = 30;
/** Names as they were typed or pasted, one on a line, without the marks of a list and without any that is there already. */
export function namesTyped(text: string, there: readonly string[] = []): string[] {
  const seen = new Set(there.map((n) => n.trim().toLowerCase()));
  const out: string[] = [];
  for (const line of text.split(/\r?\n|;/)) {
    const name = line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/[,.]$/, "").slice(0, 80).trim();
    if (name === "" || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out.slice(0, MOST_NAMES);
}
export const addNames = (n: number): string => (n === 0 ? "Go on" : n === 1 ? "Add it, and go on" : `Add all ${n}, and go on`);

const KEPT = "agnti.start.v1";
/** Shown by itself once on a device, and only over a record that holds nothing yet. */
export const startSeen = (store?: DeviceStore | null): boolean => readDeviceItem(KEPT, store) !== null;
export const rememberStart = (store?: DeviceStore | null): void => { writeDeviceItem(KEPT, "seen", store); };
