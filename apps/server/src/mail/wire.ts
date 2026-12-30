// The line to a mail server: IMAP over TLS, with Node's own tls. It knows the commands that read, and no other can be sent. Every
// answer has a limit in size and in time, because the other side may be broken, slow or somebody else's.
import { connect } from "node:tls";
import type { Duplex } from "node:stream";
import { isIP } from "node:net";
import { MailError } from "./errors.ts";
import type { MailWhy } from "./errors.ts";

/** All that is ever said to a mail server. Nothing in here changes, marks, moves, deletes or sends a mail. */
export const COMMANDS = ["CAPABILITY", "LOGIN", "AUTHENTICATE PLAIN", "LIST", "EXAMINE", "UID SEARCH", "UID FETCH", "LOGOUT"] as const;
export type Command = (typeof COMMANDS)[number];

export interface Limits { /** One line of an answer. */ line: number; /** One piece of a mail, sent with its length first. */ piece: number; /** Everything in one visit. */ all: number; answers: number; /** The words, and the bytes, of all the answers to one command. */ words: number; bytes: number; connectMs: number; answerMs: number }
export const LIMITS: Limits = { line: 1024 * 1024, piece: 256 * 1024, all: 80 * 1024 * 1024, answers: 20_000, words: 300_000, bytes: 4 * 1024 * 1024, connectMs: 20_000, answerMs: 60_000 };

/** Opens a line that is encrypted and has shown the certificate of `host`. Only the addresses given are gone to. */
export function secure(host: string, port: number, ips: readonly string[], ca?: string): Duplex {
  const all = ips.map((address) => ({ address, family: isIP(address) }));
  return connect({
    host, port, servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2", ...(ca === undefined ? {} : { ca }),
    // The name was looked up and looked at already. It is not looked up again, when another answer could be given.
    lookup: (_name, options, done) => { if (options.all) (done as unknown as (e: null, a: typeof all) => void)(null, all); else done(null, all[0]!.address, all[0]!.family); },
  });
}

/** A word of an answer: an atom or a string, a piece sent with its length, nothing, or a list of these. */
export type Word = string | Buffer | null | Word[];
export interface Answer { ok: "OK" | "NO" | "BAD"; /** What stood in square brackets after it, in capitals. */ code: string; data: Word[][] }

/** Numbers and names are short: with more than this, something is wrong. */
const FEW_BYTES = 2 * 1024 * 1024;
/** What an answer to a command begins with. All else that a server says meanwhile is counted and thrown away. */
const WANTED: Partial<Record<Command, string>> = { LIST: "LIST", "UID SEARCH": "SEARCH", "UID FETCH": "FETCH" };

const STATUS = /^(OK|NO|BAD|BYE|PREAUTH)(?: |$)/i;
const codeOf = (rest: string): string => { if (!rest.startsWith("[")) return ""; const end = rest.indexOf("]"); return end === -1 || end > 2_000 ? "" : rest.slice(1, end).toUpperCase(); };
const MOST_DEPTH = 20;

/** Reads the words of one answer: its lines, and the pieces between them. `room` is how many words there may still be. */
export function wordsOf(parts: readonly { text: string; piece: Buffer | null }[], room: { words: number } = { words: LIMITS.words }): Word[] {
  const top: Word[] = [], open: Word[][] = [top];
  const put = (w: Word): void => { if (--room.words < 0) throw new MailError("too-much"); open.at(-1)!.push(w); };
  for (const { text, piece } of parts) {
    for (let i = 0; i < text.length;) {
      const c = text[i]!;
      if (c === " ") { i++; continue; }
      if (c === "(") { if (open.length >= MOST_DEPTH) throw new MailError("strange"); const list: Word[] = []; put(list); open.push(list); i++; continue; }
      if (c === ")") { if (open.length === 1) throw new MailError("strange"); open.pop(); i++; continue; }
      if (c === '"') {
        let end = i + 1, from = end;
        const out: string[] = [];
        for (; end < text.length && text[end] !== '"'; end++) if (text[end] === "\\") { out.push(text.slice(from, end)); from = ++end; }
        if (end >= text.length) throw new MailError("strange");
        out.push(text.slice(from, end));
        put(out.join(""));
        i = end + 1;
        continue;
      }
      const from = i;
      // What stands in square brackets belongs to the word, with its spaces: BODY[HEADER.FIELDS (FROM TO)]
      for (; i < text.length && text[i] !== " " && text[i] !== "(" && text[i] !== ")"; i++) if (text[i] === "[") { const end = text.indexOf("]", i); if (end === -1) throw new MailError("strange"); i = end; }
      const word = text.slice(from, i);
      put(word.toUpperCase() === "NIL" ? null : word);
    }
    if (piece !== null) put(piece);
  }
  if (open.length !== 1) throw new MailError("strange");
  return top;
}

type Reply = { tag: string } & ({ status: string; code: string } | { words: Word[] } | { go: true });

/** A string as it is sent. Null when it can't be sent this way. */
export const quoted = (text: string): string | null => (/^[\x20-\x7e]{0,1000}$/.test(text) ? `"${text.replace(/["\\]/g, "\\$&")}"` : null);

function whyLost(e: unknown): MailWhy {
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  if (/^(?:ERR_TLS_CERT|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|HOSTNAME_MISMATCH|INVALID_)/.test(code)) return "certificate";
  // What answers there does not speak TLS at all.
  return /^(?:ERR_SSL_|EPROTO)/.test(code) ? "not-mail" : "away";
}
/** With this much not read yet, no more is let in until it was. */
const FULL = 4 * 1024 * 1024;

export class Wire {
  private readonly line: Duplex;
  private readonly most: Limits;
  // What came in and was not read yet stands between `at` and `end`. It grows by doubling, so that a peer that sends one byte at
  // a time costs no more than one that sends all at once.
  private held = Buffer.allocUnsafe(16 * 1024);
  private at = 0;
  private end = 0;
  private came = 0;
  private lost: MailWhy | null = null;
  private wake: (() => void) | null = null;
  private count = 0;
  /** What is left of the limits for the command that is being answered. */
  private room = { words: 0, bytes: 0 };
  /** What the server says it can do. */
  can = new Set<string>();

  private constructor(line: Duplex, most: Limits) {
    this.line = line;
    this.most = most;
    line.on("data", (part: Buffer) => this.take(part));
    line.on("error", (e: unknown) => this.lose(whyLost(e)));
    line.on("close", () => this.lose("away"));
    line.on("end", () => this.lose("away"));
  }

  /** Waits until the other side has shown who it is and has said that it is a mail server. */
  static async open(line: Duplex, signal: AbortSignal, limits: Partial<Limits> = {}): Promise<Wire> {
    const wire = new Wire(line, { ...LIMITS, ...limits });
    signal.addEventListener("abort", () => wire.drop(), { once: true });
    if (signal.aborted) wire.drop();
    try {
      const until = Date.now() + wire.most.connectMs;
      wire.room = { words: 1_000, bytes: 64 * 1024 };
      const first = await wire.reply(until, true);
      if (!("status" in first) || first.tag !== "*") throw new MailError("not-mail");
      if (first.status === "BYE") throw new MailError("busy");
      if (first.status !== "OK") throw new MailError("not-mail");
      wire.learn(first.code);
      return wire;
    } catch (e) { wire.drop(); throw e; }
  }

  private take(part: Buffer): void {
    if (this.lost !== null) return;
    this.came += part.length;
    if (this.came > this.most.all) { this.lose("too-much"); this.drop(); return; }
    if (this.end + part.length > this.held.length) {
      const has = this.end - this.at;
      const next = has + part.length > this.held.length / 2 ? Buffer.allocUnsafe(Math.max(this.held.length * 2, (has + part.length) * 2)) : this.held;
      this.held.copy(next, 0, this.at, this.end);
      this.held = next; this.at = 0; this.end = has;
    }
    part.copy(this.held, this.end);
    this.end += part.length;
    if (this.end - this.at > FULL) this.line.pause();
    this.wake?.();
  }

  private lose(why: MailWhy): void { this.lost ??= why; this.wake?.(); }

  /** Waits for more, up to the time given. */
  private async more(until: number): Promise<void> {
    if (this.lost !== null) throw new MailError(this.lost);
    const left = until - Date.now();
    if (left <= 0) { this.lose("slow"); this.drop(); throw new MailError("slow"); }
    if (this.line.isPaused()) this.line.resume();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((ok) => { this.wake = ok; timer = setTimeout(ok, left); });
    clearTimeout(timer);
    this.wake = null;
  }

  private spend(bytes: number): void { this.room.bytes -= bytes; if (this.room.bytes < 0) throw new MailError("too-much"); }

  private async textLine(until: number): Promise<string> {
    // Looked at from where the last look ended, so that a line that comes in crumbs is read once.
    for (let seen = 0; ;) {
      const found = this.held.subarray(this.at + seen, this.end).indexOf(10);
      if (found !== -1) {
        const end = this.at + seen + found;
        if (end - this.at > this.most.line) throw new MailError("too-much");
        const text = this.held.toString("latin1", this.at, end > this.at && this.held[end - 1] === 13 ? end - 1 : end);
        this.spend(end + 1 - this.at);
        this.at = end + 1;
        return text;
      }
      seen = this.end - this.at;
      if (seen > Math.min(this.most.line, this.room.bytes)) throw new MailError("too-much");
      await this.more(until);
    }
  }

  private async piece(size: number, until: number): Promise<Buffer> {
    if (size > this.most.piece) throw new MailError("too-much");
    this.spend(size);
    while (this.end - this.at < size) await this.more(until);
    const out = Buffer.from(this.held.subarray(this.at, this.at + size));
    this.at += size;
    return out;
  }

  private async reply(until: number, first = false): Promise<Reply> {
    let text = await this.textLine(until);
    if (first && !text.startsWith("* ")) throw new MailError("not-mail");
    const space = text.indexOf(" ");
    const tag = space === -1 ? text : text.slice(0, space);
    if (tag === "+") return { tag, go: true };
    text = space === -1 ? "" : text.slice(space + 1);
    const status = STATUS.exec(text);
    if (status !== null) return { tag, status: status[1]!.toUpperCase(), code: codeOf(text.slice(status[0].length)) };
    const parts: { text: string; piece: Buffer | null }[] = [];
    for (;;) {
      const size = text.endsWith("}") ? /\{(\d{1,10})\+?\}$/.exec(text.slice(-14)) : null;
      if (size === null) { parts.push({ text, piece: null }); break; }
      if (parts.length > this.most.answers) throw new MailError("too-much");
      parts.push({ text: text.slice(0, text.length - size[0].length), piece: await this.piece(Number(size[1]), until) });
      text = await this.textLine(until);
    }
    return { tag, words: wordsOf(parts, this.room) };
  }

  private learn(code: string): void { if (code.startsWith("CAPABILITY ")) this.can = new Set(code.split(" ").slice(1, 400)); }

  /** Says one thing that reads, and waits for the whole answer. `secret` is what is said when the server asks to go on. */
  async ask(command: Command, rest = "", secret?: string): Promise<Answer> {
    if (!COMMANDS.includes(command) || /[\r\n\0]/.test(rest)) throw new MailError("strange");
    if (this.lost !== null) throw new MailError(this.lost);
    this.room = { words: this.most.words, bytes: command === "UID FETCH" ? this.most.bytes : Math.min(this.most.bytes, FEW_BYTES) };
    const tag = `a${++this.count}`, wanted = WANTED[command], until = Date.now() + this.most.answerMs, data: Word[][] = [];
    this.line.write(`${tag} ${command}${rest === "" ? "" : ` ${rest}`}\r\n`, "latin1");
    let told = false;
    for (let n = 0; ; n++) {
      if (n > this.most.answers) throw new MailError("too-much");
      const r = await this.reply(until);
      if ("go" in r) {
        if (secret === undefined || told) throw new MailError("strange");
        told = true;
        this.line.write(`${secret}\r\n`, "latin1");
      } else if (r.tag === tag) {
        if (!("status" in r) || (r.status !== "OK" && r.status !== "NO" && r.status !== "BAD")) throw new MailError("strange");
        this.learn(r.code);
        return { ok: r.status, code: r.code, data };
      } else if (r.tag !== "*") throw new MailError("strange");
      else if ("status" in r) {
        // It says goodbye by itself: too many at once, or it is being stopped.
        if (r.status === "BYE" && command !== "LOGOUT") throw new MailError("busy");
        if (command === "EXAMINE" && r.code.startsWith("UIDVALIDITY ")) data.push([r.status, r.code]);
        this.learn(r.code);
      } else {
        if (typeof r.words[0] === "string" && r.words[0].toUpperCase() === "CAPABILITY") this.can = new Set(r.words.slice(1, 400).filter((w) => typeof w === "string").map((w) => w.toUpperCase()));
        const what = r.words[command === "UID FETCH" ? 1 : 0];
        if (wanted !== undefined && typeof what === "string" && what.toUpperCase() === wanted) data.push(r.words);
      }
    }
  }

  /** Signs in. The password is said only here, over a line that is encrypted. */
  async signIn(user: string, password: string): Promise<void> {
    if (this.can.size === 0) await this.ask("CAPABILITY");
    const [u, p] = [quoted(user), quoted(password)];
    let r: Answer;
    if (u !== null && p !== null && !this.can.has("LOGINDISABLED")) r = await this.ask("LOGIN", `${u} ${p}`);
    else if (this.can.has("AUTH=PLAIN") && !/\0/.test(user + password)) r = await this.ask("AUTHENTICATE PLAIN", "", Buffer.from(`\0${user}\0${password}`, "utf8").toString("base64"));
    else throw new MailError("closed");
    if (r.ok === "OK") return;
    throw new MailError(/^(?:UNAVAILABLE|INUSE|LIMIT|SERVERBUG)\b/.test(r.code) ? "busy" : "refused");
  }

  async leave(): Promise<void> { try { await this.ask("LOGOUT"); } catch { /* it is left all the same */ } this.drop(); }
  drop(): void { this.lose("away"); this.line.destroy(); }
}
