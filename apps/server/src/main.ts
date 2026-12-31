import { setupLine } from "./setup-line.ts";
import "./quiet-node.ts";
// Starts the Record role. Settings come from the environment, never from the repository:
//   AGNTI_DATA_DIR   where the record lives (required; created when missing; outside every repository)
//   AGNTI_HOST       default 127.0.0.1 (this machine only)
//   AGNTI_PORT       default 4317; a whole number from 1 to 65535 (0 picks a free port)
//   AGNTI_SECURE     1 when served over HTTPS (A5): the session cookie gets the Secure flag
//   AGNTI_ORIGINS    comma-separated https origins allowed to make changes, when a proxy rewrites Host (A5)
//   AGNTI_RP_ID      relying party id for Face ID approvals (default: first allowed origin's host name, else localhost)
//   AGNTI_HELPER_URL the helper link is off when this is unset or empty; otherwise the helper's address
//   AGNTI_HELPER_TOKEN_PATH     absolute path to the helper token file (read once at start)
//   AGNTI_HELPER_EVERY_MS       milliseconds between runner ticks, 1000 to 60000 (default 5000)
//   AGNTI_HELPER_MAX_RUNNING    most jobs sent to the helper at once, 1 to 4 (default 1)
//   AGNTI_ENGINE_RESEARCH       adapter name for research jobs
//   AGNTI_ENGINE_BUILD          adapter name for build jobs
//   AGNTI_ENGINE_VERSION        adapter version in the form d.d.d
//   AGNTI_JOB_MODELS            comma-separated model names allowed for jobs, 1 to 10
//   AGNTI_JOB_TIME_LIMIT_S      a job's time limit in seconds, 60 to 7200 (default 1800)
//   AGNTI_MODEL_RULES           path of a model rules file, read once at start (optional)
//   AGNTI_WORKERS                folder of worker profiles, one JSON file each (optional)
//   AGNTI_FACTORY_FILE           absolute path of the factory status file, read on each request (optional)
//   AGNTI_RELEASE                release name shown in the account sheet, up to 40 letters, digits, dots, dashes or underscores (default: the first line of the VERSION file beside package.json)
//   AGNTI_MODEL_KEY_PATH         absolute path to the chat model key file, read once at start (optional)
//   AGNTI_MODEL_HEADERS          extra headers sent to the chat model, Name: value pairs separated by semicolons (optional)
import { FACTS_FROM } from "./ais/adapters/plan-facts.ts";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { accessSync, constants, existsSync, mkdirSync, statSync, statfsSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { checkOrigins, startServer, assertOutsideRepository } from "./http/server.ts";
import { linkSettings } from "./jobs/link.ts";
import type { LinkSettings } from "./jobs/link.ts";
import { chatSettings } from "./chat/settings.ts";
import { recordHealth } from "./record/health.ts";
import { releaseName } from "./settings/release.ts";
import { startSummary } from "./start-summary.ts";
import { dayKey } from "../../../packages/shared/src/day.ts";

/** Replaces setting values that may hold a key, token, password or address with a placeholder. */
function redact(message: string): string {
  const values: string[] = [];
  for (const [name, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (/(KEY|TOKEN|SECRET|PASSWORD|PASS|URL)/i.test(name)) {
      // A switch such as "1" is no secret, and taking it out would spoil every number.
      if (value.trim().length >= 4) values.push(value, value.trim());
    }
  }
  values.sort((a, b) => b.length - a.length);
  let out = message;
  for (const value of values) {
    if (value) out = out.split(value).join("<value>");
  }
  return out;
}

function fail(message: string): never {
  console.error(redact(message));
  process.exit(1);
}

const PORT_HELP =
  "AGNTI_PORT must be a whole number from 1 to 65535 (0 picks a free port). " +
  "Set AGNTI_PORT to a free port, or leave it unset to use 4317.";

function parsePort(raw: string | undefined): { ok: true; port: number } | { ok: false; message: string } {
  if (raw === undefined || raw.trim() === "") return { ok: true, port: 4317 };
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return { ok: false, message: PORT_HELP };
  const port = Number(text);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    return { ok: false, message: PORT_HELP };
  }
  return { ok: true, port };
}

function dataFolderFailure(error: unknown): string {
  const details = error instanceof Error ? error : new Error(String(error));
  const code = String((details as { code?: unknown }).code ?? "");
  const message = redact(details.message);
  if (/outside any repository/i.test(message)) {
    return "The data folder must be outside any repository. Set AGNTI_DATA_DIR to a folder outside every repository.";
  }
  if (code === "EEXIST" || code === "ENOTDIR") {
    return "AGNTI_DATA_DIR points to a file, not a folder. Set AGNTI_DATA_DIR to a folder outside every repository, or remove that file.";
  }
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return "The data folder cannot be written. Set AGNTI_DATA_DIR to a folder you can write to, outside every repository.";
  }
  const reason = message.replace(/\s+/g, " ").replace(/\.+$/, "").trim() || "an unknown error";
  return `The data folder cannot be created or used: ${reason}. Set AGNTI_DATA_DIR to a folder you can write to, outside every repository.`;
}

/** A disk that is all but full lets some files be made and others not, and the words that come of it are of many kinds. */
function noRoom(): boolean {
  try {
    const space = statfsSync(resolve(process.env.AGNTI_DATA_DIR ?? ""));
    return space.bavail * space.bsize < 256 * 1024;
  } catch { return false; }
}

function startFailure(error: unknown, port: number): string {
  const details = error instanceof Error ? error : new Error(String(error));
  const code = String((details as { code?: unknown }).code ?? "");
  const message = redact(details.message).replace(/\s+/g, " ").trim();
  const reason = message.replace(/\.+$/, "").trim() || "an unknown error";
  if (/newer AGNTI/i.test(message)) return message;
  if (/unknown schema/i.test(message)) {
    return `${reason}. Restore this data folder from a backup or choose an empty folder.`;
  }
  if (code === "EADDRINUSE" || /EADDRINUSE/.test(message)) {
    return `Port ${port} is already in use. Stop the program using it or set AGNTI_PORT to a free port.`;
  }
  if (code === "EACCES" || code === "EPERM") {
    if (/listen/i.test(message)) {
      return `Port ${port} cannot be opened. Choose a port above 1023, or set AGNTI_PORT to a free port.`;
    }
    return "The data folder cannot be written. Set AGNTI_DATA_DIR to a folder you can write to, outside every repository.";
  }
  if (code === "ENOTFOUND" || code === "EADDRNOTAVAIL") {
    return "AGNTI_HOST is not an address on this machine. Set AGNTI_HOST to a local address such as 127.0.0.1, or leave it unset.";
  }
  const why = Number((details as { errcode?: unknown }).errcode) & 0xff;
  if (code === "ENOSPC" || code === "EDQUOT" || why === 13 || (code === "ERR_SQLITE_ERROR" && noRoom())) {
    return "There is no room left on the disk that holds the data folder. Make room, and start AGNTI again.";
  }
  if (why === 5 || why === 6) {
    return "Another program holds your record and does not let go of it. End that program, and start AGNTI again.";
  }
  if (why === 11 || why === 26) {
    return `Your record cannot be read: ${reason}. Put your newest backup in its place, as docs/guide/backups.md says.`;
  }
  // 1 is a fault in what was asked of the record, and no fault of the folder: an update that did not go through, for instance.
  if (code === "ERR_SQLITE_ERROR" && why === 1) {
    return `Your record could not be opened by this version: ${reason}. Please report these words, as docs/guide/trouble.md says. To go back meanwhile, see docs/guide/backups.md.`;
  }
  if (code === "ERR_SQLITE_ERROR" || /unable to open database file/i.test(message)) {
    return "The data folder cannot be written. Set AGNTI_DATA_DIR to a folder you can write to, outside every repository.";
  }
  if (/allowed origin/i.test(message)) {
    return `${reason}. Write each AGNTI_ORIGINS entry as https://host[:port], or remove the bad entry.`;
  }
  if (/outside any repository/i.test(message)) {
    return "The data folder must be outside any repository. Set AGNTI_DATA_DIR to a folder outside every repository.";
  }
  return `The server could not start: ${reason}. Check the settings and try again.`;
}

/**
 * Holds the data folder for as long as this AGNTI runs. The system lets go of it however AGNTI ends. Two on one folder would
 * end each other's answers and write over each other's sign-ins and lists.
 */
function holdFolder(dataPath: string): DatabaseSync | null {
  let hold: DatabaseSync | null = null;
  try {
    hold = new DatabaseSync(resolve(dataPath, "running.lock"));
    // The one before may still be on its way out.
    hold.exec("PRAGMA busy_timeout = 3000; BEGIN EXCLUSIVE");
    return hold;
  } catch (e) {
    hold?.close();
    if ((Number((e as { errcode?: unknown }).errcode) & 0xff) === 5) {
      fail("AGNTI is running already on this data folder. Stop that one first, or give this one a folder of its own with AGNTI_DATA_DIR.");
    }
    // A disk that cannot be written, or has no locks, is told of when the record is opened.
    return null;
  }
}

function folderProblem(dataPath: string): string | null {
  try {
    assertOutsideRepository(dataPath);
    if (existsSync(dataPath)) {
      if (!statSync(dataPath).isDirectory()) {
        return "AGNTI_DATA_DIR points to a file, not a folder. Set AGNTI_DATA_DIR to a folder outside every repository, or remove that file.";
      }
      accessSync(dataPath, constants.R_OK | constants.W_OK | constants.X_OK);
      return null;
    }
    let parent = dirname(dataPath);
    while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
    if (!statSync(parent).isDirectory()) {
      return "The data folder cannot be created or used: its parent is not a folder. Set AGNTI_DATA_DIR to a folder you can write to, outside every repository.";
    }
    accessSync(parent, constants.W_OK | constants.X_OK);
    return null;
  } catch (e) {
    return dataFolderFailure(e);
  }
}

function existingRecordProblem(dataPath: string): string | null {
  if (!existsSync(dataPath)) return null;
  let isFolder = false;
  try {
    isFolder = statSync(dataPath).isDirectory();
  } catch {
    isFolder = false;
  }
  if (!isFolder) return null;
  const file = resolve(dataPath, "record.sqlite");
  if (!existsSync(file)) return null;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const health = recordHealth(db);
    if (health.ok) return null;
    const versionProblem = health.problems
      .map((problem) => /^database version is (\d+), expected (\d+)$/.exec(problem))
      .find(Boolean);
    if (versionProblem) {
      const at = Number(versionProblem[1]);
      const known = Number(versionProblem[2]);
      if (at > known) {
        return `This record was made by a newer AGNTI (schema ${at}; this one knows ${known}). Use that version or a newer one.`;
      }
      return `This record has schema ${at}, but this one knows ${known}. Restore this data folder from a backup or choose an empty folder.`;
    }
    const reason = health.problems[0] ?? "the record has a problem";
    return `The record cannot be used: ${reason}. Restore this data folder from a backup or choose an empty folder.`;
  } catch (e) {
    return startFailure(e, 0);
  } finally {
    try {
      db?.close();
    } catch {
      // The result is already decided.
    }
  }
}

function portProblem(host: string, port: number): Promise<string | null> {
  return new Promise((finish) => {
    const probe = createNetServer();
    let settled = false;
    const done = (problem: string | null) => {
      if (settled) return;
      settled = true;
      probe.removeAllListeners();
      if (probe.listening) {
        probe.close(() => finish(problem));
      } else {
        finish(problem);
      }
    };
    probe.once("error", (error) => done(startFailure(error, port)));
    probe.listen(port, host, () => done(null));
  });
}

async function runCheck(): Promise<number> {
  let reason: string | null = null;
  let dataPath: string | null = null;
  let port = 4317;
  const envDataDir = process.env.AGNTI_DATA_DIR;
  if (!envDataDir) {
    reason = "Set AGNTI_DATA_DIR to a folder outside every repository, for example ~/.agnti-data";
  } else {
    dataPath = resolve(envDataDir);
    const parsed = parsePort(process.env.AGNTI_PORT);
    if (!parsed.ok) {
      reason = parsed.message;
    } else {
      port = parsed.port;
      reason = folderProblem(dataPath);
      if (reason === null) {
        try {
          checkOrigins((process.env.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean));
        } catch (e) {
          reason = startFailure(e, port);
        }
      }
      if (reason === null) reason = existingRecordProblem(dataPath);
      if (reason === null) {
        reason = await portProblem(process.env.AGNTI_HOST ?? "127.0.0.1", port);
      }
    }
  }
  if (reason !== null) console.error(redact(reason));
  const summary = await startSummary({
    dataDir: dataPath,
    env: process.env,
    now: Date.now,
  });
  for (const line of summary.lines) console.log(line);
  return reason === null ? 0 : 1;
}

async function run(): Promise<void> {
  const dataDir = process.env.AGNTI_DATA_DIR;
  if (!dataDir) {
    fail("Set AGNTI_DATA_DIR to a folder outside every repository, for example ~/.agnti-data");
  }

  const parsedPort = parsePort(process.env.AGNTI_PORT);
  if (!parsedPort.ok) fail(parsedPort.message);
  const port = parsedPort.port;
  const dataPath = resolve(dataDir);

  let up = false;
  const over = (error: unknown): never => {
    if (!up) fail(startFailure(error, port));
    fail(`AGNTI stopped, because something in it went wrong: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  };
  process.on("uncaughtException", over);
  process.on("unhandledRejection", over);

  try {
    assertOutsideRepository(dataPath);
    if (existsSync(dataPath)) {
      if (!statSync(dataPath).isDirectory()) {
        fail("AGNTI_DATA_DIR points to a file, not a folder. Set AGNTI_DATA_DIR to a folder outside every repository, or remove that file.");
      }
    } else {
      mkdirSync(dataPath, { recursive: true, mode: 0o700 });
    }
    accessSync(dataPath, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch (e) {
    fail(dataFolderFailure(e));
  }

  const hold = holdFolder(dataPath);

  let link: LinkSettings | null = null;
  try {
    link = linkSettings(process.env);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(`helper link off: ${redact(reason)}`);
  }

  let chatOff: string | null = null;
  try {
    chatSettings(process.env);
  } catch (e) {
    chatOff = redact(e instanceof Error ? e.message : String(e));
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const staticDir = resolve(here, "../../web/dist");
  let pagesReady = false;
  try {
    pagesReady = existsSync(staticDir) && statSync(staticDir).isDirectory();
  } catch {
    pagesReady = false;
  }

  const running = await (async () => {
    try {
      return await startServer({
        dataDir,
        staticDir,
        setupLine: setupLine(resolve(here, "../../..")),
        host: process.env.AGNTI_HOST ?? "127.0.0.1",
        port,
        secure: process.env.AGNTI_SECURE === "1",
        allowedOrigins: (process.env.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
        rpId: process.env.AGNTI_RP_ID?.trim() || undefined,
        link,
        lookAhead: true,
        factsFrom: process.env.AGNTI_PLAN_FACTS === "off" ? undefined : FACTS_FROM,
        rulesFile: process.env.AGNTI_MODEL_RULES ?? null,
        workersDir: process.env.AGNTI_WORKERS ?? null,
        factoryFile: (process.env.AGNTI_FACTORY_FILE ?? "").trim() || null,
        release: releaseName(process.env, resolve(here, "../../..")),
      });
    } catch (e) {
      fail(startFailure(e, port));
    }
  })();

  up = true;
  if (chatOff !== null) console.error(`chat off: ${chatOff}`);
  console.log(`AGNTI is running at ${running.url}`);
  console.log(`Sign-in code: in ${resolve(dataDir, "sign-in-code.txt")}`);

  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      if (stopping) return;
      stopping = true;
      const end = (): never => { hold?.close(); process.exit(0); };
      running.close().then(end, end);
    });
  }

  try {
    const summary = await startSummary({
      dataDir,
      db: running.store.db,
      env: process.env,
      now: Date.now,
    });
    for (const line of summary.lines) console.log(line);
  } catch {
    // The server is already running; a summary failure never stops it.
  }
  if (!pagesReady) {
    console.log("The app is not built: the pages are not there. Run: npm run build:web");
  }
  // The log goes on for months, so what comes after the start says when.
  for (const how of ["log", "error"] as const) {
    const say = console[how].bind(console);
    console[how] = (...said: unknown[]) => { const at = new Date(); say(`${dayKey(at)} ${at.toTimeString().slice(0, 5)}`, ...said); };
  }
}

if (process.argv.includes("--check")) {
  process.exitCode = await runCheck();
} else {
  await run();
}
