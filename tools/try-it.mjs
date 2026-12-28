#!/usr/bin/env node
// Tries AGNTI on one machine with an invented record. No packages, no network.
//
//   node tools/try-it.mjs [--port <n>] [--no-demo]
//                          [--model-url <address> --model <name>
//                           [--model-key-file <path>] [--model-header "<Name: value>"]...]
//
// It makes a fresh folder under the system temp folder, loads the sample pack
// from packs/sample into a new record there, adds the made-up demo week unless
// --no-demo is given, and starts the Record role on 127.0.0.1. Ctrl-C stops
// the server and removes the folder.
import { quietNode } from "../apps/server/src/quiet-node.ts";
import { demoData } from "./try-it-demo.mjs";
import { writeDemoFactory } from "./try-it-factory.mjs";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

quietNode();

const { startServer } = await import("../apps/server/src/http/server.ts");
const { RecordStore } = await import("../apps/server/src/record/record.ts");
const { FeedbackStore } = await import("../apps/server/src/record/feedback.ts");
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

async function withCleanEnvAsync(extra, fn) {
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
    return await fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function loadSamplePack(dataDir, packDir, now = () => new Date().toISOString()) {
  const pack = readPack(packDir);
  const store = new RecordStore({ path: join(dataDir, "record.sqlite"), now });
  try {
    return importPack(store, pack);
  } finally {
    store.close();
  }
}

// What to try once the trial is open. Each line names an address the app routes,
// a key the app handles or words the screen shows, so a line never suggests
// something that is missing.
export function thingsToTry() {
  return [
    "/today: promises due now and what changed since you last looked",
    "/projects: four projects with different amounts; open one for its items",
    '/system: the machine\'s state and "Settings"; "Edit" one setting, "Save", then "Back to default"',
    "/gallery: every screen in every state with made-up data",
    '/work: open the schedule under "Schedules" to read "What it does", "Rule" and "Next start"',
    'Use "Add a note" or press n on a desk; pick "Note", "Decision", "Fact" or "Promise", then "Save"',
    'On a desk, press ⌘K or Ctrl+K for the command palette; type a note and choose "Add a note"',
    'Account sheet, "Factory", then open a change under "Waiting to be applied" for "Review a change"',
  ];
}

// The demo is made through the same HTTP routes the web app calls, after
// signing in with the code the trial printed to the temporary folder.
async function seedDemo(running, code, setClock, now) {
  const url = running.url;
  const store = running.store;
  const demo = demoData();
  const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
  const session = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  if (session.status !== 200) {
    await session.body?.cancel();
    throw new Error("the demo could not sign in");
  }
  const cookie = (session.headers.get("set-cookie") ?? "").split(";")[0];
  if (!cookie) throw new Error("the demo could not sign in");
  const request = async (method, path, body) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { ...H, Origin: url, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      let reason = "";
      try {
        const data = await response.json();
        if (data && typeof data.error === "string") reason = data.error;
      } catch {
        // The status is enough to report.
      }
      throw new Error(reason ? `the demo could not be saved: ${reason}` : "the demo could not be saved");
    }
    return response.json();
  };
  const post = (path, body) => request("POST", path, body);
  const put = (path, body) => request("PUT", path, body);
  const at = async (when, fn) => {
    setClock(when ?? null);
    try {
      return await fn();
    } finally {
      setClock(null);
    }
  };

  const projects = new Map();
  for (const project of demo.projects) {
    const saved = await post("/api/projects", { name: project.name, life: project.life });
    projects.set(project.name, saved.id);
    for (const item of project.items) {
      await at(item.savedAt, () => post("/api/records", {
        kind: item.kind,
        text: item.text,
        projectId: saved.id,
        ...(item.confidential === true ? { confidential: true } : {}),
      }));
    }
  }
  for (const promise of demo.promises) {
    const when = promise.savedAt
      ?? (promise.savedOn !== demo.today ? `${promise.savedOn}T12:00:00.000Z` : null);
    await at(when, () => post("/api/records", {
      kind: "commitment",
      text: promise.text,
      projectId: projects.get(promise.project),
    }));
  }
  // Superseding has no route: the record store is the one thing that replaces an item.
  // A chain with steps is saved once and then replaced step by step, so its last
  // step can move the item to another project.
  for (const entry of demo.supersedes ?? []) {
    if (Array.isArray(entry.steps)) {
      const first = entry.steps[0];
      const saved = await at(first.savedAt, () => post("/api/records", {
        kind: first.kind,
        text: first.text,
        projectId: projects.get(first.project),
      }));
      let current = store.get(saved.item.id);
      if (!current) throw new Error("the demo could not be saved");
      for (const step of entry.steps.slice(1)) {
        current = await at(step.savedAt, () => store.supersede(current.id, {
          kind: step.kind,
          text: step.text,
          origin: "said",
          sourceId: current.source.id,
          projectId: projects.get(step.project),
        }));
      }
      continue;
    }
    const projectId = projects.get(entry.project);
    const old = await at(entry.oldSavedAt, () => post("/api/records", {
      kind: entry.oldKind ?? "decision",
      text: entry.oldText,
      projectId,
    }));
    const oldItem = store.get(old.item.id);
    if (!oldItem) throw new Error("the demo could not be saved");
    await at(entry.newSavedAt, () => store.supersede(old.item.id, {
      kind: entry.newKind ?? "decision",
      text: entry.newText,
      origin: "said",
      sourceId: oldItem.source.id,
      projectId,
    }));
  }
  const feedback = new FeedbackStore(store.db, now);
  for (const entry of demo.feedback ?? []) {
    await at(entry.savedAt, () => feedback.add({
      kind: entry.kind,
      about: entry.about,
      note: entry.note,
    }));
  }
  await post("/api/schedules", demo.schedule);
  for (const setting of demo.settings ?? []) {
    await at(setting.changedAt, () => put(
      `/api/system/settings/${encodeURIComponent(setting.name)}`,
      { value: setting.value },
    ));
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
  const demo = options.demo !== false;
  if (port !== 0 && (await portBusy(port))) throw new Error(`port ${port} is already in use`);
  const dataDir = mkdtempSync(join(tmpdir(), "agnti-try-it-"));
  const codePath = join(dataDir, "sign-in-code.txt");
  let clock = null;
  const now = () => clock ?? new Date().toISOString();
  const setClock = (value) => { clock = value; };
  let running = null;
  let factory = null;
  try {
    // With the demo week, the sample pack reads as loaded a few days before it
    // so the changes in the last two days belong to the made-up week.
    const packAt = new Date(Date.now() - (demo ? 4 * 24 * 60 * 60 * 1000 : 0)).toISOString();
    loadSamplePack(dataDir, packDir, () => packAt);
    if (demo) factory = writeDemoFactory(dataDir, new Date());
    const serverEnv = factory ? { ...env, ...factory.env } : env;
    const hadCode = existsSync(codePath);
    const pending = guardPort(withCleanEnv(serverEnv, () =>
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
        factoryFile: factory ? factory.file : null,
        factoryInbox: factory ? factory.inbox : null,
        factoryChanges: factory ? factory.changes : null,
        factories: factory ? factory.factories : null,
        release: null,
        now,
      }),
    ));
    running = await pending;
    const madeCode = !hadCode && existsSync(codePath);
    const code = madeCode ? readFileSync(codePath, "utf8").trim() : null;
    if (demo) {
      if (!code) throw new Error("the demo needs the sign-in code in the temporary folder");
      // The setting change is part of the made-up data, not the command's own output.
      const log = console.log;
      console.log = (...args) => {
        if (typeof args[0] === "string" && args[0].startsWith("setting changed:")) return;
        log(...args);
      };
      try {
        await withCleanEnvAsync(serverEnv, () => seedDemo(running, code, setClock, now));
      } finally {
        console.log = log;
      }
    }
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
      factoryFile: factory ? factory.file : null,
      factoryInbox: factory ? factory.inbox : null,
      factoryChanges: factory ? factory.changes : null,
      factories: factory ? factory.factories : null,
      deskTwo: factory ? factory.deskTwo : null,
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
    demo: true,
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
    } else if (arg === "--demo") {
      options.demo = true;
    } else if (arg === "--no-demo") {
      options.demo = false;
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
  "usage: node tools/try-it.mjs [--port <n>] [--no-demo]",
  "       [--model-url <address> --model <name>]",
  '       [--model-key-file <path>] [--model-header "<Name: value>"]...',
  "",
  "The demo week is added by default; --no-demo leaves only the sample pack.",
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
      demo: options.demo,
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
  console.log("Things to try");
  for (const line of thingsToTry()) console.log(`- ${line}`);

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
