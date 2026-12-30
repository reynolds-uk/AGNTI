// T42-01: the System status report, built from what the server already knows.
// A reachability probe is capped at two seconds and its result is kept for 30 seconds.
// Anything that cannot be known cheaply is null, never an error.

import type { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { readBackupMarker } from "../record/backup-marker.ts";
import { lastNightly } from "../record/nightly.ts";
import { recordHealth } from "../record/health.ts";
import type { ChatSettings } from "../chat/settings.ts";
import type { LinkSettings } from "../jobs/link.ts";
import { loadProfiles } from "../jobs/profiles.ts";
import { listModels } from "../model/list.ts";

export interface WorkerStatus {
  name: string;
  kinds: string[];
  reachable: boolean | null;
  checkedAt: string | null;
}

export interface SystemStatus {
  version: string | null;
  schema: number;
  record: "ok" | "problem";
  recordReason: string | null;
  chatModel: { name: string | null; reachable: boolean | null; listed: boolean | null };
  workshop: { configured: boolean; reachable: boolean | null; running: number | null };
  notices: { configured: boolean; devices: number };
  /** The last backup the owner made or had made. */
  lastBackup: string | null;
  /** The last copy AGNTI made by itself, beside the record. */
  lastNightly: string | null;
  factory: { configured: boolean };
  workers: WorkerStatus[];
  startedAt: string;
}

export interface WorkerProbeInput {
  name: string;
  kinds: string[];
  url?: string | null;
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
  /** The devices that show notices themselves. One reached through another app is not known to AGNTI. */
  noticeDevices?: number;
  factoryFile: string | null;
  /** The data folder holding the record and its backup marker; when omitted it is read from the record or AGNTI_DATA_DIR. */
  dataDir?: string | null;
  /** Workers to report; when omitted they are read from the workers folder. */
  workers?: readonly WorkerProbeInput[] | null;
  /** The workers folder; when omitted AGNTI_WORKERS from the environment is used. */
  workersDir?: string | null;
  env?: Record<string, string | undefined>;
  clock?: () => number;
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
async function checkReachableAt(
  url: string,
  fetchFn: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<{ reachable: boolean; checkedAt: string }> {
  const cached = reachableCache.get(url);
  const now = clock();
  if (cached !== undefined && now - cached.at < REACHABLE_CACHE_MS) {
    return { reachable: cached.reachable, checkedAt: new Date(cached.at).toISOString() };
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
  const at = clock();
  reachableCache.set(url, { reachable, at });
  return { reachable, checkedAt: new Date(at).toISOString() };
}

export async function checkReachable(
  url: string,
  fetchFn: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<boolean> {
  return (await checkReachableAt(url, fetchFn, clock)).reachable;
}

function workerProbes(input: StatusInput): WorkerProbeInput[] {
  if (Array.isArray(input.workers)) {
    return input.workers.map((worker) => ({
      name: worker.name,
      kinds: [...worker.kinds],
      url: worker.url ?? null,
    }));
  }
  const env = input.env ?? process.env;
  const rawDir = input.workersDir !== undefined ? input.workersDir : env.AGNTI_WORKERS;
  if (typeof rawDir !== "string" || rawDir.trim() === "") return [];
  const loaded = loadProfiles(rawDir.trim());
  return loaded.profiles.map((profile) => ({
    name: profile.id,
    kinds: [profile.lane],
    url: null,
  }));
}

function backupDataFolder(input: StatusInput): string | null {
  if (typeof input.dataDir === "string" && input.dataDir.trim() !== "") {
    return input.dataDir.trim();
  }
  try {
    const rows = input.db.prepare("PRAGMA database_list").all() as {
      name?: unknown;
      file?: unknown;
    }[];
    const main = rows.find((row) => row.name === "main");
    if (main && typeof main.file === "string" && main.file.trim() !== "") {
      return dirname(main.file);
    }
  } catch {
    // A record that cannot be asked has no known data folder.
  }
  const env = input.env ?? process.env;
  const raw = env.AGNTI_DATA_DIR;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

export async function buildStatus(input: StatusInput): Promise<SystemStatus> {
  const health = recordHealth(input.db);
  const record: "ok" | "problem" = health.ok ? "ok" : "problem";
  const recordReason = health.ok ? null : (health.problems[0] ?? "the record has a problem");
  const clock = input.clock ?? Date.now;
  const dataFolder = backupDataFolder(input);
  const backup = dataFolder === null ? null : readBackupMarker(dataFolder, clock());

  const chatSettings = input.chat?.settings ?? null;
  const chatName = chatSettings?.model ?? input.chatModelName ?? null;
  let chatReachable: boolean | null = null;
  let chatListed: boolean | null = null;
  if (chatSettings !== null) {
    const [reachable, models] = await Promise.all([
      checkReachable(chatSettings.baseUrl, input.fetchFn, clock),
      listModels(chatSettings, input.fetchFn, clock),
    ]);
    chatReachable = reachable;
    chatListed = models.length === 0 ? null : models.includes(chatSettings.model);
  }

  const link = input.link;
  const workshopConfigured = link !== null;
  const workshopReachable = link === null
    ? null
    : await checkReachable(link.baseUrl, input.fetchFn, clock);
  const workshopRunning = link === null
    ? null
    : input.jobs.list("running").filter(
      (job) => job.status === "running" || job.status === "stopping",
    ).length;

  const workers = await Promise.all(workerProbes(input).map(async (probe): Promise<WorkerStatus> => {
    const url = typeof probe.url === "string" && probe.url.trim() !== ""
      ? probe.url.trim()
      : link?.baseUrl ?? null;
    if (url === null) {
      return { name: probe.name, kinds: [...probe.kinds], reachable: false, checkedAt: null };
    }
    const checked = await checkReachableAt(url, input.fetchFn, clock);
    return {
      name: probe.name,
      kinds: [...probe.kinds],
      reachable: checked.reachable,
      checkedAt: checked.checkedAt,
    };
  }));

  const factoryFile = input.factoryFile;
  const factoryConfigured = typeof factoryFile === "string" && factoryFile.trim() !== "";

  return {
    version: input.release,
    schema: health.schema,
    record,
    recordReason,
    chatModel: { name: chatName, reachable: chatReachable, listed: chatListed },
    workshop: {
      configured: workshopConfigured,
      reachable: workshopReachable,
      running: workshopRunning,
    },
    notices: { configured: input.noticesConfigured, devices: input.noticeDevices ?? 0 },
    lastBackup: backup === null ? null : backup.time,
    lastNightly: dataFolder === null ? null : lastNightly(dataFolder, clock()),
    factory: { configured: factoryConfigured },
    workers,
    startedAt: input.startedAt,
  };
}
