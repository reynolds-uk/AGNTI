// The program that turns speech into words on this computer: TinyASR, in its build for the web, which needs nothing installed.
// It and its languages are fetched once, at the owner's word, from one fixed version, and each file is used only when it is the
// very file that was looked at. It runs in a thread of its own, with the sound and nothing else: no files, no network.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { gunzipSync } from "node:zlib";

const VERSION = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
const FROM = `https://raw.githubusercontent.com/dkaraush/tinyasr/${VERSION}/`;
export const SPEECH_NAME = "TinyASR", SPEECH_PAGE = "https://github.com/dkaraush/tinyasr", SPEECH_SITE = "github.com";
interface Part { path: string; sha: string; size: number }
const PROGRAM: Part = { path: "web/tinyasr.wasm", sha: "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7", size: 885_977 };
const VOICE: Part = { path: "models/silero_vad.onnx.gz", sha: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13", size: 1_936_861 };
const BREAKS: Part = { path: "models/tinypar.tpar.gz", sha: "e8b35212b43fd673de7fd86ced813fe44a2b126132a52b1c394d227e04917f4c", size: 714_848 };
const SOUTH: Part = { path: "models/en-es-it-pt.tzf.gz", sha: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20", size: 32_201_841 };
const WEST: Part = { path: "models/fr-de.tzf.gz", sha: "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226", size: 32_274_593 };
const NORTH: Part = { path: "models/nl-sv-no-da-is-af.tzf.gz", sha: "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234", size: 38_278_216 };
const EAST: Part = { path: "models/pl-cs-sk.tzf.gz", sha: "571550b959e5214de3d8426db75cf108eda63bb532795200c32f0838fbb91849", size: 31_813_790 };
/** The languages that are offered: those whose makers' own test shows fewer than about one word in eight wrong. */
const TONGUES: { id: string; name: string; model: Part }[] = [
  { id: "en", name: "English", model: SOUTH }, { id: "nl", name: "Dutch", model: NORTH }, { id: "fr", name: "French", model: WEST }, { id: "de", name: "German", model: WEST },
  { id: "it", name: "Italian", model: SOUTH }, { id: "pl", name: "Polish", model: EAST }, { id: "pt", name: "Portuguese", model: SOUTH }, { id: "es", name: "Spanish", model: SOUTH },
];
export const languageName = (id: string): string | null => TONGUES.find((t) => t.id === id)?.name ?? null;

export interface Word { text: string; start: number; end: number }
/** One recording while it is listened to. */
export interface Hearing {
  /** Takes sound (16 kHz, one channel, two bytes a number) and gives back the words that are sure by now. */
  hear(sound: Uint8Array): Promise<Word[]>;
  /** The rest, when there is no more sound. */
  end(): Promise<Word[]>;
  drop(): void;
}
export interface SpeechView {
  name: string; page: string; site: string;
  languages: { id: string; name: string; ready: boolean; /** What is still to be fetched for it, in MB. */ size: number }[];
  fetching: { language: string; done: number } | null; wrong: string | null;
}
export interface SpeechPart {
  view(): SpeechView;
  ready(language: string): boolean;
  fetch(language: string): { ok: true } | { ok: false; error: string };
  stop(): void;
  open(language: string, hints: string): Promise<Hearing>;
  close(): Promise<void>;
}

const IDLE_MS = 5 * 60_000;
/** No step of it takes this long, on any computer that keeps up with speech. */
const STEP_MS = 5 * 60_000;
type Reply = { id: number; words?: Word[]; wrong?: string };

export class LocalSpeech implements SpeechPart {
  private readonly dir: string;
  private readonly get: typeof fetch;
  private now: { language: string; done: number; control: AbortController; ended: Promise<void> } | null = null;
  private wrong: string | null = null;
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, { ok: (w: Word[]) => void; no: (e: Error) => void; timer: NodeJS.Timeout }>();
  private count = 0;
  private open_ = 0;
  private idle: NodeJS.Timeout | null = null;

  constructor(dataDir: string, o: { fetchFn?: typeof fetch } = {}) { this.dir = join(dataDir, "speech"); this.get = o.fetchFn ?? fetch; }

  private file(p: Part): string { return join(this.dir, `${p.sha.slice(0, 16)}-${p.path.split("/").at(-1)!}`); }
  private needs(language: string): Part[] { const t = TONGUES.find((x) => x.id === language); return t === undefined ? [] : [PROGRAM, VOICE, BREAKS, t.model]; }
  private missing(language: string): Part[] { return this.needs(language).filter((p) => !existsSync(this.file(p))); }

  view(): SpeechView {
    return {
      name: SPEECH_NAME, page: SPEECH_PAGE, site: SPEECH_SITE,
      languages: TONGUES.map(({ id, name }) => { const left = this.missing(id); return { id, name, ready: left.length === 0, size: Math.ceil(left.reduce((n, p) => n + p.size, 0) / 1e6) }; }),
      fetching: this.now === null ? null : { language: this.now.language, done: this.now.done }, wrong: this.wrong,
    };
  }
  ready(language: string): boolean { const all = this.needs(language); return all.length > 0 && this.missing(language).length === 0; }

  fetch(language: string): { ok: true } | { ok: false; error: string } {
    if (this.needs(language).length === 0) return { ok: false, error: "That language is not one of those AGNTI can listen to." };
    if (this.now !== null) return this.now.language === language ? { ok: true } : { ok: false, error: "Another language is being fetched. Wait until it is there." };
    const left = this.missing(language), all = left.reduce((n, p) => n + p.size, 0), control = new AbortController();
    if (left.length === 0) return { ok: true };
    this.wrong = null;
    const now = { language, done: 0, control, ended: Promise.resolve() };
    this.now = now;
    now.ended = (async () => {
      let had = 0;
      for (const p of left) { await this.one(p, control.signal, (n) => { now.done = Math.min(0.99, (had + n) / all); }); had += p.size; }
    })().catch((e: unknown) => {
      if (!control.signal.aborted) this.wrong = e instanceof WrongFile ? "What came was not the file that was asked for, so it was thrown away. Try again." : `${SPEECH_SITE} could not be reached, or the line broke. Try again.`;
    }).finally(() => { this.now = null; });
    return { ok: true };
  }

  private async one(p: Part, signal: AbortSignal, came: (n: number) => void): Promise<void> {
    const res = await this.get(FROM + p.path, { redirect: "error", signal });
    if (!res.ok || res.body === null) { void res.body?.cancel().catch(() => {}); throw new Error("not there"); }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > p.size) throw new WrongFile();
      parts.push(part); came(size);
    }
    const all = Buffer.concat(parts);
    if (createHash("sha256").update(all).digest("hex") !== p.sha) throw new WrongFile();
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const to = this.file(p), half = `${to}.${process.pid}.part`;
    try { writeFileSync(half, all, { mode: 0o600 }); renameSync(half, to); } finally { rmSync(half, { force: true }); }
  }

  stop(): void { this.now?.control.abort(); }
  /** For tests: until nothing is being fetched. */
  async settled(): Promise<void> { await this.now?.ended; }

  /** The file as it was looked at, or it is thrown away and has to be fetched again. */
  private read(p: Part): Uint8Array {
    const all = readFileSync(this.file(p));
    if (createHash("sha256").update(all).digest("hex") !== p.sha) { rmSync(this.file(p), { force: true }); throw new Error("a file of the listening program was not what it should be"); }
    return p.path.endsWith(".gz") ? gunzipSync(all) : all;
  }

  private ask(message: Record<string, unknown>, send: ArrayBuffer[] = []): Promise<Word[]> {
    const worker = this.start(), id = ++this.count;
    return new Promise((ok, no) => {
      const timer = setTimeout(() => { this.fail(new Error("listening took too long")); }, STEP_MS);
      timer.unref();
      this.waiting.set(id, { ok, no, timer });
      worker.postMessage({ ...message, id }, send);
    });
  }

  private start(): Worker {
    if (this.idle !== null) { clearTimeout(this.idle); this.idle = null; }
    if (this.worker !== null) return this.worker;
    // It gets no environment, so no password or path of AGNTI's is in it.
    const worker = new Worker(new URL("./speech-worker.ts", import.meta.url), { env: {}, workerData: null, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    worker.unref();
    worker.on("message", (m: Reply) => {
      const w = this.waiting.get(m.id);
      if (w === undefined) return;
      this.waiting.delete(m.id); clearTimeout(w.timer);
      if (m.wrong === undefined) w.ok(m.words ?? []); else w.no(new Error(m.wrong));
    });
    worker.on("error", (e) => { if (this.worker === worker) this.fail(e instanceof Error ? e : new Error("listening ended")); });
    worker.on("exit", () => { if (this.worker === worker) this.fail(new Error("listening ended")); });
    this.worker = worker;
    return worker;
  }
  private fail(e: Error): void {
    const worker = this.worker;
    this.worker = null; this.open_ = 0;
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.no(e); }
    this.waiting.clear();
    void worker?.terminate();
  }

  async open(language: string, hints: string): Promise<Hearing> {
    const model = TONGUES.find((t) => t.id === language)?.model;
    if (model === undefined || !this.ready(language)) throw new Error("that language has not been fetched");
    const worker = this.start(), key = ++this.count;
    const copy = (p: Part): Uint8Array => Uint8Array.from(this.read(p));
    if (!this.has.has(worker)) { this.has.set(worker, new Set()); await this.ask({ do: "program", program: copy(PROGRAM), voice: copy(VOICE), breaks: copy(BREAKS) }); }
    const models = this.has.get(worker)!;
    if (!models.has(model.sha)) { await this.ask({ do: "model", name: model.sha, model: copy(model) }); models.add(model.sha); }
    await this.ask({ do: "open", key, name: model.sha, language, hints: hints.replace(/\u0000/g, "").slice(0, 2_000) });
    this.open_ += 1;
    let over = false;
    const done = (): void => { if (over) return; over = true; if (this.worker === worker) { this.open_ -= 1; this.rest(); } };
    const same = (): void => { if (this.worker !== worker) throw new Error("listening was started again"); };
    return {
      hear: async (sound) => { same(); const own = Uint8Array.from(sound); return this.ask({ do: "hear", key, sound: own }, [own.buffer]); },
      end: async () => { same(); try { return await this.ask({ do: "end", key }); } finally { done(); } },
      drop: () => { if (!over && this.worker === worker) void this.ask({ do: "drop", key }).catch(() => {}); done(); },
    };
  }
  private readonly has = new WeakMap<Worker, Set<string>>();

  /** With nothing to listen to for a while, its memory is given back. */
  private rest(): void {
    if (this.open_ > 0 || this.worker === null) return;
    this.idle = setTimeout(() => { this.idle = null; if (this.open_ === 0) { const w = this.worker; this.worker = null; void w?.terminate(); } }, IDLE_MS);
    this.idle.unref();
  }

  async close(): Promise<void> { this.stop(); if (this.idle !== null) clearTimeout(this.idle); const w = this.worker; this.fail(new Error("AGNTI is stopping")); await w?.terminate(); }
}
class WrongFile extends Error {}
