// Records in this page, whatever screen of AGNTI is shown: the microphone, on a computer also the sound of a call, and the way
// to AGNTI. It lives beside the screens, so that going from one to another never stops it.
import { useSyncExternalStore } from "react";
import { openAddress } from "./address.ts";
import { ApiError } from "./api.ts";
import { LEVELS, NOTHING_ON, Outbox, Resampler, loudness, noMicrophone, wholeNumbers } from "./recorder-model.ts";
import type { RecorderView } from "./recorder-model.ts";
import { beginRecording, endRecording, sendSound } from "./recordings-api.ts";
import type { NewRecording } from "./recordings-model.ts";
import { holdThing } from "./typed-words.ts";
import { lookAtWork } from "./work-live.ts";
import { BYTES_A_SECOND, MOST_BYTES, RATE } from "../../../packages/shared/src/recording.ts";

let view: RecorderView = NOTHING_ON;
const heard = new Set<() => void>();
const set = (more: Partial<RecorderView>): void => { view = { ...view, ...more }; for (const h of heard) h(); };
const subscribe = (h: () => void): (() => void) => { heard.add(h); return () => { heard.delete(h); }; };
export const useRecorder = (): RecorderView => useSyncExternalStore(subscribe, () => view, () => view);
export const recorderNow = (): RecorderView => view;

/** How often it is sent. What waits then always fits in the last piece that a closing page may send. */
const EVERY_MS = 1_500;
const LAST_PIECE = 60_000;
const QUIET_S = 12;

interface Going { box: Outbox; context: AudioContext | null; streams: MediaStream[]; node: AudioWorkletNode | null; input: GainNode | null; sampler: Resampler | null; lock: WakeLockSentinel | null; timer: ReturnType<typeof setInterval> | null; sending: Promise<void> | null; quiet: number; /** When the page went out of sight. */ hiddenAt: number | null; soundAt: number; restedAt: number }
let on: Going | null = null;

const errorName = (e: unknown): string => (e instanceof DOMException || e instanceof Error ? e.name : "");
const words = (e: unknown): string => (e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again.");
/** A computer's browser can hand over the sound of a call. Safari and phones cannot. */
export const canHearCalls = (): boolean => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function" && /Chrome\//.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);

async function microphone(): Promise<MediaStream> {
  if (navigator.mediaDevices?.getUserMedia === undefined) throw new Error(noMicrophone("", window.isSecureContext));
  // Everybody in the room is wanted, and those who come out of the loudspeaker too, so nothing is taken away from the sound.
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } }); }
  catch (e) { throw new Error(noMicrophone(errorName(e), window.isSecureContext)); }
}

function took(piece: Float32Array): void {
  const g = on;
  if (g === null || g.sampler === null || view.phase !== "on") return;
  g.soundAt = Date.now();
  const sound = g.sampler.take(piece), loud = loudness(sound);
  g.box.add(sound);
  g.quiet = loud > 0 ? 0 : g.quiet + sound.length / RATE;
  set({ seconds: g.box.seconds, waiting: g.box.waiting, silent: g.quiet > QUIET_S, levels: [...view.levels.slice(1 - LEVELS), loud] });
}

async function listen(g: Going, stream: MediaStream): Promise<void> {
  g.streams.push(stream);
  g.context!.createMediaStreamSource(stream).connect(g.input!);
  for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => { if (on === g && g.streams[0] === stream && (view.phase === "on" || view.phase === "paused")) { set({ phase: "lost", problem: null }); void send(g); } });
}

async function open(g: Going, mic: MediaStream): Promise<void> {
  const context = g.context!;
  await context.audioWorklet.addModule("/recorder.js");
  g.sampler ??= new Resampler(context.sampleRate);
  g.input = context.createGain();
  g.node = new AudioWorkletNode(context, "agnti-recorder");
  g.node.port.onmessage = (e: MessageEvent<Float32Array>) => { if (on === g) took(e.data); };
  g.input.connect(g.node);
  // It gives out silence. Without a way out, some browsers would not run it.
  g.node.connect(context.destination);
  await listen(g, mic);
  await context.resume();
}

const awake = async (g: Going): Promise<void> => { try { if (g.lock === null || g.lock.released) g.lock = await navigator.wakeLock.request("screen"); } catch { /* the screen may go dark then */ } };

/** Sends what waits, one piece after another. What does not arrive is sent again. */
function send(g: Going, all = false): Promise<void> {
  if (g.sending !== null) return g.sending;
  g.sending = (async () => {
    while (on === g && view.id !== null && g.box.bytes > 0) {
      const { at, sound } = g.box.next();
      try {
        const reply = await sendSound(view.id, at, sound);
        g.box.has(reply.size);
        set({ reached: true, waiting: g.box.waiting, ...(view.file === null ? {} : { file: g.box.seconds === 0 ? 1 : 1 - g.box.waiting / g.box.seconds }) });
        if (reply.ended) { await over(g, reply.words); return; }
      } catch { set({ reached: false, waiting: g.box.waiting }); return; }
      if (!all && g.box.bytes < BYTES_A_SECOND) return;
    }
  })().finally(() => { g.sending = null; });
  return g.sending;
}

function shut(g: Going): void {
  for (const s of g.streams) for (const t of s.getTracks()) t.stop();
  g.streams = [];
  g.node?.disconnect(); if (g.node !== null) g.node.port.onmessage = null;
  void g.context?.close().catch(() => {});
  g.context = null; g.node = null; g.input = null;
  void g.lock?.release().catch(() => {}); g.lock = null;
}
async function over(g: Going, problem: string | null = null): Promise<void> {
  if (on !== g) return;
  if (g.timer !== null) clearInterval(g.timer);
  shut(g); on = null; holdThing("recording", false);
  const id = view.id;
  set(problem === null ? NOTHING_ON : { ...NOTHING_ON, id, problem });
  void lookAtWork();
}

const fresh = (context: AudioContext | null): Going => ({ box: new Outbox(), context, streams: [], node: null, input: null, sampler: null, lock: null, timer: null, sending: null, quiet: 0, hiddenAt: null, soundAt: Date.now(), restedAt: 0 });

/** Begins, from a press: a browser gives the microphone only then. Throws what went wrong, in words. */
export async function startRecorder(o: NewRecording, calls: boolean): Promise<string> {
  if (on !== null) throw new Error("Something is being recorded already.");
  // Made in the press itself: an iPhone lets it run only then.
  const g = fresh(new AudioContext());
  on = g; set({ ...NOTHING_ON, phase: "starting", title: o.title });
  try {
    let call: MediaStream | null = null;
    if (calls) {
      try { call = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, systemAudio: "include" } as DisplayMediaStreamOptions); }
      catch { throw new Error("Nothing was chosen to listen to. Try again, or record with the microphone alone."); }
      if (call.getAudioTracks().length === 0) { for (const t of call.getTracks()) t.stop(); throw new Error("The sound was not shared with it. Try again, and switch on the sound in the window that asks what to share."); }
    }
    let mic: MediaStream;
    try { mic = await microphone(); } catch (e) { for (const t of call?.getTracks() ?? []) t.stop(); throw e; }
    // From here on nothing that is said is lost, also while AGNTI is still asked.
    set({ phase: "on" });
    await open(g, mic);
    if (call !== null) await listen(g, call);
    const made = await beginRecording(o);
    set({ id: made.id, title: made.title });
    holdThing("recording", true);
    void awake(g);
    g.timer = setInterval(() => tick(g), EVERY_MS);
    void lookAtWork();
    return made.id;
  } catch (e) { shut(g); on = null; set(NOTHING_ON); throw e instanceof Error ? e : new Error(words(e)); }
}

/** While it rests AGNTI is told so, or it would take the silence for the end. */
const RESTS_MS = 60_000;
function tick(g: Going): void {
  if ((view.phase === "paused" || view.phase === "lost") && view.id !== null && g.box.bytes === 0 && g.sending === null && Date.now() - g.restedAt > RESTS_MS) {
    g.restedAt = Date.now();
    void sendSound(view.id, g.box.next().at, new Uint8Array()).then((r) => { if (r.ended) void over(g, r.words); }).catch(() => {});
  }
  void send(g, view.phase === "ending").then(() => { if (view.phase === "ending" && g.box.bytes === 0) void finish(g); });
  if (view.phase === "on" && g.context !== null && g.context.state !== "running" && !document.hidden) void g.context.resume().catch(() => {});
}
let finishing = false;
async function finish(g: Going): Promise<void> {
  if (finishing || on !== g || view.id === null) return;
  finishing = true;
  try { await endRecording(view.id); await over(g); } catch (e) { if (e instanceof ApiError && e.status === 404) await over(g, e.message); else set({ reached: false }); } finally { finishing = false; }
}

export function pauseRecorder(): void { if (view.phase === "on") set({ phase: "paused", silent: false }); }
/** Goes on after a pause, or with a new microphone when the old one went away. */
export async function carryOnRecorder(): Promise<void> {
  const g = on;
  if (g === null || (view.phase !== "paused" && view.phase !== "lost")) return;
  if (view.phase === "lost") {
    const context = new AudioContext(), mic = await microphone().catch((e: unknown) => { void context.close(); set({ problem: words(e) }); return null; });
    if (mic === null) return;
    shut(g); g.context = context; g.sampler = null;
    await open(g, mic); void awake(g);
  }
  g.quiet = 0; g.soundAt = Date.now();
  set({ phase: "on", problem: null, missed: 0 });
}
/** There is nothing more to record. What was recorded is sent first, however long that takes. */
export async function stopRecorder(): Promise<void> {
  const g = on;
  if (g === null || view.phase === "ending" || view.phase === "starting") return;
  if (g.sampler !== null) g.box.add(g.sampler.end());
  shut(g);
  set({ phase: "ending", waiting: g.box.waiting, seconds: g.box.seconds, silent: false, missed: 0, problem: null });
  await g.sending;
  await send(g, true);
  if (g.box.bytes === 0) await finish(g);
}
export function forgetProblem(): void { if (view.phase === "idle") set(NOTHING_ON); }

/** Brings in a recording that is there already. This device reads the file, and sends its sound alone. */
export async function bringInRecording(file: File, o: NewRecording): Promise<string> {
  if (on !== null) throw new Error("Something is being recorded already.");
  const g = fresh(null);
  on = g; set({ ...NOTHING_ON, phase: "starting", title: o.title, file: 0 });
  try {
    let read: AudioBuffer;
    try { read = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer()); }
    catch { throw new Error("This device can't read that file. m4a, mp3 and wav work everywhere. A long one is best brought in on a computer."); }
    if (read.length * 2 > MOST_BYTES) throw new Error("It is longer than six hours. Cut it in two first.");
    if (read.duration < 0.5) throw new Error("There is no sound in that file.");
    for (let at = 0; at < read.length; at += RATE * 30) {
      const mix = new Float32Array(Math.min(RATE * 30, read.length - at));
      for (let c = 0; c < read.numberOfChannels; c++) { const from = read.getChannelData(c); for (let i = 0; i < mix.length; i++) mix[i]! += from[at + i]! / read.numberOfChannels; }
      g.box.add(wholeNumbers(mix));
    }
    const made = await beginRecording({ ...o, at: new Date(Math.min(file.lastModified || Date.now(), Date.now())).toISOString() });
    holdThing("recording", true);
    set({ phase: "ending", id: made.id, title: made.title, seconds: g.box.seconds, waiting: g.box.waiting });
    g.timer = setInterval(() => tick(g), EVERY_MS);
    void send(g, true).then(() => { if (g.box.bytes === 0) void finish(g); });
    return made.id;
  } catch (e) { on = null; set(NOTHING_ON); throw e; }
}

if (typeof document !== "undefined") {
  // A phone stops the microphone while it shows something else. The time that is missing is said.
  document.addEventListener("visibilitychange", () => {
    const g = on;
    if (g === null || view.phase !== "on") return;
    if (document.hidden) { g.hiddenAt = Date.now(); return; }
    void awake(g); void g.context?.resume().catch(() => {});
    const still = g.hiddenAt === null ? 0 : (Date.now() - Math.max(g.hiddenAt, g.soundAt)) / 1000;
    g.hiddenAt = null;
    if (still >= 3) set({ missed: Math.round(still) });
  });
  // The browser asks before it leaves. Meanwhile what waits is sent, because a page that is gone can't be sure to send anything.
  window.addEventListener("beforeunload", (e) => { if (on !== null) { e.preventDefault(); void send(on, true); } });
  window.addEventListener("pagehide", (e) => {
    const g = on;
    if (g === null || view.id === null || e.persisted) return;
    if (g.sampler !== null) g.box.add(g.sampler.end());
    // A page that is being left may still send this much. Where it does not arrive, AGNTI ends the recording when nothing came for ten minutes.
    const { at, sound } = g.box.next(LAST_PIECE);
    void sendSound(view.id, at, sound, { end: sound.length === g.box.bytes, leaving: true }).catch(() => {});
  });
}
/** Opens the page of what is being recorded. */
export const openRecorder = (): void => { if (view.id !== null) openAddress(`/recordings/${view.id}`); };
