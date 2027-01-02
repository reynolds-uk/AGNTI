// The companies that keep most people's mail: where each lets a program read it, and where it makes an app password. Some give a
// program no way in at all, and the owner is told so before a password is typed.

import type { DavPlace } from "../../calendar/dav.ts";

export interface Provider {
  name: string; host: string; /** Where an app password is made, in a line. */ line: string; /** What it wants as the name to sign in with. */ user: "address" | "name";
  /** The page that makes one, and what to do there. */
  page: string; steps: string;
  /** What the company wants before it lets anybody make one, with the page for that. */
  first?: { line: string; page: string };
  /** What its app passwords look like, so that a whole one is known as soon as it is pasted. */
  looks?: "sixteen letters" | "four fours";
  /** Where the calendars of the same account are read with the same app password. */
  calendar?: (address: string) => DavPlace;
}
export type Found = { provider: Provider } | { refused: string } | null;

const google: Provider = { name: "Gmail", host: "imap.gmail.com", user: "address", line: "At myaccount.google.com/apppasswords. It needs 2-Step Verification switched on first.",
  page: "https://myaccount.google.com/apppasswords", steps: "Type AGNTI as the name, press Create, and copy the 16 letters it shows.", looks: "sixteen letters",
  first: { line: "If Google says this isn't available, turn on 2-Step Verification first.", page: "https://myaccount.google.com/signinoptions/twosv" },
  // The way in that takes an app password. Google calls it an old one, so when it closes the owner is told of the private address instead.
  calendar: (address) => ({ start: `https://www.google.com/calendar/dav/${encodeURIComponent(address)}/events/`, ends: "google.com", only: true }) };
const apple: Provider = { name: "iCloud Mail", host: "imap.mail.me.com", user: "name", line: "At account.apple.com, under Sign-In and Security, App-Specific Passwords.",
  page: "https://account.apple.com/account/manage", steps: "Open App-Specific Passwords, press Generate, call it AGNTI, and copy what it shows.", looks: "four fours", calendar: () => ({ start: "https://caldav.icloud.com/", ends: "icloud.com" }) };
const yahoo: Provider = { name: "Yahoo Mail", host: "imap.mail.yahoo.com", user: "address", line: "In your Yahoo account, under Security, Generate app password.",
  page: "https://login.yahoo.com/account/security", steps: "Press Generate app password, call it AGNTI, and copy what it shows.", looks: "sixteen letters", calendar: () => ({ start: "https://caldav.calendar.yahoo.com/", ends: "yahoo.com" }) };
const aol: Provider = { name: "AOL Mail", host: "imap.aol.com", user: "address", line: "In your AOL account, under Security, Generate app password.", page: "https://login.aol.com/account/security", steps: "Press Generate app password, call it AGNTI, and copy what it shows.", looks: "sixteen letters" };
const fastmail: Provider = { name: "Fastmail", host: "imap.fastmail.com", user: "address", line: "In Fastmail: Settings, Privacy and Security, App passwords. Choose mail and calendars if it asks.",
  page: "https://app.fastmail.com/settings/security", steps: "Under App passwords, press New app password, let it use mail and calendars, and copy what it shows.", calendar: () => ({ start: "https://caldav.fastmail.com/", ends: "fastmail.com" }) };

const NOT_MICROSOFT = "Microsoft no longer lets a program read mail with a password, not even an app password. So AGNTI can't read Outlook, Hotmail, Live or Microsoft 365 mail.";
const NOT_PROTON = "Proton Mail can only be read through Proton's own program on your computer, and AGNTI can't use that yet.";

const BY_DOMAIN: readonly { is: RegExp; found: NonNullable<Found> }[] = [
  { is: /^(?:gmail|googlemail)\.com$/, found: { provider: google } },
  { is: /^(?:icloud|me|mac)\.com$/, found: { provider: apple } },
  { is: /^(?:yahoo\.[a-z]{2,3}(?:\.[a-z]{2})?|ymail\.com|rocketmail\.com)$/, found: { provider: yahoo } },
  { is: /^aol\.(?:com|co\.uk)$/, found: { provider: aol } },
  { is: /^fastmail\.(?:com|fm)$/, found: { provider: fastmail } },
  { is: /^(?:(?:outlook|hotmail|live)\.[a-z]{2,3}(?:\.[a-z]{2})?|msn\.com|passport\.com|[a-z0-9-]+\.onmicrosoft\.com)$/, found: { refused: NOT_MICROSOFT } },
  { is: /^(?:proton\.me|protonmail\.(?:com|ch)|pm\.me)$/, found: { refused: NOT_PROTON } },
];

/** The computers that take in the mail for a domain say who keeps it, for a person whose address is at a domain of their own. */
const BY_TAKER: readonly { ends: string; found: NonNullable<Found> }[] = [
  { ends: ".google.com", found: { provider: google } }, { ends: ".googlemail.com", found: { provider: google } },
  { ends: ".icloud.com", found: { provider: { ...apple, user: "address" } } }, { ends: ".yahoodns.net", found: { provider: yahoo } },
  { ends: ".messagingengine.com", found: { provider: fastmail } },
  { ends: ".protection.outlook.com", found: { refused: NOT_MICROSOFT } }, { ends: ".mx.microsoft", found: { refused: NOT_MICROSOFT } },
  { ends: ".protonmail.ch", found: { refused: NOT_PROTON } },
];

/** Servers somebody could type by hand that let nobody in this way. */
const CLOSED_HOSTS: readonly { ends: string; refused: string }[] = [
  { ends: "outlook.office365.com", refused: NOT_MICROSOFT }, { ends: "outlook.office.com", refused: NOT_MICROSOFT }, { ends: "imap-mail.outlook.com", refused: NOT_MICROSOFT },
];

export const byDomain = (domain: string): Found => BY_DOMAIN.find((p) => p.is.test(domain))?.found ?? null;
export function byTakers(hosts: readonly string[]): Found {
  for (const host of hosts) {
    const name = `.${host.toLowerCase().replace(/\.$/, "")}`;
    const at = BY_TAKER.find((p) => name.endsWith(p.ends));
    if (at !== undefined) return at.found;
  }
  return null;
}
export const closedHost = (host: string): string | null => CLOSED_HOSTS.find((h) => host === h.ends || host.endsWith(`.${h.ends}`))?.refused ?? null;

/** For the screen: where the three most used ones that allow it make an app password, and the ones that give no way in. */
export const WHERE: readonly { name: string; line: string }[] = [google, apple, yahoo].map(({ name, line }) => ({ name, line }));
export const NOT_POSSIBLE = "Outlook, Hotmail, Live and Microsoft 365 no longer let a program read mail this way, so AGNTI can't read those.";
/** The way to the calendars of a mailbox that is connected already, by its server. */
export const calendarOf = (host: string, address: string): DavPlace | null => [google, apple, yahoo, aol, fastmail].find((p) => p.host === host)?.calendar?.(address) ?? null;
