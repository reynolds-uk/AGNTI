#!/usr/bin/env node
// Tries AGNTI on one machine with an invented record. No packages, no network.
//
//   node tools/try-it.mjs [--port <n>] [--model-url <address> --model <name>
//                          [--model-key-file <path>] [--model-header "<Name: value>"]...]
//
// It makes a fresh folder under the system temp folder, loads the sample pack
// from packs/sample into a new record there, and starts the Record role on
// 127.0.0.1. Ctrl-C stops the server and removes the folder.
import { quietNode } from "../apps/server/src/quiet-node.ts";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

quietNode();

const { startServer } = await import("../apps/server/src/http/server.ts");
const { RecordStore } = await import("../apps/server/src/record/record.ts");
const { importPack } = await import("../apps/server/src/packs/import.ts");
const { readPack } = await import("../apps/server/src/packs/read-pack.ts");
const { chatSettings } = await import("../apps/server/src/chat/settings.ts");

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
// Internal overrides for the edge tests; neither is a user option.
const SAMPLE_PACK = process.env.TRY_IT_PACK_DIR
  ? resolve(process.env.TRY_IT_PACK_DIR)
  : join(REPO_ROOT, "packs", "sample");
export const WEB_DIST = process.env.TRY_IT_WEB_DIST
  ? resolve(process.env.TRY_IT_WEB_DIST)
  : join(REPO_ROOT, "apps", "web", "dist");
export const DEFAULT_PORT = 4517;

function modelEnv(options) {
  const model = String(options.model ?? "").trim();
  const modelUrl = String(options.modelUrl ?? "").trim();
  const modelKeyFile = String(options.modelKeyFile ?? "").trim();
  const rawHeaders = options.modelHeaders ?? options.modelHeader ?? [];
  const modelHeaders = (Array.isArray(rawHeaders) ? rawHeaders : [rawHeaders])
    .map((value) => String(value ?? "").trim())
    .filter((value) => value.length > 0);
  if (!model && !modelUrl && !modelKeyFile && modelHeaders.length === 0) return {};
  if (modelKeyFile && !modelUrl) {
    throw new Error("--model-key-file needs --model-url");
  }
  if (modelHeaders.length > 0 && !modelUrl) {
    throw new Error("--model-header needs --model-url");
  }
  if (!model || !modelUrl) {
    throw new Error("pass both --model-url and --model to use a model on this machine");
  }
  const env = { AGNTI_MODEL: model, AGNTI_MODEL_URL: modelUrl };
  if (modelKeyFile) env.AGNTI_MODEL_KEY_PATH = modelKeyFile;
  if (modelHeaders.length > 0) env.AGNTI_MODEL_HEADERS = modelHeaders.join("; ");
  // The same check the server uses: the model must be on this machine and the key and headers valid.
  chatSettings(env);
  return env;
}

// Starts the server with only the settings this command chose: inherited
// AGNTI_ variables from the person's own setup are not read.
function withCleanEnv(extra, fn) {
  const saved = new Map();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function loadSamplePack(dataDir, packDir) {
  const pack = readPack(packDir);
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    return importPack(store, pack);
  } finally {
    store.close();
  }
}

// A busy port must never reach startServer: its listen error has no handler and
// would crash with a stack trace instead of a plain message.
function portBusy(port) {
  return new Promise((ok, fail) => {
    const probe = createServer();
    probe.once("error", (error) => {
      if (error.code === "EADDRINUSE") ok(true);
      else fail(error);
    });
    probe.listen(port, "127.0.0.1", () => probe.close(() => ok(false)));
  });
}

// Guards the small gap between the probe and the real listen.
function guardPort(pending) {
  return new Promise((ok, fail) => {
    const onUncaught = (error) => {
      process.off("uncaughtException", onUncaught);
      if (error && error.code === "EADDRINUSE") fail(new Error("port is already in use"));
      else process.nextTick(() => { throw error; });
    };
    process.on("uncaughtException", onUncaught);
    pending.then(
      (value) => { process.off("uncaughtException", onUncaught); ok(value); },
      (error) => { process.off("uncaughtException", onUncaught); fail(error); },
    );
  });
}

/**
 * Starts everything on the given port (0 by default, so the system picks one).
 * Returns the address to open and a stop function that closes the server and
 * removes the temporary folder.
 */
export async function startTryIt(options = {}) {
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || (options.port !== undefined && port < 1) || port > 65535) {
    throw new Error("port must be a whole number from 1 to 65535");
  }
  const env = modelEnv(options);
  const webDist = options.webDist ?? WEB_DIST;
  const packDir = options.packDir ?? SAMPLE_PACK;
  if (port !== 0 && (await portBusy(port))) throw new Error(`port ${port} is already in use`);
  const dataDir = mkdtempSync(join(tmpdir(), "agnti-try-it-"));
  const codePath = join(dataDir, "sign-in-code.txt");
  let running = null;
  try {
    loadSamplePack(dataDir, packDir);
    const hadCode = existsSync(codePath);
    const pending = guardPort(withCleanEnv(env, () =>
      startServer({
        dataDir,
        staticDir: webDist,
        host: "127.0.0.1",
        port,
        secure: false,
        allowedOrigins: [],
        rpId: undefined,
        link: null,
        push: { send: () => {} },
        rulesFile: null,
        workersDir: null,
        factoryFile: null,
        release: null,
      }),
    ));
    running = await pending;
    const madeCode = !hadCode && existsSync(codePath);
    const code = madeCode ? readFileSync(codePath, "utf8").trim() : null;
    let stopping = null;
    const stop = () => {
      if (!stopping) {
        stopping = (async () => {
          try {
            await running.close();
          } finally {
            rmSync(dataDir, { recursive: true, force: true });
          }
        })();
      }
      return stopping;
    };
    return {
      url: running.url,
      address: running.url,
      stop,
      dataDir,
      codePath,
      code,
      madeCode,
    };
  } catch (error) {
    if (running) {
      try {
        await running.close();
      } catch {
        // The start-up error is the one to report.
      }
    }
    rmSync(dataDir, { recursive: true, force: true });
    throw error;
  }
}

function parsePort(raw) {
  const value = String(raw ?? "");
  if (!/^\d+$/.test(value)) throw new Error("--port must be a whole number from 1 to 65535");
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("--port must be a whole number from 1 to 65535");
  }
  return port;
}

function parseArgs(argv) {
  const options = {
    port: DEFAULT_PORT,
    model: "",
    modelUrl: "",
    modelKeyFile: "",
    modelHeaders: [],
    help: false,
  };
  const take = (i, flag) => {
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--port") {
      options.port = parsePort(take(i, arg));
      i++;
    } else if (arg.startsWith("--port=")) {
      options.port = parsePort(arg.slice("--port=".length));
    } else if (arg === "--model-url") {
      options.modelUrl = take(i, arg).trim();
      i++;
    } else if (arg.startsWith("--model-url=")) {
      options.modelUrl = arg.slice("--model-url=".length).trim();
    } else if (arg === "--model") {
      options.model = take(i, arg).trim();
      i++;
    } else if (arg.startsWith("--model=")) {
      options.model = arg.slice("--model=".length).trim();
    } else if (arg === "--model-key-file") {
      options.modelKeyFile = take(i, arg).trim();
      i++;
    } else if (arg.startsWith("--model-key-file=")) {
      options.modelKeyFile = arg.slice("--model-key-file=".length).trim();
    } else if (arg === "--model-header") {
      options.modelHeaders.push(take(i, arg).trim());
      i++;
    } else if (arg.startsWith("--model-header=")) {
      options.modelHeaders.push(arg.slice("--model-header=".length).trim());
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  if (options.help) return options;
  if (options.modelKeyFile && !options.modelUrl) {
    throw new Error("--model-key-file needs --model-url");
  }
  if (options.modelHeaders.length > 0 && !options.modelUrl) {
    throw new Error("--model-header needs --model-url");
  }
  if (!options.model !== !options.modelUrl) {
    throw new Error("pass both --model-url and --model to use a model on this machine");
  }
  return options;
}

const USAGE = [
  "usage: node tools/try-it.mjs [--port <n>] [--model-url <address> --model <name>]",
  '       [--model-key-file <path>] [--model-header "<Name: value>"]...',
  "",
  "Build the web app first with: npm run build:web",
].join("\n");

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }
  if (!existsSync(WEB_DIST)) {
    console.error("Run npm run build:web first");
    process.exitCode = 1;
    return;
  }
  let running;
  try {
    running = await startTryIt({
      port: options.port,
      model: options.model,
      modelUrl: options.modelUrl,
      modelKeyFile: options.modelKeyFile,
      modelHeaders: options.modelHeaders,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  console.log(`Open ${running.url}`);
  if (running.madeCode && running.code) console.log(`Sign in with code: ${running.code}`);
  else console.log("Sign in with the code in the temporary folder");
  console.log("Ctrl-C stops it and removes the folder");

  let stopping = false;
  const finish = () => {
    if (stopping) return;
    stopping = true;
    running.stop().then(
      () => process.exit(0),
      (error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
      },
    );
  };
  process.on("SIGINT", finish);
  process.on("SIGTERM", finish);
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  await main();
}
