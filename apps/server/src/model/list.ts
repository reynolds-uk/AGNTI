// Asks the configured model server which models it has, using Node's own fetch.
// Nothing is logged here, no key is kept beyond the request, and any failure
// gives an empty list rather than an error.

import type { ModelSettings } from "./client.ts";
import { passedOn } from "./passed-on.ts";

export const LIST_LIMIT_MS = 2000;
export const LIST_KEEP_MS = 30_000;
/** An empty list is kept only this long, so a model server that has just started is found at once. */
export const EMPTY_LIST_KEEP_MS = 1_000;

interface ListedModels {
  models: string[];
  at: number;
}

interface ListSettings {
  baseUrl: string;
  apiKey: string;
  headers: Array<[string, string]>;
}

const cache = new Map<string, ListedModels>();

/** Clears the list cache (used by tests). */
export function clearModelListCache(): void {
  cache.clear();
}

const RESERVED_HEADERS = new Set(["authorization", "content-type", "host", "content-length"]);
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the settings safely; a missing or wrong-typed value is null, never a raw throw. */
function readListSettings(s: unknown): ListSettings | null {
  try {
    if (!isRecord(s)) return null;
    const baseUrl = s.baseUrl;
    if (typeof baseUrl !== "string" || baseUrl.length === 0) return null;

    const keyRaw = s.apiKey !== undefined ? s.apiKey : s.key;
    if (keyRaw !== undefined && keyRaw !== null && typeof keyRaw !== "string") return null;
    const apiKey = typeof keyRaw === "string" ? keyRaw : "";
    if (apiKey !== "" && /[\r\n\0]/.test(apiKey)) return null;

    const headersRaw = s.headers;
    const headers: Array<[string, string]> = [];
    if (headersRaw !== undefined && headersRaw !== null) {
      if (typeof headersRaw !== "object" || Array.isArray(headersRaw)) return null;
      for (const [name, value] of Object.entries(headersRaw as Record<string, unknown>)) {
        if (typeof value !== "string") return null;
        if (!HEADER_NAME.test(name)) return null;
        if (RESERVED_HEADERS.has(name.toLowerCase())) return null;
        if (/[\x00-\x08\x0a-\x1f\x7f]/.test(value)) return null;
        headers.push([name, value]);
      }
    }
    return { baseUrl, apiKey, headers };
  } catch {
    return null;
  }
}

function modelsEndpoint(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/v1/models`;
}

function requestHeaders(settings: ListSettings): Record<string, string> {
  const out: Record<string, string> = { "Content-Type": "application/json" };
  const set = (name: string, value: string) => {
    Object.defineProperty(out, name, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  };
  for (const [name, value] of settings.headers) set(name, value);
  if (settings.apiKey !== "") set("Authorization", `Bearer ${settings.apiKey}`);
  return out;
}

/** Reads a model list reply; anything but a list of named models is an empty list. */
function readModels(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.data)) return [];
  const models: string[] = [];
  for (const entry of value.data) {
    if (!isRecord(entry)) return [];
    const id = entry.id;
    if (typeof id !== "string" || id.trim() === "") return [];
    if (!passedOn(id)) models.push(id);
  }
  return models;
}

async function askForModels(
  settings: ListSettings,
  fetchFn: typeof fetch,
): Promise<string[]> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, LIST_LIMIT_MS);
  });
  const probe = (async (): Promise<string[]> => {
    try {
      const response = await fetchFn(modelsEndpoint(settings.baseUrl), {
        method: "GET",
        headers: requestHeaders(settings),
        redirect: "manual",
        signal: controller.signal,
      });
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {
          // A reply body that cannot be cancelled still refuses the request.
        }
        return [];
      }
      const text = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return [];
      }
      return readModels(parsed);
    } catch {
      return [];
    }
  })();
  let models: string[] | null = null;
  try {
    models = await Promise.race([probe, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  return models ?? [];
}

/**
 * The model names the configured model server lists, kept for 30 seconds. Any failure is an
 * empty list, and an empty list is kept for one second only.
 */
export async function listModels(
  s: ModelSettings,
  fetchFn: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<string[]> {
  try {
    const settings = readListSettings(s);
    if (settings === null) return [];
    const key = settings.baseUrl.replace(/\/+$/, "");
    const now = clock();
    const kept = cache.get(key);
    if (kept !== undefined) {
      const keepMs = kept.models.length === 0 ? EMPTY_LIST_KEEP_MS : LIST_KEEP_MS;
      if (now - kept.at < keepMs) return [...kept.models];
    }

    const models = await askForModels(settings, fetchFn);
    cache.set(key, { models: [...models], at: clock() });
    return [...models];
  } catch {
    return [];
  }
}
