// Tests for the tool that proves the Record's address for other AI apps answers as it should.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECKER = fileURLToPath(new URL("./mcp-check.mjs", import.meta.url));
const key = "agk_" + "x".repeat(32);
const VERSION = "2026-07-28";
const LEGACY = "2025-11-25";
const TOOLS = [
  { name: "search_record" },
  { name: "read_item" },
  { name: "list_projects" },
  { name: "recent_items" },
];

function standIn(options = {}) {
  return createServer((req, res) => {
    const chunks = [];
    req.on("data", (part) => chunks.push(part));
    req.on("end", () => {
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(body === null ? "" : JSON.stringify(body));
      };
      if (req.url !== "/mcp" || req.method !== "POST") return send(404, { error: "not here" });
      if (options.off) return send(404, { error: "switched off" });
      let body = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(400, { error: "not json" });
      }
      const headers = req.headers;
      if (headers.origin !== undefined && !options.allowForeignOrigin) {
        let same = false;
        try {
          same = new URL(headers.origin).host === headers.host;
        } catch {
          same = false;
        }
        if (!same) return send(403, { error: "another origin" });
      }
      const auth = headers.authorization;
      const sent = typeof auth === "string" ? /^Bearer (.+)$/.exec(auth)?.[1] : undefined;
      if (sent === undefined) return send(options.noKeyStatus ?? 401, { error: "no key" });
      if (sent !== key) return send(options.wrongKeyStatus ?? 401, { error: "wrong key" });

      const meta = body?.params?._meta ?? {};
      const modern = body.method === "server/discover" ||
        headers["mcp-protocol-version"] === VERSION ||
        meta["io.modelcontextprotocol/protocolVersion"] === VERSION;
      if (modern) {
        if (headers["mcp-protocol-version"] !== VERSION) return send(400, { error: "version header" });
        if (meta["io.modelcontextprotocol/protocolVersion"] !== VERSION) return send(400, { error: "meta version" });
        if (headers["mcp-method"] !== body.method) return send(400, { error: "method header" });
        if (body.method === "tools/call" && headers["mcp-name"] !== body.params?.name) {
          return send(400, { error: "name header" });
        }
      }

      if (body.method === "server/discover") {
        const versions = options.discoverVersions ?? [VERSION, "2025-11-25", "2025-06-18", "2025-03-26"];
        return send(200, {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            supportedVersions: versions,
            capabilities: { tools: {} },
            instructions: "Test record.",
            ttlMs: 300000,
            cacheScope: "private",
            _meta: { "io.modelcontextprotocol/serverInfo": { name: "AGNTI", version: "test" } },
          },
        });
      }
      if (body.method === "initialize") {
        const asked = typeof body.params?.protocolVersion === "string" ? body.params.protocolVersion : "";
        const spoken = ["2025-11-25", "2025-06-18", "2025-03-26"];
        return send(200, {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: spoken.includes(asked) ? asked : LEGACY,
            capabilities: { tools: {} },
            serverInfo: { name: "AGNTI", version: "test" },
            instructions: "Test record.",
          },
        });
      }
      if (body.method === "tools/list") {
        const tools = modern ? (options.modernTools ?? options.tools ?? TOOLS) : (options.tools ?? TOOLS);
        return send(200, { jsonrpc: "2.0", id: body.id, result: { tools } });
      }
      if (body.method === "tools/call") {
        if (options.callStatus && options.callStatus !== 200) {
          return send(options.callStatus, { jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "no" } });
        }
        if (body.params?.name === "list_projects") {
          return send(200, {
            jsonrpc: "2.0",
            id: body.id,
            result: {
              content: [{ type: "text", text: "No projects." }],
              structuredContent: { projects: [] },
              isError: false,
            },
          });
        }
        return send(200, {
          jsonrpc: "2.0",
          id: body.id,
          result: { content: [{ type: "text", text: "Unknown." }], structuredContent: {}, isError: true },
        });
      }
      return send(404, { jsonrpc: "2.0", id: body.id ?? null, error: { code: -32601, message: "Method not found" } });
    });
  });
}

function runChecker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CHECKER, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (part) => { stdout += part; });
    child.stderr.on("data", (part) => { stderr += part; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

async function withStandIn(options, run) {
  const temp = mkdtempSync(join(tmpdir(), "agnti-mcp-check-"));
  const keyFile = join(temp, "key");
  writeFileSync(keyFile, `${key}\n`, { mode: 0o600 });
  const server = standIn(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run({ url: `http://127.0.0.1:${port}`, keyFile, temp });
  } finally {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    rmSync(temp, { recursive: true, force: true });
  }
}

function linesOf(output) {
  return output.trim().split(/\r?\n/);
}

function lineStarting(output, prefix) {
  return linesOf(output).find((line) => line.startsWith(`${prefix}:`)) ?? "";
}

const CHECK_NAMES = [
  `server/discover (${VERSION})`,
  `tools/list (${VERSION})`,
  `tools/call list_projects (${VERSION})`,
  `initialize (${LEGACY})`,
  `tools/list (${LEGACY})`,
  "no key is refused (401)",
  "a wrong key is refused (401)",
  "another site's Origin is refused (403)",
];

function assertNoKey(result) {
  assert.ok(!result.stdout.includes(key), "the key must not appear in printed output");
  assert.ok(!result.stderr.includes(key), "the key must not appear in printed output");
  assert.ok(!result.stdout.includes(key.slice(0, 12)), "no part of the key may be printed");
  assert.ok(!result.stderr.includes(key.slice(0, 12)), "no part of the key may be printed");
}

test("a stand-in that answers rightly gives eight ok lines and exit 0", async () => {
  await withStandIn({}, async ({ url, keyFile }) => {
    const result = await runChecker(["--url", url, "--key-file", keyFile]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, "");
    const lines = linesOf(result.stdout);
    assert.deepEqual(lines.slice(0, -1).map((line) => line.split(":")[0]), CHECK_NAMES);
    for (const line of lines.slice(0, -1)) assert.match(line, /: ok$/);
    assert.equal(lines[lines.length - 1], "The address answers as it should.");
    assertNoKey(result);
  });
});

test("an address that answers 404 says it is switched off or the key file is not good", async () => {
  await withStandIn({ off: true }, async ({ url, keyFile }) => {
    const result = await runChecker(["--url", url, "--key-file", keyFile]);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, "");
    const lines = linesOf(result.stdout);
    assert.equal(lines[0], `${CHECK_NAMES[0]}: It is switched off, or the key file is not good: see System, Other AI apps.`);
    assert.equal(lines[lines.length - 1], "1 of 1 checks failed.");
    assert.ok(result.stdout.includes("It is switched off, or the key file is not good: see System, Other AI apps."));
    assertNoKey(result);
  });
});

test("wrongly: server/discover does not speak the modern revision", async () => {
  await withStandIn({ discoverVersions: ["2025-11-25"] }, async ({ url, keyFile }) => {
    const result = await runChecker(["--url", url, "--key-file", keyFile]);
    assert.equal(result.status, 1);
    const line = lineStarting(result.stdout, CHECK_NAMES[0]);
    assert.notEqual(line, `${CHECK_NAMES[0]}: ok`);
    assert.ok(line.includes(VERSION), line);
    assert.equal(lineStarting(result.stdout, CHECK_NAMES[1]), `${CHECK_NAMES[1]}: ok`);
    assert.equal(linesOf(result.stdout).at(-1), "1 of 8 checks failed.");
    assertNoKey(result);
  });
});

test("wrongly: the tools/call for list_projects answers 500", async () => {
  await withStandIn({ callStatus: 500 }, async ({ url, keyFile }) => {
    const result = await runChecker(["--url", url, "--key-file", keyFile]);
    assert.equal(result.status, 1);
    const line = lineStarting(result.stdout, CHECK_NAMES[2]);
    assert.notEqual(line, `${CHECK_NAMES[2]}: ok`);
    assert.ok(line.includes("500"), line);
    assert.equal(lineStarting(result.stdout, CHECK_NAMES[3]), `${CHECK_NAMES[3]}: ok`);
    assert.equal(linesOf(result.stdout).at(-1), "1 of 8 checks failed.");
    assertNoKey(result);
  });
});

test("wrongly: a page from another site is not refused", async () => {
  await withStandIn({ allowForeignOrigin: true }, async ({ url, keyFile }) => {
    const result = await runChecker(["--url", url, "--key-file", keyFile]);
    assert.equal(result.status, 1);
    const line = lineStarting(result.stdout, CHECK_NAMES[7]);
    assert.notEqual(line, `${CHECK_NAMES[7]}: ok`);
    assert.ok(line.includes("another site"), line);
    assert.equal(lineStarting(result.stdout, CHECK_NAMES[0]), `${CHECK_NAMES[0]}: ok`);
    assert.equal(linesOf(result.stdout).at(-1), "1 of 8 checks failed.");
    assertNoKey(result);
  });
});

test("--help prints how to use it and exits 0", async () => {
  const result = await runChecker(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.ok(result.stdout.includes("--url"));
  assert.ok(result.stdout.includes("--key-file"));
  assert.ok(result.stdout.includes("never printed"));
});

test("a missing key file is a plain message and exit 1", async () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-mcp-check-"));
  try {
    const missing = join(temp, "not-there.key");
    const result = await runChecker(["--url", "http://127.0.0.1:9", "--key-file", missing]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^mcp-check: the key file could not be read:/);
    assert.ok(!result.stderr.includes("at "), result.stderr);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an address that is not http or https is a plain message and exit 1", async () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-mcp-check-"));
  try {
    const keyFile = join(temp, "key");
    writeFileSync(keyFile, `${key}\n`, { mode: 0o600 });
    for (const address of ["ftp://example.test", "not an address"]) {
      const result = await runChecker(["--url", address, "--key-file", keyFile]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /^mcp-check: the address /);
      assertNoKey(result);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("the key is not taken on the command line", async () => {
  const result = await runChecker(["--url", "http://127.0.0.1:9", "--key", key]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /--key-file/);
  assertNoKey(result);
});
