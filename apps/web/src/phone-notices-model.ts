// Notices from AGNTI itself, on this device: what this browser can do, and the words for each case. No React here.
import { platformFamily } from "./device-words.ts";

export const NOTICES_ON = "Turn on notices";
export const NOTICES_OFF = "Turn off";
/** What the owner is told before anything is asked of them. */
export const NOTICES_SAY = "A notice only says that there is something to see.";
export const NOTICES_ARE_ON = "Notices are on for this device.";
export const NOTICES_NOT_ALLOWED = "Notices were not allowed, so they are still off.";
export const NOTICES_NO_SERVICE = "The service that brings notices to this browser did not answer. Check that this device is on the internet, and try again.";
export const NOTICES_NOT_READY = "This browser was not ready for notices. Close AGNTI, open it again, and try once more.";
/** The phone took its address away, as it does when the app is taken off it, or they were turned off in another window. */
export const NOTICES_ENDED = "Notices for this device have ended. Turn them on again to get them.";
export const NOTICES_OFFLINE = "Notices can't be turned on until you're back online.";
export const NOTICES_OFFER = "Shall AGNTI tell this device when it is ready?";
export const NOTICES_OFFERED_KEY = "agnti.notices.offered.v1";

/** What AGNTI says about this device: the open half of its key, whether it is on, the names of the others, and an address in the settings file. */
export interface NoticesView { key: string; on: boolean; others: string[]; address: boolean }

export function parseNotices(v: unknown): NoticesView | null {
  if (typeof v !== "object" || v === null) return null;
  const { key, on, others, address } = v as Record<string, unknown>;
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(key) || typeof on !== "boolean" || typeof address !== "boolean") return null;
  if (!Array.isArray(others) || !others.every((o): o is string => typeof o === "string")) return null;
  return { key, on, others: [...others], address };
}

/** The key as a browser wants it. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const plain = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

/** What this browser is and allows. */
export interface NoticesHere {
  userAgent: string;
  /** An iPad says that it is a Mac, and has fingers. */
  touch: boolean;
  /** Opened from the Home Screen, or installed. */
  standalone: boolean;
  /** https, or this computer itself. */
  secure: boolean;
  /** The browser has all that notices need. */
  able: boolean;
  permission: "default" | "granted" | "denied";
  /** It holds an address to be reached by. */
  subscribed: boolean;
}

export type NoticesKind = "on" | "off" | "refused" | "home-screen" | "unable";
export interface NoticesState { kind: NoticesKind; line: string }

const anyApple = (h: NoticesHere): boolean => platformFamily(h.userAgent) === "ios" || (h.touch && /\bMacintosh\b/i.test(h.userAgent));
const appleName = (h: NoticesHere): string => (/\biPhone\b/i.test(h.userAgent) ? "iPhone" : "iPad");

function refusedWords(h: NoticesHere): string {
  if (anyApple(h)) return `Notices from AGNTI are refused in this ${appleName(h)}'s settings. To allow them, open Settings, then Notifications, then AGNTI.`;
  if (platformFamily(h.userAgent) === "android") {
    return h.standalone
      ? "Notices from AGNTI are refused in this phone's settings. To allow them, hold a finger on AGNTI's icon, then open App info and Notifications."
      : "Notices from AGNTI are refused in this browser. To allow them, press the sign beside the address, then Permissions.";
  }
  if (/\bSafari\b/.test(h.userAgent) && !/\bChrom/.test(h.userAgent)) return "Notices from AGNTI are refused in this browser. To allow them, open Safari's Settings, then Websites, then Notifications.";
  return "Notices from AGNTI are refused in this browser. To allow them, press the sign beside the address and look for Notifications.";
}

/** Where this device stands. A button is there only when pressing it can work. */
export function noticesState(view: NoticesView, h: NoticesHere): NoticesState {
  if (anyApple(h) && !h.standalone) {
    return { kind: "home-screen", line: `An ${appleName(h)} shows notices only from AGNTI on the Home Screen. In Safari, press Share, then Add to Home Screen, and turn them on there.` };
  }
  if (!h.secure) return { kind: "unable", line: "Notices need AGNTI's https address, the one your phone uses. Open it there." };
  if (!h.able) return { kind: "unable", line: anyApple(h) ? `Notices need iOS 16.4 or newer on this ${appleName(h)}.` : "This browser can't show notices from AGNTI." };
  if (h.permission === "denied") return { kind: "refused", line: refusedWords(h) };
  // On at home and not in the browser, or the other way round, is off: nothing would be shown.
  if (view.on && h.subscribed && h.permission === "granted") return { kind: "on", line: NOTICES_ARE_ON };
  return { kind: "off", line: NOTICES_SAY };
}

/** Whether a notice goes anywhere at all, so that a test of it makes sense. */
export const anyNotices = (v: NoticesView): boolean => v.on || v.others.length > 0 || v.address;

/** Where else they go, or null. */
export function alsoWords(v: NoticesView): string | null {
  const names = v.others.map((n) => n.trim()).filter((n) => n !== "");
  const to = names.length > 0 ? `Also on for ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}.` : "";
  return [to, v.address ? "They also go to the address in the settings file." : ""].filter((w) => w !== "").join(" ") || null;
}

/** The page a pressed notice opens, when it is one of AGNTI's own. */
export function noticePath(v: unknown): string | null {
  const open = typeof v === "object" && v !== null ? (v as { open?: unknown }).open : undefined;
  return typeof open === "string" && open.length <= 1_000 && /^\/(?![/\\])[^\s\\]*$/.test(open) ? open : null;
}
