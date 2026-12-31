// The app's address rule: every known address names the screen it opens, and anything else is not found.
import type { Tab } from "./frame-model.ts";
import { parseWorkFocus } from "./work-focus-model.ts";
import { readBuildLink } from "./building-model.ts";
import { readCompareLink } from "./compare-model.ts";
import { CALENDAR_PATH } from "./calendar-model.ts";
import { MAIL_PATH } from "./mail-model.ts";
import { readRecordingLink } from "./recordings-model.ts";
import { START_PATH } from "./start-model.ts";
import { readProjectPageId, readProjectPageLink } from "./project-page-model.ts";

export type Route =
  | { kind: "tab"; tab: Tab; path: string }
  | { kind: "share"; path: string }
  | { kind: "start"; path: string }
  | { kind: "system"; path: string }
  | { kind: "gallery"; path: string }
  | { kind: "factory"; path: string }
  | { kind: "project"; id: number; path: string }
  | { kind: "not-found"; path: string };

export type AppRoute = Route;

export const TODAY_PATH = "/today";
export const SHARE_PATH = "/share";
export const SYSTEM_PATH = "/system";
export const GALLERY_PATH = "/gallery";
export const FACTORY_PATH = "/factory";
export const NOT_FOUND_TITLE = "There is nothing at this address";
export const NOT_FOUND_BODY = "Check the address, or go back to Today.";
export const NOT_FOUND_ACTION_LABEL = "Go to Today";

const TAB_ROUTES: Readonly<Record<string, Tab>> = {
  "/": "today",
  "/today": "today",
  "/chat": "chat",
  "/projects": "projects",
  "/work": "work",
};

/** The conversation an address names, or null. A notice and Today open one this way. */
export function readChatLink(address: string): string | null {
  return /^\/chat\/([A-Za-z0-9-]{1,64})$/.exec(address)?.[1] ?? null;
}

/** Whether an address names the calendar's own page, which stands under Today. */
export const isCalendarLink = (address: string): boolean => address === CALENDAR_PATH || address === `${CALENDAR_PATH}/`;

/** Whether an address names the page of those who are waiting, which stands under Today too. */
export const isMailLink = (address: string): boolean => address === MAIL_PATH || address === `${MAIL_PATH}/`;

/** The route a pathname asks for, without reading the window. */
export function routeFromAddress(address: unknown): Route {
  if (typeof address !== "string") return { kind: "not-found", path: "" };
  const queryAt = address.indexOf("?");
  const projectPath = queryAt === -1 ? address : address.slice(0, queryAt);
  const projectId = readProjectPageId(projectPath);
  if (projectId !== null) return { kind: "project", id: projectId, path: address };
  if (address.startsWith("/projects?")) {
    const id = readProjectPageLink("/projects", address.slice("/projects".length));
    if (id !== null) return { kind: "project", id, path: address };
  }
  if (Object.hasOwn(TAB_ROUTES, address)) {
    return { kind: "tab", tab: TAB_ROUTES[address], path: address };
  }
  if (readChatLink(address) !== null) return { kind: "tab", tab: "chat", path: address };
  if (isCalendarLink(address) || isMailLink(address)) return { kind: "tab", tab: "today", path: address };
  if (readBuildLink(address) !== null) return { kind: "tab", tab: "work", path: address };
  if (readRecordingLink(address) !== undefined) return { kind: "tab", tab: "work", path: address };
  if (readCompareLink(address) !== null) return { kind: "tab", tab: "work", path: address };
  if (parseWorkFocus(address) !== null) {
    return { kind: "tab", tab: "work", path: address };
  }
  if (address === SHARE_PATH || address === `${SHARE_PATH}/`) return { kind: "share", path: address };
  if (address === START_PATH || address === `${START_PATH}/`) return { kind: "start", path: address };
  if (address === SYSTEM_PATH || address === `${SYSTEM_PATH}/`) return { kind: "system", path: address };
  if (address === GALLERY_PATH || address === `${GALLERY_PATH}/`) return { kind: "gallery", path: address };
  if (address === FACTORY_PATH) return { kind: "factory", path: address };
  return { kind: "not-found", path: address };
}

export const routeFromPath = routeFromAddress;

/** True when the address names a screen the app knows. */
export function isKnownAddress(address: unknown): boolean {
  return routeFromAddress(address).kind !== "not-found";
}

/** The tab the frame marks current for a route. The not-found page sits under the frame's Today fallback. */
export function routeTab(route: Route): Tab {
  if (route.kind === "tab") return route.tab;
  if (route.kind === "project") return "projects";
  return "today";
}

/** Where a link goes inside the app, or null when the browser has to open it: another place, a new tab, a file, a mark on this page. */
export function linkWithin(link: { href: string; target: string; download: boolean }, here: string): string | null {
  if (link.download || (link.target !== "" && link.target !== "_self")) return null;
  let to: URL, from: URL;
  try { to = new URL(link.href); from = new URL(here); } catch { return null; }
  if (to.origin !== from.origin || (to.hash !== "" && to.pathname === from.pathname && to.search === from.search)) return null;
  const kind = routeFromPath(to.pathname).kind;
  return kind === "not-found" || kind === "gallery" ? null : `${to.pathname}${to.search}${to.hash}`;
}
