// One quiet row on Today when the factory needs the owner or has run out of work.
import { countWords } from "./count-words.ts";
import { parseFactoriesReply } from "./factories-model.ts";
import type { FactoriesReply, FactoryListEntry } from "./factories-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import {
  FACTORY_OUT_OF_WORK_WORDS,
  idleSinceDetail,
  needsFromReply,
  needsYouTodayWords,
  parseIdleSince,
} from "./factory-needs-model.ts";
import { FACTORY_PATH } from "./route-model.ts";

export const TODAY_FACTORY_GROUP = "Factory";

export interface TodayFactoryRow {
  key: "factory";
  title: string;
  detail?: string;
  address: string;
  /** The factory the row names when more than one factory is set up. */
  factory?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failedTasksWords(count: number): string {
  return `${countWords(count, "task", "tasks")} failed`;
}

type FactoryFlag =
  | { name: string; kind: "needs"; count: number }
  | { name: string; kind: "stopped" }
  | { name: string; kind: "problem"; problem: string };

function flagFor(entry: FactoryListEntry): FactoryFlag | null {
  if (!entry.on) return { name: entry.name, kind: "stopped" };
  if ("problem" in entry) return { name: entry.name, kind: "problem", problem: entry.problem };
  if (entry.needsYou > 0) return { name: entry.name, kind: "needs", count: entry.needsYou };
  if (entry.loop === "stopped") return { name: entry.name, kind: "stopped" };
  return null;
}

function flagLine(flag: FactoryFlag): string {
  switch (flag.kind) {
    case "needs":
      return `${flag.name} needs you: ${failedTasksWords(flag.count)}`;
    case "stopped":
      return `${flag.name} has stopped`;
    case "problem":
      return `${flag.name} needs a look: ${flag.problem}`;
  }
}

function namedFlagRow(flag: FactoryFlag): TodayFactoryRow {
  switch (flag.kind) {
    case "needs":
      return {
        key: "factory",
        title: `${flag.name} needs you`,
        detail: failedTasksWords(flag.count),
        address: FACTORY_PATH,
        factory: flag.name,
      };
    case "stopped":
      return {
        key: "factory",
        title: `${flag.name} has stopped`,
        address: FACTORY_PATH,
        factory: flag.name,
      };
    case "problem":
      return {
        key: "factory",
        title: `${flag.name} needs a look`,
        detail: flag.problem,
        address: FACTORY_PATH,
        factory: flag.name,
      };
  }
}

/** The row Today shows for a list of factories, or nothing when they are all quiet. */
export function todayFactoriesRow(reply: unknown): TodayFactoryRow | null {
  const parsed: FactoriesReply | null = parseFactoriesReply(reply);
  if (parsed === null) return null;
  const flagged: FactoryFlag[] = [];
  for (const entry of parsed.factories) {
    const flag = flagFor(entry);
    if (flag !== null) flagged.push(flag);
  }
  if (flagged.length === 0) return null;
  const first = flagged[0]!;
  if (flagged.length === 1 && parsed.factories.length === 1) {
    if (first.kind === "needs") {
      return { key: "factory", title: needsYouTodayWords(first.count), address: FACTORY_PATH };
    }
    if (first.kind === "stopped") return null;
    return namedFlagRow(first);
  }
  if (flagged.length === 1) return namedFlagRow(first);
  return {
    key: "factory",
    title: `${flagged.length} factories need a look`,
    detail: flagLine(first),
    address: FACTORY_PATH,
    factory: first.name,
  };
}

/** The row Today shows for a factory reply or a list of factories, or nothing when there is nothing to say. */
export function todayFactoryRow(reply: FactoryReply | FactoriesReply | null): TodayFactoryRow | null {
  if (isRecord(reply) && "factories" in reply) return todayFactoriesRow(reply);
  const single = reply as FactoryReply | null;
  const view = needsFromReply(single);
  if (view === null) return null;
  if (view.rows.length > 0) {
    return {
      key: "factory",
      title: needsYouTodayWords(view.rows.length),
      address: FACTORY_PATH,
    };
  }
  if (single === null || single.on !== true || !("status" in single)) return null;
  const idleSince = parseIdleSince(single.status.idleSince);
  if (idleSince === null) return null;
  return {
    key: "factory",
    title: FACTORY_OUT_OF_WORK_WORDS,
    detail: idleSinceDetail(idleSince),
    address: FACTORY_PATH,
  };
}

export const factoryTodayRow = todayFactoryRow;
export const todayFactoryListRow = todayFactoriesRow;
export const factoriesTodayRow = todayFactoriesRow;
