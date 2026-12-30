// The services people meet on by video, so that an event can offer the way in. An address counts only when it is the service's
// own and leads to a meeting: a help page of the same company does not. A calendar's own names for such an address are here too.

const SERVICES: readonly { host: string; path: RegExp }[] = [
  { host: "meet.google.com", path: /^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[A-Za-z0-9_-]+)$/ },
  { host: "teams.microsoft.com", path: /^\/(?:l\/meetup-join|meet)\// },
  { host: "teams.live.com", path: /^\/meet\// },
  { host: "zoom.us", path: /^\/(?:j|my|w|s|wc)\// },
  { host: "zoomgov.com", path: /^\/(?:j|my|w|s)\// },
  { host: "webex.com", path: /^\/(?:meet|join|[^/]+\/j\.php|wbxmjs\/|[^/]+\/[^/]*meet)/ },
  { host: "whereby.com", path: /^\/[^/]/ },
  { host: "meet.jit.si", path: /^\/[^/]/ },
  { host: "facetime.apple.com", path: /^\/join/ },
  { host: "meet.goto.com", path: /^\/[^/]/ },
  { host: "gotomeeting.com", path: /^\/join\// },
  { host: "chime.aws", path: /^\/[^/]/ },
  { host: "app.slack.com", path: /^\/huddle\// },
];

/** The fields in which a calendar puts nothing but the way into the meeting. */
export const MEETING_FIELDS: readonly string[] = ["X-GOOGLE-CONFERENCE", "X-MICROSOFT-SKYPETEAMSMEETINGURL", "X-MICROSOFT-ONLINEMEETINGCONFLINK"];

/** The address inside one that only leads on: some mail systems and calendars put one of their own round every link. */
function ledTo(url: URL): string | null {
  if (url.hostname.endsWith(".safelinks.protection.outlook.com")) return url.searchParams.get("url") ?? "";
  return /^(?:www\.)?google\.com$/.test(url.hostname) && url.pathname === "/url" ? url.searchParams.get("q") ?? url.searchParams.get("url") ?? "" : null;
}
/** Where a link really goes. Null when that cannot be told: one such address inside another, again and again, is a way to hide it. */
export function insideLink(address: string): string | null {
  try {
    for (let i = 0, at = address; i < 4; i++) { const next = ledTo(new URL(at)); if (next === null) return at; at = next; }
  } catch { /* it leads to nothing that is an address */ }
  return null;
}

/** Whether this is the way into a meeting on a service that is known here. */
export const isMeeting = (url: URL): boolean => SERVICES.some((s) => (url.hostname === s.host || url.hostname.endsWith(`.${s.host}`)) && s.path.test(url.pathname));
