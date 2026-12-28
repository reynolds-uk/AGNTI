// T51-08: the plain block printed when the Record role starts, or with --check.
// A slow or failed check says so in plain words and never stops the server.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { chatSettings } from "./chat/settings.ts";
import { loadProfiles } from "./jobs/profiles.ts";
import { readBackupMarker } from "./record/backup-marker.ts";
import { recordHealth } from "./record/health.ts";
import { releaseName } from "./settings/release.ts";
import { checkSettings } from "../../../tools/settings.mjs";

export const CHECK_LIMIT_MS = 2000;

/** The folder that holds the root package.json, and the VERSION file in a release. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface StartSummaryInput {
  dataDir?: string | null;
  db?: DatabaseSync | null;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export interface StartSummary {
  lines: string[];
  settingsProblems: number;
}

interface CheckResult {
  line: string;
  ok: boolean;
  problems?: number;
}

function withLimit<T>(run: () => Promise<T> | T, limitMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: T): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(value);
    };
    timer = setTimeout(() => finish(fallback), limitMs);
    Promise.resolve().then(run).then(finish, () => finish(fallback));
  });
}

function packageVersion(): string {
  try {
    const text = readFileSync(join(REPO_ROOT, "package.json"), "utf8");
    const parsed = JSON.parse(text) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.trim() !== ""
      ? parsed.version.trim()
      : "unknown";
  } catch {
    return "unknown";
  }
}

function versionLine(env: Record<string, string | undefined>): string {
  return `Version: ${releaseName(env, REPO_ROOT) ?? packageVersion()}`;
}

function recordLine(db: DatabaseSync): CheckResult {
  let health;
  try {
    health = recordHealth(db);
  } catch {
    return { line: "Record: has a problem (the record could not be read)", ok: false };
  }
  if (!health.ok) {
    const problem = health.problems.find((entry) => /^database version is /.test(entry))
      ?? health.problems[0]
      ?? "the record has a problem";
    return { line: `Record: has a problem (${problem})`, ok: false };
  }
  let items = 0;
  try {
    const row = db.prepare(
      "SELECT count(*) AS count FROM records WHERE superseded_by IS NULL AND retracted_at IS NULL",
    ).get() as { count?: unknown } | undefined;
    const count = Number(row?.count ?? 0);
    if (Number.isSafeInteger(count) && count >= 0) items = count;
  } catch {
    items = 0;
  }
  return {
    line: `Record: sound, ${items} ${items === 1 ? "item" : "items"}`,
    ok: true,
  };
}

async function summarizeRecord(input: StartSummaryInput): Promise<CheckResult> {
  const fallback: CheckResult = { line: "Record: has a problem (not checked in time)", ok: false };
  return withLimit(() => {
    if (input.db) return recordLine(input.db);
    const dataDir = input.dataDir;
    if (typeof dataDir !== "string" || dataDir.trim() === "") {
      return { line: "Record: has a problem (the data folder is not set)", ok: false };
    }
    let folderOk = true;
    try {
      if (existsSync(dataDir)) folderOk = statSync(dataDir).isDirectory();
    } catch {
      folderOk = false;
    }
    if (!folderOk) {
      return { line: "Record: has a problem (the data folder is not a folder)", ok: false };
    }
    const file = join(dataDir, "record.sqlite");
    if (!existsSync(file)) return { line: "Record: sound, 0 items", ok: true };
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      return recordLine(db);
    } catch {
      return { line: "Record: has a problem (the record could not be opened)", ok: false };
    } finally {
      try {
        db?.close();
      } catch {
        // The result is already decided.
      }
    }
  }, CHECK_LIMIT_MS, fallback);
}

async function probeReachable(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, Math.max(1, CHECK_LIMIT_MS - 50));
  });
  const probe = (async (): Promise<boolean> => {
    try {
      const response = await fetch(baseUrl, {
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
  try {
    return await Promise.race([probe, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function summarizeChat(input: StartSummaryInput): Promise<CheckResult> {
  const env = input.env ?? process.env;
  let named = "";
  try {
    const raw = env.AGNTI_MODEL;
    if (typeof raw === "string") named = raw.trim();
  } catch {
    named = "";
  }
  const fallback: CheckResult = named === ""
    ? { line: "Chat model: not set", ok: true }
    : { line: `Chat model: not reachable (${named})`, ok: false };
  return withLimit(async () => {
    if (named === "") return { line: "Chat model: not set", ok: true };
    let settings;
    try {
      settings = chatSettings(env);
    } catch {
      return { line: `Chat model: not reachable (${named})`, ok: false };
    }
    if (settings === null) return { line: "Chat model: not set", ok: true };
    const reachable = await probeReachable(settings.baseUrl);
    return reachable
      ? { line: `Chat model: ${settings.model} answering`, ok: true }
      : { line: `Chat model: not reachable (${settings.model})`, ok: false };
  }, CHECK_LIMIT_MS, fallback);
}

async function summarizeWorkers(input: StartSummaryInput): Promise<CheckResult> {
  return withLimit(() => {
    const env = input.env ?? process.env;
    let raw: unknown;
    try {
      raw = env.AGNTI_WORKERS;
    } catch {
      raw = undefined;
    }
    if (typeof raw !== "string" || raw.trim() === "") return { line: "Workers: none", ok: true };
    let count = 0;
    try {
      count = loadProfiles(raw.trim()).profiles.length;
    } catch {
      count = 0;
    }
    if (count === 0) return { line: "Workers: none", ok: true };
    return {
      line: `Workers: ${count} ${count === 1 ? "worker" : "workers"}`,
      ok: true,
    };
  }, CHECK_LIMIT_MS, { line: "Workers: none", ok: true });
}

async function summarizeBackup(input: StartSummaryInput): Promise<CheckResult> {
  return withLimit(() => {
    const dataDir = input.dataDir;
    if (typeof dataDir !== "string" || dataDir.trim() === "") {
      return { line: "Last backup: none yet", ok: true };
    }
    let marker = null;
    try {
      const clock = input.now ? input.now() : Date.now();
      marker = readBackupMarker(dataDir, clock);
    } catch {
      marker = null;
    }
    return {
      line: marker === null ? "Last backup: none yet" : `Last backup: ${marker.time}`,
      ok: true,
    };
  }, CHECK_LIMIT_MS, { line: "Last backup: not checked", ok: true });
}

async function summarizeSettings(input: StartSummaryInput): Promise<CheckResult> {
  return withLimit(() => {
    const env = input.env ?? process.env;
    const values = new Map<string, string>();
    try {
      for (const [name, raw] of Object.entries(env)) {
        if (name.startsWith("AGNTI_") && typeof raw === "string") values.set(name, raw);
      }
      // Port 0 means "pick a free port" at start, so it is not a problem for the doctor to fix.
      if (values.get("AGNTI_PORT")?.trim() === "0") values.delete("AGNTI_PORT");
    } catch {
      // Unreadable environment values leave the map as it is.
    }
    let problems = 0;
    try {
      problems = checkSettings({ values }).problems.length;
    } catch {
      problems = 0;
    }
    if (problems === 0) return { line: "Settings: 0 problems", ok: true, problems };
    return {
      line: `Settings: ${problems} ${problems === 1 ? "problem" : "problems"}; run npm run doctor`,
      ok: false,
      problems,
    };
  }, CHECK_LIMIT_MS, { line: "Settings: not checked; run npm run doctor", ok: false, problems: 0 });
}

/** Builds the six plain lines, each check capped at two seconds and safe on any failure. */
export async function startSummary(input: StartSummaryInput = {}): Promise<StartSummary> {
  const env = input.env ?? process.env;
  const [record, chat, workers, backup, settings] = await Promise.all([
    summarizeRecord(input),
    summarizeChat(input),
    summarizeWorkers(input),
    summarizeBackup(input),
    summarizeSettings(input),
  ]);
  return {
    lines: [
      versionLine(env),
      record.line,
      chat.line,
      workers.line,
      backup.line,
      settings.line,
    ],
    settingsProblems: settings.problems ?? 0,
  };
}
