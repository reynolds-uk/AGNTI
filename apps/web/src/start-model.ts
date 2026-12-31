// The first set-up: who answers, what it may read, what the owner runs, and what comes next. No React here.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import type { Ai, Ais } from "./ais-api.ts";
import { aiState, aiUsable } from "./ais-model.ts";

export const START_PATH = "/start";
export const START_TITLE = "Set up AGNTI";
export type StartStep = "who" | "read" | "what" | "next";

/** The steps for this owner. An AI on the owner's own computer reads the notes anyway, so nothing is asked about it. */
export function startSteps(chosen: Pick<Ai, "kind"> | null): StartStep[] {
  return chosen !== null && chosen.kind !== "local" ? ["who", "read", "what", "next"] : ["who", "what", "next"];
}
export const chosenAi = (ais: Ais | null): Ai | null => { const ai = ais?.ais.find((a) => a.id === ais.chat) ?? null; return ai !== null && aiUsable(ai) ? ai : null; };

/** What works already first, then the rest in the order they came: the plans, one on the owner's own computer, and those with a key. */
export const inOrder = (ais: readonly Ai[]): Ai[] => [...ais].sort((a, b) => Number(aiUsable(b)) - Number(aiUsable(a)) || Number(a.kind !== "tool") - Number(b.kind !== "tool"));

/** Under each AI in the first list: what it takes, in the owner's terms. */
export function startAiLine(ai: Ai): string {
  if (ai.kind === "local") return ai.state === "off" ? "Free, on the computer AGNTI runs on. It needs a model first" : "Free, and nothing leaves the computer AGNTI runs on";
  if (ai.installing === true) return "Installing";
  if (aiUsable(ai) || ai.state === "needs-model") return ai.billed === "use" ? "Billed for each use" : aiState(ai).words === "Choose a model" ? "Signed in. Choose a model" : "Connected";
  return ai.kind === "tool" ? "Uses the plan you already pay for" : aiState(ai).words;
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
