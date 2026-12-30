// One mail out of its bytes: who, when, about what, and its words as plain text. Anyone in the world can send these bytes, so each
// step reads them once and stops at a limit, and what makes no sense is left out.
import { htmlText } from "./html.ts";
import { headerOf, headerText, headersOf, idsIn, peopleIn, typeOf, unquote } from "./headers.ts";
import type { Person } from "./headers.ts";
import { cutAt, letters, oneLine, seen, tidy } from "./words.ts";

/** The most letters of a mail that are kept. */
export const MOST_TEXT = 20_000;
/** The lines of the head that are asked for. */
export const FIELDS = "FROM TO CC DATE SUBJECT MESSAGE-ID IN-REPLY-TO REFERENCES RETURN-PATH LIST-UNSUBSCRIBE LIST-ID AUTO-SUBMITTED PRECEDENCE SENSITIVITY AUTHENTICATION-RESULTS";
const MOST_PEOPLE = 100;
const MOST_PARTS = 60;
const MOST_DEPTH = 8;

export interface Head {
  from: Person; to: string[]; cc: string[]; about: string; /** Its own name, and those of the mails it answers. */ id: string; refs: string[];
  /** The time its sender wrote on it, which can be anything. */ date: number | null;
  /** Written by a person, as far as can be told: no list, no machine, and an address that takes answers. */ person: boolean;
  /** Its sender marked it as private. */ private: boolean;
  /** The mail server it came to says that it does not come from the address it names. */ forged: boolean;
}

const MACHINE = /^(?:mailer-daemon|postmaster|bounces?|notifications?|notify|alerts?|newsletters?|no[-_.]?answer)(?:[-_.+]|@)/;
const NO_REPLY = /not?[-_.]?reply/;

export function readHead(bytes: Buffer): Head | null {
  const h = headersOf(bytes.toString("latin1"));
  const from = peopleIn(headerOf(h, "from"), 1)[0];
  if (from === undefined) return null;
  // A name can hold another address than the one it comes from. Then the address is what is shown.
  // The same goes for a name in which there is nothing to read.
  if (from.name.normalize("NFKC").includes("@") || !/[\p{L}\p{N}]/u.test(from.name)) from.name = "";
  const list = (name: string): string[] => peopleIn((h.get(name) ?? []).join(","), MOST_PEOPLE).map((p) => p.address);
  const date = Date.parse(headerOf(h, "date").slice(0, 60)), auto = headerOf(h, "auto-submitted").trim().toLowerCase();
  const machine = h.has("list-unsubscribe") || h.has("list-id") || (auto !== "" && !/^no\b/.test(auto)) || /^\s*(?:bulk|list|junk|auto_reply)\b/i.test(headerOf(h, "precedence"))
    // A mail that came back has an empty address to go back to.
    || headerOf(h, "return-path").trim() === "<>" || MACHINE.test(from.address) || NO_REPLY.test(from.address);
  // The first says where the talk began, and the last ones what this answers.
  const line = idsIn(headerOf(h, "references"), 1_000), refs = [...idsIn(headerOf(h, "in-reply-to"), 3), ...line.slice(0, 1), ...line.slice(-10)];
  return {
    from, to: list("to"), cc: list("cc"), about: oneLine(headerText(headerOf(h, "subject")), 300), id: idsIn(headerOf(h, "message-id"), 1)[0] ?? "", refs: [...new Set(refs)],
    date: Number.isFinite(date) ? date : null, person: !machine,
    private: /private|personal|confidential/i.test(headerOf(h, "sensitivity")),
    // The server that took it in writes this line above all others. One further down can be the sender's own. Only a plain "fail"
    // is used: a sender who writes that about himself harms nobody.
    forged: /(?:^|[;\s])dmarc\s?=\s?fail\b/i.test(headerOf(h, "authentication-results").replace(/\([^()]*\)/g, " ")),
  };
}

export interface Body { text: string; /** Older mail stood below it and was left out. */ quoted: boolean; /** It is longer than what is kept. */ cut: boolean; /** Something hangs on it that is not read here. */ files: boolean; /** Only an answer of a calendar, such as "Accepted". */ calendar: boolean }
interface Part { kind: "plain" | "html"; text: string; /** It goes on after the bytes that were read. */ open: boolean }
interface Found { files: boolean; calendar: boolean; count: number; end: number }

const NEWLINE = 10;
/** Where the head ends and where the body begins. */
function headEnd(bytes: Buffer): { head: number; body: number } {
  for (let i = 0; ;) {
    const end = bytes.indexOf(NEWLINE, i);
    if (end === -1) return { head: bytes.length, body: bytes.length };
    if (end === i || (end === i + 1 && bytes[i] === 13)) return { head: i, body: end + 1 };
    i = end + 1;
  }
}

/** The parts between the lines that hold the boundary. The last can be cut short, because only the first of a long mail is read. */
function partsOf(body: Buffer, boundary: string): Buffer[] {
  const mark = Buffer.from(`--${boundary}`, "latin1"), out: Buffer[] = [];
  let from = -1;
  for (let i = body.indexOf(mark); i !== -1 && out.length < MOST_PARTS; i = body.indexOf(mark, i + mark.length)) {
    if (i > 0 && body[i - 1] !== NEWLINE) continue;
    const after = i + mark.length, last = body[after] === 45 && body[after + 1] === 45;
    // One boundary can begin with another.
    if (!last && body[after] !== undefined && ![10, 13, 32, 9].includes(body[after]!)) continue;
    if (from !== -1) out.push(body.subarray(from, i > 1 && body[i - 2] === 13 ? i - 2 : i - 1));
    const line = body.indexOf(NEWLINE, after);
    if (last || line === -1) return out;
    from = line + 1;
  }
  if (from !== -1 && out.length < MOST_PARTS) out.push(body.subarray(from));
  return out;
}

function decoded(body: Buffer, how: string): Buffer {
  const way = how.trim().toLowerCase();
  if (way === "base64") return Buffer.from(body.toString("latin1").replace(/[^A-Za-z0-9+/]+/g, ""), "base64");
  return way === "quoted-printable" ? unquote(body.toString("latin1"), false) : body;
}

function walk(bytes: Buffer, deep: number, outer: string, found: Found): Part[] {
  if (++found.count > MOST_PARTS * 2) return [];
  const at = headEnd(bytes), h = headersOf(bytes.toString("latin1", 0, Math.min(at.head, 32 * 1024)));
  const said = headerOf(h, "content-type"), { type, more } = typeOf(said === "" ? outer : said), body = bytes.subarray(at.body);
  const kept = typeOf(headerOf(h, "content-disposition"));
  if (type.startsWith("multipart/")) {
    const boundary = more.get("boundary") ?? "";
    if (deep >= MOST_DEPTH || boundary === "" || boundary.length > 200) return [];
    const parts = partsOf(body, boundary).map((p) => walk(p, deep + 1, type === "multipart/digest" ? "message/rfc822" : "text/plain", found));
    // The same words said in several ways: the plain one, unless it says nothing.
    if (type === "multipart/alternative") return parts.find((p) => p.some((x) => x.kind === "plain" && x.text.trim() !== "")) ?? parts.findLast((p) => p.length > 0) ?? [];
    return parts.flat();
  }
  if (type === "text/calendar") { if (/^(?:reply|counter)$/i.test(more.get("method") ?? "")) found.calendar = true; return []; }
  const plain = type === "text/plain" || type === "" || type === "text";
  if ((!plain && type !== "text/html") || kept.type === "attachment" || kept.more.has("filename")) {
    // A picture inside the mail and a signature of a program are not worth a word.
    if (!/^(?:image\/|application\/(?:pkcs7-signature|x-pkcs7-signature|pgp-signature|ms-tnef))/.test(type) || kept.type === "attachment") found.files = true;
    return [];
  }
  return [{ kind: plain ? "plain" : "html", text: letters(decoded(body, headerOf(h, "content-transfer-encoding")), more.get("charset") ?? null), open: bytes.byteOffset + bytes.length >= found.end }];
}

/** What says that older mail comes now: "On Tuesday Ann wrote:", in the languages it is seen in most. The address can stand after it. */
const WROTE = /(?:\bwrote|\bschrieb|\ba écrit|\bescribió|\bha scritto|\bschreef|\bskrev|\bescreveu)(?:[^\p{L}]{0,40}|[^:]{0,120}@[^:]{0,120}):$/iu;
const BEGINS = /^(?:on|am|le|el|il|op|den|em)\b/i;
const ORIGINAL = /^[-_ ]{3,}\s?(?:original message|ursprüngliche nachricht|message d'origine|mensaje original|messaggio originale|oorspronkelijk bericht)\s?[-_ ]{3,}$/i;
const FROM_LINE = /^\W{0,4}(?:from|von|de|da|van)\W{0,4}:/i;
const ABOUT_LINE = /^\W{0,4}(?:subject|betreff|objet|asunto|oggetto|onderwerp|assunto)\W{0,4}:/i;

/** The words without the older mail below them. Answers written between the lines of the older mail stay where they are. */
export function withoutOlder(text: string): { text: string; quoted: boolean } {
  const lines = text.split("\n"), short = (i: number): string => (lines[i] ?? "").slice(0, 400).trim();
  const cut = (at: number): { text: string; quoted: boolean } => { const left = tidy(lines.slice(0, at).join("\n")); return left === "" ? { text, quoted: false } : { text: left, quoted: true }; };
  for (let i = 0; i < lines.length; i++) {
    const l = short(i);
    if (l === "" || l.startsWith(">")) continue;
    if (ORIGINAL.test(l)) return cut(i);
    // The head of the older mail, written out: From, Sent, To, Subject.
    if (FROM_LINE.test(l) && [1, 2, 3, 4, 5, 6, 7].some((k) => ABOUT_LINE.test(short(i + k)))) return cut(/^[-_]{5,}$/.test(short(i - 1)) ? i - 1 : i);
  }
  // The end where everything is quoted or empty, and the line above it that says whose words those are.
  let tail = lines.length, quotes = 0;
  for (; tail > 0 && (short(tail - 1) === "" || short(tail - 1).startsWith(">")); tail--) if (short(tail - 1) !== "") quotes++;
  // Such a line is often broken in two or three.
  for (let first = tail - 1, said = ""; first >= 0 && first >= tail - 4 && short(first) !== ""; first--) {
    said = `${short(first)} ${said}`.trim();
    if (!WROTE.test(said)) continue;
    let from = first;
    for (let up = first; up >= 0 && up >= tail - 4 && short(up) !== ""; up--) if (BEGINS.test(short(up))) { from = up; break; }
    return cut(from);
  }
  return quotes > 0 ? cut(tail) : { text, quoted: false };
}

/** The words of a mail, out of its first bytes. `more` says that there are bytes after these. */
export function readBody(bytes: Buffer, about: string, more: boolean): Body {
  const found: Found = { files: false, calendar: false, count: 0, end: bytes.byteOffset + bytes.length };
  const parts = walk(bytes, 0, "text/plain", found);
  // What somebody passes on is what they want read, so there the older mail stays.
  const passed = /^\s*(?:fwd?|wg|tr|rv|i|enc)\s*:/i.test(about.slice(0, 40)), room = MOST_TEXT * 4;
  let quoted = false;
  const write = (whole: boolean): string => {
    const out: string[] = [];
    for (let left = room, i = 0; i < parts.length && left > 0; i++) {
      const p = parts[i]!, r = p.kind === "plain" ? { text: cutAt(p.text, left), quoted: false } : htmlText(p.text, left, whole);
      quoted ||= r.quoted; left -= r.text.length; out.push(r.text);
    }
    return tidy(seen(out.join("\n\n")));
  };
  let text = write(passed);
  // Nothing but older mail: then that is the mail.
  if (text === "" && quoted) { quoted = false; text = write(true); } else if (!passed) { const r = withoutOlder(text); text = r.text; quoted ||= r.quoted; }
  const cut = text.length > MOST_TEXT || (more && !quoted && parts.some((p) => p.open));
  return { text: tidy(cutAt(text, MOST_TEXT)), quoted, cut, files: found.files, calendar: found.calendar };
}
