// The System hub: one sentence, what needs a look (each fact once), and doors to the detail.
import { SYSTEM_WORKERS_TITLE } from "./system-model.ts";
import { countWords } from "./count-words.ts";
import type { SetupKey, SystemView, SystemWorkerView } from "./system-model.ts";
import { SYSTEM_PARTS_TITLE } from "./system-parts-model.ts";
import { SYSTEM_APPS_TITLE, mcpStatusView } from "./system-apps-model.ts";
import { AIS_DOOR_LINE, AIS_TITLE } from "./ais-model.ts";
import { CALENDARS_DOOR_LINE, CALENDARS_TITLE } from "./calendar-model.ts";
import { MAIL_DOOR_LINE, MAIL_TITLE } from "./mail-model.ts";

export type SystemSection = "overview" | "ais" | "calendars" | "mail" | "setup" | "settings" | "health" | "workers" | "parts" | "apps";
export type SystemDoorKey = "ais" | "calendars" | "mail" | "setup" | "settings" | "health" | "workers" | "parts";
export type SystemHubDoorKey = SystemDoorKey | "apps";

export const SYSTEM_SECTION_TITLES: Record<SystemSection, string> = {
  overview: "System",
  ais: AIS_TITLE,
  calendars: CALENDARS_TITLE,
  mail: MAIL_TITLE,
  setup: "Set-up checklist",
  settings: "Settings",
  health: "Status",
  workers: SYSTEM_WORKERS_TITLE,
  parts: SYSTEM_PARTS_TITLE,
  apps: SYSTEM_APPS_TITLE,
};
// The command palette lists only the pages it has commands for, so apps stays out of its key list.
Object.defineProperty(SYSTEM_SECTION_TITLES, "apps", {
  value: SYSTEM_APPS_TITLE,
  enumerable: false,
  configurable: false,
  writable: false,
});

/** The page title for one part of System. */
export function systemSectionTitle(section: SystemSection): string {
  return SYSTEM_SECTION_TITLES[section] ?? SYSTEM_SECTION_TITLES.overview;
}
export const systemPageTitle = systemSectionTitle;

export const SYSTEM_NEEDS_TITLE = "Needs a look";
export const SYSTEM_DOORS_TITLE = "Everything else";
export const SYSTEM_BACK_LABEL = "System";
export const SYSTEM_ATTENTION_WORDS = "Needs a look";
export const SYSTEM_NEEDS_LIMIT = 4;

const SHOW = "show";
const SECTION = "section";
const DOOR_KEYS: readonly SystemHubDoorKey[] = ["ais", "calendars", "mail", "setup", "settings", "health", "workers", "parts", "apps"];

/**
 * The one status row that only says a set-up step was never done: no backup has been made yet.
 * A record with a problem, a chat model that stopped answering or a workshop that cannot be reached is a
 * fault, whatever the checklist says, so each is listed.
 */
const NEVER_DONE: Partial<Record<string, SetupKey>> = { "last-backup": "backup" };

export interface SystemNeed {
  key: string;
  title: string;
  line: string;
  door: SystemDoorKey;
}

export interface SystemDoor {
  key: SystemHubDoorKey;
  title: string;
  line: string;
  attention: boolean;
  href: string;
}

export interface SystemHub {
  sentence: string;
  needs: SystemNeed[];
  moreNeeds: number;
  doors: SystemDoor[];
}

/** Which part of System an address asks for. Anything unknown is the overview. */
export function systemSection(search: string): SystemSection {
  let show: string | null = null;
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    show = params.get(SHOW) ?? params.get(SECTION);
  } catch {
    show = null;
  }
  const found = DOOR_KEYS.find((key) => key === show);
  return found ?? "overview";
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

export const settingName = settingFromAddress;
export const readSettingName = settingFromAddress;

/** The address of the Settings page on one setting. */
export function settingHref(name: string): string {
  const base = systemSectionHref("settings");
  return isSettingName(name) ? `${base}&${SETTING_PARAM}=${encodeURIComponent(name)}` : base;
}

function thingsWords(count: number): string {
  return count === 1 ? "1 thing needs a look." : `${count} things need a look.`;
}

/** The words under a cut-short list of needs. */
export function systemMoreNeedsWords(more: number): string {
  return `And ${countWords(more, "more", "more")}, under Status.`;
}

/** The first line of the Settings page: how many settings there are and how many can be changed here. */
export function systemSettingsLine(view: Pick<SystemView, "groups">): string {
  const settings = view.groups.reduce((sum, group) => sum + group.settings.length, 0);
  const editable = view.groups.reduce(
    (sum, group) => sum + group.settings.filter((setting) => setting.editable).length,
    0,
  );
  return `${settings} settings, ${editable} you can change here.`;
}

/** The first line of the Workers page: how many are connected and how many cannot be reached. */
export function systemWorkersLine(workers: readonly SystemWorkerView[]): string {
  if (workers.length === 0) return "None connected.";
  const lost = workers.filter((worker) => worker.tone === "attention").length;
  return lost === 0
    ? `${workers.length} connected.`
    : `${workers.length} connected, ${lost} not reachable.`;
}

/** Everything the hub shows, worked out from the System view. Each fact appears once. */
export function systemHub(view: SystemView, appsReply: unknown = null, now: Date = new Date()): SystemHub {
  const steps = view.checklist;
  const todo = new Set<SetupKey>(steps.filter((step) => step.state === "todo").map((step) => step.key));
  const lost = view.workers.filter((worker) => worker.tone === "attention");

  const all: SystemNeed[] = [];
  for (const row of view.rows) {
    if (row.tone !== "attention") continue;
    const step = NEVER_DONE[row.key];
    // A step that was never done is set-up work, not a fault: it is listed once, under the checklist.
    if (step !== undefined && todo.has(step)) continue;
    // A worker that cannot be reached is named below, so the summary row does not say it twice.
    if (row.key === "workshop" && lost.length > 0) continue;
    all.push({ key: row.key, title: row.label, line: row.detail ?? row.value, door: "health" });
  }
  const statusNeeds = all.length;
  for (const worker of lost) {
    all.push({
      key: `worker:${worker.key}`,
      title: worker.name,
      line: worker.detail ?? worker.value,
      door: "workers",
    });
  }

  const done = steps.filter((step) => step.done).length;
  const left = steps.filter((step) => !step.done).length;
  const next = steps.find((step) => step.state === "todo") ?? steps.find((step) => !step.done);
  const setupDone = steps.length > 0 && done === steps.length;
  let setupLine: string;
  if (steps.length === 0) setupLine = "Nothing to set up.";
  else if (setupDone) setupLine = `All ${steps.length} steps done.`;
  else if (next) {
    const words = (next.nextStep.trim() === "" ? next.title : next.nextStep.trim()).replace(/\.+$/, "");
    setupLine = `${done} of ${steps.length} done. Next: ${words}.`;
  } else setupLine = `${done} of ${steps.length} done.`;

  const partsOn = view.parts.filter((part) => part.state === "on").length;
  const settingsLine = systemSettingsLine(view);
  const workersLine = systemWorkersLine(view.workers);

  const door = (key: SystemHubDoorKey, line: string, attention: boolean): SystemDoor => ({
    key,
    title: SYSTEM_SECTION_TITLES[key],
    line,
    attention,
    href: systemSectionHref(key),
  });
  const setupDoor = door("setup", setupLine, false);
  const appsView = mcpStatusView(appsReply, now);
  const appsDoor = door(
    "apps",
    appsView === null ? "Cannot be read" : appsView.doorLine,
    appsView !== null && appsView.attention,
  );
  const doors: SystemDoor[] = [
    door("ais", AIS_DOOR_LINE, false),
    door("calendars", CALENDARS_DOOR_LINE, false),
    door("mail", MAIL_DOOR_LINE, false),
    door("settings", settingsLine, false),
    door("health", statusNeeds === 0 ? "All good." : thingsWords(statusNeeds), statusNeeds > 0),
    door("workers", workersLine, lost.length > 0),
    door("parts", `${partsOn} of ${view.parts.length} switched on.`, false),
  ];
  // Unfinished set-up is the next thing to do, so it leads; finished, it goes last.
  if (setupDone || steps.length === 0) doors.push(setupDoor);
  else doors.unshift(setupDoor);
  doors.push(appsDoor);

  let sentence: string;
  if (all.length > 0) sentence = thingsWords(all.length);
  else if (!setupDone && steps.length > 0) {
    sentence = `Working. ${countWords(left, "set-up step", "set-up steps")} left.`;
  } else sentence = "Everything is working.";

  return {
    sentence,
    needs: all.slice(0, SYSTEM_NEEDS_LIMIT),
    moreNeeds: Math.max(0, all.length - SYSTEM_NEEDS_LIMIT),
    doors,
  };
}
