// T70-01: more than one factory. A factory is one folder that holds the contract's parts in
// fixed places; the factories folder (AGNTI_FACTORIES) holds one such folder for each factory.
// This file only turns a factory's name into its three places. It reads folder names and
// nothing else, never follows a link, builds no path from a name it has not checked, and no
// path ever leaves in an answer.
import { lstatSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { changesSetting } from "./changes.ts";
import { inboxSetting } from "./inbox.ts";
import type { FactoryBody, FactoryLoop } from "./status.ts";

/** A factory's name, which is its folder's name: small letters, digits and hyphens. */
export const FACTORY_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** At most this many factories are listed; the rest are only counted. */
export const MAX_FACTORIES = 20;
/** The name of the factory set by the three single settings. */
export const SINGLE_FACTORY = "factory";
/** The fixed places inside one factory's folder, named as the contract names them. */
export const FACTORY_STATUS_FILE = "factory-status.json";
export const FACTORY_INBOX_FOLDER = "inbox";
export const FACTORY_CHANGES_FOLDER = "changes";

export const NO_SUCH_FACTORY = "no such factory";
export const FACTORIES_NOT_ABSOLUTE = "the factories folder path must be absolute";
export const FACTORIES_UNREADABLE = "the factories folder cannot be read";

export interface FactoryOptions {
  factoryFile?: string | null;
  factoryInbox?: string | null;
  factoryChanges?: string | null;
  factories?: string | null;
}

/** Where one factory's parts are. A part that is not set is null. */
export interface FactoryPlaces {
  name: string;
  file: string | null;
  inbox: string | null;
  changes: string | null;
}

export interface FactoryList {
  factories: FactoryPlaces[];
  /** How many more factory folders there are than are listed. */
  more: number;
  /** Why the factories folder could not be used, in plain words; null when it could, or is unset. */
  problem: string | null;
}

export type FactoryPick =
  | { ok: true; places: FactoryPlaces }
  | { ok: false; status: 404; error: string };

/** The factories folder: the option if given, else AGNTI_FACTORIES; null when unset. */
export function factoriesSetting(opts: { factories?: string | null }): string | null {
  const raw = opts.factories !== undefined ? opts.factories : process.env.AGNTI_FACTORIES;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

/** The factory set by the three single settings, or null when none of them is set. */
function singleFactory(opts: FactoryOptions): FactoryPlaces | null {
  const rawFile = opts.factoryFile;
  const file = typeof rawFile === "string" && rawFile.trim() !== "" ? rawFile : null;
  const inbox = inboxSetting(opts);
  const changes = changesSetting(opts);
  if (file === null && inbox === null && changes === null) return null;
  return { name: SINGLE_FACTORY, file, inbox, changes };
}

/**
 * Every factory this server knows: the one from the single settings first, then one for each
 * real folder in the factories folder whose name fits the rule, in name order. A link, a file
 * and a folder with any other kind of name are passed over without a word.
 */
export function listFactories(opts: FactoryOptions): FactoryList {
  const factories: FactoryPlaces[] = [];
  const single = singleFactory(opts);
  if (single !== null) factories.push(single);

  const root = factoriesSetting(opts);
  if (root === null) return { factories, more: 0, problem: null };
  if (!isAbsolute(root)) return { factories, more: 0, problem: FACTORIES_NOT_ABSOLUTE };

  // A trailing slash makes lstat see the link's target, so check the path without one.
  const trimmed = root.replace(/[\\/]+$/, "");
  const folder = trimmed === "" ? root.slice(0, 1) : trimmed;
  let names: string[];
  try {
    const info = lstatSync(folder);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      return { factories, more: 0, problem: FACTORIES_UNREADABLE };
    }
    names = readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && FACTORY_NAME.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return { factories, more: 0, problem: FACTORIES_UNREADABLE };
  }
  // The single settings keep their name: a folder of that name gives way to them.
  if (single !== null) names = names.filter((name) => name !== SINGLE_FACTORY);

  const room = MAX_FACTORIES - factories.length;
  for (const name of names.slice(0, room)) {
    factories.push({
      name,
      file: join(folder, name, FACTORY_STATUS_FILE),
      inbox: join(folder, name, FACTORY_INBOX_FOLDER),
      changes: join(folder, name, FACTORY_CHANGES_FOLDER),
    });
  }
  return { factories, more: Math.max(0, names.length - room), problem: null };
}

/**
 * The places of the factory a request names. With no name it is the first factory, so a request
 * that names none behaves exactly as it did when there was only one. A name is checked against
 * the rule and then looked up in the list: a path is never built from what was sent.
 */
export function factoryPlaces(opts: FactoryOptions, name: string | null): FactoryPick {
  const { factories } = listFactories(opts);
  if (name === null) {
    const first = factories[0] ?? { name: SINGLE_FACTORY, file: null, inbox: null, changes: null };
    return { ok: true, places: first };
  }
  if (!FACTORY_NAME.test(name)) return { ok: false, status: 404, error: NO_SUCH_FACTORY };
  const found = factories.find((factory) => factory.name === name);
  if (found === undefined) return { ok: false, status: 404, error: NO_SUCH_FACTORY };
  return { ok: true, places: found };
}

export type FactorySummary =
  | { on: false }
  | { on: true; problem: string }
  | { on: true; loop: FactoryLoop; updatedAt: string; running: number; waiting: number; needsYou: number };

/** The few things a list of factories shows for each one. */
export function factorySummary(body: FactoryBody): FactorySummary {
  if (!body.on) return { on: false };
  if ("problem" in body) return { on: true, problem: body.problem };
  const status = body.status;
  return {
    on: true,
    loop: status.loop,
    updatedAt: status.updatedAt,
    running: status.running?.length ?? 0,
    waiting: status.waiting?.changes.length ?? 0,
    needsYou: status.needsYou?.length ?? 0,
  };
}
