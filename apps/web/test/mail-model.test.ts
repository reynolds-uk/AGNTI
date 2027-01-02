import test from "node:test";
import assert from "node:assert/strict";
import { aboutWords, broughtWords, cameWords, isWhole, mailParts, mailShareBody, moreWords, mailSeenWords, oldMailWords, oldestFirst, parseFound, parseMail, parseMailboxes, parseWaiting, sinceWords } from "../src/mail-model.ts";
import type { Waiter } from "../src/mail-model.ts";
import { isKnownAddress, isMailLink, routeFromAddress, routeTab } from "../src/route-model.ts";

const NOW = new Date(2026, 11, 29, 13, 0);
const waiter = (day: number, name = "Ann"): Waiter => ({ key: `${name}${day}`, name, address: "ann@glass.example", about: "The quote", since: new Date(2026, 11, day, 9).getTime(), times: 1, known: false });

test("a reply is read with care, and one that makes no sense is none", () => {
  for (const bad of [null, 3, [], {}, { waiting: 1 }]) for (const parse of [parseMailboxes, parseFound, parseWaiting, parseMail]) assert.equal(parse(bad), null);
  const v = parseWaiting({ waiting: [{ key: "k", address: "a@b.example", name: null, about: null, since: "2026-12-28T09:00:00Z", times: 0 }, { key: "x" }, { key: "y", address: "c@d.example", since: "never" }], all: 7, mailboxes: [{ id: "m", address: "s@t.example" }, 3] })!;
  assert.deepEqual([v.waiting.map((w) => [w.name, w.about, w.times]), v.all, v.mailboxes.length], [[["a@b.example", "", 1]], 7, 1]);
  assert.equal(parseMailboxes({ mailboxes: [{ id: "m", address: "s@t.example", shared: "yes" }] })!.mailboxes[0]!.shared, false, "only a plain yes is one");
  assert.deepEqual([parseMail({ mail: { key: "k", address: "a@b.example" } })!.text, parseMail({ mail: { key: "k", address: "a@b.example", text: "" } })!.text], [null, ""]);
});

test("the words beside a line, and those waiting, the longest first", () => {
  assert.deepEqual([28, 29, 5].map((d) => sinceWords(waiter(d), NOW)), ["since yesterday", "since today", "since the 5th"]);
  assert.deepEqual([moreWords({ all: 12 }, 5), moreWords({ all: 5 }, 5)], ["And 7 more", null]);
  assert.deepEqual(["Re: AW: Quote", "RE[2]: Quote", "Regarding", " re: "].map(aboutWords), ["Quote", "Quote", "Regarding", "No subject"]);
  assert.deepEqual(oldestFirst([waiter(29), waiter(16), waiter(28)]).map((w) => sinceWords(w, NOW)), ["since the 16th", "since yesterday", "since today"]);
  assert.equal(cameWords(new Date(2026, 11, 5, 9, 5).getTime(), NOW), "Saturday 5th December at 09:05");
  assert.match(mailShareBody(["Strong AI", "Other AI"]), /For now that is Strong AI and Other AI\..*not take back/);
});

test("a link in a mail is the very address it leads to, and nothing else becomes one", () => {
  assert.deepEqual(mailParts("See https://quay.example/a?b=1. Or (http://x.example/y)!"), [{ text: "See " }, { link: "https://quay.example/a?b=1" }, { text: ". Or (" }, { link: "http://x.example/y" }, { text: ")!" }]);
  assert.deepEqual(mailParts("https://en.wiki.example/Quay_(harbour)"), [{ link: "https://en.wiki.example/Quay_(harbour)" }]);
  // Letters of another alphabet that look like a bank's name are shown as what they are.
  assert.deepEqual(mailParts("https://b\u0430nk.example/"), [{ link: "https://xn--bnk-6cd.example/" }]);
  for (const plain of ["https://bank.example@evil.example/", "javascript:alert(1)", "data:text/html,x", "https://", "ann@glass.example", "<b>x</b>"]) assert.deepEqual(mailParts(plain), [{ text: plain }], plain);
  assert.equal(mailParts("https://a.example ".repeat(1_000)).filter((p) => "link" in p).length, 300);
});

test("mail that could not be read for a while is said, with from when what is shown is", () => {
  const box = (readAt: Date | null, problem: string | null = "No.") => ({ id: "m", address: "sam@field.example", readAt: readAt?.toISOString() ?? null, problem });
  assert.equal(oldMailWords({ mailboxes: [box(new Date(2026, 11, 28, 9))] }, NOW), "sam@field.example can't be read now. What you see is from yesterday at 09:00.");
  assert.equal(oldMailWords({ mailboxes: [box(null)] }, NOW), "sam@field.example can't be read now.");
  assert.equal(oldMailWords({ mailboxes: [box(new Date(2026, 11, 29, 12, 30)), box(new Date(2026, 11, 1), null)] }, NOW), null);
});

test("an AI that is never told of mail is named, whatever is chosen", () => {
  assert.equal(mailSeenWords(false, ["A"], ["G"]), "No company is sent anything from it. G is never told of your mail: AGNTI can't be sure that its own tools are off.");
  assert.equal(mailSeenWords(true, [], ["G"]), "G is never told of your mail: AGNTI can't be sure that its own tools are off.");
  assert.equal(mailSeenWords(true, ["A"], []), "A is told of it with your questions.");
  assert.equal(parseWaiting({ waiting: [], mailboxes: [], cut: true })!.cut, true);
});

test("the page of those who are waiting has an address under Today", () => {
  for (const a of ["/mail", "/mail/"]) assert.deepEqual([isMailLink(a), isKnownAddress(a), routeTab(routeFromAddress(a))], [true, true, "today"]);
  assert.equal(isKnownAddress("/mail/x"), false);
});

test("the way to an app password is read with care, a whole one is known when it is pasted, and what came with it is said", () => {
  const found = (f: object) => parseFound({ found: { name: "Post", line: "There", ...f }, refused: null })!.found!;
  assert.deepEqual(found({}), { name: "Post", line: "There", page: null, steps: "", looks: null, calendar: false, first: null });
  const whole = found({ page: "https://post.example/new", steps: "Press it", looks: "four fours", calendar: true, first: { line: "Turn it on", page: "https://post.example/2" } });
  assert.deepEqual([whole.page, whole.calendar, whole.first], ["https://post.example/new", true, { line: "Turn it on", page: "https://post.example/2" }]);
  for (const page of ["javascript:alert(1)", "http://post.example/", 7]) assert.deepEqual([found({ page }).page, found({ first: { line: "x", page } }).first], [null, null]);
  for (const t of ["abcd efgh ijkl mnop", "abcdefghijklmnop", " ABCDefghijklmnop "]) assert.equal(isWhole("sixteen letters", t), true, t);
  for (const t of ["abcd efgh ijkl", "abcdefghijklmno1", "my own password!"]) assert.equal(isWhole("sixteen letters", t), false, t);
  assert.deepEqual([isWhole("four fours", "abcd-efgh-ijkl-mnop"), isWhole("four fours", "abcdefghijklmnop"), isWhole(null, "abcdefghijklmnop")], [true, false, false]);
  const b = (names: string[], left: string[] = [], problem: string | null = null) => broughtWords({ names, left, problem });
  assert.deepEqual([broughtWords(null), b(["Home"]), b(["Home", "Work"], ["Old"]), b([]), b([], ["Old"]), b([], [], "No.")], [null, "One calendar too: Home.", "2 calendars too: Home and Work. There was no room for Old.", "No new calendar was found in it.", "There was no room for Old.", "Its calendars did not come with it. No."]);
});
