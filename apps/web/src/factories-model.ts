// T70-02: the list of factories, shaped for the factory picker.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import type { FactoryLoop } from "./factory-model.ts";

/** A factory's name: its folder's name, small letters, digits and hyphens, at most 41. */
export const FACTORY_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** The name of the factory set by the single settings, and the fallback's name. */
export const DEFAULT_FACTORY = "factory";
/** The key under which this device remembers the chosen factory. */
export const FACTORY_CHOICE_KEY = "agnti.factory.chosen.v1";
export const MAX_FACTORIES = 20;

const LOOPS = new Set<FactoryLoop>(["running", "paused", "stopped"]);

export interface FactoryListOff {
  name: string;
  on: false;
}

export interface FactoryListProblem {
  name: string;
  on: true;
  problem: string;
}

export interface FactoryListStatus {
  name: string;
  on: true;
  loop: FactoryLoop;
  updatedAt: string;
  running: number;
  waiting: number;
  needsYou: number;
}

export type FactoryListEntry = FactoryListOff | FactoryListProblem | FactoryListStatus;

export interface FactoriesReply {
  factories: FactoryListEntry[];
  more: number;
  problem: string | null;
}

export interface FactoryChoice {
  name: string;
  line: string;
}

export interface FactoriesView {
  factories: FactoryChoice[];
  chosen: string;
  picker: boolean;
  /** How many more factory folders there are than the list shows. */
  more: number;
  /** Why the factories folder could not be used, in plain words; null when it could. */
  problem: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isProblemText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function parseEntry(value: unknown): FactoryListEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || !FACTORY_NAME.test(value.name)) return null;
  if (typeof value.on !== "boolean") return null;
  if (!value.on) return { name: value.name, on: false };
  if (value.problem !== undefined) {
    if (!isProblemText(value.problem)) return null;
    return { name: value.name, on: true, problem: value.problem };
  }
  if (typeof value.loop !== "string" || !LOOPS.has(value.loop as FactoryLoop)) return null;
  if (typeof value.updatedAt !== "string") return null;
  if (!isCount(value.running) || !isCount(value.waiting) || !isCount(value.needsYou)) return null;
  return {
    name: value.name,
    on: true,
    loop: value.loop as FactoryLoop,
    updatedAt: value.updatedAt,
    running: value.running,
    waiting: value.waiting,
    needsYou: value.needsYou,
  };
}

/** Checks the list reply's shape and drops any extra fields, or gives null. */
export function parseFactoriesReply(value: unknown): FactoriesReply | null {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.factories) || value.factories.length > MAX_FACTORIES) return null;
  if (!isCount(value.more)) return null;
  if (value.problem !== null && !isProblemText(value.problem)) return null;
  const factories: FactoryListEntry[] = [];
  for (const item of value.factories) {
    const entry = parseEntry(item);
    if (entry === null) return null;
    factories.push(entry);
  }
  return { factories, more: value.more, problem: value.problem };
}

/** One plain line for a factory in the picker. */
export function factoryLine(entry: FactoryListEntry): string {
  if (!entry.on) return "Stopped";
  if ("problem" in entry) return entry.problem;
  if (entry.needsYou > 0) return `Needs you: ${entry.needsYou}`;
  if (entry.loop === "stopped") return "Stopped";
  if (entry.running > 0) return `Working: ${entry.running} running`;
  return "Idle";
}

function fallbackChoice(line = "Stopped"): FactoryChoice {
  return { name: DEFAULT_FACTORY, line };
}

/** One quiet line for factories the list could not show, or null when it shows them all. */
export function moreFactoriesWords(more: number): string | null {
  if (!Number.isSafeInteger(more) || more <= 0) return null;
  return more === 1 ? "1 more factory." : `${more} more factories.`;
}

/** The factory chosen on this device, or null when none is kept. */
export function readChosenFactory(store?: DeviceStore | null): string | null {
  const kept = readDeviceItem(FACTORY_CHOICE_KEY, store);
  return typeof kept === "string" && FACTORY_NAME.test(kept) ? kept : null;
}

/** Remember one factory's name on this device, best effort. */
export function rememberChosenFactory(name: string, store?: DeviceStore | null): void {
  if (!FACTORY_NAME.test(name)) return;
  writeDeviceItem(FACTORY_CHOICE_KEY, name, store);
}

export const readFactoryChoice = readChosenFactory;
export const rememberFactoryChoice = rememberChosenFactory;
export const chooseFactory = rememberChosenFactory;

function isDeviceStore(value: unknown): value is DeviceStore {
  return isRecord(value) && typeof value.getItem === "function" && typeof value.setItem === "function";
}

function choicesFromReply(reply: unknown): {
  factories: FactoryChoice[];
  more: number;
  problem: string | null;
} {
  const parsed = parseFactoriesReply(reply);
  if (parsed === null) return { factories: [fallbackChoice()], more: 0, problem: null };
  if (parsed.factories.length === 0) {
    return {
      factories: [fallbackChoice(parsed.problem ?? undefined)],
      more: parsed.more,
      problem: parsed.problem,
    };
  }
  return {
    factories: parsed.factories.map((entry) => ({ name: entry.name, line: factoryLine(entry) })),
    more: parsed.more,
    problem: parsed.problem,
  };
}

/** What the picker shows for a list reply: names, lines, the chosen one and whether to show it. */
export function factoriesView(
  reply: unknown,
  chosenOrStore?: string | null | DeviceStore,
  maybeStore?: DeviceStore | null,
): FactoriesView {
  let chosen: string | null = null;
  let store: DeviceStore | null | undefined = maybeStore;
  if (isDeviceStore(chosenOrStore)) {
    store = chosenOrStore;
  } else if (typeof chosenOrStore === "string") {
    chosen = chosenOrStore;
  }
  const { factories, more, problem } = choicesFromReply(reply);
  const names = factories.map((factory) => factory.name);
  const wanted = chosen ?? readChosenFactory(store);
  const selected = wanted !== null && names.includes(wanted) ? wanted : factories[0]!.name;
  return {
    factories,
    chosen: selected,
    picker: factories.length >= 2,
    more,
    problem,
  };
}

export const factoriesPicker = factoriesView;
export const factoryPicker = factoriesView;
export const factoriesForPicker = factoriesView;
