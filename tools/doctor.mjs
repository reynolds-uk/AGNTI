#!/usr/bin/env node
// AGNTI install doctor. No dependencies.
//
//   node tools/doctor.mjs [data folder]
//
// Prints one `ok:` or `problem:` line per check and exits 1 if any check
// reports a problem. It never prints a variable's value, a secret, a key, a
// file's content, a path or the sign-in code.

import { existsSync, readFileSync, statSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { quietNode } from "../apps/server/src/quiet-node.ts";

quietNode();

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

function requiredNodeRange(manifestPath = join(repoRoot, "package.json")) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    return manifest?.engines?.node;
  } catch {
    return undefined;
  }
}

export function checkNodeVersion(
  currentVersion = process.versions.node,
  required = undefined,
  manifestPath = join(repoRoot, "package.json"),
) {
  if (required === undefined) required = requiredNodeRange(manifestPath);
  if (typeof required !== "string") {
    return { ok: false, message: "could not read engines.node from package.json; run the doctor from the repository root" };
  }
  const wanted = /(\d+)/.exec(required);
  const have = /^v?(\d+)/.exec(String(currentVersion));
  if (!wanted || !have) {
    return { ok: false, message: "could not read the Node version; install a current Node version and run the doctor again" };
  }
  if (Number(have[1]) >= Number(wanted[1])) {
    return { ok: true, message: "Node version meets engines.node" };
  }
  return { ok: false, message: "Node version is older than engines.node requires; install a newer Node version" };
}

export function checkNodeModules(path = join(repoRoot, "node_modules")) {
  if (existsSync(path)) {
    return { ok: true, message: "node_modules exists" };
  }
  return { ok: false, message: "node_modules is missing; run npm ci" };
}

export function checkWebBuild(indexPath = join(repoRoot, "apps/web/dist/index.html")) {
  if (existsSync(indexPath)) {
    return { ok: true, message: "web build exists" };
  }
  return { ok: false, message: "web build is missing; run npm run build:web" };
}

export function checkDataFolderSet(dataFolder) {
  if (typeof dataFolder !== "string" || dataFolder.trim() === "") {
    return { ok: false, message: "data folder is not set; pass it as an argument or set AGNTI_DATA_DIR" };
  }
  return { ok: true, message: "data folder is set" };
}

export function checkDataFolderExists(dataFolder) {
  const target = resolve(String(dataFolder));
  let info;
  try {
    info = statSync(target);
  } catch (error) {
    const missing = error && typeof error === "object" && "code" in error && error.code === "ENOENT";
    return missing
      ? { ok: false, message: "data folder does not exist; create it with mkdir -p and chmod 700" }
      : { ok: false, message: "data folder cannot be read; check its permissions and run chmod 700 on it" };
  }
  if (!info.isDirectory()) {
    return { ok: false, message: "data folder is not a folder; point AGNTI_DATA_DIR at a folder created with mkdir -p and chmod 700" };
  }
  return { ok: true, message: "data folder exists" };
}

export function checkDataFolderOutsideGit(dataFolder) {
  let dir = resolve(String(dataFolder));
  while (true) {
    if (existsSync(join(dir, ".git"))) {
      return { ok: false, message: "data folder is inside a git repository; choose a folder outside every repository" };
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { ok: true, message: "data folder is outside a git repository" };
}

export function checkDataFolderParent(dataFolder) {
  const target = resolve(String(dataFolder));
  if (existsSync(target)) {
    return { ok: true, message: "data folder exists or its parent exists" };
  }
  if (existsSync(dirname(target))) {
    return { ok: true, message: "data folder exists or its parent exists" };
  }
  return { ok: false, message: "data folder and its parent are missing" };
}

export function checkDataFolderMode(dataFolder) {
  const target = resolve(String(dataFolder));
  if (!existsSync(target)) {
    return { ok: true, message: "data folder does not exist yet" };
  }
  let mode;
  try {
    mode = statSync(target).mode & 0o777;
  } catch {
    return { ok: false, message: "could not read data folder mode; run chmod 700 on the data folder" };
  }
  if (mode === 0o700) {
    return { ok: true, message: "data folder mode is 700" };
  }
  return { ok: false, message: "data folder is not private to your user (mode must be 700); run chmod 700 on it" };
}

/** Opens the existing record read-only and runs the same soundness check the server uses. */
export async function checkRecordSoundness(dataFolder) {
  const folder = resolve(String(dataFolder));
  if (!existsSync(folder)) {
    return { ok: false, message: "data folder is missing, so there is no record to check; create it with mkdir -p and chmod 700" };
  }
  const file = join(folder, "record.sqlite");
  if (!existsSync(file)) {
    return { ok: true, message: "record does not exist yet; it will be created when the server first starts" };
  }
  let db;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const { checkRecord } = await import("../apps/server/src/record/integrity.ts");
    db = new DatabaseSync(file, { readOnly: true });
    const checked = checkRecord(db);
    if (checked.ok) {
      return { ok: true, message: "record opens and its soundness check passes" };
    }
    const version = checked.problems
      .map((problem) => /^database version is (\d+), expected (\d+)$/.exec(problem))
      .find(Boolean);
    if (version) {
      if (Number(version[1]) > Number(version[2])) {
        return { ok: false, message: "record is from a newer AGNTI version than this code supports; update AGNTI or restore a backup before starting" };
      }
      return { ok: false, message: "record schema does not match this AGNTI version; back up the data folder and see the doctor page before starting" };
    }
    return { ok: false, message: "record did not pass its soundness check; back up the data folder and see the doctor page before starting" };
  } catch {
    return { ok: false, message: "record could not be opened; back up the data folder and check it before starting" };
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // The check result is already decided.
      }
    }
  }
}

function defaultPort(env = process.env) {
  const raw = env.AGNTI_PORT;
  if (raw === undefined || raw === "") return 4317;
  if (!/^\d+$/.test(raw)) return NaN;
  const parsed = Number(raw);
  if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 65535) return parsed;
  return NaN;
}

/** True only when the listener answers like an AGNTI server, never printing its body. */
function looksLikeAgnti(port, host) {
  return new Promise((finish) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      finish(value);
    };
    let req;
    const stop = () => {
      const socket = req?.socket;
      const localPort = socket?.localPort;
      if (socket) socket.destroy();
      else req?.destroy();
      // In a test the listener can live in this same process: let that side read
      // the buffered request and see the close, so it does not stay half-open.
      if (localPort === undefined || typeof process._getActiveHandles !== "function") return;
      for (const handle of process._getActiveHandles()) {
        if (handle && handle !== socket && handle.remotePort === localPort && typeof handle.resume === "function") {
          try {
            handle.resume();
          } catch {
            // The listener may already be closing.
          }
        }
      }
    };
    try {
      req = get({
        host,
        port,
        path: "/api/health",
        agent: false,
        headers: { accept: "application/json", connection: "close" },
        timeout: 800,
      }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
          if (body.length > 4096) {
            stop();
            done(false);
          }
        });
        res.on("end", () => {
          if (res.statusCode !== 200) return done(false);
          let parsed;
          try {
            parsed = JSON.parse(body);
          } catch {
            return done(false);
          }
          const isAgnti = parsed !== null
            && typeof parsed === "object"
            && parsed.ok === true
            && Number.isInteger(parsed.schema)
            && (parsed.record === "ok" || parsed.record === "problem");
          done(Boolean(isAgnti));
        });
        res.on("error", () => done(false));
      });
      req.on("timeout", () => {
        stop();
        done(false);
      });
      req.on("error", () => done(false));
    } catch {
      done(false);
    }
  });
}

export function checkPortFree(port = defaultPort(), host = "127.0.0.1") {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ ok: false, message: "port setting is not valid; set AGNTI_PORT to a whole number from 1 to 65535" });
  }
  return new Promise((finish) => {
    const server = createServer();
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      server.removeAllListeners();
      finish(result);
    };
    server.once("error", () => {
      if (settled) return;
      settled = true;
      server.removeAllListeners();
      looksLikeAgnti(port, host).then((isAgnti) => {
        finish(isAgnti
          ? { ok: true, message: "port is already held by AGNTI" }
          : { ok: false, message: "port is not free on 127.0.0.1; stop the other program or set AGNTI_PORT to a free port" });
      });
    });
    server.once("listening", () => {
      server.close(() => {
        done({ ok: true, message: "port is free on 127.0.0.1" });
      });
    });
    server.listen(port, host);
  });
}

/** The reason without the setting's value: settings.ts appends ", got: <value>". */
function safeSettingReason(error) {
  const message = error instanceof Error ? error.message : "";
  const cut = message.split(", got:")[0].trim();
  if (/^AGNTI_[A-Z0-9_]+ [^\r\n<>]{1,160}$/.test(cut)) return cut;
  return "a chat setting is not valid";
}

export async function checkChatSettings(env = process.env) {
  let chatSettings;
  try {
    ({ chatSettings } = await import("../apps/server/src/chat/settings.ts"));
  } catch {
    return { ok: false, message: "could not load chat settings; check the repository files and Node version" };
  }
  try {
    const settings = chatSettings(env);
    if (!settings) {
      return { ok: true, message: "chat is off because AGNTI_MODEL is not set; set AGNTI_MODEL to a local model name to turn it on" };
    }
    return { ok: true, message: "chat settings parse" };
  } catch (error) {
    return {
      ok: false,
      message: `chat is off because its settings do not parse: ${safeSettingReason(error)}; fix the setting or unset AGNTI_MODEL to leave chat off`,
    };
  }
}

export async function checkModelAnswer(env = process.env, capMs = 5000) {
  let settings;
  try {
    const { chatSettings } = await import("../apps/server/src/chat/settings.ts");
    settings = chatSettings(env);
  } catch {
    return { ok: false, message: "local model could not be checked because the chat settings could not be read; fix the chat settings or unset AGNTI_MODEL to leave chat off" };
  }
  if (!settings) {
    return { ok: true, message: "local model is not checked because chat is off; set AGNTI_MODEL to a local model name to turn it on" };
  }
  let chatOnce;
  let ModelError;
  try {
    ({ chatOnce, ModelError } = await import("../apps/server/src/model/client.ts"));
  } catch {
    return { ok: false, message: "local model could not be checked; check the repository files and Node version" };
  }
  try {
    await chatOnce(
      {
        baseUrl: settings.baseUrl,
        model: settings.model,
        timeoutMs: Math.max(1, Math.min(settings.timeoutMs, capMs)),
        maxTokens: settings.maxTokens,
      },
      [{ role: "user", content: "Reply with one word: ready" }],
    );
  } catch (error) {
    if (error instanceof ModelError) {
      if (error.kind === "refused") {
        return { ok: false, message: "local model refused the request; check AGNTI_MODEL names a model the local server has, or unset AGNTI_MODEL to leave chat off" };
      }
      if (error.kind === "timeout") {
        return { ok: false, message: "local model did not answer in time; start or check the local model server, or raise AGNTI_MODEL_TIMEOUT_MS" };
      }
      if (error.kind === "bad-reply") {
        return { ok: false, message: "local model sent a reply the doctor could not read; check AGNTI_MODEL_URL points at a local model server or unset AGNTI_MODEL to leave chat off" };
      }
    }
    return { ok: false, message: "local model did not answer; start the local model server at AGNTI_MODEL_URL or fix AGNTI_MODEL_URL, or unset AGNTI_MODEL to leave chat off" };
  }
  return { ok: true, message: "local model answered the doctor's test question" };
}

/** The helper link reason without any value or path. */
function safeWorkshopReason(error) {
  const message = error instanceof Error ? error.message : "";
  const line = message.split(/[\r\n]/)[0].trim();
  if (/^AGNTI_[A-Z0-9_]+ [^\r\n<>]{1,160}$/.test(line)) return line;
  if (/^the helper link token(?: path)? [^\r\n<>]{1,140}$/.test(line)) return line;
  return "a helper link setting or the token file is not valid";
}

export async function checkWorkshopRole(env = process.env) {
  let linkSettings;
  let readToken;
  try {
    ({ linkSettings, readToken } = await import("../apps/server/src/jobs/link.ts"));
  } catch {
    return { ok: false, message: "could not load the helper link settings; check the repository files and Node version" };
  }
  let link;
  try {
    link = linkSettings(env);
  } catch (error) {
    return {
      ok: false,
      message: `Workshop role is not set up correctly: ${safeWorkshopReason(error)}; fix the setting or unset AGNTI_HELPER_URL to leave the Workshop role off`,
    };
  }
  if (link === null) {
    return { ok: true, message: "Workshop role is not set up; set AGNTI_HELPER_URL and the helper link settings when you want jobs to run" };
  }
  try {
    readToken(link.helperTokenPath);
  } catch (error) {
    return {
      ok: false,
      message: `Workshop role is not set up correctly: ${safeWorkshopReason(error)}; fix the helper token file or unset AGNTI_HELPER_URL to leave the Workshop role off`,
    };
  }
  return { ok: true, message: "Workshop role is set up and its helper token file can be read" };
}

async function safely(run, fallback) {
  try {
    const result = await run();
    if (result && typeof result.ok === "boolean" && typeof result.message === "string") {
      return result;
    }
  } catch {
    // A failed check is reported as one plain line, never a stack trace.
  }
  return { ok: false, message: fallback };
}

export async function runDoctor(argv = process.argv.slice(2), env = process.env, options = {}) {
  const root = options.repoRoot ? resolve(options.repoRoot) : repoRoot;
  const log = options.log ?? ((line) => console.log(line));
  const dataFolder = argv[0] ?? env.AGNTI_DATA_DIR;
  const results = [];

  results.push(await safely(
    () => checkNodeVersion(process.versions.node, undefined, join(root, "package.json")),
    "the Node version could not be checked; install Node 22.18 or newer and run the doctor again",
  ));
  results.push(await safely(
    () => checkNodeModules(join(root, "node_modules")),
    "node_modules could not be checked; run npm ci",
  ));
  results.push(await safely(
    () => checkWebBuild(join(root, "apps", "web", "dist", "index.html")),
    "web build could not be checked; run npm run build:web",
  ));

  const set = await safely(
    () => checkDataFolderSet(dataFolder),
    "the data folder setting could not be checked; pass a folder as an argument or set AGNTI_DATA_DIR",
  );
  results.push(set);
  if (set.ok) {
    const exists = await safely(
      () => checkDataFolderExists(dataFolder),
      "data folder could not be checked; create it with mkdir -p and chmod 700",
    );
    results.push(exists);
    results.push(await safely(
      () => checkDataFolderOutsideGit(dataFolder),
      "could not check that the data folder is outside every repository; choose a folder outside every repository",
    ));
    results.push(await safely(
      () => checkDataFolderMode(dataFolder),
      "data folder mode could not be checked; run chmod 700 on it",
    ));
    if (exists.ok) {
      results.push(await safely(
        () => checkRecordSoundness(dataFolder),
        "record could not be checked; back up the data folder and see the doctor page before starting",
      ));
    }
  }

  results.push(await safely(
    () => checkPortFree(defaultPort(env)),
    "port could not be checked; stop other programs or choose a free port with AGNTI_PORT",
  ));
  const chat = await safely(
    () => checkChatSettings(env),
    "chat settings could not be checked; fix the chat settings or unset AGNTI_MODEL to leave chat off",
  );
  results.push(chat);
  const modelSet = typeof env.AGNTI_MODEL === "string" && env.AGNTI_MODEL.trim() !== "";
  if (chat.ok && modelSet) {
    results.push(await safely(
      () => checkModelAnswer(env),
      "local model could not be checked; start it or unset AGNTI_MODEL to leave chat off",
    ));
  }
  results.push(await safely(
    () => checkWorkshopRole(env),
    "Workshop role could not be checked; fix the helper link settings or unset AGNTI_HELPER_URL to leave it off",
  ));

  let failed = false;
  for (const result of results) {
    if (!result.ok) failed = true;
    const message = String(result.message).replace(/[\r\n]+/g, " ").trim();
    log(`${result.ok ? "ok" : "problem"}: ${message}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runDoctor();
  } catch {
    console.log("problem: the doctor could not finish; run it from the repository root and try again");
    process.exitCode = 1;
  }
}
