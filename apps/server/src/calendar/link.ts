// The one link of an event that is worth a button: the way into a video meeting, or an address the event itself is at. Every
// pattern here goes over the words once: a stranger can write them, and as long as they like.
import { insideLink, isMeeting } from "./adapters/meetings.ts";

export interface EventLink {
  url: string;
  /** The way into a meeting on a service that is known here, so its host says enough. Any other is shown as the whole address. */
  join: boolean;
}

const LINK = /https:\/\/[^\s"'<>()[\]{}\\|^`]{1,1990}/gi;
const MOST_LINKS = 40;
const MOST_ADDRESS = 1_000;
/** One that has to be read whole before it is pressed. */
const MOST_SHOWN = 200;

/** Takes these signs off both ends. A pattern that looks for the end of a run tries it from every sign in the run. */
function without(text: string, signs: string, front = true): string {
  let from = 0, to = text.length;
  while (front && from < to && signs.includes(text[from]!)) from++;
  while (to > from && signs.includes(text[to - 1]!)) to--;
  return text.slice(from, to);
}

/** An address that may be opened from an event: https, with no name or password in it that could pass for the host. */
export function webAddress(text: string): URL | null {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.username === "" && url.password === "" && url.href.length <= MOST_ADDRESS ? url : null;
  } catch { return null; }
}

function linksIn(text: string): URL[] {
  const found: URL[] = [];
  let seen = 0;
  for (const [link] of text.slice(0, 20_000).matchAll(LINK)) {
    if (++seen > MOST_LINKS) break;
    // Where one address only leads on to another, it is the other that is looked at, and shown.
    const inside = insideLink(without(link.replace(/&amp;/gi, "&"), ".,;:!?*_", false));
    const url = inside === null ? null : webAddress(inside);
    if (url !== null) found.push(url);
  }
  return found;
}

export function linkOf(event: { place: string; url: string; about: string; meeting: string[] }): EventLink | null {
  const near = [...event.meeting.flatMap(linksIn), ...linksIn(event.place), ...linksIn(event.url)];
  const meeting = near.find(isMeeting) ?? linksIn(event.about).find(isMeeting);
  if (meeting !== undefined) return { url: meeting.href, join: true };
  const other = near.find((url) => url.href.length <= MOST_SHOWN);
  return other === undefined ? null : { url: other.href, join: false };
}

/** A place on one line, without the links in it, which have a button of their own. */
export const placeWords = (place: string): string => place.replace(/https?:\/\/\S+/gi, " ").split("\n").map((line) => without(line.replace(/\s+/g, " "), " ;,|-")).filter((line) => line !== "").join(", ");
