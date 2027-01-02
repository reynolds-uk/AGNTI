// System: its few pages, the one sentence over them, and what needs a look.
import { SYSTEM_WORKERS_TITLE } from "./system-model.ts";
import type { SystemView, SystemWorkerView } from "./system-model.ts";
import { AIS_TITLE } from "./ais-model.ts";

export type SystemSection = "overview" | "ais" | "accounts" | "notes" | "settings" | "workers";
export type SystemDoorKey = Exclude<SystemSection, "overview">;

export const SYSTEM_SECTION_TITLES: Record<SystemSection, string> = {
  overview: "System",
  ais: AIS_TITLE,
  accounts: "Mail and calendars",
  notes: "Your notes",
  settings: "Settings",
  workers: SYSTEM_WORKERS_TITLE,
};
/** The page title for one part of System. */
export function systemSectionTitle(section: SystemSection): string {
  return SYSTEM_SECTION_TITLES[section] ?? SYSTEM_SECTION_TITLES.overview;
}

export const SYSTEM_BACK_LABEL = "System";
export const SYSTEM_ATTENTION_WORDS = "Needs a look";
export const SYSTEM_FINE = "Everything is working.";

const SHOW = "show";
const SECTION = "section";
/** The workers are on another computer, so their page is there only for whoever has one. */
export const SYSTEM_PAGES: readonly SystemDoorKey[] = ["ais", "accounts", "notes", "settings"];
const DOOR_KEYS: readonly SystemDoorKey[] = [...SYSTEM_PAGES, "workers"];
/** Pages of earlier versions, which a bookmark, a notice or a guide may still name. */
const BEFORE: Readonly<Record<string, SystemSection>> = { calendars: "accounts", mail: "accounts", apps: "notes", health: "overview", parts: "overview", setup: "overview" };

/** What needs a look, and the page where it is seen to. Null is the overview itself. */
export interface SystemNeed { key: string; title: string; line: string; door: SystemDoorKey | null }
export interface SystemHub { sentence: string; needs: SystemNeed[] }

/** Which part of System an address asks for. Anything unknown is the overview. */
export function systemSection(search: string): SystemSection {
  let show: string | null = null;
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    show = params.get(SHOW) ?? params.get(SECTION);
  } catch {
    show = null;
  }
  if (show !== null && Object.hasOwn(BEFORE, show)) return BEFORE[show]!;
  return DOOR_KEYS.find((key) => key === show) ?? "overview";
}

/** The address of one part of System. */
export function systemSectionHref(section: SystemSection): string {
  return DOOR_KEYS.some((key) => key === section) ? `/system?${SHOW}=${section}` : "/system";
}

export const SETTING_PARAM = "setting";
const SETTING_NAME_MAX = 64;

/** True only for a setting's variable name: AGNTI_, capitals, digits and underscores, at most 64 characters. */
export function isSettingName(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= SETTING_NAME_MAX &&
    /^AGNTI_[A-Z0-9_]*$/.test(value);
}

/** The setting named in a System address, or null when it is missing or not a variable name. */
export function settingFromAddress(search: unknown): string | null {
  if (typeof search !== "string") return null;
  let name: string | null = null;
  try {
    name = new URLSearchParams(search).get(SETTING_PARAM);
  } catch {
    return null;
  }
  return isSettingName(name) ? name : null;
}

/** The address of the Settings page on one setting. */
export function settingHref(name: string): string {
  const base = systemSectionHref("settings");
  return isSettingName(name) ? `${base}&${SETTING_PARAM}=${encodeURIComponent(name)}` : base;
}

/** The first line of the Workers page: how many are connected and how many cannot be reached. */
export function systemWorkersLine(workers: readonly SystemWorkerView[]): string {
  if (workers.length === 0) return "None connected.";
  const lost = workers.filter((worker) => worker.tone === "attention").length;
  return lost === 0
    ? `${workers.length} connected.`
    : `${workers.length} connected, ${lost} not reachable.`;
}

/** The sentence over System, and what needs a look: each thing once. */
export function systemHub(view: Pick<SystemView, "running" | "workers">): SystemHub {
  const needs: SystemNeed[] = [
    ...view.running.filter((r) => r.tone === "attention").map((r) => ({ key: r.key, title: r.title, line: r.line, door: r.href === null ? null : doorOf(r.href) })),
    ...view.workers.filter((w) => w.tone === "attention").map((w) => ({ key: w.key, title: w.name, line: w.detail ?? w.value, door: "workers" as const })),
  ];
  return { sentence: needs.length === 0 ? SYSTEM_FINE : needs.length === 1 ? "1 thing needs a look." : `${needs.length} things need a look.`, needs };
}
function doorOf(href: string): SystemDoorKey | null {
  const at = href.indexOf("?"), section = at === -1 ? "overview" : systemSection(href.slice(at));
  return section === "overview" ? null : section;
}
