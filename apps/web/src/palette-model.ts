// The command palette's commands, ranking, rows and keys. No React here, so the rules can be tested on their own.
import type { Tab } from "./frame-model.ts";
import { api } from "./api.ts";
import type { FactoryChoice } from "./factories-model.ts";
import { lifeWords } from "./projects-model.ts";
import type { Setting } from "./system-model.ts";
import { JOB_DETAIL_TITLE, JOB_NEEDS_YOU_LINE } from "./job-detail-model.ts";
import { settingCanChangeHere, settingTitle } from "./system-settings-model.ts";
import { SYSTEM_SECTION_TITLES } from "./system-hub-model.ts";
import type { SystemDoorKey, SystemSection } from "./system-hub-model.ts";

export type PaletteCommandId =
  | "today"
  | "chat"
  | "projects"
  | "work"
  | "new-job"
  | "search"
  | "account"
  | "marked-wrong"
  | "system"
  | `system-${SystemDoorKey}`
  | "factory"
  | `factory-${string}`
  | `project-${string}`
  | `job-${string}`
  | "needs-you-more"
  | "shortcuts"
  | "gallery"
  | "add-note";

export type PaletteAction =
  | { type: "tab"; tab: Tab }
  | { type: "new-job" }
  | { type: "search"; query: string }
  | { type: "account" }
  | { type: "marked-wrong" }
  | { type: "system"; section?: SystemDoorKey }
  | { type: "setting"; name: string }
  | { type: "factory"; name?: string }
  | { type: "project"; id: number }
  | { type: "job"; id: string }
  | { type: "shortcuts" }
  | { type: "gallery" }
  | { type: "capture" };

export interface PaletteCommand {
  id: PaletteCommandId;
  label: string;
  detail: string;
  keywords: readonly string[];
  action: PaletteAction;
}

const SYSTEM_PAGE_KEYWORDS: Record<SystemDoorKey, readonly string[]> = {
  setup: [
    "set-up checklist", "setup", "set up", "checklist", "get started", "start here",
    "first steps", "onboarding", "system setup", "system",
  ],
  settings: [
    "settings", "setting", "system settings", "config", "configuration", "configure",
    "variables", "variable", "options", "preferences", "change", "controls", "values", "system",
  ],
  health: [
    "status", "system status", "health", "health check", "diagnostics", "diagnostic",
    "is it working", "working", "needs a look", "attention", "problems", "system",
  ],
  workers: [
    "workers", "worker", "system workers", "machines", "machine", "connected",
    "reachable", "running", "models", "engines", "system",
  ],
  parts: [
    "how this is put together", "how it is put together", "parts", "system parts",
    "put together", "pieces", "piece", "components", "component", "services", "service",
    "architecture", "built from", "system",
  ],
};

const SYSTEM_PAGE_SECTIONS = (Object.keys(SYSTEM_SECTION_TITLES) as SystemSection[])
  .filter((section): section is SystemDoorKey => section !== "overview");

/** One command for each page of System, named as its door on the overview. */
export const PALETTE_SYSTEM_PAGE_COMMANDS: readonly PaletteCommand[] = SYSTEM_PAGE_SECTIONS.map((section) => ({
  id: `system-${section}`,
  label: SYSTEM_SECTION_TITLES[section],
  detail: "System",
  keywords: SYSTEM_PAGE_KEYWORDS[section],
  action: { type: "system", section },
}));

export const PALETTE_COMMANDS: readonly PaletteCommand[] = [
  {
    id: "today",
    label: "Today",
    detail: "Screen",
    keywords: ["today", "go to today", "home", "brief", "now", "day", "agenda", "overdue"],
    action: { type: "tab", tab: "today" },
  },
  {
    id: "chat",
    label: "Chat",
    detail: "Screen",
    keywords: ["chat", "go to chat", "ask", "message", "messages", "conversation", "talk", "question"],
    action: { type: "tab", tab: "chat" },
  },
  {
    id: "projects",
    label: "Projects",
    detail: "Screen",
    keywords: ["projects", "project", "go to projects", "packs", "folders", "folder", "notes", "knowledge"],
    action: { type: "tab", tab: "projects" },
  },
  {
    id: "work",
    label: "Work",
    detail: "Screen",
    keywords: ["work", "go to work", "jobs", "job", "tasks", "approvals", "running", "schedules", "schedule"],
    action: { type: "tab", tab: "work" },
  },
  {
    id: "new-job",
    label: "New job",
    detail: "Start a job",
    keywords: ["new job", "start a job", "start job", "job", "create", "run", "task", "hire", "research", "build"],
    action: { type: "new-job" },
  },
  {
    id: "search",
    label: "Search",
    detail: "Find in your record",
    keywords: ["search", "find", "find in your record", "record", "look up", "lookup", "query"],
    action: { type: "search", query: "" },
  },
  {
    id: "account",
    label: "Account",
    detail: "Settings and theme",
    keywords: ["account", "open account", "settings", "setting", "theme", "light", "dark", "profile", "sign out", "face id", "passkey", "preferences"],
    action: { type: "account" },
  },
  {
    id: "marked-wrong",
    label: "Marked wrong",
    detail: "What you said was wrong",
    keywords: ["marked wrong", "wrong", "this was wrong", "feedback", "settled", "settle", "notes"],
    action: { type: "marked-wrong" },
  },
  {
    id: "system",
    label: "System",
    detail: "Status and settings",
    keywords: ["system", "open system", "status", "settings", "setting", "health", "workers", "worker", "model", "models", "checks"],
    action: { type: "system" },
  },
  ...PALETTE_SYSTEM_PAGE_COMMANDS,
  {
    id: "shortcuts",
    label: "Shortcuts",
    detail: "Keyboard shortcuts",
    keywords: ["shortcuts", "shortcut", "keyboard shortcuts", "keyboard", "keys", "key", "help", "cheat sheet"],
    action: { type: "shortcuts" },
  },
  {
    id: "gallery",
    label: "Gallery",
    detail: "Every screen's states",
    keywords: ["gallery", "design", "screens", "states", "components", "showcase", "preview"],
    action: { type: "gallery" },
  },
];

/** Open the factory, shown only when a factory status file is set up. */
export const PALETTE_FACTORY_COMMAND: PaletteCommand = {
  id: "factory",
  label: "Open the factory",
  detail: "What the factory is building",
  keywords: [
    "factory", "open the factory", "being built", "what's being built",
    "build", "building", "loop", "queue",
  ],
  action: { type: "factory" },
};

export type PaletteSetting = Pick<Setting, "name" | "label" | "livesIn" | "editable">;

export interface PaletteOptions {
  /** True when the factory status is set up, so its row shows in the account sheet. */
  factory?: boolean;
  /** The factories the palette may offer by name, loaded once when the palette opens. */
  factories?: readonly FactoryChoice[];
  /** The projects the palette may offer by name, loaded once when the palette opens. */
  projects?: readonly PaletteProject[];
  /** The jobs waiting for an answer, loaded once when the palette opens. */
  needsYou?: readonly PaletteNeedsYouJob[];
  /** Another name for the jobs waiting for an answer. */
  jobs?: readonly PaletteNeedsYouJob[];
  /** The settings the palette may offer by name, loaded once while the app is open. */
  settings?: readonly PaletteSetting[];
}

export const PALETTE_SETTING_MIN = 3;
export const PALETTE_SETTING_MAX = 5;
export const PALETTE_SETTING_DETAIL = "Setting";
export const PALETTE_FACTORY_MAX = 8;
export const PALETTE_PROJECT_MAX = 8;
export const PALETTE_NEEDS_YOU_MAX = 3;
export const PALETTE_NEEDS_YOU_PREFIX = "Needs you: ";
export const PALETTE_NEEDS_YOU_TITLE = JOB_DETAIL_TITLE;
export const PALETTE_NEEDS_YOU_DETAIL = JOB_NEEDS_YOU_LINE;
export const PALETTE_NEEDS_YOU_MORE_DETAIL = "Open Work";

export interface PaletteProject {
  id: number;
  name: string;
  life: "work" | "personal";
}

export interface PaletteNeedsYouJob {
  id: string;
  title: string;
}

export type PaletteJob = PaletteNeedsYouJob;
export type PaletteNeedsYou = PaletteNeedsYouJob;
export type PaletteWaitingJob = PaletteNeedsYouJob;

function factoriesIn(options?: PaletteOptions | boolean): readonly FactoryChoice[] {
  if (typeof options !== "object" || options === null) return [];
  return Array.isArray(options.factories) ? options.factories : [];
}

function projectsIn(options?: PaletteOptions | boolean): readonly PaletteProject[] {
  if (typeof options !== "object" || options === null) return [];
  return Array.isArray(options.projects) ? options.projects : [];
}

function settingsIn(options?: PaletteOptions | boolean): readonly PaletteSetting[] {
  if (typeof options !== "object" || options === null) return [];
  return Array.isArray(options.settings) ? options.settings : [];
}

function needsYouIn(options?: PaletteOptions | boolean): readonly PaletteNeedsYouJob[] {
  if (typeof options !== "object" || options === null) return [];
  const list = options.needsYou ?? options.jobs;
  return Array.isArray(list) ? list : [];
}

/** True once the typed text is long enough to look for settings by name. */
export function paletteNeedsSettings(query: string): boolean {
  return Array.from(normalizeQuery(query)).length >= PALETTE_SETTING_MIN;
}

/** Settings whose plain or variable name holds the typed text, changeable ones first, at most five. */
export function filterPaletteSettings<T extends PaletteSetting>(
  settings: readonly T[] | null | undefined,
  query: string,
): T[] {
  const normalized = normalizeQuery(query);
  if (Array.from(normalized).length < PALETTE_SETTING_MIN) return [];
  if (!Array.isArray(settings)) return [];
  const needle = normalized.toLowerCase();
  const matches: T[] = [];
  for (const setting of settings) {
    if (typeof setting !== "object" || setting === null) continue;
    if (typeof setting.name !== "string" || setting.name === "") continue;
    const plain = settingTitle(setting);
    if (plain.toLowerCase().includes(needle) || setting.name.toLowerCase().includes(needle)) {
      matches.push(setting);
    }
  }
  const changeHere = matches.filter((setting) => settingCanChangeHere(setting));
  const elsewhere = matches.filter((setting) => !settingCanChangeHere(setting));
  return [...changeHere, ...elsewhere].slice(0, PALETTE_SETTING_MAX);
}

/** One palette row for each matching setting: its name and nothing about its value. */
export function paletteSettingRows(
  query: string,
  settings?: readonly PaletteSetting[],
): PaletteRow[] {
  return filterPaletteSettings(settings, query).map((setting) => ({
    id: `setting-${setting.name}`,
    label: settingTitle(setting),
    detail: PALETTE_SETTING_DETAIL,
    action: { type: "setting", name: setting.name },
  }));
}

function factoryAvailable(options: PaletteOptions | boolean | undefined): boolean {
  return options === true || (typeof options === "object" && options !== null && options.factory === true);
}

/** One command for each factory when there are several: its name as written and its one plain line. */
export function paletteFactoryCommands(
  factories?: readonly FactoryChoice[] | null,
): PaletteCommand[] {
  if (!Array.isArray(factories) || factories.length < 2) return [];
  const commands: PaletteCommand[] = [];
  const seen = new Set<string>();
  for (const factory of factories.slice(0, PALETTE_FACTORY_MAX)) {
    if (typeof factory !== "object" || factory === null) continue;
    if (typeof factory.name !== "string" || factory.name === "") continue;
    if (typeof factory.line !== "string" || factory.line === "") continue;
    if (seen.has(factory.name)) continue;
    seen.add(factory.name);
    commands.push({
      id: `factory-${factory.name}`,
      label: `Factory: ${factory.name}`,
      detail: factory.line,
      keywords: [
        factory.name, "factory", "open factory", "open the factory",
        "switch factory", "go to factory",
      ],
      action: { type: "factory", name: factory.name },
    });
  }
  return commands;
}

function usableProject(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const project = value as { id?: unknown; name?: unknown };
  if (typeof project.id !== "number" || !Number.isFinite(project.id) || project.id < 1) return false;
  if (typeof project.name !== "string" || project.name.trim() === "") return false;
  return true;
}

function listedProjects(projects?: readonly PaletteProject[] | null): PaletteProject[] {
  if (!Array.isArray(projects)) return [];
  const out: PaletteProject[] = [];
  const seen = new Set<number>();
  for (const project of projects) {
    if (!usableProject(project)) continue;
    const id = Math.trunc(project.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: project.name,
      life: project.life === "personal" ? "personal" : "work",
    });
    if (out.length >= PALETTE_PROJECT_MAX) break;
  }
  return out;
}

/** Projects whose name holds the typed text, without regard to capitals, at most eight. */
export function filterPaletteProjects<T extends PaletteProject>(
  projects: readonly T[] | null | undefined,
  query: string,
): T[] {
  if (!Array.isArray(projects)) return [];
  const normalized = normalizeQuery(query);
  if (normalized === "") return [];
  const needle = normalized.toLowerCase();
  const tokens = [...new Set(wordsOf(normalized))];
  const matches: T[] = [];
  const seen = new Set<number>();
  for (const project of projects) {
    if (!usableProject(project)) continue;
    if (seen.has(project.id)) continue;
    const plain = project.name.trim().replace(/\s+/g, " ");
    const haystack = plain.toLowerCase();
    const words = wordsOf(plain).join(" ");
    const matched = haystack.includes(needle)
      || (tokens.length > 0 && tokens.every((token) => words.includes(token)));
    if (!matched) continue;
    seen.add(project.id);
    matches.push(project);
    if (matches.length >= PALETTE_PROJECT_MAX) break;
  }
  return matches;
}

/** One command for each matching project: its name as written and whether it is Work or Personal. */
export function paletteProjectCommands(
  projects?: readonly PaletteProject[] | null,
  query?: string,
): PaletteCommand[] {
  const chosen = query === undefined
    ? listedProjects(projects)
    : filterPaletteProjects(projects, query);
  return chosen.map((project) => ({
    id: `project-${project.id}`,
    label: `Project: ${project.name}`,
    detail: lifeWords(project.life),
    keywords: [
      project.name, "project", "open project", "go to project", "projects",
    ],
    action: { type: "project", id: project.id },
  }));
}

export interface PaletteProjectsLoader {
  load: () => Promise<readonly PaletteProject[]>;
}

function projectsFromReply(reply: unknown): PaletteProject[] {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return [];
  const list = (reply as { projects?: unknown }).projects;
  if (!Array.isArray(list)) return [];
  return listedProjects(list as readonly PaletteProject[]);
}

/** One loader asks for the projects once, keeps them while the app is open and never reports an error. */
export function paletteProjectsLoader(
  read: () => Promise<unknown> = () => api.projects(),
): PaletteProjectsLoader {
  let outcome: readonly PaletteProject[] | null = null;
  let inFlight: Promise<readonly PaletteProject[]> | null = null;
  const empty: readonly PaletteProject[] = [];
  const load = (): Promise<readonly PaletteProject[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        outcome = projectsFromReply(reply);
        return outcome;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}

function titleOfJob(job: unknown): string | null {
  if (typeof job !== "object" || job === null || Array.isArray(job)) return null;
  const record = job as { id?: unknown; title?: unknown };
  if (typeof record.id !== "string" || record.id === "") return null;
  if (typeof record.title !== "string") return null;
  return record.title.trim() === "" ? PALETTE_NEEDS_YOU_TITLE : record.title;
}

function listedNeedsYou(jobs?: readonly PaletteNeedsYouJob[] | null): PaletteNeedsYouJob[] {
  if (!Array.isArray(jobs)) return [];
  const out: PaletteNeedsYouJob[] = [];
  const seen = new Set<string>();
  for (const job of jobs) {
    const title = titleOfJob(job);
    if (title === null || typeof job !== "object" || job === null) continue;
    const id = (job as PaletteNeedsYouJob).id;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title });
  }
  return out;
}

/** One command for each job waiting for an answer, then a line for any more that open Work. */
export function paletteNeedsYouCommands(
  jobs?: readonly PaletteNeedsYouJob[] | null,
): PaletteCommand[] {
  const listed = listedNeedsYou(jobs);
  if (listed.length === 0) return [];
  const commands: PaletteCommand[] = listed.slice(0, PALETTE_NEEDS_YOU_MAX).map((job) => {
    const shown = titleOfJob(job) ?? PALETTE_NEEDS_YOU_TITLE;
    return {
      id: `job-${job.id}`,
      label: `${PALETTE_NEEDS_YOU_PREFIX}${shown}`,
      detail: PALETTE_NEEDS_YOU_DETAIL,
      keywords: [
        shown, job.title, "needs you", "needs-you", "answer", "approve", "waiting",
        "job", "open job", "waiting for your answer",
      ],
      action: { type: "job", id: job.id },
    };
  });
  const more = listed.length - commands.length;
  if (more > 0) {
    commands.push({
      id: "needs-you-more",
      label: `${more} more ${more === 1 ? "needs" : "need"} you`,
      detail: PALETTE_NEEDS_YOU_MORE_DETAIL,
      keywords: ["more", "needs you", "waiting", "work", "open work", "jobs"],
      action: { type: "tab", tab: "work" },
    });
  }
  return commands;
}

export const paletteJobCommands = paletteNeedsYouCommands;

export interface PaletteNeedsYouLoader {
  load: () => Promise<readonly PaletteNeedsYouJob[]>;
}

export type PaletteJobsLoader = PaletteNeedsYouLoader;

function needsYouJobsFromReply(reply: unknown): PaletteNeedsYouJob[] {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return [];
  const list = (reply as { jobs?: unknown }).jobs;
  if (!Array.isArray(list)) return [];
  const out: PaletteNeedsYouJob[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as { id?: unknown; title?: unknown; status?: unknown };
    if (typeof record.id !== "string" || record.id === "") continue;
    if (typeof record.title !== "string") continue;
    if (typeof record.status === "string" && record.status !== "needs-you") continue;
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    out.push({ id: record.id, title: record.title });
  }
  return out;
}

/** One loader asks for the jobs that need an answer once, keeps them and never reports an error. */
export function paletteNeedsYouLoader(
  read: () => Promise<unknown> = () => api.jobs("needs-you"),
): PaletteNeedsYouLoader {
  let outcome: readonly PaletteNeedsYouJob[] | null = null;
  let inFlight: Promise<readonly PaletteNeedsYouJob[]> | null = null;
  const empty: readonly PaletteNeedsYouJob[] = [];
  const load = (): Promise<readonly PaletteNeedsYouJob[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        outcome = needsYouJobsFromReply(reply);
        return outcome;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}

export const paletteJobsLoader = paletteNeedsYouLoader;
export const paletteNeedsYouJobsLoader = paletteNeedsYouLoader;

/** The palette's commands, with jobs that need you first and the factory when it is set up. */
export function paletteCommands(options?: PaletteOptions | boolean): PaletteCommand[] {
  const needsYou = paletteNeedsYouCommands(needsYouIn(options));
  const base = (): PaletteCommand[] => {
    if (!factoryAvailable(options)) return [...PALETTE_COMMANDS];
    const commands = [...PALETTE_COMMANDS];
    const system = commands.findIndex((command) => command.id === "system");
    if (system === -1) commands.push(PALETTE_FACTORY_COMMAND);
    else commands.splice(system + 1, 0, PALETTE_FACTORY_COMMAND);
    const named = paletteFactoryCommands(factoriesIn(options));
    if (named.length > 0) {
      const factory = commands.findIndex((command) => command.id === "factory");
      commands.splice(factory === -1 ? commands.length : factory + 1, 0, ...named);
    }
    return commands;
  };
  return [...needsYou, ...base()];
}

/** Add a note, found by typing its name or words about it in the palette. */
export const PALETTE_CAPTURE_COMMAND: PaletteCommand = {
  id: "add-note",
  label: "Add a note",
  detail: "Keep it in your record",
  keywords: [
    "add a note", "add note", "new note", "note", "notes", "capture", "remember",
    "write", "jot", "quick note", "keep a note",
  ],
  action: { type: "capture" },
};

export const PALETTE_QUERY_MAX = 200;
export const PALETTE_SEARCH_ROW_ID = "search-record";
export const PALETTE_SEARCH_DETAIL = "Search the record";

export function paletteSearchLabel(query: string): string {
  return `Search your record for '${normalizeQuery(query)}'`;
}

function normalizeQuery(query: unknown): string {
  if (typeof query !== "string") return "";
  const text = query.trim().replace(/\s+/g, " ");
  return Array.from(text).slice(0, PALETTE_QUERY_MAX).join("");
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function commandPhrases(command: PaletteCommand): string[] {
  const phrases = [command.label, ...command.keywords];
  return phrases.map((phrase) => wordsOf(phrase).join(" ")).filter((phrase) => phrase !== "");
}

function scoreCommand(command: PaletteCommand, queryTokens: readonly string[], normalizedQuery: string): number | null {
  const labelWords = wordsOf(command.label);
  const keywordWords = wordsOf(command.keywords.join(" "));
  let score = 0;
  for (const token of queryTokens) {
    let best = 0;
    for (const word of labelWords) {
      if (word === token) best = Math.max(best, 100);
      else if (word.startsWith(token)) best = Math.max(best, 70 + Math.min(token.length, 20));
      else if (token.length >= 3 && word.includes(token)) best = Math.max(best, 40);
    }
    for (const word of keywordWords) {
      if (word === token) best = Math.max(best, 55);
      else if (word.startsWith(token)) best = Math.max(best, 35 + Math.min(token.length, 15));
      else if (token.length >= 3 && word.includes(token)) best = Math.max(best, 20);
    }
    if (best === 0) return null;
    score += best;
  }
  const label = wordsOf(command.label).join(" ");
  const phrases = commandPhrases(command);
  if (normalizedQuery === label) score += 1000;
  else if (label.startsWith(normalizedQuery)) score += 300;
  else if (phrases.includes(normalizedQuery)) score += 250;
  else if (phrases.some((phrase) => phrase.startsWith(normalizedQuery))) score += 100;
  return score;
}

/** Commands matching every word of the query in any order, best match first. */
export function filterPalette(query: string, options?: PaletteOptions | boolean): PaletteCommand[] {
  const normalized = normalizeQuery(query);
  const commands = paletteCommands(options);
  if (normalized === "") return commands;
  const tokens = [...new Set(wordsOf(normalized))];
  if (tokens.length === 0) return [];
  const ranked: { command: PaletteCommand; score: number; index: number }[] = [];
  const projectCommands = paletteProjectCommands(projectsIn(options), normalized);
  [...commands, ...projectCommands, PALETTE_CAPTURE_COMMAND].forEach((command, index) => {
    const score = scoreCommand(command, tokens, normalized);
    if (score !== null) ranked.push({ command, score, index });
  });
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked.map((entry) => entry.command);
}

export interface PaletteRow {
  id: string;
  label: string;
  detail: string;
  action: PaletteAction;
  /** True when the row stays on one line and a long label ends with an ellipsis. */
  singleLine?: boolean;
}

function copyAction(action: PaletteAction): PaletteAction {
  switch (action.type) {
    case "tab": return { type: "tab", tab: action.tab };
    case "new-job": return { type: "new-job" };
    case "search": return { type: "search", query: action.query };
    case "account": return { type: "account" };
    case "marked-wrong": return { type: "marked-wrong" };
    case "system": return action.section === undefined ? { type: "system" } : { type: "system", section: action.section };
    case "setting": return { type: "setting", name: action.name };
    case "factory": return action.name === undefined ? { type: "factory" } : { type: "factory", name: action.name };
    case "project": return { type: "project", id: action.id };
    case "job": return { type: "job", id: action.id };
    case "shortcuts": return { type: "shortcuts" };
    case "gallery": return { type: "gallery" };
    case "capture": return { type: "capture" };
  }
}

function commandRow(command: PaletteCommand): PaletteRow {
  const row: PaletteRow = {
    id: command.id,
    label: command.label,
    detail: command.detail,
    action: copyAction(command.action),
  };
  if (command.action.type === "project" || command.action.type === "job") row.singleLine = true;
  return row;
}

/** The rows to draw: matching commands, or one row that searches the record for the text. */
export function paletteRows(query: string, options?: PaletteOptions | boolean): PaletteRow[] {
  const normalized = normalizeQuery(query);
  if (normalized === "") return paletteCommands(options).map(commandRow);
  const matches = filterPalette(normalized, options);
  const settingMatches = paletteSettingRows(normalized, settingsIn(options));
  if (matches.length > 0) return [...matches.map(commandRow), ...settingMatches];
  if (settingMatches.length > 0) return settingMatches;
  return [{
    id: PALETTE_SEARCH_ROW_ID,
    label: paletteSearchLabel(normalized),
    detail: PALETTE_SEARCH_DETAIL,
    action: { type: "search", query: normalized },
  }];
}

export interface PaletteState {
  query: string;
  active: number;
}

export function initialPaletteState(): PaletteState {
  return { query: "", active: 0 };
}

/** Change the typed text, keeping the raw spacing and capping it, and return to the first row. */
export function changePaletteQuery(state: PaletteState, value: string): PaletteState {
  const query = typeof value === "string" ? Array.from(value).slice(0, PALETTE_QUERY_MAX).join("") : "";
  return {
    query,
    active: 0,
  };
}

export function clampPaletteActive(active: number, count: number): number {
  if (count <= 0 || !Number.isFinite(active) || active < 0) return 0;
  const at = Math.trunc(active);
  return at >= count ? count - 1 : at;
}

/** Move the active row, wrapping around the ends. */
export function movePaletteActive(active: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  const start = clampPaletteActive(active, count);
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return ((start + step) % count + count) % count;
}

export type PaletteKeyResult =
  | { kind: "stay"; state: PaletteState }
  | { kind: "run"; state: PaletteState; row: PaletteRow; action: PaletteAction }
  | { kind: "close" };

/** One key press on the palette: arrows move, Enter runs the active row, Esc closes. */
export function paletteKey(state: PaletteState, key: string, options?: PaletteOptions | boolean): PaletteKeyResult {
  const rows = paletteRows(state.query, options);
  const count = rows.length;
  const active = clampPaletteActive(state.active, count);
  const nextState = { query: state.query, active };
  if (typeof key !== "string") return { kind: "stay", state: nextState };
  switch (key) {
    case "Escape":
      return { kind: "close" };
    case "ArrowDown":
      return { kind: "stay", state: { query: nextState.query, active: movePaletteActive(active, 1, count) } };
    case "ArrowUp":
      return { kind: "stay", state: { query: nextState.query, active: movePaletteActive(active, -1, count) } };
    case "Home":
      return { kind: "stay", state: { query: nextState.query, active: 0 } };
    case "End":
      return { kind: "stay", state: { query: nextState.query, active: Math.max(0, count - 1) } };
    case "Enter": {
      const row = rows[active];
      if (!row) return { kind: "stay", state: nextState };
      return { kind: "run", state: nextState, row, action: row.action };
    }
    default:
      return { kind: "stay", state: nextState };
  }
}

/** What the live region says when the active row changes. */
export function paletteAnnouncement(rows: readonly PaletteRow[], active: number): string {
  const count = rows.length;
  const at = clampPaletteActive(active, count);
  const row = rows[at];
  if (!row) return "";
  return `${row.label}. ${at + 1} of ${count}.`;
}
