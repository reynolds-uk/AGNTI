// The calls about recordings. Sound goes as bytes and everything else as fields.
import { api } from "./api.ts";
import type { NewRecording, RecordingsView, SpeechView } from "./recordings-model.ts";
import type { RecordingView } from "../../../packages/shared/src/recording.ts";
import { signedOut } from "./signed-out.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

export const getRecordings = (find = ""): Promise<RecordingsView> => api.recordings(find);
export const getRecording = (id: string): Promise<RecordingView> => api.recording(id);
export const beginRecording = (o: NewRecording): Promise<RecordingView> => api.recordingNew(o);
export const changeRecording = (id: string, o: { title?: string; projectId?: number | null; confidential?: boolean }): Promise<RecordingView> => api.recordingChange(id, o);
export const recordingDo = (id: string, what: "end" | "again" | "write", body: { language?: string } = {}): Promise<RecordingView> => api.recordingDo(id, what, body);
export const endRecording = (id: string): Promise<RecordingView> => recordingDo(id, "end");
export const keepFrom = (id: string, keep: { n: number; text: string }[]): Promise<RecordingView> => api.recordingKeep(id, keep);
export const seenRecording = (id: string): Promise<unknown> => api.recordingSeen(id);
export const deleteRecording = (id: string): Promise<unknown> => api.recordingDelete(id);
export const deleteSound = (id: string): Promise<RecordingView> => api.recordingSoundDelete(id);
export const fetchSpeech = (language: string): Promise<SpeechView> => api.speechFetch(language);
export const stopSpeech = (): Promise<SpeechView> => api.speechStop();

/** Sends a piece of sound. Gives back how much AGNTI has, and whether it takes no more. */
export async function sendSound(id: string, at: number, sound: Uint8Array, o: { end?: boolean; leaving?: boolean } = {}): Promise<{ size: number; ended: boolean; words: string | null }> {
  const res = await fetch(`/api/recordings/${encodeURIComponent(id)}/sound?at=${at}${o.end ? "&end=1" : ""}`, {
    method: "POST", credentials: "same-origin", headers: { "X-AGNTI": "1", "Content-Type": "application/octet-stream" }, body: sound as BodyInit,
    // On a slow line a piece takes its time. One that outlives its page has no limit: the limit would end with the page, and the piece with it.
    ...(o.leaving ? { keepalive: true } : { signal: AbortSignal.timeout(90_000) }),
  });
  if (res.status === 401) signedOut();
  const v = await res.json().catch(() => null) as { size?: unknown; ended?: unknown; error?: unknown } | null, words = typeof v?.error === "string" ? plainReason(v.error) : null;
  // It was ended or deleted elsewhere, or is full.
  if (res.status === 404 || (res.status === 409 && v?.ended === true)) return { size: at + sound.length, ended: true, words: words ?? statusReason(res.status) };
  if (!res.ok || !Number.isSafeInteger(v?.size)) throw new Error(words ?? statusReason(res.status));
  return { size: v!.size as number, ended: v!.ended === true, words: null };
}
