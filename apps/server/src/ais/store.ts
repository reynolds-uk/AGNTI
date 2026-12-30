// The AIs the owner has connected, kept in files beside the record and never in it: `ais.json` for what each one is, and one
// file for each key. A key is written once and read only to make a request. It is never in the record, a reply or a log, and
// is not part of a backup of the record.
import { chmodSync, closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";

export const LOCAL_ID = "local";
export const MAX_KEYED = 20;
const MAX_FILE = 256 * 1024;
const ID = /^[a-z0-9-]{1,40}$/;
const KEYED_ID = /^key-[a-z0-9]{10}$/;

export interface Tried { at: string; ok: boolean; ms: number | null; words: string; /** It works, and its limit was reached. */ limit?: true }
/** How this AI wants the answer's length said: found out by trying it. */
export type LimitWord = "max_tokens" | "max_completion_tokens";

/** Dollars for a million tokens, sent and written, as the company's own page gives them. */
export interface Price { in: number; out: number }

export interface Keyed {
  id: string; name: string; company: string | null; root: string; model: string | null; notes: boolean;
  /** Null until the owner said it, and then it is not asked anything. One on this computer needs none. */
  price: Price | null;
  /** False when it refuses to be asked how much it used. */
  saysUsed: boolean;
  limitWord: LimitWord; hasKey: boolean; addedAt: string; tried: Tried | null;
}
/** What the owner chose for a company's own tool. The sign-in stays with the tool. */
export interface ToolChoice { name: string; model: string | null; notes: boolean; tried: Tried | null }
export interface Ais { version: 1; chat: string; keyed: Keyed[]; tools: Record<string, ToolChoice> }

const empty = (): Ais => ({ version: 1, chat: LOCAL_ID, keyed: [], tools: {} });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);

function readTried(v: unknown): Tried | null {
  if (!isObj(v) || typeof v.ok !== "boolean") return null;
  const at = text(v.at, 40);
  const words = typeof v.words === "string" ? v.words.slice(0, 400) : null;
  return at === null || words === null ? null : { at, ok: v.ok, ms: typeof v.ms === "number" && Number.isFinite(v.ms) ? v.ms : null, words, ...(v.limit === true ? { limit: true as const } : {}) };
}

function readKeyed(v: unknown): Keyed | null {
  if (!isObj(v)) return null;
  const id = text(v.id, 40);
  const name = text(v.name, 40);
  const root = text(v.root, 400);
  if (id === null || !KEYED_ID.test(id) || name === null || root === null) return null;
  return {
    id, name, root, company: text(v.company, 40), model: text(v.model, 200),
    // Anything but a plain yes is a no: a damaged file never opens the owner's notes.
    notes: v.notes === true, price: readPrice(v.price), saysUsed: v.saysUsed !== false,
    limitWord: v.limitWord === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens",
    hasKey: v.hasKey === true, addedAt: text(v.addedAt, 40) ?? "", tried: readTried(v.tried),
  };
}

/** A price that makes sense, or null. */
export function readPrice(v: unknown): Price | null {
  if (!isObj(v)) return null;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 10_000;
  return ok(v.in) && ok(v.out) ? { in: v.in, out: v.out } : null;
}

export class AiStore {
  private readonly dir: string;
  private readonly file: string;
  /** True when the file is there and cannot be read. Nothing is written over it until it is mended. */
  readonly damaged: boolean;
  private state: Ais;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "ais");
    this.file = join(this.dir, "ais.json");
    let damaged = false;
    let state = empty();
    try {
      const raw: unknown = JSON.parse(readPrivate(this.file, MAX_FILE));
      const chat = isObj(raw) ? text(raw.chat, 60) : null;
      const read = isObj(raw) && Array.isArray(raw.keyed) ? raw.keyed.map(readKeyed) : null;
      const keyed = (read ?? []).filter((k): k is Keyed => k !== null);
      // One entry that cannot be read is enough. Going on without it would write the loss down, and leave its key behind.
      const whole = isObj(raw) && raw.version === 1 && chat !== null && read !== null && keyed.length === read.length && keyed.length <= MAX_KEYED
        && new Set(keyed.map((k) => k.id)).size === keyed.length && isObj(raw.tools) && Object.entries(raw.tools).every(([id, v]) => ID.test(id) && isObj(v));
      if (!whole) damaged = true;
      else {
        const tools: Ais["tools"] = {};
        for (const [id, v] of Object.entries(raw.tools as Record<string, unknown>)) {
          if (ID.test(id) && isObj(v)) tools[id] = { name: text(v.name, 40) ?? id, model: text(v.model, 200), notes: v.notes === true, tried: readTried(v.tried) };
        }
        state = { version: 1, chat, keyed, tools };
      }
    } catch (e) {
      damaged = (e as { code?: string }).code !== "ENOENT";
    }
    this.damaged = damaged;
    this.state = state;
    if (!damaged) this.sweep();
  }

  /** A key with no AI, left by a stop at the wrong moment, is not kept. */
  private sweep(): void {
    let names: string[];
    try { names = readdirSync(this.dir); } catch { return; }
    for (const name of names) {
      const key = /^(key-[a-z0-9]{10})\.key$/.exec(name);
      if (/\.part$/.test(name) || (key && !this.state.keyed.some((k) => k.id === key[1]))) rmSync(join(this.dir, name), { force: true });
    }
  }

  get(): Ais { return structuredClone(this.state); }

  /** Makes one change and keeps it, whole or not at all. */
  change(edit: (state: Ais) => void): Ais {
    if (this.damaged) throw new Error("the list of AIs cannot be read, so nothing was changed");
    const next = structuredClone(this.state);
    edit(next);
    this.write(this.file, `${JSON.stringify(next, null, 1)}\n`);
    this.state = next;
    return structuredClone(next);
  }

  newId(): string {
    const letters = "abcdefghijklmnopqrstuvwxyz234567";
    return `key-${[...randomBytes(10)].map((b) => letters[b % 32]).join("")}`;
  }

  private keyFile(id: string): string {
    if (!KEYED_ID.test(id)) throw new Error("no such AI");
    return join(this.dir, `${id}.key`);
  }

  saveKey(id: string, key: string): void { this.write(this.keyFile(id), `${key}\n`); }
  /** The key, or null when it is gone or its file could be read by others. */
  readKey(id: string): string | null {
    try { return readPrivate(this.keyFile(id), 16 * 1024).trim() || null; } catch { return null; }
  }
  removeKey(id: string): void { rmSync(this.keyFile(id), { force: true }); }

  private write(path: string, words: string): void { writePrivate(path, words); }
}

/** Writes a file that only its owner can read, whole or not at all, in a folder of the same kind. */
export function writePrivate(path: string, words: string): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  // To its end, or not at all: one write alone stops short on a disk that is nearly full, and says nothing.
  const part = `${path}.${randomBytes(6).toString("hex")}.part`;
  const fd = openSync(part, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  try { writeFileSync(fd, words); fsyncSync(fd); } catch (e) { closeSync(fd); rmSync(part, { force: true }); throw e; }
  closeSync(fd);
  renameSync(part, path);
}

/** Reads a plain file that only its owner can read. */
export function readPrivate(path: string, max: number): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || (info.mode & 0o077) !== 0) throw new Error("a private file can be read by others");
    if (info.size > max) throw new Error("a private file is too large");
    return readFileSync(fd, "utf8");
  } finally { closeSync(fd); }
}
