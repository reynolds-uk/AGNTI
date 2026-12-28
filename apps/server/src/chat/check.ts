// One command that says whether chat works on this machine:
// are the settings right, and does the local model answer?

import { pathToFileURL } from "node:url";
import { chatSettings } from "./settings.ts";
import { ERROR_WORDS } from "./events.ts";
import { chatOnce, ModelError } from "../model/client.ts";

function messageOf(e: unknown): string {
  try {
    if (e instanceof Error) {
      const text = e.message;
      return typeof text === "string" && text.length > 0 ? text : "unknown error";
    }
    const text = String(e);
    return text.length > 0 ? text : "unknown error";
  } catch {
    return "unknown error";
  }
}

function modelWords(e: unknown): string | null {
  try {
    if (!(e instanceof ModelError)) return null;
    const kind = e.kind;
    if (typeof kind === "string" && Object.hasOwn(ERROR_WORDS, kind)) {
      return ERROR_WORDS[kind as keyof typeof ERROR_WORDS];
    }
    return messageOf(e);
  } catch {
    return messageOf(e);
  }
}

function clockAt(now: () => number): number | null {
  try {
    const value = now();
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function elapsedSince(started: number | null, now: () => number): number {
  const ended = clockAt(now);
  if (started === null || ended === null || ended <= started) return 0;
  const diff = ended - started;
  return Number.isFinite(diff) ? Math.trunc(diff) : 0;
}

function emit(write: (line: string) => void, line: string): void {
  try {
    write(line);
  } catch {
    // The check still answers with its exit code if the writer fails.
  }
}

export async function checkChat(
  env: Record<string, string | undefined>,
  write: (line: string) => void,
  now: () => number = Date.now,
): Promise<number> {
  let settings: ReturnType<typeof chatSettings>;
  try {
    settings = chatSettings(env);
  } catch (e) {
    emit(write, `chat: off: ${messageOf(e)}`);
    return 1;
  }
  if (settings === null) {
    emit(write, `chat: off: ${ERROR_WORDS.off}`);
    return 1;
  }
  const started = clockAt(now);
  try {
    await chatOnce(settings, [{ role: "user", content: "Reply with one word: ready" }]);
  } catch (e) {
    const known = modelWords(e);
    const words = known !== null ? known : messageOf(e);
    emit(write, `chat: the model did not answer: ${words}`);
    return 1;
  }
  const elapsed = elapsedSince(started, now);
  emit(write, `chat: on, model ${settings.model}, answered in ${elapsed} ms`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await checkChat(process.env, console.log);
}
