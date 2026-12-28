// T42-01: the System status report, built from what the server already knows.
// A reachability probe is capped at two seconds and its result is kept for 30 seconds.
// Anything that cannot be known cheaply is null, never an error.

import type { DatabaseSync } from "node:sqlite";
import { recordHealth } from "../record/health.ts";
import type { ChatSettings } from "../chat/settings.ts";
import type { LinkSettings } from "../jobs/link.ts";

export interface SystemStatus {
  version: string | null;
  schema: number;
  record: "ok" | "problem";
  recordReason: string | null;
  chatModel: { name: string | null; reachable: boolean | null };
  workshop: { configured: boolean; reachable: boolean | null; running: number | null };
  notices: { configured: boolean; devices: number };
  lastBackup: string | null;
  factory: { configured: boolean };
  startedAt: string;
}

export interface StatusInput {
  release: string | null;
  startedAt: string;
  db: DatabaseSync;
  chat: { settings: ChatSettings | null } | null;
  /** The model name from the environment, when chat settings could not be read. */
  chatModelName?: string | null;
  link: Pick<LinkSettings, "baseUrl"> | null;
  jobs: { list(filter: "running"): { status: string }[] };
  noticesConfigured: boolean;
  factoryFile: string | null;
  fetchFn?: typeof fetch;
}

export const PROBE_LIMIT_MS = 2000;
export const REACHABLE_CACHE_MS = 30_000;

interface CachedReachability {
  reachable: boolean;
  at: number;
}

const reachableCache = new Map<string, CachedReachability>();

/** Clears the 30-second reachability cache (used by tests). */
export function clearReachabilityCache(): void {
  reachableCache.clear();
}

/** Asks once whether an address answers, within two seconds; the answer is kept for 30 seconds. */
export async function checkReachable(
  url: string,
  fetchFn: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<boolean> {
  const cached = reachableCache.get(url);
  const now = clock();
  if (cached !== undefined && now - cached.at < REACHABLE_CACHE_MS) {
    return cached.reachable;
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, PROBE_LIMIT_MS);
  });
  const probe = (async (): Promise<boolean> => {
    try {
      const response = await fetchFn(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
      try {
        await response.body?.cancel();
      } catch {
        // A reply that cannot be cancelled still means the address answered.
      }
      return true;
    } catch {
      return false;
    }
  })();

  let reachable = false;
  try {
    reachable = await Promise.race([probe, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  reachableCache.set(url, { reachable, at: clock() });
  return reachable;
}

export async function buildStatus(input: StatusInput): Promise<SystemStatus> {
  const health = recordHealth(input.db);
  const record: "ok" | "problem" = health.ok ? "ok" : "problem";
  const recordReason = health.ok ? null : (health.problems[0] ?? "the record has a problem");

  const chatSettings = input.chat?.settings ?? null;
  const chatName = chatSettings?.model ?? input.chatModelName ?? null;
  const chatReachable = chatSettings === null
    ? null
    : await checkReachable(chatSettings.baseUrl, input.fetchFn);

  const link = input.link;
  const workshopConfigured = link !== null;
  const workshopReachable = link === null
    ? null
    : await checkReachable(link.baseUrl, input.fetchFn);
  const workshopRunning = link === null
    ? null
    : input.jobs.list("running").filter(
      (job) => job.status === "running" || job.status === "stopping",
    ).length;

  const factoryFile = input.factoryFile;
  const factoryConfigured = typeof factoryFile === "string" && factoryFile.trim() !== "";

  return {
    version: input.release,
    schema: health.schema,
    record,
    recordReason,
    chatModel: { name: chatName, reachable: chatReachable },
    workshop: {
      configured: workshopConfigured,
      reachable: workshopReachable,
      running: workshopRunning,
    },
    notices: { configured: input.noticesConfigured, devices: 0 },
    lastBackup: null,
    factory: { configured: factoryConfigured },
    startedAt: input.startedAt,
  };
}
