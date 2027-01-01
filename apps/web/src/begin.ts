// "Add a calendar", pressed on another page, opens the sheet where one is added, and not only the page the sheet is on.
import { openAddress } from "./address.ts";
import { systemSectionHref } from "./system-hub-model.ts";

type Place = "calendars" | "mail";
let asked: Place | null = null;

export function beginAt(place: Place): void {
  asked = place;
  openAddress(systemSectionHref(place));
}
/** Whether that page was opened to add one. */
export const beginsHere = (place: Place): boolean => asked === place;
export const begun = (): void => { asked = null; };

/** What can be begun on Work: a job for later, or a change to code. Its sheet stands there, so Work opens first. */
export type BeginWork = "later" | "change";
let work: BeginWork | null = null;
const listening = new Set<() => void>();
export function beginWork(what: BeginWork): void {
  work = what;
  if (window.location.pathname !== "/work") openAddress("/work");
  for (const hear of listening) hear();
}
export function takeWork(): BeginWork | null { const asked = work; work = null; return asked; }
export function onBeginWork(hear: () => void): () => void { listening.add(hear); return () => { listening.delete(hear); }; }
