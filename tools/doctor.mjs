#!/usr/bin/env node
// AGNTI install doctor. No dependencies.
//
//   node tools/doctor.mjs [data folder]
//
// Prints one `ok:` or `problem:` line per check and exits 1 if any check
// reports a problem. It never prints a variable's value, a file's content or
// the sign-in code.

import { existsSync, readFileSync, statSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

function requiredNodeRange() {
  try {
    const manifest = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
    return manifest?.engines?.node;
  } catch {
    return undefined;
  }
}

export function checkNodeVersion(currentVersion = process.versions.node, required = undefined) {
  if (required === undefined) required = requiredNodeRange();
  if (typeof required !== "string") {
    return { ok: false, message: "could not read engines.node from package.json" };
  }
  const wanted = /(\d+)/.exec(required);
  const have = /^v?(\d+)/.exec(String(currentVersion));
  if (!wanted || !have) {
    return { ok: false, message: "could not read the Node version" };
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
  } catch {
    info = undefined;
  }
  if (!info) {
    return { ok: false, message: "data folder does not exist; create it with mkdir -p and chmod 700" };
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
  const file = join(resolve(String(dataFolder)), "record.sqlite");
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

function defaultPort() {
  const raw = process.env.AGNTI_PORT;
  if (raw === undefined || raw === "") return 4317;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) return parsed;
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

export async function runDoctor(argv = process.argv.slice(2)) {
  const dataFolder = argv[0] ?? process.env.AGNTI_DATA_DIR;
  const results = [
    checkNodeVersion(),
    checkNodeModules(),
    checkWebBuild(),
  ];
  const set = checkDataFolderSet(dataFolder);
  results.push(set);
  if (set.ok) {
    results.push(
      checkDataFolderExists(dataFolder),
      checkDataFolderOutsideGit(dataFolder),
      checkDataFolderMode(dataFolder),
      await checkRecordSoundness(dataFolder),
    );
  }
  results.push(await checkPortFree());
  results.push(await checkChatSettings());

  let failed = false;
  for (const result of results) {
    if (!result.ok) failed = true;
    console.log(`${result.ok ? "ok" : "problem"}: ${result.message}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runDoctor();
}
