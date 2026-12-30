import { test } from "node:test";
import assert from "node:assert/strict";
import { MailError } from "../src/mail/errors.ts";
import type { MailWhy } from "../src/mail/errors.ts";
import { reach } from "../src/mail/net.ts";
import type { MailNet } from "../src/mail/net.ts";
import type { Mailbox } from "../src/mail/store.ts";
import { NEW_READ } from "../src/mail/store.ts";
import { setOf, tryDoor, visit } from "../src/mail/visit.ts";
import { COMMANDS, LIMITS, quoted, secure, wordsOf } from "../src/mail/wire.ts";
import type { Command } from "../src/mail/wire.ts";
import { FROM_A_LIST, FROM_GMAIL, FROM_OUTLOOK, folder, mailServer, netTo } from "./adapters/mail-kit.ts";
import type { Door, MailServer } from "./adapters/mail-kit.ts";

const BOX: Mailbox = { id: "mbx-aaaaaaaaaa", address: "sam@field.example", user: "sam@field.example", host: "imap.example.com", port: 993, shared: false, addedAt: "" };
const NOW = new Date("2026-12-29T09:00:00Z");
const PASSWORD = "abcdefghijklmnop";
const go = (net: MailNet, was = NEW_READ) => visit(net, { box: BOX, password: PASSWORD, was, now: NOW, signal: new AbortController().signal });
const HOME = (): Door["folders"] => ({ INBOX: folder([FROM_OUTLOOK, FROM_GMAIL, FROM_A_LIST]), Sent: folder([{ from: "Sam Field <sam@field.example>", to: "zoe@quay.example", about: "The front window", id: "sam-1", at: "2026-12-28T08:02:00Z" }], { says: ["\\Sent"] }) });

async function withServer(door: Partial<Door>, run: (s: MailServer) => Promise<void>): Promise<void> {
  const s = await mailServer({ folders: HOME(), ...door });
  try { await run(s); } finally { await s.close(); }
}
const why = (is: MailWhy) => (e: unknown): boolean => { assert.ok(e instanceof MailError, String(e)); assert.equal(e.why, is); return true; };

test("a mailbox is read with commands that only read, whatever the pieces its answers come in", async () => {
  for (const crumbs of [undefined, 1, 7, 1_000]) await withServer(crumbs === undefined ? {} : { crumbs }, async (s) => {
    const { read, more, failed } = await go(netTo(s));
    assert.deepEqual([more, failed, s.wrong], [false, null, []]);
    assert.deepEqual(read.mails.map((m) => [m.from.name, m.person, m.text!.split("\n")[0]]), [["Zoë Marsh", true, "Hi Sam,"], ["Okafor, Daniel", true, "Dear Sam,"], ["Quay Coffee", false, "20% off"]]);
    assert.deepEqual(read.sents.map((x) => [x.to, x.about]), [[["zoe@quay.example"], "The front window"]]);
    assert.deepEqual(read.wrote, { "zoe@quay.example": true, "daniel.okafor@council.example": false });
    for (const line of s.heard) {
      assert.match(line, /^a\d+ (?:CAPABILITY|LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH|LOGOUT)\b/);
      // Asking for the words of a mail in the other way would mark it as read.
      if (line.includes("FETCH")) assert.doesNotMatch(line, /BODY\[|RFC822|BODY\.PEEK\[\](?!<0\.\d+>)/);
    }
  });
});

test("no command but the ones that read can be sent, and nothing can be put after one", async () => {
  assert.deepEqual([...COMMANDS], ["CAPABILITY", "LOGIN", "AUTHENTICATE PLAIN", "LIST", "EXAMINE", "UID SEARCH", "UID FETCH", "LOGOUT"]);
  await withServer({}, async (s) => {
    const wire = await reach(netTo(s), BOX.host, 993, new AbortController().signal);
    for (const other of ["SELECT", "STORE", "UID STORE", "APPEND", "COPY", "UID MOVE", "EXPUNGE", "DELETE", "CREATE", "toString"]) await assert.rejects(wire.ask(other as Command, '"INBOX"'), why("strange"));
    await assert.rejects(wire.ask("EXAMINE", '"INBOX"\r\na9 EXPUNGE'), why("strange"));
    wire.drop();
    assert.deepEqual(s.heard, []);
  });
  assert.equal(quoted('a"b\\c'), '"a\\"b\\\\c"');
  for (const bad of ["a\r\nb", "a\nb", "é", "a\0b"]) assert.equal(quoted(bad), null, JSON.stringify(bad));
  assert.equal(setOf([5, 3, 4, 9]), "3:5,9");
});

test("no password is said to a server that can't prove who it is", async () => {
  const doors: [Partial<Door>, Partial<MailNet>][] = [
    [{ names: ["imap.other.example"] }, {}], [{ years: [2020, 2021] }, {}],
    // Signed by nobody this computer knows.
    [{}, { open: (host) => secure(host, port, ["127.0.0.1"]) }],
  ];
  let port = 0;
  for (const [door, more] of doors) await withServer(door, async (s) => { port = s.port; await assert.rejects(go(netTo(s, more)), why("certificate")); assert.deepEqual(s.heard, []); });
});

test("a server inside the house is not gone to, and the line goes to the numbers that were looked at", async () => {
  await withServer({}, async (s) => {
    for (const ip of ["127.0.0.1", ["192", "168", "1", "9"].join("."), "::1", "169.254.169.254", "::ffff:127.0.0.1"]) {
      let opened = false;
      await assert.rejects(go(netTo(s, { look: async () => ["93.184.216.34", ip], open: () => { opened = true; throw new Error("no"); } })), why("inside"));
      assert.equal(opened, false, ip);
    }
    const seen: (readonly string[])[] = [], net = netTo(s);
    await go({ ...net, open: (host, port, ips) => { seen.push(ips); return net.open(host, port, ips); } });
    assert.deepEqual(seen, [["93.184.216.34"]]);
    await assert.rejects(go(netTo(s, { look: async () => { throw new Error("ENOTFOUND sam"); } })), why("away"));
  });
});

test("a password with other letters, or a server without LOGIN, gets the other way in, and one that has neither is told", async () => {
  const signal = new AbortController().signal;
  await withServer({ can: ["AUTH=PLAIN", "LOGINDISABLED"] }, async (s) => {
    await tryDoor(netTo(s), BOX, PASSWORD, signal);
    assert.equal(s.heard[0], "a1 AUTHENTICATE PLAIN");
    assert.ok(!s.heard.join("\n").includes(PASSWORD));
    await assert.rejects(tryDoor(netTo(s), BOX, "wrong", signal), why("refused"));
  });
  await withServer({ password: "schlüssel" }, async (s) => { await tryDoor(netTo(s), BOX, "schlüssel", signal); assert.equal(s.heard[0], "a1 AUTHENTICATE PLAIN"); });
  await withServer({ password: 'a "b" \\c' }, async (s) => { await tryDoor(netTo(s), BOX, 'a "b" \\c', signal); assert.match(s.heard[0]!, /^a1 LOGIN /); });
  await withServer({ can: ["LOGINDISABLED", "AUTH=XOAUTH2"] }, async (s) => { await assert.rejects(tryDoor(netTo(s), BOX, PASSWORD, signal), why("closed")); assert.deepEqual(s.heard, []); });
});

test("a server that is broken, busy, slow or no mail server is told apart, and the reading ends", async () => {
  const on = (command: string, words: string): Partial<Door> => ({ odd: ({ command: c, tag, say }) => { if (c !== command) return false; say(words.replaceAll("TAG", tag)); return true; } });
  const cases: [string, Partial<Door>, MailWhy, Partial<MailNet>?][] = [
    ["goodbye at the door", { greeting: "* BYE Too many connections\r\n" }, "busy"],
    ["a web server", { greeting: "HTTP/1.1 400 Bad Request\r\n\r\n" }, "not-mail"],
    ["somebody is in already", { greeting: "* PREAUTH welcome\r\n" }, "not-mail"],
    ["goodbye in the middle", on("UID SEARCH", "* SEARCH 3\r\n* BYE Shutting down\r\n"), "busy"],
    ["busy at the sign-in", on("LOGIN", "TAG NO [UNAVAILABLE] Try later\r\n"), "busy"],
    ["wrong password", on("LOGIN", "TAG NO [AUTHENTICATIONFAILED] no\r\n"), "refused"],
    ["a line that never ends", on("UID SEARCH", `* SEARCH ${"3 ".repeat(1_000)}`), "too-much", { limits: { line: 1_000 } }],
    ["a piece without measure", on("UID FETCH", "* 1 FETCH (UID 3 BODY[] {4294967295}\r\n"), "too-much"],
    ["more than one visit takes", on("UID SEARCH", "* 1 EXISTS\r\n".repeat(1_000)), "too-much", { limits: { all: 5_000 } }],
    ["answers without end", on("UID SEARCH", "* 1 EXISTS\r\n".repeat(200)), "too-much", { limits: { answers: 100 } }],
    ["brackets that don't close", on("UID FETCH", "* 1 FETCH (UID 3 FLAGS (\\Seen)\r\nTAG OK\r\n"), "strange"],
    ["brackets without end", on("LIST", `* LIST ${"(".repeat(100)}\r\nTAG OK\r\n`), "strange"],
    ["somebody else's answer", on("EXAMINE", "a77 OK\r\n"), "strange"],
    ["asked to go on for nothing", on("EXAMINE", "+ more\r\n"), "strange"],
    ["no number for the folder", on("EXAMINE", "* 1 EXISTS\r\nTAG OK\r\n"), "strange"],
    ["no inbox", on("EXAMINE", "TAG NO none\r\n"), "no-inbox"],
    ["it hangs up", { odd: ({ command, socket }) => { if (command !== "UID SEARCH") return false; socket.destroy(); return true; } }, "away"],
    ["it says nothing", { odd: ({ command }) => command === "UID SEARCH" }, "slow", { limits: { answerMs: 50 } }],
    ["it says nothing at the door", { greeting: "* OK" }, "slow", { limits: { connectMs: 50 } }],
    ["one letter at a time, for ever", { odd: ({ command, socket }) => { if (command !== "UID SEARCH") return false; const t = setInterval(() => socket.write("3"), 5); socket.on("close", () => clearInterval(t)); return true; } }, "slow", { limits: { answerMs: 100 } }],
  ];
  for (const [name, door, is, net] of cases) await withServer(door, async (s) => { await assert.rejects(go(netTo(s, net)), (e) => { assert.ok(e instanceof MailError, name); assert.equal(e.why, is, name); return true; }); });
});

test("the owner taking a mailbox away ends the reading", async () => {
  const halt = new AbortController();
  await withServer({ odd: ({ command }) => { if (command !== "UID SEARCH") return false; halt.abort(); return true; } }, async (s) => {
    await assert.rejects(visit(netTo(s), { box: BOX, password: PASSWORD, was: NEW_READ, now: NOW, signal: halt.signal }), MailError);
  });
});

test("the words of an answer: lists, strings, pieces and brackets with spaces in them", () => {
  assert.deepEqual(wordsOf([{ text: String.raw`3 FETCH (UID 7 FLAGS (\Seen $x) BODY[HEADER.FIELDS (FROM TO)]<0> `, piece: Buffer.from("a)\r\n(") }, { text: String.raw` X "a \"b\" (c" Y NIL Z "")`, piece: null }]),
    ["3", "FETCH", ["UID", "7", "FLAGS", ["\\Seen", "$x"], "BODY[HEADER.FIELDS (FROM TO)]<0>", Buffer.from("a)\r\n("), "X", 'a "b" (c', "Y", null, "Z", ""]]);
  for (const bad of ["(", ")", '"a', '"a\\', "BODY[x", "a (b"]) assert.throws(() => wordsOf([{ text: bad, piece: null }]), MailError, bad);
});

test("the folder with sent mail is found by what the server says of it, or by its name, and is missed out loud", async () => {
  const sent = () => folder([{ from: "sam@field.example", to: "zoe@quay.example", about: "Hello", id: "s", at: "2026-12-28T10:00:00Z" }]);
  for (const name of ["Sent", "Sent Items", "INBOX/Sent", "Gesendet", "Envoy&AOk-s", "Sent Messages"]) await withServer({ folders: { INBOX: folder([]), Archive: folder([]), [name]: sent() } }, async (s) => { const { read } = await go(netTo(s)); assert.deepEqual([read.noSent, read.sent?.name, read.sents.length], [false, name, 1]); });
  await withServer({ folders: { INBOX: folder([]), Sent: folder([]), "Verstuurd 2026": { ...sent(), says: ["\\Sent"] } } }, async (s) => { assert.equal((await go(netTo(s))).read.sent?.name, "Verstuurd 2026"); });
  await withServer({ folders: { INBOX: folder([FROM_GMAIL]), Archive: folder([]) } }, async (s) => { const { read } = await go(netTo(s)); assert.deepEqual([read.noSent, read.mails.length], [true, 1]); });
  // One that has a name nobody could say back is passed over.
  await withServer({ folders: HOME(), odd: ({ command, tag, say }) => { if (command !== "LIST") return false; say(`* LIST (\\Sent) "/" {6}\r\nSe\r\nnt\r\n* LIST (\\Noselect \\Sent) "/" Sent\r\n${tag} OK\r\n`); return true; } }, async (s) => { assert.equal((await go(netTo(s))).read.noSent, true); });
});

test("the next visit asks only for what is new, and drops what is no longer in the inbox", async () => {
  await withServer({}, async (s) => {
    const first = (await go(netTo(s))).read;
    s.heard.length = 0;
    const again = (await go(netTo(s), first)).read;
    assert.deepEqual(again.mails, first.mails);
    assert.equal(s.heard.filter((l) => /BODY/.test(l)).length, 0, "nothing is fetched twice");
    const inbox = s.door.folders.INBOX!;
    inbox.mails = [...inbox.mails.slice(1), ...folder([{ uid: 40, about: "New", id: "new", at: "2026-12-29T08:30:00Z" }]).mails];
    inbox.mails[0]!.flags = ["\\Seen", "\\Answered"];
    const later = (await go(netTo(s), first)).read;
    assert.deepEqual(later.mails.map((m) => [m.about.slice(0, 8), m.answered]), [["Re: The ", true], ["New", false], ["20% off ", false]]);
    // The numbers stand for other mails now, so all is read again.
    inbox.validity++;
    s.heard.length = 0;
    const anew = (await go(netTo(s), later)).read;
    assert.equal(anew.mails.length, 3);
    assert.ok(s.heard.some((l) => l.includes("UID FETCH 6,9,40 (UID FLAGS INTERNALDATE")));
  });
});

test("one mail that is broken, or a server that leaves one out, keeps nothing else from being read", async () => {
  const inbox = folder([{ about: "Good", id: "g" }, { about: "Second", id: "h" }]);
  inbox.mails.push({ uid: 20, flags: [], came: "2026-12-29T08:00:00Z", raw: Buffer.from("no head at all") }, { uid: 21, flags: [], came: "2026-12-29T08:00:00Z", raw: Buffer.from([0, 255, 10, 13, 10, 61]) });
  await withServer({ folders: { INBOX: inbox } }, async (s) => { const { read, failed, more } = await go(netTo(s)); assert.deepEqual([read.mails.map((m) => m.about), failed, more, read.inbox?.high], [["Second", "Good"], null, false, 21]); });
  // The words can't be had: who wrote and about what is good all the same, and the rest is asked for the next time.
  let calls = 0;
  await withServer({ odd: ({ command, rest, tag, say }) => { if (command !== "UID FETCH" || !rest.includes("PEEK[]")) return false; say(calls++ === 0 ? `${tag} NO [SERVERBUG] oh\r\n` : `${tag} OK\r\n`); return true; } }, async (s) => {
    const { read, more, failed } = await go(netTo(s));
    assert.deepEqual([read.mails.map((m) => m.text), more], [[null, null, null], true]);
    assert.ok(failed instanceof MailError);
    const next = await go(netTo(s), read);
    assert.deepEqual([next.read.mails.map((m) => m.text), next.more, next.failed], [["", "", ""], false, null]);
  });
  // A server that can't give one of them says no after it gave the others.
  await withServer({ odd: ({ command, rest, tag, say }) => { if (command !== "UID FETCH" || !rest.includes("INTERNALDATE")) return false; say(`* 1 FETCH (UID 3 FLAGS () INTERNALDATE "29-Dec-2026 08:00:00 +0000" BODY[HEADER.FIELDS (FROM)]<0> "From: a@b.example")\r\n${tag} NO some could not be fetched\r\n`); return true; } }, async (s) => { assert.deepEqual((await go(netTo(s))).read.mails.map((m) => m.from.address), ["a@b.example"]); });
});

test("only the last fourteen days are kept, at most 500 mails, and people before lists", async () => {
  const days = folder([{ about: "Old", at: "2026-12-14T08:59:00Z", id: "o" }, { about: "Just", at: "2026-12-15T09:01:00Z", id: "j" }, { about: "Says it is old", at: "2026-12-10T00:00:00Z", came: "2026-12-28T00:00:00Z", id: "s" }, { about: "From tomorrow", at: "2030-01-01T00:00:00Z", came: "2026-12-28T00:00:00Z", id: "t" }]);
  await withServer({ folders: { INBOX: days } }, async (s) => { const { read } = await go(netTo(s)); assert.deepEqual(read.mails.map((m) => [m.about, new Date(m.at).toISOString()]), [["From tomorrow", "2026-12-28T00:00:00.000Z"], ["Says it is old", "2026-12-28T00:00:00.000Z"], ["Just", "2026-12-15T09:01:00.000Z"]]); });
  const many = folder([...Array.from({ length: 30 }, (_, i) => ({ about: `Ann ${i}`, id: `a${i}`, from: `ann${i % 5}@glass.example`, at: "2026-12-20T08:00:00Z" })), ...Array.from({ length: 520 }, (_, i) => ({ about: `List ${i}`, id: `l${i}`, at: "2026-12-28T08:00:00Z", more: ["List-Id: <x.example>"] }))]);
  await withServer({ folders: { INBOX: many } }, async (s) => { const { read } = await go(netTo(s)); assert.deepEqual([read.mails.length, read.mails.filter((m) => m.person).length], [500, 30]); });
});

test("all the answers to one command together have a limit, in words and in bytes, and what nobody asked for is not kept", async () => {
  // Each of these lines is allowed by itself. Without a limit for all of them they fill the memory.
  for (const line of [`* 1 FETCH (${"(1)".repeat(100_000)})\r\n`, `* SEARCH${" 1".repeat(100_000)}\r\n`]) {
    let sent = 0;
    await withServer({ odd: ({ command, socket }) => {
      if (command !== "UID SEARCH") return false;
      void (async () => { for (let i = 0; i < 100 && !socket.destroyed; i++) { sent++; if (!socket.write(line)) await new Promise<void>((ok) => { socket.once("drain", ok); socket.once("close", () => ok()); }); } })();
      return true;
    } }, async (s) => { await assert.rejects(go(netTo(s)), why("too-much")); });
    assert.ok(sent < 100, "it hung up in the middle");
  }
  await withServer({ odd: ({ command, say }) => { if (command === "EXAMINE") say(`${"* 5 FETCH (FLAGS (a))\r\n".repeat(50)}* OK [ALERT] x\r\n* LIST () "/" x\r\n`); return false; } }, async (s) => {
    const wire = await reach(netTo(s), BOX.host, 993, new AbortController().signal);
    await wire.signIn(BOX.user, PASSWORD);
    assert.deepEqual((await wire.ask("EXAMINE", '"INBOX"')).data, [["OK", "UIDVALIDITY 1700000001"]]);
    assert.deepEqual((await wire.ask("UID SEARCH", "SINCE 1-Dec-2026")).data.map((d) => d[0]), ["SEARCH"]);
    wire.drop();
  });
  assert.ok(LIMITS.words <= 300_000 && LIMITS.bytes <= 4 * 1024 * 1024);
});

const ANN = { from: "Ann Lee <ann@glass.example>", about: "Please sign by Friday", id: "ann-1", at: "2026-12-27T08:00:00Z", uid: 5 };
const WROTE_ANN = folder([{ from: "Sam <sam@field.example>", to: "ann@glass.example", about: "Older thing", id: "s1", at: "2026-01-20T08:00:00Z" }], { says: ["\\Sent"] });
const crowd = (n: number, one = false) => Array.from({ length: n }, (_, i) => ({ from: `Eve <e${one ? 0 : i}@evil.example>`, about: `Hello ${i}`, id: `e${i}`, at: "2026-12-28T08:00:00Z", uid: 10 + i, body: "x" }));

test("a crowd of strangers takes nobody's place that the owner has written to, and what was left out comes back when there is room", async () => {
  await withServer({ folders: { INBOX: folder([ANN, ...crowd(600)]), Sent: WROTE_ANN } }, async (s) => {
    const names = (r: { mails: { from: { address: string } }[] }) => r.mails.filter((m) => m.from.address === "ann@glass.example").length;
    const first = (await go(netTo(s))).read;
    assert.deepEqual([names(first), first.mails.length, first.left.people.length, first.mails[0]!.from.name], [1, 251, 350, "Ann Lee"]);
    s.heard.length = 0;
    const same = (await go(netTo(s), first)).read;
    assert.deepEqual([same.mails.length, same.left.people.length, s.heard.filter((l) => l.includes("BODY")).length], [251, 350, 0], "with no room nothing is fetched again and again");
    s.door.folders.INBOX = folder([ANN, ...crowd(600).slice(0, 100)]);
    const after = (await go(netTo(s), same)).read;
    assert.deepEqual([after.mails.length, after.left.people.length], [101, 0], "the ones that were left out are here now");
  });
  // One stranger is not a crowd.
  await withServer({ folders: { INBOX: folder([ANN, ...crowd(300, true)]), Sent: WROTE_ANN } }, async (s) => { const { read } = await go(netTo(s)); assert.deepEqual([read.mails.length, read.left.people.length], [11, 0]); });
});

test("whom the owner wrote to is read once from the sent mail, by whole addresses, and a crowd can't use up the asking", async () => {
  const people = Array.from({ length: 1_200 }, (_, i) => ({ from: "sam@field.example", to: `person${i}@bigmail.example`, id: `o${i}`, at: "2026-06-20T08:00:00Z" }));
  const sent = folder([...people, { from: "sam@field.example", to: "ann@glass.example", id: "s1", at: "2026-01-20T08:00:00Z" }, { from: "sam@field.example", to: "x@y.example", cc: "Bob <bob@wood.example>", id: "s2", at: "2026-01-20T08:00:00Z" }, { from: "sam@field.example", to: "old@friend.example", id: "s3", at: "2020-01-20T08:00:00Z" }], { says: ["\\Sent"] });
  // Each of these is a part of an address the owner did write to.
  const parts = Array.from({ length: 120 }, (_, i) => ({ from: `Eve <${i % 10}@bigmail.exam${"ple".slice(0, i % 4)}${i}>`, about: `Hi ${i}`, id: `p${i}`, at: "2026-12-28T09:00:00Z", uid: 5_000 + i }));
  await withServer({ folders: { INBOX: folder([ANN, { ...ANN, from: "bob@wood.example", id: "b", uid: 6 }, { ...ANN, from: "nn@glass.example", id: "n", uid: 7 }, { ...ANN, from: "old@friend.example", id: "f", uid: 8 }, ...crowd(400), ...parts]), Sent: sent } }, async (s) => {
    const { read, more } = await go(netTo(s));
    assert.deepEqual(read.mails.slice(0, 2).map((m) => m.from.address).sort(), ["ann@glass.example", "bob@wood.example"]);
    assert.deepEqual([read.book.done, more, read.mails.length], [true, false, 252]);
    assert.ok(Object.entries(read.wrote).every(([a, yes]) => yes === /^(?:ann|bob)@/.test(a)));
    assert.doesNotMatch(JSON.stringify(read.book), /@|bigmail/, "only marks are kept");
    s.heard.length = 0;
    await go(netTo(s), read);
    assert.equal(s.heard.filter((l) => /TO CC\)|SEARCH.*TO /.test(l)).length, 0, "once, and not again");
    assert.deepEqual(s.wrong, []);
  });
});

test("a mail that was left out comes back once its sender is known, and strangers give up their place", async () => {
  const inbox = folder([{ ...ANN, from: "new@friend.example" }, ...crowd(500)]), sent = folder([], { says: ["\\Sent"] });
  await withServer({ folders: { INBOX: inbox, Sent: sent } }, async (s) => {
    const first = (await go(netTo(s))).read, here = (r: typeof first) => r.mails.some((m) => m.from.address === "new@friend.example");
    assert.deepEqual([here(first), first.mails.length], [false, 250]);
    sent.mails.push(...folder([{ uid: 9, from: "sam@field.example", to: "new@friend.example", id: "z", at: "2026-12-29T08:00:00Z" }]).mails);
    const second = await go(netTo(s), first);
    assert.equal(second.more, true, "it is worth another look soon");
    const third = await go(netTo(s), second.read);
    assert.deepEqual([here(third.read), third.read.mails[0]!.from.address, third.read.mails.length, third.more], [true, "new@friend.example", 251, false]);
  });
});

test("a server that is busy is asked for the sent mail again later, and nobody is called a stranger meanwhile", async () => {
  for (const refuses of [(c: string, rest: string) => c === "UID SEARCH" && rest.includes("-2023"), (c: string, rest: string) => c === "UID FETCH" && rest.includes("TO CC)")]) {
    let busy = true;
    await withServer({ folders: { INBOX: folder([ANN]), Sent: WROTE_ANN }, odd: ({ command, rest, tag, say }) => { if (!busy || !refuses(command, rest)) return false; say(`${tag} NO [UNAVAILABLE] Try later\r\n`); return true; } }, async (s) => {
      const first = await go(netTo(s));
      assert.deepEqual([first.read.book.done, first.read.wrote, first.read.mails.length, first.more], [false, {}, 1, false], "and it is not asked every minute");
      busy = false;
      assert.deepEqual((await go(netTo(s), first.read)).read.wrote, { "ann@glass.example": true });
    });
  }
});
