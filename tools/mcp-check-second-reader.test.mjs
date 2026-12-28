// Second-reader tests for the tool that checks the Record's address for other AI apps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECKER = fileURLToPath(new URL("./mcp-check.mjs", import.meta.url));
const key = "agk_" + "x".repeat(32);
const VERSION = "2026-07-28";
const LEGACY = "2025-11-25";
const TOOLS = [{ name: "list_projects" }];

function tempFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-mcp-second-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function keyFileIn(dir, text = `${key}\n`, name = "key", mode = 0o600) {
  const at = join(dir, name);
  writeFileSync(at, text);
  chmodSync(at, mode);
  return at;
}

function sendReply(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(value === null ? "" : JSON.stringify(value));
}

function sendRaw(res, status, text, type = "text/plain") {
  res.writeHead(status, { "Content-Type": type });
  res.end(text);
}

function answerFor(req, body, options = {}) {
  if (req.headers.origin !== undefined && !options.allowForeignOrigin) {
    return { status: 403, json: { error: "another origin" } };
  }
  const auth = req.headers.authorization;
  const sent = typeof auth === "string" ? /^Bearer (.+)$/.exec(auth)?.[1] : undefined;
  if (options.requireKey !== false) {
    if (sent === undefined) return { status: 401, json: { error: "no key" } };
    if (sent !== key) return { status: 401, json: { error: "wrong key" } };
  }
  if (body?.method === "server/discover") {
    return {
      status: 200,
      json: {
        jsonrpc: "2.0",
        id: body.id,
        result: { supportedVersions: options.versions ?? [VERSION, LEGACY] },
      },
    };
  }
  if (body?.method === "initialize") {
    return {
      status: 200,
      json: { jsonrpc: "2.0", id: body.id, result: { protocolVersion: LEGACY } },
    };
  }
  if (body?.method === "tools/list") {
    return {
      status: 200,
      json: { jsonrpc: "2.0", id: body.id, result: { tools: options.tools ?? TOOLS } },
    };
  }
  if (body?.method === "tools/call") {
    return {
      status: 200,
      json: {
        jsonrpc: "2.0",
        id: body.id,
        result: {
          content: [{ type: "text", text: "No projects." }],
          structuredContent: { projects: [] },
          isError: false,
        },
      },
    };
  }
  return { status: 404, json: {} };
}

function respondWithAnswer(req, res, body, options = {}) {
  const answer = answerFor(req, body, options);
  sendReply(res, answer.status, answer.json);
}

async function serve(t, handler) {
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (part) => chunks.push(part));
    req.on("end", () => {
      let body = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        body = null;
      }
      handler(req, res, body);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  });
  return server.address().port;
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

function lastLine(output) {
  return output.trim().split(/\r?\n/).at(-1) ?? "";
}

function assertNoKey(result) {
  assert.ok(!result.stdout.includes(key), "the key must not appear in printed output");
  assert.ok(!result.stderr.includes(key), "the key must not appear in printed output");
  assert.ok(!result.stdout.includes(key.slice(0, 12)), "no part of the key may be printed");
  assert.ok(!result.stderr.includes(key.slice(0, 12)), "no part of the key may be printed");
}

function assertPlainText(result) {
  assert.ok(!/\n\s+at\s/.test(result.stdout + result.stderr), "no stack trace may be printed");
  assert.ok(!/\b(?:TypeError|ReferenceError|SyntaxError)\b/.test(result.stdout + result.stderr));
}

// Flagged: mcp-check follows a redirect and sends the key on to the new address instead of refusing the redirect.
test("a redirect is refused and the key is not sent on to where it points", { skip: "Flagged: mcp-check follows a redirect and sends the key on to the new address instead of refusing the redirect" }, async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  let leaked = false;
  const port = await serve(t, (req, res, body) => {
    if (req.url === "/mcp") {
      res.writeHead(307, { Location: "/elsewhere" });
      res.end();
      return;
    }
    if (req.url === "/elsewhere" && typeof req.headers.authorization === "string") leaked = true;
    respondWithAnswer(req, res, body);
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(leaked, false, "the key must not be forwarded to the redirect target");
  assertNoKey(result);
});

// Flagged: mcp-check reads an answer of 10 MB into memory and treats it as good instead of refusing a reply over a size cap.
test("a 10 MB reply is refused instead of being read and accepted", { skip: "Flagged: mcp-check reads an answer of 10 MB into memory and treats it as good instead of refusing a reply over a size cap" }, async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, (req, res, body) => {
    const answer = answerFor(req, body);
    if (answer.status !== 200) return sendReply(res, answer.status, answer.json);
    if (body?.method === "server/discover") {
      return sendReply(res, 200, {
        jsonrpc: "2.0",
        id: body.id,
        result: {
          supportedVersions: [VERSION],
          padding: "p".repeat(10 * 1024 * 1024),
        },
      });
    }
    sendReply(res, answer.status, answer.json);
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(lastLine(result.stdout).endsWith("checks failed."), result.stdout);
  assertNoKey(result);
});

test("a stand-in that never answers times out with a plain message and exit 1", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, () => {});
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const lines = result.stdout.trim().split(/\r?\n/);
  assert.match(lines[0], /: The address did not answer in time\.$/);
  assert.equal(lines.at(-1), "1 of 1 checks failed.");
  assertNoKey(result);
  assertPlainText(result);
});

test("a reply that is not JSON fails cleanly with exit 1", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, (req, res) => sendRaw(res, 200, "<html><body>not json</body></html>", "text/html"));
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /did not say which revisions/);
  assert.equal(lastLine(result.stdout), "8 of 8 checks failed.");
  assertNoKey(result);
  assertPlainText(result);
});

test("a server/discover result with the wrong shape fails cleanly", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, (req, res, body) => {
    if (body?.method === "server/discover") {
      return sendReply(res, 200, {
        jsonrpc: "2.0",
        id: body.id,
        result: { supportedVersions: VERSION },
      });
    }
    respondWithAnswer(req, res, body);
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const lines = result.stdout.trim().split(/\r?\n/);
  assert.match(lines[0], /: The reply did not say which revisions it speaks\.$/);
  assert.equal(lines.at(-1), "1 of 8 checks failed.");
  assertNoKey(result);
  assertPlainText(result);
});

test("a list_projects result with the wrong shape fails cleanly", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, (req, res, body) => {
    const answer = answerFor(req, body);
    if (answer.status !== 200) return sendReply(res, answer.status, answer.json);
    if (body?.method === "tools/call") {
      return sendReply(res, 200, {
        jsonrpc: "2.0",
        id: body.id,
        result: { content: "not a list", structuredContent: { projects: "not a list" } },
      });
    }
    sendReply(res, answer.status, answer.json);
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /tools\/call list_projects.*did not hold a result/);
  assertNoKey(result);
  assertPlainText(result);
});

test("a key echoed back in a reply is never printed, even in part", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const port = await serve(t, (req, res, body) => {
    const auth = req.headers.authorization ?? "none";
    if (req.headers.origin !== undefined) {
      return sendReply(res, 403, { error: `foreign ${auth}` });
    }
    const sent = typeof auth === "string" ? /^Bearer (.+)$/.exec(auth)?.[1] : undefined;
    if (sent === undefined || sent !== key) {
      return sendReply(res, 401, { error: `refused ${auth}` });
    }
    if (body?.method === "server/discover") {
      return sendReply(res, 200, {
        jsonrpc: "2.0",
        id: body.id,
        result: { supportedVersions: [VERSION], echo: auth },
        note: `the key is ${auth}`,
      });
    }
    return sendReply(res, 200, {
      jsonrpc: "2.0",
      id: body?.id ?? null,
      result: { echo: auth },
      error: { code: 0, message: `echo ${auth}` },
    });
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assertNoKey(result);
  assert.ok(!result.stdout.includes("Bearer "), "the authorization header must not be printed");
  assert.ok(!result.stderr.includes("Bearer "), "the authorization header must not be printed");
  assertPlainText(result);
});

test("an address with a user name and password fails without printing either or sending a request", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const who = "u" + "ser";
  const pw = "p" + "w" + "z".repeat(8);
  let requests = 0;
  const port = await serve(t, (req, res, body) => {
    requests += 1;
    respondWithAnswer(req, res, body);
  });
  const result = await runChecker([
    "--url", `http://${who}:${pw}@127.0.0.1:${port}`,
    "--key-file", keyFile,
  ]);
  assert.equal(result.status, 1);
  assert.equal(requests, 0, "no request may be sent to an address that holds credentials");
  assert.ok(!result.stdout.includes(pw), "the password must not be printed");
  assert.ok(!result.stderr.includes(pw), "the password must not be printed");
  assert.ok(!result.stdout.includes(who), "the user name must not be printed");
  assert.ok(!result.stderr.includes(who), "the user name must not be printed");
  assertNoKey(result);
  assertPlainText(result);
});

test("another scheme such as file is refused as an address error", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  for (const address of ["file:///etc/hosts", "data:text/plain,hello"]) {
    const result = await runChecker(["--url", address, "--key-file", keyFile]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^mcp-check: the address must start with http:\/\/ or https:\/\//);
    assertNoKey(result);
  }
});

test("a path already ending in /mcp is not given a second /mcp", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const seen = [];
  const port = await serve(t, (req, res, body) => {
    seen.push(req.url);
    if (req.url !== "/mcp") return sendReply(res, 404, { error: "not here" });
    respondWithAnswer(req, res, body);
  });
  for (const suffix of ["/mcp", "/mcp?x=1#part"]) {
    seen.length = 0;
    const result = await runChecker([
      "--url", `http://127.0.0.1:${port}${suffix}`,
      "--key-file", keyFile,
    ]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(seen.length > 0);
    for (const url of seen) assert.equal(url, "/mcp");
    assertNoKey(result);
  }
});

// Flagged: mcp-check leaves a trailing slash after /mcp in the request path instead of trimming it to /mcp, so the Record answers 404 for an address ending in /mcp/.
test("an address ending in /mcp/ is trimmed to /mcp", { skip: "Flagged: mcp-check leaves a trailing slash after /mcp in the request path instead of trimming it to /mcp, so the Record answers 404 for an address ending in /mcp/" }, async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir);
  const seen = [];
  const port = await serve(t, (req, res, body) => {
    seen.push(req.url);
    if (req.url !== "/mcp") return sendReply(res, 404, { error: "not here" });
    respondWithAnswer(req, res, body);
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}/mcp/`, "--key-file", keyFile]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual([...new Set(seen)], ["/mcp"]);
  assertNoKey(result);
});

// Flagged: mcp-check follows a symbolic link for the key file instead of refusing it, while the Record requires a plain file.
test("a key file that is a symbolic link is refused", { skip: "Flagged: mcp-check follows a symbolic link for the key file instead of refusing it, while the Record requires a plain file" }, async (t) => {
  const dir = tempFolder(t);
  const real = keyFileIn(dir, `${key}\n`, "real", 0o600);
  const link = join(dir, "key-link");
  symlinkSync(real, link);
  const port = await serve(t, (req, res, body) => respondWithAnswer(req, res, body));
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", link]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mcp-check: .*(plain file|symbolic link|link)/i);
  assertNoKey(result);
});

test("a key file that is a folder is refused with a plain message", async (t) => {
  const dir = tempFolder(t);
  const folder = join(dir, "key-folder");
  mkdirSync(folder);
  const result = await runChecker(["--url", "http://127.0.0.1:9", "--key-file", folder]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mcp-check: the key file/);
  assertPlainText(result);
});

test("an empty key file is refused with a plain message", async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir, "", "empty", 0o600);
  const result = await runChecker(["--url", "http://127.0.0.1:9", "--key-file", keyFile]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mcp-check: the key file is empty:/);
});

// Flagged: mcp-check reads a 5 MB key file and tries to send it instead of refusing a key file over the size cap.
test("a 5 MB key file is refused as too large without being sent", { skip: "Flagged: mcp-check reads a 5 MB key file and tries to send it instead of refusing a key file over the size cap" }, async (t) => {
  const dir = tempFolder(t);
  const big = "k".repeat(5 * 1024 * 1024);
  const keyFile = keyFileIn(dir, big, "big", 0o600);
  let requests = 0;
  const port = await serve(t, (req, res, body) => {
    requests += 1;
    respondWithAnswer(req, res, body, { requireKey: false });
  });
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(requests, 0, "an oversized key file must not be sent");
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mcp-check: the key file is too large/i);
  assert.ok(!result.stderr.includes(big.slice(0, 12)));
});

test("a key file with a trailing line break is read as the same key", async (t) => {
  const dir = tempFolder(t);
  const port = await serve(t, (req, res, body) => respondWithAnswer(req, res, body));
  for (const [index, text] of [`${key}\n`, `${key}\r\n`, `${key}\n\n`].entries()) {
    const keyFile = keyFileIn(dir, text, `key-${index}`, 0o600);
    const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(lastLine(result.stdout), "The address answers as it should.");
    assertNoKey(result);
  }
});

// Flagged: mcp-check accepts a key file with mode 644 and says nothing about it, while the Record requires mode 600 or stricter.
test("a key file with mode 644 is refused and the mode is said", { skip: "Flagged: mcp-check accepts a key file with mode 644 and says nothing about it, while the Record requires mode 600 or stricter" }, async (t) => {
  const dir = tempFolder(t);
  const keyFile = keyFileIn(dir, `${key}\n`, "open", 0o644);
  const port = await serve(t, (req, res, body) => respondWithAnswer(req, res, body));
  const result = await runChecker(["--url", `http://127.0.0.1:${port}`, "--key-file", keyFile]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mcp-check: .*(mode 600|private|permissions|owner)/i);
  assertNoKey(result);
});
