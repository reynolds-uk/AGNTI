// The command palette's commands, ranking, rows and keys. No React here, so the rules can be tested on their own.
import type { Tab } from "./frame-model.ts";
import type { FactoryChoice } from "./factories-model.ts";
import type { Setting } from "./system-model.ts";
import { settingCanChangeHere, settingTitle } from "./system-settings-model.ts";
import { SYSTEM_SECTION_TITLES } from "./system-hub-model.ts";
import type { SystemHubDoorKey, SystemSection } from "./system-hub-model.ts";
import {
  PALETTE_PROJECT_MAX,
  filterPaletteProjects,
  paletteProjectCommands,
  paletteProjectsLoader,
} from "./palette-projects-model.ts";
import type { PaletteProject, PaletteProjectsLoader } from "./palette-projects-model.ts";
import type { Kind } from "./api.ts";
import { toldToKeep } from "./told-model.ts";
import { KIND_LABEL } from "./kinds.ts";
import { paletteNeedsYouCommands } from "./palette-needs-you-model.ts";
import type { PaletteNeedsYouJob } from "./palette-needs-you-model.ts";

export {
  PALETTE_PROJECT_MAX,
  filterPaletteProjects,
  paletteProjectCommands,
  paletteProjectsLoader,
};
export type { PaletteProject, PaletteProjectsLoader };
export {
  PALETTE_NEEDS_YOU_DETAIL,
  PALETTE_NEEDS_YOU_MAX,
  PALETTE_NEEDS_YOU_MORE_DETAIL,
  PALETTE_NEEDS_YOU_PREFIX,
  PALETTE_NEEDS_YOU_TITLE,
  paletteNeedsYouCommands,
  paletteNeedsYouLoader,
} from "./palette-needs-you-model.ts";
export type { PaletteNeedsYouJob, PaletteNeedsYouLoader } from "./palette-needs-you-model.ts";

/** Where a row stands when it has a title over it. */
export type PaletteGroup = "Needs you" | "Do" | "Go to" | "AGNTI itself" | "In your notes" | "Conversations";

export type PaletteCommandId =
  | "today"
  | "chat"
  | "projects"
  | "work"
  | "later"
  | "change"
  | "new-job"
  | "search"
  | "account"
  | "compare"
  | "record"
  | "recordings"
  | "calendar"
  | "mail"
  | "marked-wrong"
  | "system"
  | `system-${SystemHubDoorKey}`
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
  | { type: "begin"; what: "later" | "change" }
  | { type: "new-job" }
  | { type: "item"; id: number }
  | { type: "conversation"; id: string }
  | { type: "search"; query: string }
  | { type: "ask"; query: string }
  | { type: "page"; page: "calendar" | "mail" }
  | { type: "account" }
  | { type: "compare" }
  | { type: "record" }
  | { type: "recordings" }
  | { type: "marked-wrong" }
  | { type: "system"; section?: SystemHubDoorKey }
  | { type: "setting"; name: string }
  | { type: "factory"; name?: string }
  | { type: "project"; id: number }
  | { type: "job"; id: string }
  | { type: "shortcuts" }
  | { type: "gallery" }
  | { type: "capture"; text?: string; kind?: Kind };

export interface PaletteCommand {
  id: PaletteCommandId;
  label: string;
  detail: string;
  keywords: readonly string[];
  action: PaletteAction;
}

const SYSTEM_PAGE_KEYWORDS: Record<SystemHubDoorKey, readonly string[]> = {
  ais: ["system", "your ais", "ai", "ais", "models", "model", "connect", "subscription", "plan", "api key", "key", "sign in", "who answers"],
  calendars: ["system", "your calendars", "calendar", "calendars", "ics", "ical", "diary", "meetings", "events", "appointments", "agenda"],
  mail: ["system", "your mail", "mail", "email", "e-mail", "mailbox", "inbox", "imap", "app password", "waiting for you"],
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
  apps: ["other ai apps", "other apps", "mcp", "connector", "let another ai read my notes", "another app", "system"],
};

const SYSTEM_PAGE_SECTIONS = (Object.keys(SYSTEM_SECTION_TITLES) as SystemSection[])
  .filter((section): section is SystemHubDoorKey => section !== "overview");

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
    id: "later",
    label: "Something for later",
    detail: "Once or on repeat, at the time you set",
    keywords: ["something for later", "new job", "start a job", "job", "standing job", "schedule", "scheduled", "every day", "every week", "repeat", "timer", "automate", "new", "create"],
    action: { type: "begin", what: "later" },
  },
  {
    id: "change",
    label: "A change to your code",
    detail: "Made on a copy, and put in by you",
    keywords: ["a change to your code", "change", "code", "build", "software", "website", "fix", "repository", "develop", "new"],
    action: { type: "begin", what: "change" },
  },
  {
    id: "search",
    label: "Search",
    detail: "Everything in your notes",
    keywords: ["search", "find", "find in your notes", "notes", "look up", "lookup", "query"],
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
    id: "record",
    label: "Record a meeting",
    detail: "And find what was decided and promised",
    keywords: ["record", "record a meeting", "recording", "dictate", "dictation", "transcribe", "transcript", "minutes", "microphone", "voice", "voice memo", "meeting notes", "speech to text"],
    action: { type: "record" },
  },
  {
    id: "recordings",
    label: "Recordings",
    detail: "What was said in your meetings",
    keywords: ["recordings", "transcripts", "meetings", "what was said", "voice memos"],
    action: { type: "recordings" },
  },
  {
    id: "calendar",
    label: "Calendar",
    detail: "The next two weeks",
    keywords: ["calendar", "events", "diary", "agenda", "next two weeks"],
    action: { type: "page", page: "calendar" },
  },
  {
    id: "mail",
    label: "Mail",
    detail: "Who waits for an answer",
    keywords: ["mail", "email", "inbox", "waiting for you", "who waits"],
    action: { type: "page", page: "mail" },
  },
  {
    id: "compare",
    label: "Compare AIs",
    detail: "The same work for several",
    keywords: ["compare ais", "compare", "comparison", "several ais", "best answer", "second opinion", "which ai", "test models", "battle", "shoot-out"],
    action: { type: "compare" },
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
    detail: "For developers: every state of every screen",
    keywords: ["gallery", "design", "screens", "states", "components", "showcase", "preview"],
    action: { type: "gallery" },
  },
];

/** A job for the second computer that runs jobs, offered only where there is one. */
export const PALETTE_JOB_COMMAND: PaletteCommand = {
  id: "new-job",
  label: "A job on another computer",
  detail: "Research from files or the web",
  keywords: ["a job on another computer", "new job", "start a job", "job", "run", "task", "research", "another computer"],
  action: { type: "new-job" },
};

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
  /** The projects the palette may offer by name, read when the palette opens. */
  projects?: readonly PaletteProject[];
  /** The jobs waiting for an answer, loaded once when the palette opens. */
  needsYou?: readonly PaletteNeedsYouJob[];
  /** Another name for the jobs waiting for an answer. */
  jobs?: readonly PaletteNeedsYouJob[];
  /** The settings the palette may offer by name, loaded once while the app is open. */
  settings?: readonly PaletteSetting[];
  /** Whether a second computer runs jobs here. */
  otherComputer?: boolean;
  /** What the typed words were found in, once the answer is there. */
  found?: PaletteFound;
}

export interface PaletteFound { query: string; notes: readonly { id: number; text: string; where: string }[]; chats: readonly { id: string; title: string; line: string }[] }
export const PALETTE_FOUND_NOTES = 5;
export const PALETTE_FOUND_CHATS = 3;
/** Fewer letters than this stand in too many notes. */
export const PALETTE_FOUND_MIN = 2;

export const PALETTE_SETTING_MIN = 3;
export const PALETTE_SETTING_MAX = 5;
export const PALETTE_SETTING_DETAIL = "Setting";
export const PALETTE_FACTORY_MAX = 8;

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

const GROUP_OF: Partial<Record<PaletteAction["type"], PaletteGroup>> = { job: "Needs you", capture: "Do", begin: "Do", "new-job": "Do", record: "Do", compare: "Do", search: "Do", account: "AGNTI itself", system: "AGNTI itself", setting: "AGNTI itself", shortcuts: "AGNTI itself", gallery: "AGNTI itself" };
const GROUPS: readonly PaletteGroup[] = ["Needs you", "Do", "Go to", "AGNTI itself"];
const groupOf = (command: PaletteCommand): PaletteGroup => (command.id === "needs-you-more" ? "Needs you" : GROUP_OF[command.action.type] ?? "Go to");

/** The palette's commands, with jobs that need you first and the factory when it is set up. */
export function paletteCommands(options?: PaletteOptions | boolean): PaletteCommand[] {
  const needsYou = paletteNeedsYouCommands(needsYouIn(options));
  const base = (): PaletteCommand[] => {
    const other = typeof options === "object" && options !== null && options.otherComputer === true;
    const commands = [PALETTE_CAPTURE_COMMAND, ...PALETTE_COMMANDS, ...(other ? [PALETTE_JOB_COMMAND] : [])];
    if (!factoryAvailable(options)) return commands;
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
  detail: "Or a decision, a fact or a promise",
  keywords: [
    "add a note", "add note", "new note", "note", "notes", "capture", "remember",
    "write", "jot", "quick note", "keep a note",
  ],
  action: { type: "capture" },
};

export const PALETTE_QUERY_MAX = 200;
export const PALETTE_SEARCH_ROW_ID = "search-record";
export const PALETTE_SEARCH_DETAIL = "Every note, with filters";
export const PALETTE_ASK_ROW_ID = "ask";
export const PALETTE_ASK_DETAIL = "Puts it in the box for you to send";
export const paletteAskLabel = (query: string): string => `Ask '${normalizeQuery(query)}'`;

export function paletteSearchLabel(query: string): string {
  return `Search your notes for '${normalizeQuery(query)}'`;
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
  [...commands, ...projectCommands].forEach((command, index) => {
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
  /** The title this row stands under. */
  group?: PaletteGroup;
}

function commandRow(command: PaletteCommand): PaletteRow {
  const row: PaletteRow = {
    id: command.id,
    label: command.label,
    detail: command.detail,
    action: { ...command.action },
  };
  if (command.action.type === "project" || command.action.type === "job") row.singleLine = true;
  return row;
}

const ASKING = /^(who|what|when|where|why|how|which|is|are|was|did|do|does|can|could|should|will|has|have|tell|write|draft|show|list|summari[sz]e|compare|remind)\s/i;
/** Whether the words read as a question or a request, and not as something to look for. */
const isAsked = (words: string): boolean => words.endsWith("?") || ASKING.test(words) || words.split(" ").length > 4;

const keepRow = (query: string): PaletteRow[] => {
  const told = toldToKeep(query);
  return told === null ? [] : [{ id: "keep", label: `Keep '${told.text}'`, detail: `As a ${KIND_LABEL[told.kind].toLowerCase()}`, action: { type: "capture", text: told.text, kind: told.kind } }];
};

/**
 * The rows to draw. With nothing typed: everything there is to do and to open, under its title. With words: what they name, then
 * the same words to keep, to search for and to ask, and last what they were found in. That comes later than the rest, so it
 * stands at the end, where it moves nothing that the owner is about to press.
 */
export function paletteRows(query: string, options?: PaletteOptions | boolean): PaletteRow[] {
  const normalized = normalizeQuery(query);
  if (normalized === "") {
    const all = paletteCommands(options).filter((c) => c.id !== "gallery");
    return GROUPS.flatMap((group) => all.filter((c) => groupOf(c) === group).map((c) => ({ ...commandRow(c), group })));
  }
  const matches = filterPalette(normalized, options);
  const settingMatches = paletteSettingRows(normalized, settingsIn(options));
  const search: PaletteRow = { id: PALETTE_SEARCH_ROW_ID, label: paletteSearchLabel(normalized), detail: PALETTE_SEARCH_DETAIL, action: { type: "search", query: normalized } };
  const ask: PaletteRow = { id: PALETTE_ASK_ROW_ID, label: paletteAskLabel(normalized), detail: PALETTE_ASK_DETAIL, action: { type: "ask", query: normalized } };
  const found = typeof options === "object" && options !== null && options.found?.query === normalized ? options.found : undefined;
  return [...matches.map(commandRow), ...settingMatches, ...keepRow(normalized), ...(isAsked(normalized) ? [ask, search] : [search, ask]),
    ...(found?.notes ?? []).slice(0, PALETTE_FOUND_NOTES).map((n): PaletteRow => ({ id: `note-${n.id}`, label: n.text, detail: n.where, action: { type: "item", id: n.id }, group: "In your notes" })),
    ...(found?.chats ?? []).slice(0, PALETTE_FOUND_CHATS).map((c): PaletteRow => ({ id: `chat-${c.id}`, label: c.title, detail: c.line, action: { type: "conversation", id: c.id }, singleLine: true, group: "Conversations" }))];
}

/** The words to look for, or null when they are too few, or are something to keep. */
export function paletteLooksFor(query: string): string | null {
  const normalized = normalizeQuery(query);
  return Array.from(normalized).length < PALETTE_FOUND_MIN || !/[\p{L}\p{N}]/u.test(normalized) || keepRow(normalized).length > 0 ? null : normalized;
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
