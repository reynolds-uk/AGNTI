#!/usr/bin/env node
// AGNTI install doctor. No dependencies.
//
//   node tools/doctor.mjs [data folder]
//
// Prints one `ok:` or `problem:` line per check and exits 1 if any check
// reports a problem. It never prints a variable's value or a file's content.

import { existsSync, readFileSync, statSync } from "node:fs";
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
  return { ok: false, message: "Node version is older than engines.node requires" };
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

export function checkDataFolderOutsideGit(dataFolder) {
  let dir = resolve(String(dataFolder));
  while (true) {
    if (existsSync(join(dir, ".git"))) {
      return { ok: false, message: "data folder is inside a git repository" };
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
    return { ok: false, message: "could not read data folder mode" };
  }
  if (mode === 0o700) {
    return { ok: true, message: "data folder mode is 700" };
  }
  return { ok: false, message: "data folder mode is not 700; run chmod 700 on it" };
}

function defaultPort() {
  const raw = process.env.AGNTI_PORT;
  if (raw === undefined || raw === "") return 4317;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) return parsed;
  return NaN;
}

export function checkPortFree(port = defaultPort(), host = "127.0.0.1") {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ ok: false, message: "port setting is not valid" });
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
      done({ ok: false, message: "port is not free on 127.0.0.1" });
    });
    server.once("listening", () => {
      server.close(() => {
        done({ ok: true, message: "port is free on 127.0.0.1" });
      });
    });
    server.listen(port, host);
  });
}

export async function runDoctor(argv = process.argv.slice(2)) {
  const dataFolder = argv[0];
  const results = [
    checkNodeVersion(),
    checkNodeModules(),
    checkWebBuild(),
  ];
  if (dataFolder !== undefined) {
    results.push(
      checkDataFolderOutsideGit(dataFolder),
      checkDataFolderParent(dataFolder),
      checkDataFolderMode(dataFolder),
    );
  }
  results.push(await checkPortFree());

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
