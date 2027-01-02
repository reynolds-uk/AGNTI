// The calendars of an account as three companies give them, each in its own way of writing, for an app password.
import type { Net } from "../../src/calendar/fetch.ts";
import { PUBLIC_IP } from "./calendar-kit.ts";

export const PASSWORD = "abcdefghijklmnop";
/** An address at each company, and the server its mail is at. */
export const ACCOUNTS = {
  many: { address: ["sam", "icloud.com"].join("@"), keeper: "iCloud Mail" },
  one: { address: ["sam", "gmail.com"].join("@"), keeper: "Gmail" },
  plain: { address: ["sam", "fastmail.com"].join("@"), keeper: "Fastmail" },
  /** Mail alone. */ none: { address: ["sam", "aol.com"].join("@"), keeper: "AOL Mail" },
};
/** What each of them wants before it lets a program in, for the tests that say nobody is told of a page that isn't the company's. */
export const PAGES = { [ACCOUNTS.one.address]: "https://myaccount.google.com/apppasswords", [ACCOUNTS.many.address]: "https://account.apple.com/account/manage" };
/** Hosts the password may never be said to, though they look like it. */
export const ELSEWHERE = ["https://caldav.icloud.com.evil.example/", "https://evilicloud.com/", "http://caldav.icloud.com/", "https://caldav.icloud.com:8443/"];
export const MANY = { start: "https://caldav.icloud.com/", ends: "icloud.com" };
export const INSIDE_HOST = "caldav.icloud.com";

const event = (uid: string, title: string, start: string, end: string, more = ""): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTIMEZONE\r\nTZID:Europe/London\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0000\r\nDTSTART:19961027T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART;TZID=Europe/London:${start}\r\nDTEND;TZID=Europe/London:${end}\r\n${more}END:VEVENT\r\nEND:VCALENDAR\r\n`;
export const DENTIST = event("e1", "Dentist &amp; lunch", "20261229T140000", "20261229T150000"), RUN = event("e2", "Run", "20261228T070000", "20261228T080000", "RRULE:FREQ=DAILY\r\n");

export interface Said { method: string; url: string; user: string; password: string; depth: string; body: string }
type Answer = (said: Said) => { status?: number; to?: string; xml?: string };
const many = (xml: string): string => `<?xml version="1.0" encoding="UTF-8"?>${xml}`;

/** The one with many calendars: home is on another host of its own, as is the way of the big ones. */
const manyAnswer: Answer = ({ url, body, method }) => {
  const at = new URL(url);
  if (at.pathname === "/") return { xml: many(`<multistatus xmlns="DAV:"><response><href>/</href><propstat><prop><current-user-principal><href>/123/principal/</href></current-user-principal></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`) };
  if (at.pathname === "/123/principal/") return { xml: many(`<multistatus xmlns="DAV:"><response><href>/123/principal/</href><propstat><prop><calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">https://p42-caldav.icloud.com:443/123/calendars/</href></calendar-home-set></prop></propstat></response></multistatus>`) };
  const one = (path: string, name: string, kind: string, comps: string): string => `<response><href>${path}</href><propstat><prop><displayname>${name}</displayname><resourcetype><collection/>${kind}</resourcetype><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav">${comps}</supported-calendar-component-set></prop></propstat></response>`;
  const cal = `<calendar xmlns="urn:ietf:params:xml:ns:caldav"/>`;
  if (at.pathname === "/123/calendars/") return { xml: many(`<multistatus xmlns="DAV:">${one("/123/calendars/", "", "", "")}${one("/123/calendars/home/", "Home", cal, `<comp name="VEVENT"/>`)}${one("/123/calendars/run/", "Running &#127939;", cal, `<comp name='VEVENT'/><comp name="VTODO"/>`)}${one("/123/calendars/todo/", "Reminders", cal, `<comp name="VTODO"/>`)}${one("/123/calendars/inbox/", "Inbox", `<schedule-inbox xmlns="urn:ietf:params:xml:ns:caldav"/>`, "")}</multistatus>`) };
  if (method === "PROPFIND" && body.includes("getctag")) return { xml: many(`<d:multistatus xmlns:d="DAV:" xmlns:s="http://calendarserver.org/ns/"><d:response><d:href>${at.pathname}</d:href><d:propstat><d:prop><s:getctag>mark-${marks.n}</s:getctag></d:prop></d:propstat></d:response></d:multistatus>`) };
  const files = at.pathname.endsWith("/home/") ? [DENTIST] : [RUN];
  return { xml: many(`<multistatus xmlns="DAV:">${files.map((f, i) => `<response><href>${at.pathname}${i}.ics</href><propstat><prop><calendar-data xmlns="urn:ietf:params:xml:ns:caldav"><![CDATA[${f.replace("&amp;", "&")}]]></calendar-data></prop></propstat></response>`).join("")}</multistatus>`) };
};
/** The one that shows a single calendar at an address made of the mail address, and marks nothing. */
const oneAnswer: Answer = ({ method }) => ({ xml: many(method === "PROPFIND" ? `<D:multistatus xmlns:D="DAV:"><D:response><D:href>/x</D:href><D:propstat><D:prop><D:displayname>sam's day</D:displayname></D:prop></D:propstat></D:response></D:multistatus>` : `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:response><D:href>/1</D:href><D:propstat><D:prop><C:calendar-data>${DENTIST.replaceAll("\r", "&#13;")}</C:calendar-data></D:prop></D:propstat></D:response></D:multistatus>`) });

/** Goes up when something in the calendars was changed. */
export const marks = { n: 1 };
/** A network on which the companies answer, and everything that was said to anybody. `door` may answer first. */
export function accounts(door: { first?: Answer | ((s: Said) => ReturnType<Answer> | null) } = {}): Net & { said: Said[] } {
  const said: Said[] = [];
  return {
    said,
    look: async (host) => (host.endsWith("inside.icloud.com") ? [[192, 168, 1, 9].join(".")] : [PUBLIC_IP]),
    fetchFn: (async (url: URL, init: { method: string; body: string; headers: Record<string, string> }) => {
      const [user, password] = Buffer.from((init.headers.Authorization ?? "").slice(6), "base64").toString("utf8").split(":");
      const s: Said = { method: init.method, url: url.href, user: user!, password: password!, depth: init.headers.Depth!, body: init.body };
      said.push(s);
      const a = door.first?.(s) ?? (password !== PASSWORD ? { status: 401 } : url.hostname.endsWith("icloud.com") ? manyAnswer(s) : url.hostname === "www.google.com" ? oneAnswer(s) : { status: 404 });
      return new Response(a.xml ?? null, { status: a.status ?? (a.to === undefined ? 207 : 301), headers: a.to === undefined ? {} : { Location: a.to } });
    }) as unknown as typeof fetch,
  };
}
export const MAIL_HOSTS = ["imap.mail.me.com", "imap.gmail.com", "imap.fastmail.com", "imap.aol.com"];
