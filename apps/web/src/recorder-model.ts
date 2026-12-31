// The sound on its way from the microphone to AGNTI: made ready to be sent, and held until AGNTI says that it has it. No browser here.
import { BYTES_A_SECOND, PIECE, RATE } from "../../../packages/shared/src/recording.ts";

/** Brings sound to 16,000 numbers a second, piece by piece, with what lies too high for that taken out first. */
export class Resampler {
  private readonly step: number;
  private readonly half: number;
  private readonly table: Float32Array;
  private held: Float32Array;
  /** Where the next number is taken from, counted in `held`. */
  private at: number;
  private static readonly FINE = 64;

  constructor(from: number) {
    if (!(from >= 4_000 && from <= 400_000)) throw new Error("no sound has that rate");
    this.step = from / RATE;
    const cut = Math.min(1, 1 / this.step) * 0.94;
    this.half = Math.ceil(10 * Math.max(1, this.step));
    this.table = new Float32Array(this.half * Resampler.FINE + 2);
    for (let i = 0; i < this.table.length; i++) {
      const x = i / Resampler.FINE, w = x >= this.half ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / this.half), y = Math.PI * x * cut;
      this.table[i] = cut * w * (y === 0 ? 1 : Math.sin(y) / y);
    }
    // Silence before the first number, so that it starts in time.
    this.held = new Float32Array(this.half);
    this.at = this.half;
  }

  take(piece: Float32Array): Int16Array {
    const all = new Float32Array(this.held.length + piece.length);
    all.set(this.held); all.set(piece, this.held.length);
    const n = Math.max(0, Math.ceil((all.length - this.half - this.at) / this.step)), out = new Int16Array(n);
    let at = this.at, k = 0;
    for (; k < n && at + this.half < all.length; k++, at += this.step) {
      let v = 0;
      for (let i = Math.ceil(at - this.half); i <= at + this.half; i++) v += (all[i] ?? 0) * this.table[Math.round(Math.abs(at - i) * Resampler.FINE)]!;
      out[k] = toWhole(v);
    }
    const from = Math.max(0, Math.floor(at) - this.half);
    this.held = all.slice(from); this.at = at - from;
    return k === n ? out : out.slice(0, k);
  }
  /** What is still in it, when no more comes. */
  end(): Int16Array { return this.take(new Float32Array(this.half + 1)); }
}
const toWhole = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 32_767);
export const wholeNumbers = (sound: Float32Array): Int16Array => Int16Array.from(sound, toWhole);

/** How loud it is, 0 to 1, on a scale that looks even to the eye. */
export function loudness(sound: Int16Array): number {
  if (sound.length === 0) return 0;
  let sum = 0;
  for (const v of sound) sum += v * v;
  const db = 20 * Math.log10(Math.sqrt(sum / sound.length) / 32_768 + 1e-9);
  return Math.max(0, Math.min(1, (db + 60) / 50));
}

/** Holds the sound until AGNTI has it. */
export class Outbox {
  /** How much AGNTI has. */
  private sure = 0;
  private parts: Uint8Array[] = [];
  private held = 0;

  add(sound: Int16Array): void {
    if (sound.length === 0) return;
    const b = new Uint8Array(sound.length * 2), v = new DataView(b.buffer);
    for (let i = 0; i < sound.length; i++) v.setInt16(i * 2, sound[i]!, true);
    this.parts.push(b); this.held += b.length;
  }
  /** Seconds that wait to be sent. */
  get waiting(): number { return this.held / BYTES_A_SECOND; }
  get bytes(): number { return this.held; }
  /** Seconds that there are in all. */
  get seconds(): number { return (this.sure + this.held) / BYTES_A_SECOND; }

  /** What to send next, and where it goes. */
  next(most = PIECE): { at: number; sound: Uint8Array } {
    const sound = new Uint8Array(Math.min(most - (most % 2), this.held));
    let n = 0;
    for (const p of this.parts) { if (n >= sound.length) break; const part = p.subarray(0, sound.length - n); sound.set(part, n); n += part.length; }
    return { at: this.sure, sound };
  }
  /** AGNTI has this much now. */
  has(size: number): void {
    if (size < this.sure) {
      // It has less than it said before, as after an older copy was put back. What is gone is filled with silence, so that the rest stands at its time.
      this.parts.unshift(new Uint8Array(this.sure - size)); this.held += this.sure - size; this.sure = size;
      return;
    }
    let done = Math.min(size - this.sure, this.held);
    this.sure += done; this.held -= done;
    while (done > 0) { const p = this.parts[0]!; if (p.length <= done) { this.parts.shift(); done -= p.length; } else { this.parts[0] = p.subarray(done); done = 0; } }
  }
}

export type RecorderPhase = "idle" | "starting" | "on" | "paused" | "lost" | "ending";
export interface RecorderView {
  phase: RecorderPhase; id: string | null; title: string; seconds: number;
  /** How loud the last moments were, the newest last. */
  levels: readonly number[];
  /** Seconds that AGNTI does not have yet. */
  waiting: number; reached: boolean;
  /** Nothing at all has been heard for a while. */
  silent: boolean;
  /** It stood still while the phone showed something else, for this long. */
  missed: number;
  /** A file that is being brought in: how much of it AGNTI has, 0 to 1. */
  file: number | null;
  problem: string | null;
}
export const NOTHING_ON: RecorderView = { phase: "idle", id: null, title: "", seconds: 0, levels: [], waiting: 0, reached: true, silent: false, missed: 0, file: null, problem: null };
export const LEVELS = 64;

/** The one line about it that matters most now, or null when all is well. */
export function recorderLine(v: RecorderView, words: (seconds: number) => string): { words: string; bad: boolean } | null {
  if (v.phase === "lost") return { words: v.problem ?? "The microphone went away. What was recorded is kept.", bad: true };
  if (v.phase === "ending") return v.waiting < 1 ? null : { words: v.reached ? `Sending the last ${words(v.waiting)}.` : `AGNTI can't be reached. Keep this page open: ${words(v.waiting)} still has to be sent.`, bad: !v.reached };
  if (v.problem !== null) return { words: v.problem, bad: true };
  if (!v.reached && v.waiting > 8) return { words: `AGNTI can't be reached. It goes on recording, and sends the ${words(v.waiting)} when it can.`, bad: false };
  if (v.silent && v.phase === "on") return { words: "Nothing is heard. Is the microphone covered, or switched off?", bad: true };
  if (v.missed >= 3) return { words: `It stood still for ${words(v.missed)}, while AGNTI was not on the screen.`, bad: true };
  return null;
}

/** Why the microphone could not be had. */
export function noMicrophone(name: string, secure: boolean): string {
  if (!secure) return "A browser gives the microphone only to a safe address, one that begins with https. The guide says how to get one.";
  if (name === "NotAllowedError" || name === "SecurityError") return "This device does not let AGNTI use the microphone. Allow it in the browser's settings for this page, then try again.";
  if (name === "NotFoundError") return "This device has no microphone that can be used.";
  if (name === "NotReadableError" || name === "AbortError") return "The microphone is in use by something else, such as a call. End that first.";
  return "The microphone could not be started. Try again.";
}
