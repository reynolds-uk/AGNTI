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
