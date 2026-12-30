// A mail server made for the tests: it speaks the part of IMAP that AGNTI uses over real TLS, with a certificate of its own, and says
// things the way the big ones do. It knows only the commands that read. Anything else is kept in `wrong`.
import { createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer } from "node:tls";
import type { TLSSocket } from "node:tls";
import type { AddressInfo } from "node:net";
import type { MailNet } from "../../src/mail/net.ts";
import { secure } from "../../src/mail/wire.ts";

/** An address on the open internet, by which a name is looked at. No test goes there. */
export const PUBLIC_IP = "93.184.216.34";

// ---------------------------------------------------------------- a certificate, written out by hand
const der = (tag: number, ...of: (Buffer | string)[]): Buffer => {
  const body = Buffer.concat(of.map((x) => (typeof x === "string" ? Buffer.from(x, "latin1") : x)));
  const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const oid = (...bytes: number[]): Buffer => der(6, Buffer.from(bytes));
const SHA = der(0x30, oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));
export function certificate(names: string[], years: [number, number] = [2020, 2049]): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const name = der(0x30, der(0x31, der(0x30, oid(0x55, 0x04, 0x03), der(0x0c, "AGNTI test"))));
  const more = der(0xa3, der(0x30,
    der(0x30, oid(0x55, 0x1d, 0x13), der(1, "\xff"), der(4, der(0x30, der(1, "\xff")))),
    der(0x30, oid(0x55, 0x1d, 0x11), der(4, der(0x30, ...names.map((n) => der(0x82, n)))))));
  const time = (y: number): Buffer => der(0x17, `${String(y).slice(2)}0101000000Z`);
  const body = der(0x30, der(0xa0, der(2, "\x02")), der(2, Buffer.concat([Buffer.from([1]), randomBytes(8)])), SHA, name, der(0x30, time(years[0]), time(years[1])), name, publicKey.export({ type: "spki", format: "der" }), more);
  const all = der(0x30, body, SHA, der(3, "\x00", createSign("sha256").update(body).sign(privateKey)));
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }) as string, cert: `-----BEGIN CERTIFICATE-----\n${all.toString("base64").replace(/.{64}/g, "$&\n")}\n-----END CERTIFICATE-----\n` };
}

// ---------------------------------------------------------------- mails
export interface Kept { uid: number; flags: string[]; came: string; raw: Buffer }
export interface Folder { says?: string[]; validity: number; mails: Kept[] }
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number): string => String(n).padStart(2, "0");
const dayWords = (iso: string): string => { const d = new Date(iso); return `${String(d.getUTCDate()).padStart(2, " ")}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`; };
export const dateLine = (iso: string): string => new Date(iso).toUTCString().replace("GMT", "+0000");

export interface Written { from?: string; to?: string; cc?: string; about?: string; at?: string; id?: string; answers?: string; more?: string[]; body?: string }
/** A mail as it lies on a server: lines that end with \r\n. */
export function written(m: Written): Buffer {
  const lines = [
    "Return-Path: <x@mail.example>", "Received: from out.mail.example by in.mail.example with ESMTPS;", `\t${dateLine(m.at ?? "2026-12-29T08:00:00Z")}`,
    `From: ${m.from ?? "Ann Lee <ann@glass.example>"}`, `To: ${m.to ?? "Sam Field <sam@field.example>"}`, ...(m.cc ? [`Cc: ${m.cc}`] : []), `Subject: ${m.about ?? "The quote"}`,
    `Date: ${dateLine(m.at ?? "2026-12-29T08:00:00Z")}`, ...(m.id === "" ? [] : [`Message-ID: <${m.id ?? randomBytes(6).toString("hex")}@mail.example>`]),
    ...(m.answers ? [`In-Reply-To: <${m.answers.split(" ").at(-1)}@mail.example>`, `References: ${m.answers.split(" ").map((a) => `<${a}@mail.example>`).join("\r\n ")}`] : []),
    ...(m.more ?? []), ...(m.more?.some((l) => /^content-type/i.test(l)) ? [] : ["Content-Type: text/plain; charset=utf-8"]), "", m.body ?? "Hello Sam,\n\nCan you say yes to the quote?\n\nAnn",
  ];
  return Buffer.from(lines.join("\r\n").replace(/\r?\n/g, "\r\n"), "utf8");
}
export function folder(mails: (Written & { flags?: string[]; came?: string; uid?: number })[], more: Partial<Folder> = {}): Folder {
  return { validity: 1_700_000_001, mails: mails.map((m, i) => ({ uid: m.uid ?? (i + 1) * 3, flags: m.flags ?? ["\\Seen"], came: m.came ?? m.at ?? "2026-12-29T08:00:00Z", raw: written(m) })), ...more };
}

// ---------------------------------------------------------------- the server
export interface Say { socket: TLSSocket; tag: string; command: string; rest: string; say: (words: string | Buffer) => void }
export interface Door {
  names?: string[]; years?: [number, number]; user?: string; password?: string; greeting?: string; can?: string[];
  folders: Record<string, Folder>;
  /** Sends everything in pieces of so many bytes. */ crumbs?: number;
  /** Answers instead of the server. True when it did. */ odd?: (s: Say) => boolean | void;
}
export interface MailServer { port: number; ca: string; /** Every line that was said to it. */ heard: string[]; /** What is no reading. */ wrong: string[]; visits: number; most: number; open: number; door: Door; close: () => Promise<void> }

const quote = (s: string): string => `"${s.replace(/["\\]/g, "\\$&")}"`;
const unquoted = (s: string): string => (s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, "$1") : s);
const setHas = (set: string, uid: number): boolean => set.split(",").some((p) => { const [a, b = a] = p.split(":"); return uid >= Number(a) && uid <= Number(b); });

/** The lines of the head that were asked for, with the empty line after them, as a server sends them. */
function headFields(raw: Buffer, fields: string[]): Buffer {
  const head = raw.toString("latin1").split("\r\n\r\n")[0]!, out: string[] = [];
  let on = false;
  for (const line of head.split("\r\n")) { if (!/^[ \t]/.test(line)) on = fields.includes(line.split(":")[0]!.toUpperCase()); if (on) out.push(line); }
  return Buffer.from(`${out.join("\r\n")}\r\n\r\n`, "latin1");
}
const part = (all: Buffer, size: string | undefined): Buffer => (size === undefined ? all : all.subarray(0, Number(size)));

export async function mailServer(door: Door): Promise<MailServer> {
  const { key, cert } = certificate(door.names ?? ["imap.example.com"], door.years);
  const it: MailServer = { port: 0, ca: cert, heard: [], wrong: [], visits: 0, most: 0, open: 0, door, close: async () => {} };
  const server = createServer({ key, cert }, (socket) => {
    it.visits++; it.open++; it.most = Math.max(it.most, it.open);
    socket.on("error", () => {});
    socket.on("close", () => { it.open--; });
    const say = (words: string | Buffer): void => {
      const all = typeof words === "string" ? Buffer.from(words, "latin1") : words, d = it.door;
      if (d.crumbs === undefined) { socket.write(all); return; }
      for (let i = 0; i < all.length; i += d.crumbs) socket.write(all.subarray(i, i + d.crumbs));
    };
    const can = (): string => ["IMAP4rev1", ...(it.door.can ?? ["AUTH=PLAIN", "SASL-IR", "IDLE", "NAMESPACE"])].join(" ");
    say(it.door.greeting ?? `* OK [CAPABILITY ${can()}] The mail server is ready.\r\n`);
    let held = "", at: Folder | null = null, inside = false, waits: string | null = null;
    const enter = (tag: string, user: string, password: string): void => {
      if (user === (it.door.user ?? "sam@field.example") && password === (it.door.password ?? "abcdefghijklmnop")) { inside = true; say(`* CAPABILITY ${can()} SPECIAL-USE\r\n${tag} OK Sam Field, you are in (Success)\r\n`); } else say(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials for ${user} (Failure)\r\n`);
    };
    const line = (text: string): void => {
      if (waits !== null) { const [, user = "", password = ""] = Buffer.from(text, "base64").toString("utf8").split("\0"); const tag = waits; waits = null; enter(tag, user, password); return; }
      it.heard.push(text);
      const m = /^(\S+) ((?:UID )?[A-Za-z]+)(?: (.*))?$/.exec(text), tag = m?.[1] ?? "*", command = (m?.[2] ?? "").toUpperCase(), rest = m?.[3] ?? "";
      if (it.door.odd?.({ socket, tag, command, rest, say }) === true) return;
      if (command === "CAPABILITY") say(`* CAPABILITY ${can()}\r\n${tag} OK done\r\n`);
      else if (command === "LOGIN") { const w = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(rest); enter(tag, unquoted(w?.[1] ?? ""), unquoted(w?.[2] ?? "")); }
      else if (command === "AUTHENTICATE" && rest === "PLAIN") { waits = tag; say("+ \r\n"); }
      else if (command === "LOGOUT") { say(`* BYE See you\r\n${tag} OK done\r\n`); socket.end(); }
      else if (!inside) { it.wrong.push(text); say(`${tag} BAD first sign in\r\n`); }
      else if (command === "LIST") say(`${Object.entries(it.door.folders).map(([name, f]) => `* LIST (\\HasNoChildren${(f.says ?? []).map((s) => ` ${s}`).join("")}) "/" ${/[^A-Za-z.]/.test(name) ? quote(name) : name}\r\n`).join("")}${tag} OK done\r\n`);
      else if (command === "EXAMINE") {
        at = it.door.folders[unquoted(rest)] ?? null;
        say(at === null ? `${tag} NO [NONEXISTENT] Unknown folder\r\n` : `* FLAGS (\\Answered \\Flagged \\Draft \\Deleted \\Seen)\r\n* OK [PERMANENTFLAGS ()] None may be changed.\r\n* ${at.mails.length} EXISTS\r\n* 0 RECENT\r\n* OK [UIDVALIDITY ${at.validity}] Numbers are good.\r\n* OK [UIDNEXT 9999] Next.\r\n${tag} OK [READ-ONLY] opened\r\n`);
      } else if (command === "UID SEARCH" && at !== null) {
        const since = /^SINCE (\d{1,2})-(\w{3})-(\d{4})$/.exec(rest), to = /^(?:OR TO "[^"]*" )*TO "[^"]*"$/.test(rest) ? [...rest.matchAll(/TO "([^"]*)"/g)].map((m) => m[1]!) : null;
        if (since === null && to === null) { it.wrong.push(text); say(`${tag} BAD what\r\n`); return; }
        const from = since === null ? 0 : Date.UTC(Number(since[3]), MONTHS.indexOf(since[2]!), Number(since[1]));
        const found = at.mails.filter((k) => (since !== null ? Date.parse(k.came) >= from : to!.some((a) => (/^(?:To|Cc): .*/im.exec(k.raw.toString("latin1"))?.[0] ?? "").toLowerCase().includes(a))));
        say(`* SEARCH${found.map((k) => ` ${k.uid}`).join("")}\r\n${tag} OK SEARCH completed\r\n`);
      } else if (command === "UID FETCH" && at !== null) {
        const w = /^([\d:,]+) \(UID (?:(FLAGS) ?)?(?:(INTERNALDATE) )?(?:BODY\.PEEK\[(?:HEADER\.FIELDS \(([^)]*)\))?\]<0\.(\d+)>)?\)$/.exec(rest);
        if (w === null) { it.wrong.push(text); say(`${tag} BAD what\r\n`); return; }
        const [, set, flags, came, fields, size] = w;
        at.mails.forEach((k, n) => {
          if (!setHas(set!, k.uid)) return;
          const bytes = size === undefined ? null : part(fields === undefined ? k.raw : headFields(k.raw, fields.split(" ")), size);
          say(Buffer.concat([Buffer.from(`* ${n + 1} FETCH (UID ${k.uid}${flags ? ` FLAGS (${k.flags.join(" ")})` : ""}${came ? ` INTERNALDATE "${dayWords(k.came)}"` : ""}${bytes === null ? "" : ` BODY[${fields === undefined ? "" : `HEADER.FIELDS (${fields})`}]<0> {${bytes.length}}\r\n`}`, "latin1"), bytes ?? Buffer.alloc(0), Buffer.from(")\r\n")]));
          // Something else happens in the mailbox at the same time.
          if (n === 0) say(`* ${at!.mails.length + 1} EXISTS\r\n* 2 FETCH (FLAGS (\\Seen))\r\n* OK Still here\r\n`);
        });
        say(`${tag} OK Success\r\n`);
      } else { it.wrong.push(text); say(`${tag} BAD Unknown command\r\n`); }
    };
    socket.on("data", (b) => { held += b.toString("latin1"); for (let i = held.indexOf("\r\n"); i !== -1; i = held.indexOf("\r\n")) { const l = held.slice(0, i); held = held.slice(i + 2); line(l); } });
  });
  server.on("tlsClientError", () => {});
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  it.port = (server.address() as AddressInfo).port;
  const lines = new Set<TLSSocket>();
  server.on("secureConnection", (s: TLSSocket) => { lines.add(s); });
  it.close = () => new Promise((ok) => { server.close(() => ok()); for (const s of lines) s.destroy(); });
  return it;
}

/** The network of a test: every name is on the internet, and the line goes to the server beside the test. */
export const netTo = (server: MailServer | (() => MailServer), more: Partial<MailNet> = {}): MailNet => ({
  look: async () => [PUBLIC_IP], takers: async () => [],
  open: (host) => { const s = typeof server === "function" ? server() : server; return secure(host, s.port, ["127.0.0.1"], s.ca); },
  ...more,
});

// ---------------------------------------------------------------- mails in the shape the big ones really send
const b64 = (t: string): string => Buffer.from(t, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
/** From Gmail: the same words as text and as a page, in Q writing, with the older mail below. */
export const FROM_GMAIL: Written = {
  from: "=?UTF-8?Q?Zo=C3=AB_Marsh?= <zoe@quay.example>", about: "=?UTF-8?B?UmU6IFRoZSBmcm9udCB3aW5kb3cg8J+qnw==?=", id: "CAF1", answers: "sam-1", at: "2026-12-28T09:15:00Z",
  more: ["MIME-Version: 1.0", 'Content-Type: multipart/alternative; boundary="000000000000a1b2c3"'],
  body: `--000000000000a1b2c3
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: quoted-printable

Hi Sam,

The glass for the front window is =C2=A3480 now, not =C2=A3420. Is that still a=
 yes? They need to know by Thursday.

See https://quay.example/quotes/118?for=3Dsam for the drawing.

Zo=C3=AB

On Mon, 28 Dec 2026 at 08:02, Sam Field <sam@field.example>
wrote:

> Morning. Any news on the window?
>
> Sam
>

--000000000000a1b2c3
Content-Type: text/html; charset="UTF-8"
Content-Transfer-Encoding: quoted-printable

<div dir=3D"ltr">Hi Sam,<div><br></div><div>The glass for the front window is =C2=A3480 now.</div></div><br><div class=3D"gmail_quote"><div class=3D"gmail_attr">On Mon, 28 Dec 2026 at 08:02, Sam wrote:<br></div><blockquote class=3D"gmail_quote">Morning.</blockquote></div>

--000000000000a1b2c3--
`,
};
/** From Outlook: a page only, in base64, with the head of the older mail written out. */
export const FROM_OUTLOOK: Written = {
  from: '"Okafor, Daniel" <daniel.okafor@council.example>', cc: "Licensing <licensing@council.example>", about: "RE: Outdoor tables, application 2211", id: "AM9PR0", at: "2026-12-22T14:40:00Z",
  more: ["Thread-Topic: Outdoor tables", "MIME-Version: 1.0", 'Content-Type: multipart/related;\r\n\tboundary="_004_AM9PR0_";\r\n\ttype="multipart/alternative"'],
  body: `--_004_AM9PR0_
Content-Type: multipart/alternative; boundary="_000_AM9PR0_"

--_000_AM9PR0_
Content-Type: text/html; charset="utf-8"
Content-Transfer-Encoding: base64

${b64(`<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {margin:0cm;} --></style></head><body lang="EN-GB"><div class="WordSection1">
<p class="MsoNormal">Dear Sam,<o:p></o:p></p><p class="MsoNormal"><o:p>&nbsp;</o:p></p>
<p class="MsoNormal">We need two things before the 5th of January:<o:p></o:p></p>
<ul type="disc"><li class="MsoListParagraph">a plan that shows the pavement, at least 1.8&nbsp;m wide<o:p></o:p></li><li>proof of insurance &#8211; &pound;5 million<o:p></o:p></li></ul>
<p class="MsoNormal">You can send them through <a href="https://council.example/licensing/2211">our page</a>.<img src="cid:image001.png" alt="logo"><o:p></o:p></p>
<p class="MsoNormal">Daniel Okafor</p><div><div style="border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm">
<p class="MsoNormal"><b><span lang="EN-US">From:</span></b><span lang="EN-US"> Sam Field &lt;sam@field.example&gt;<br><b>Sent:</b> 21 December 2026 10:12<br><b>To:</b> Licensing<br><b>Subject:</b> Outdoor tables</span></p></div></div>
<p class="MsoNormal">Hello, may we put six tables outside?</p></div></body></html>`)}

--_000_AM9PR0_--

--_004_AM9PR0_
Content-Type: image/png; name="image001.png"
Content-ID: <image001.png>
Content-Transfer-Encoding: base64

iVBORw0KGgoAAAANSUhEUgAAAAE=

--_004_AM9PR0_--
`,
};
/** From a list: a page full of pictures. */
export const FROM_A_LIST: Written = {
  from: "Quay Coffee <hello@quaycoffee.example>", about: "20% off beans until Sunday", id: "list-88", at: "2026-12-29T06:00:00Z",
  more: ["List-Unsubscribe: <https://quaycoffee.example/u/9>, <mailto:u@quaycoffee.example>", "List-Unsubscribe-Post: List-Unsubscribe=One-Click", "Content-Type: text/html; charset=iso-8859-1"],
  body: '<table><tr><td><img src="https://pixel.example/open?u=9" width=1 height=1></td></tr><tr><td><h1>20% off</h1><p>All beans, until Sunday.</p></td></tr></table>',
};
