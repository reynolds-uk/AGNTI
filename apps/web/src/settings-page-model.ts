// The settings a person wants, in the words of a person. The rest stand under their technical names, for whoever runs the computer.
import type { Setting, SystemView } from "./system-model.ts";

export interface SwitchRow { name: string; title: string; on: boolean }
export interface ChoiceOf { name: string; title: string; line: string; value: string | null; options: { value: string; label: string }[]; /** What it is set to when that is none of these. */ own: string | null }

const find = (view: Pick<SystemView, "groups">, name: string): Setting | null => view.groups.flatMap((g) => g.settings).find((s) => s.name === name)?.setting ?? null;
const now = (s: Setting): string => (s.value ?? s.default ?? "").trim();

const TOLD: readonly { name: string; title: string; only?: "factory" | "workshop" }[] = [
  { name: "AGNTI_NOTICE_JOB_FINISHED", title: "Work is done, or did not work" },
  { name: "AGNTI_NOTICE_APPROVAL", title: "A job waits for my yes", only: "workshop" },
  { name: "AGNTI_NOTICE_BRIEF", title: "Something needs me in the morning" },
  { name: "AGNTI_NOTICE_FACTORY", title: "The factory needs me", only: "factory" },
];
/** What the owner is told of. What is about a part that isn't here is left out. */
export function noticeSwitches(view: Pick<SystemView, "groups">, has: { factory: boolean; workshop: boolean }): SwitchRow[] {
  return TOLD.flatMap((t) => { const s = find(view, t.name); return s === null || (t.only !== undefined && !has[t.only]) ? [] : [{ name: t.name, title: t.title, on: !["false", "0", "off"].includes(now(s).toLowerCase()) }]; });
}

const CHOICES = {
  quiet: { name: "AGNTI_NOTICE_QUIET_HOURS", title: "Quiet at night", line: "What comes in these hours is sent when they are over.", options: [["none", "Never"], ["22:00-07:00", "22 to 7"], ["20:00-08:00", "20 to 8"]] },
  length: { name: "AGNTI_MODEL_MAX_TOKENS", title: "How long its answers may be", line: "Longer ones take longer to write.", options: [["400", "Short"], ["800", "Normal"], ["2000", "Long"]] },
  notes: { name: "AGNTI_CONTEXT_WORDS", title: "How much of your notes it is given", line: "More helps with a larger model. A small one loses the thread.", options: [["300", "Less"], ["600", "Normal"], ["1500", "More"]] },
} as const;
export function choiceOf(view: Pick<SystemView, "groups">, which: keyof typeof CHOICES): ChoiceOf | null {
  const c = CHOICES[which], s = find(view, c.name);
  if (s === null) return null;
  const value = now(s), known = c.options.some(([v]) => v === value);
  return { name: c.name, title: c.title, line: c.line, value: known ? value : null, options: c.options.map(([v, label]) => ({ value: v, label })), own: known || value === "" ? null : value };
}
export const TECHNICAL_TITLE = "Every setting, by its technical name";
