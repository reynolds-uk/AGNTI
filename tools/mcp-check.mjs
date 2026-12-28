#!/usr/bin/env node
// Proves that the address the Record offers to other AI apps (POST /mcp) answers as it should.
// Plain Node, no packages. The key is read from a file and never printed.
//
//   node tools/mcp-check.mjs --url <the Record's address> --key-file <path>
//   node tools/mcp-check.mjs --help

import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "2026-07-28";
const LEGACY = "2025-11-25";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const TURNED_OFF = "It is switched off, or the key file is not good: see System, Other AI apps.";

const USAGE = `Checks that the address other AI apps use at the Record answers as it should.

  node tools/mcp-check.mjs --url <the Record's address> --key-file <path>
  node tools/mcp-check.mjs --help

  --url <address>       The Record's own address, for example http://127.0.0.1:4517
  --key-file <path>     A plain file holding the key, the same file the Record uses
  --help                Show this help

The key is read from the file, never taken on the command line, and never printed.
The checks cover revision ${VERSION} (server/discover, tools/list and list_projects),
revision ${LEGACY} (initialize and tools/list), and the three requests that must be
refused: no key (401), a wrong key (401) and another site's Origin (403).

It prints one line for each check, then a last line saying whether the address is good.
It exits 0 only when every check passes.
`;

function parseArgs(argv) {
  const args = { help: false, url: null, keyFile: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--url") {
      const value = argv[++i];
      if (value === undefined) return { error: "an address is needed after --url" };
      args.url = value;
    } else if (arg.startsWith("--url=")) {
      args.url = arg.slice("--url=".length);
    } else if (arg === "--key-file") {
      const value = argv[++i];
      if (value === undefined) return { error: "a path is needed after --key-file" };
      args.keyFile = value;
    } else if (arg.startsWith("--key-file=")) {
      args.keyFile = arg.slice("--key-file=".length);
    } else if (arg === "--key" || arg.startsWith("--key=")) {
      return { error: "the key is read from a file, never taken on the command line; use --key-file" };
    } else {
      return { error: "an option was not understood; use --help to see how to use it" };
    }
  }
  return args;
}

// T99-01: the key file is held to the rules the Record holds it to, before it is read: a plain
// file (never a link), small enough to be a key, and readable only by its owner.
const MAX_KEY_FILE_BYTES = 4096;
const MAX_REPLY_BYTES = 1024 * 1024;

function readKey(path) {
  let text;
  try {
    const at = resolve(path);
    const info = lstatSync(at);
    if (info.isSymbolicLink()) return { error: `the key file must be a plain file, not a link: ${path}` };
    if (!info.isFile()) return { error: `the key file must be a plain file: ${path}` };
    if (info.size > MAX_KEY_FILE_BYTES) return { error: `the key file is too large to be a key: ${path}` };
    if (process.platform !== "win32" && (info.mode & 0o077) !== 0) {
      return { error: `the key file must be readable only by its owner, with mode 600 or stricter: ${path}` };
    }
    text = readFileSync(at, "utf8");
  } catch {
    return { error: `the key file could not be read: ${path}` };
  }
  const key = text.trim();
  if (key === "") return { error: `the key file is empty: ${path}` };
  if (/\s/.test(key)) {
    return { error: `the key file must hold one key with no spaces: ${path}` };
  }
  return { key };
}

function targetFor(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return { error: "the address is not a web address" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { error: "the address must start with http:// or https://" };
  }
  url.search = "";
  url.hash = "";
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/mcp") ? path : `${path}/mcp`;
  return { url: url.toString() };
}

const META = {
  [VERSION_KEY]: VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "mcp-check", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

function modernBody(id, method, params = {}) {
  return { jsonrpc: "2.0", id, method, params: { ...params, _meta: META } };
}

function modernHeaders(method, name) {
  const headers = { "MCP-Protocol-Version": VERSION, "Mcp-Method": method };
  if (name !== undefined) headers["Mcp-Name"] = name;
  return headers;
}

function reachText(error) {
  return error && error.name === "TimeoutError"
    ? "The address did not answer in time."
    : "Could not reach the address.";
}

async function send(target, { body, headers = {}, key = null, origin }) {
  const all = { "Content-Type": "application/json", Accept: "application/json", ...headers };
  if (key !== null) all.Authorization = `Bearer ${key}`;
  if (origin !== undefined) all.Origin = origin;
  try {
    const res = await fetch(target, {
      method: "POST",
      headers: all,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      // T99-01: a redirect is never followed, so the key is never sent on to another address.
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      return { error: "The address answered with a redirect. It was not followed, so the key went nowhere else; give the address the Record really answers at." };
    }
    const text = await readCapped(res);
    if (text === null) return { error: "The address answered with more than 1 MB, which no proper answer needs. It was not read." };
    let json = null;
    try {
      json = text === "" ? null : JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json };
  } catch (error) {
    return { error: reachText(error) };
  }
}

// Reads a reply's words up to the cap; null when there are more.
async function readCapped(res) {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_REPLY_BYTES) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REPLY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}

function stopFor(reply) {
  if (reply.error) return reply.error;
  if (reply.status === 404) return TURNED_OFF;
  return null;
}

function failedStatus(status) {
  if (status === 401) return "The key was refused (401).";
  if (status === 403) return "The address refused the request (403).";
  return `The address answered ${status}, not 200.`;
}

function unexpectedStatus(status, expected) {
  return `The address answered ${status}, not ${expected}.`;
}

function listsProjects(json) {
  const tools = json?.result?.tools;
  return Array.isArray(tools) && tools.some((tool) => tool && tool.name === "list_projects");
}

function buildChecks(target, key) {
  const wrongKey = key.endsWith("a") ? `${key.slice(0, -1)}b` : `${key}a`;
  return [
    {
      name: `server/discover (${VERSION})`,
      async run() {
        const reply = await send(target, {
          body: modernBody(1, "server/discover"),
          headers: modernHeaders("server/discover"),
          key,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 200) return { ok: false, detail: failedStatus(reply.status) };
        const versions = reply.json?.result?.supportedVersions;
        if (!Array.isArray(versions)) {
          return { ok: false, detail: "The reply did not say which revisions it speaks." };
        }
        if (!versions.includes(VERSION)) {
          return { ok: false, detail: `The reply does not speak revision ${VERSION}.` };
        }
        return { ok: true };
      },
    },
    {
      name: `tools/list (${VERSION})`,
      async run() {
        const reply = await send(target, {
          body: modernBody(2, "tools/list"),
          headers: modernHeaders("tools/list"),
          key,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 200) return { ok: false, detail: failedStatus(reply.status) };
        if (!listsProjects(reply.json)) {
          return { ok: false, detail: "The reply did not list list_projects among its tools." };
        }
        return { ok: true };
      },
    },
    {
      name: `tools/call list_projects (${VERSION})`,
      async run() {
        const reply = await send(target, {
          body: modernBody(3, "tools/call", { name: "list_projects", arguments: {} }),
          headers: modernHeaders("tools/call", "list_projects"),
          key,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 200) return { ok: false, detail: failedStatus(reply.status) };
        const result = reply.json?.result;
        if (!result || typeof result !== "object") {
          return { ok: false, detail: "The reply did not hold a result for list_projects." };
        }
        if (result.isError === true) {
          return { ok: false, detail: "list_projects reported an error." };
        }
        const hasProjects = Array.isArray(result.structuredContent?.projects);
        const hasContent = Array.isArray(result.content);
        if (!hasProjects && !hasContent) {
          return { ok: false, detail: "The reply did not hold a result for list_projects." };
        }
        return { ok: true };
      },
    },
    {
      name: `initialize (${LEGACY})`,
      async run() {
        const reply = await send(target, {
          body: {
            jsonrpc: "2.0",
            id: 4,
            method: "initialize",
            params: {
              protocolVersion: LEGACY,
              capabilities: {},
              clientInfo: { name: "mcp-check", version: "1" },
            },
          },
          key,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 200) return { ok: false, detail: failedStatus(reply.status) };
        const result = reply.json?.result;
        if (!result || typeof result !== "object") {
          return { ok: false, detail: "The reply did not hold an answer to initialize." };
        }
        if (result.protocolVersion !== LEGACY) {
          return { ok: false, detail: `The reply did not agree to revision ${LEGACY}.` };
        }
        return { ok: true };
      },
    },
    {
      name: `tools/list (${LEGACY})`,
      async run() {
        const reply = await send(target, {
          body: { jsonrpc: "2.0", id: 5, method: "tools/list" },
          headers: { "MCP-Protocol-Version": LEGACY },
          key,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 200) return { ok: false, detail: failedStatus(reply.status) };
        if (!listsProjects(reply.json)) {
          return { ok: false, detail: "The reply did not list list_projects among its tools." };
        }
        return { ok: true };
      },
    },
    {
      name: "no key is refused (401)",
      async run() {
        const reply = await send(target, {
          body: modernBody(6, "tools/list"),
          headers: modernHeaders("tools/list"),
          key: null,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 401) {
          return {
            ok: false,
            detail: reply.status === 200
              ? "The address answered without a key (200), not 401."
              : unexpectedStatus(reply.status, 401),
          };
        }
        return { ok: true };
      },
    },
    {
      name: "a wrong key is refused (401)",
      async run() {
        const reply = await send(target, {
          body: modernBody(7, "tools/list"),
          headers: modernHeaders("tools/list"),
          key: wrongKey,
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 401) {
          return {
            ok: false,
            detail: reply.status === 200
              ? "The address answered to a wrong key (200), not 401."
              : unexpectedStatus(reply.status, 401),
          };
        }
        return { ok: true };
      },
    },
    {
      name: "another site's Origin is refused (403)",
      async run() {
        const reply = await send(target, {
          body: modernBody(8, "tools/list"),
          headers: modernHeaders("tools/list"),
          key,
          origin: "https://elsewhere.example",
        });
        const stop = stopFor(reply);
        if (stop !== null) return { ok: false, detail: stop, stop: true };
        if (reply.status !== 403) {
          return {
            ok: false,
            detail: reply.status === 200
              ? "The address answered to a page from another site (200), not 403."
              : unexpectedStatus(reply.status, 403),
          };
        }
        return { ok: true };
      },
    },
  ];
}

async function run(target, key) {
  let failed = 0;
  let attempted = 0;
  for (const check of buildChecks(target, key)) {
    let result;
    try {
      result = await check.run();
    } catch {
      result = { ok: false, detail: "The check could not finish." };
    }
    attempted += 1;
    if (result.ok) {
      process.stdout.write(`${check.name}: ok\n`);
    } else {
      failed += 1;
      process.stdout.write(`${check.name}: ${result.detail}\n`);
    }
    if (result.stop && !result.ok) break;
  }
  if (failed === 0) {
    process.stdout.write("The address answers as it should.\n");
    return 0;
  }
  process.stdout.write(`${failed} of ${attempted} checks failed.\n`);
  return 1;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.error) {
    process.stderr.write(`mcp-check: ${args.error}\n`);
    return 1;
  }
  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (args.url === null || args.url === "" || args.keyFile === null || args.keyFile === "") {
    process.stderr.write("mcp-check: --url <address> and --key-file <path> are needed. Use --help to see how to use it.\n");
    return 1;
  }
  const target = targetFor(args.url);
  if (target.error) {
    process.stderr.write(`mcp-check: ${target.error}\n`);
    return 1;
  }
  const read = readKey(args.keyFile);
  if (read.error) {
    process.stderr.write(`mcp-check: ${read.error}\n`);
    return 1;
  }
  return await run(target.url, read.key);
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = await main(process.argv.slice(2));
}
