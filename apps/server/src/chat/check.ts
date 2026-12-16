// One command that says whether chat works on this machine:
// are the settings right, and does the local model answer?

import { pathToFileURL } from "node:url";
import { chatSettings } from "./settings.ts";
import { ERROR_WORDS } from "./events.ts";
import { chatOnce, ModelError } from "../model/client.ts";

export async function checkChat(
  env: Record<string, string | undefined>,
  write: (line: string) => void,
  now: () => number = Date.now,
): Promise<number> {
  let settings;
  try {
    settings = chatSettings(env);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    write(`chat: off: ${message}`);
    return 1;
  }
  if (settings === null) {
    write(`chat: off: ${ERROR_WORDS.off}`);
    return 1;
  }
  const started = now();
  try {
    await chatOnce(settings, [{ role: "user", content: "Reply with one word: ready" }]);
  } catch (e) {
    if (e instanceof ModelError) {
      const words =
        e.kind in ERROR_WORDS ? ERROR_WORDS[e.kind] : e.message;
      write(`chat: the model did not answer: ${words}`);
      return 1;
    }
    const message = e instanceof Error ? e.message : String(e);
    write(`chat: the model did not answer: ${message}`);
    return 1;
  }
  const elapsed = now() - started;
  write(`chat: on, model ${settings.model}, answered in ${elapsed} ms`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await checkChat(process.env, console.log);
}
