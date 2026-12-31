// The thread the listening program runs in. It is handed the program, the languages and the sound, and hands back words.
import { parentPort } from "node:worker_threads";

type Fn = (...a: number[]) => number;
type Program = { memory: WebAssembly.Memory } & Record<string, Fn>;
type Ask = { id: number; do: string; key: number; name: string; language: string; hints: string; program: Uint8Array; voice: Uint8Array; breaks: Uint8Array; model: Uint8Array; sound: Uint8Array };

let x: Program | null = null, voice: Uint8Array = new Uint8Array(), breaks: Uint8Array = new Uint8Array();
const models = new Map<string, number>(), files = new Map<number, number>();
const p = (): Program => { if (x === null) throw new Error("no program"); return x; };
const memory = (): Uint8Array => new Uint8Array(p().memory.buffer);
function words(at: number): string { if (at === 0) return ""; const m = memory(); let end = at; while (end < m.length && m[end] !== 0) end++; return new TextDecoder().decode(m.slice(at, end)); }
/** Room in its memory for as long as `use` takes. */
function lend<T>(bytes: Uint8Array, use: (at: number, size: number) => T): T {
  const size = Math.max(1, bytes.length), at = p().tinyasr_alloc!(size);
  if (at === 0) throw new Error("no memory left");
  memory().set(bytes, at);
  try { return use(at, bytes.length); } finally { p().tinyasr_dealloc!(at, size); }
}
const text = (s: string): Uint8Array => new TextEncoder().encode(`${s}\0`);
/** Calls something that gives 0 when it did not work, and then says why. */
const made = (call: (why: number, size: number) => number): number => lend(new Uint8Array(512), (why, size) => { const got = call(why, size); if (got === 0) throw new Error(words(why).slice(0, 200) || "it did not start"); return got; });
type Word = { text: string; start: number; end: number };
/** The parser's own words would repeat a little of what was said. */
function read(s: string): Word[] { try { const all: unknown = JSON.parse(s); if (Array.isArray(all)) return all as Word[]; } catch { /* said below */ } throw new Error("what it wrote could not be read"); }
function drain(f: number): Word[] {
  const out: Word[] = [];
  for (let at; (at = p().tinyasr_file_next!(f)) !== 0;) for (const w of read(words(at))) if (typeof w.text === "string" && Number.isFinite(w.start) && Number.isFinite(w.end)) out.push({ text: w.text, start: w.start, end: w.end });
  return out;
}
const file = (key: number): number => { const f = files.get(key); if (f === undefined) throw new Error("nothing is open under that number"); return f; };
function close(key: number): void { const f = files.get(key); files.delete(key); if (f !== undefined) p().tinyasr_file_free!(f); }

function answer(m: Ask): Word[] {
  switch (m.do) {
    case "program":
      x = new WebAssembly.Instance(new WebAssembly.Module(m.program as BufferSource), { env: { now: () => performance.now() / 1000 } }).exports as unknown as Program;
      voice = m.voice; breaks = m.breaks;
      return [];
    case "model": {
      const at = made((why, size) => lend(m.model, (a, an) => lend(voice, (v, vn) => p().tinyasr_load!(a, an, v, vn, why, size))));
      lend(new Uint8Array(256), (why, size) => lend(breaks, (b, bn) => p().tinyasr_set_para!(at, b, bn, why, size)));
      models.set(m.name, at);
      return [];
    }
    case "open": {
      const f = made((why, size) => lend(text(m.language), (l) => p().tinyasr_file_new!(models.get(m.name) ?? 0, l, 0, why, size)));
      if (m.hints !== "") lend(text(m.hints), (h) => p().tinyasr_file_set_context!(f, h, 0, 0, 0));
      files.set(m.key, f);
      return [];
    }
    case "hear": {
      const f = file(m.key), n = Math.floor(m.sound.byteLength / 2), from = new DataView(m.sound.buffer, m.sound.byteOffset, n * 2), sound = new Float32Array(n);
      for (let i = 0; i < n; i++) sound[i] = from.getInt16(i * 2, true) / 32_768;
      lend(new Uint8Array(sound.buffer), (at) => { p().tinyasr_file_push!(f, at, n); return 0; });
      return drain(f);
    }
    case "end": { const f = file(m.key); try { p().tinyasr_file_finish!(f); return drain(f); } finally { close(m.key); } }
    case "drop": close(m.key); return [];
    default: throw new Error("not known");
  }
}

parentPort?.on("message", (m: Ask) => {
  try { parentPort!.postMessage({ id: m.id, words: answer(m) }); } catch (e) { parentPort!.postMessage({ id: m.id, wrong: e instanceof Error ? e.message : "it failed" }); }
});
