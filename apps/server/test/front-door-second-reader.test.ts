// T87-11: a second reader on the server's front door: static paths, headers,
// methods, origins, body limits and parser-level refusals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { createConnection } from "node:net";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T09:00:00.000Z";
const LIMIT = 64 * 1024;
const OUTSIDE = "outside the app";

const timeout = () => AbortSignal.timeout(10_000);

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-front-door-"));
  const data = join(root, "data");
  const web = join(root, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>AGNTI</title>");
  writeFileSync(join(web, "assets", "app.js"), "console.log(1)");
  writeFileSync(join(root, "package.json"), OUTSIDE);
  return { root, data, web, done: () => rmSync(root, { recursive: true, force: true }) };
}

async function withApp(run: (s: Running, t: ReturnType<typeof tmp>) => Promise<void>): Promise<void> {
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0, now: () => NOW });
    await run(s, t);
  } finally {
    if (s) await s.close();
    t.done();
  }
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
    signal: timeout(),
  });
  assert.equal(r.status, 200);
  await r.text();
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function recordCount(s: Running): number {
  return Number((s.store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n);
}

type RawReply = { status: number; headers: Record<string, string>; body: string };

function rawReply(url: string, requestText: string): Promise<RawReply> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: u.hostname, port: Number(u.port) }, () => socket.write(requestText));
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const raw = Buffer.concat(chunks).toString("utf8");
      const cut = raw.indexOf("\r\n\r\n");
      const head = cut === -1 ? raw : raw.slice(0, cut);
      const body = cut === -1 ? "" : raw.slice(cut + 4);
      const lines = head.split("\r\n");
      const status = Number((lines[0] ?? "").split(" ")[1] ?? 0);
      const headers: Record<string, string> = {};
      for (const line of lines.slice(1)) {
        const i = line.indexOf(":");
        if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
      resolve({ status, headers, body });
    };
    socket.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    socket.on("end", finish);
    socket.on("close", finish);
    socket.on("error", (err) => {
      if (chunks.length > 0) finish();
      else reject(err);
    });
    socket.setTimeout(5000, () => {
      if (chunks.length > 0) finish();
      else {
        socket.destroy();
        reject(new Error("no reply from the server"));
      }
    });
  });
}

function rawGet(url: string, path: string, cookie?: string): Promise<RawReply> {
  const cookieLine = cookie ? `Cookie: ${cookie}\r\n` : "";
  return rawReply(url, `GET ${path} HTTP/1.1\r\nHost: local\r\n${cookieLine}Connection: close\r\n\r\n`);
}

function partialPostStatus(url: string, path: string, headers: Record<string, string>): Promise<number> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: u.hostname,
      port: Number(u.port),
      path,
      method: "POST",
      headers: { ...headers, "Content-Length": "100000" },
      signal: AbortSignal.timeout(5000),
    }, (res) => {
      res.resume();
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        req.destroy();
        resolve(status);
      });
    });
    req.on("error", reject);
    req.write('{"kind":"note","text":"half');
  });
}

test("paths outside the app folder are refused signed out and signed in", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const tail = "/../package.json";
    const longPath = "/" + "a".repeat(10000 - tail.length - 1) + tail;
    assert.equal(longPath.length, 10000);
    const paths = [
      "/../package.json",
      "/assets/..%2f..%2fpackage.json",
      "/%2e%2e/",
      "/..\\package.json",
      "/%5c..%5cpackage.json",
      "/outside%00.json",
      longPath,
    ];
    for (const jar of [undefined, cookie]) {
      for (const path of paths) {
        const r = await rawGet(s.url, path, jar);
        assert.ok(r.status === 400 || r.status === 404, `${path.length} chars, signed in ${Boolean(jar)} -> ${r.status}`);
        assert.ok(!r.body.includes(OUTSIDE), `${path.length} chars leaked an outside file`);
      }
    }
    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    await health.text();
  });
});

test("every application refusal carries the framing header and the content-type guard", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const check = async (label: string, status: number, wanted: number[], csp: string | null, nosniff: string | null) => {
      assert.ok(wanted.includes(status), `${label} status ${status}`);
      assert.match(csp ?? "", /frame-ancestors 'none'/, `${label} frame-ancestors`);
      assert.equal(nosniff, "nosniff", `${label} content-type guard`);
    };
    const call = (path: string, init: RequestInit = {}) =>
      fetch(`${s.url}${path}`, { signal: timeout(), ...init });

    let r = await call("/api/session", {
      method: "POST",
      headers: { ...H, Origin: s.url },
      body: "{not json",
    });
    await check("bad JSON", r.status, [400], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();

    r = await call("/api/projects");
    await check("signed out", r.status, [401], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();

    r = await call("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: s.url, cookie },
      body: "{}",
    });
    await check("missing app header", r.status, [403], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();

    r = await call("/api/no-such-address", { headers: { cookie } });
    await check("unknown API path", r.status, [404], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();

    r = await call("/assets/app.js", { method: "POST" });
    await check("wrong static method", r.status, [405], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();

    const outside = await rawGet(s.url, "/../package.json");
    await check(
      "static traversal",
      outside.status,
      [404],
      outside.headers["content-security-policy"] ?? null,
      outside.headers["x-content-type-options"] ?? null,
    );

    r = await call("/api/records", {
      method: "POST",
      headers: { ...H, Origin: s.url, cookie },
      body: JSON.stringify({ kind: "note", text: "x".repeat(LIMIT) }),
    });
    await check("body too large", r.status, [400], r.headers.get("content-security-policy"), r.headers.get("x-content-type-options"));
    await r.text();
  });
});

test("a method the route does not take is refused plainly and changes nothing", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);

    const signedOut = await fetch(`${s.url}/api/session`, {
      method: "PATCH",
      headers: { ...H, Origin: s.url },
      signal: timeout(),
    });
    assert.ok(signedOut.status >= 400 && signedOut.status < 500, `PATCH /api/session -> ${signedOut.status}`);
    assert.match(signedOut.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(typeof ((await signedOut.json()) as { error?: unknown }).error, "string");

    const signedIn = await fetch(`${s.url}/api/projects`, {
      method: "PUT",
      headers: { ...H, Origin: s.url, cookie },
      body: JSON.stringify({ name: "Wrong method" }),
      signal: timeout(),
    });
    assert.ok(signedIn.status >= 400 && signedIn.status < 500, `PUT /api/projects -> ${signedIn.status}`);
    assert.match(signedIn.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(typeof ((await signedIn.json()) as { error?: unknown }).error, "string");
    assert.equal(s.store.listProjects().length, 0);

    const staticWrong = await fetch(`${s.url}/assets/app.js`, { method: "POST", signal: timeout() });
    assert.equal(staticWrong.status, 405);
    assert.equal(staticWrong.headers.get("content-type"), "text/plain; charset=utf-8");
    await staticWrong.text();
  });
});

test("a change without the app header or from another site is refused before the body is read", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const cases: Array<[string, string, Record<string, string>]> = [
      ["signed-out, no app header", "/api/session", { "Content-Type": "application/json" }],
      ["signed-out, foreign origin", "/api/session", { "Content-Type": "application/json", "X-AGNTI": "1", Origin: "https://elsewhere.example" }],
      ["signed-in, no app header", "/api/projects", { "Content-Type": "application/json", Origin: s.url, cookie }],
      ["signed-in, foreign origin", "/api/projects", { "Content-Type": "application/json", "X-AGNTI": "1", Origin: "https://elsewhere.example", cookie }],
    ];
    for (const [label, path, headers] of cases) {
      const status = await partialPostStatus(s.url, path, headers);
      assert.equal(status, 403, label);
    }
    assert.equal(s.store.listProjects().length, 0);
  });
});

test("a body one byte over the limit is refused and saves nothing", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const empty = JSON.stringify({ kind: "note", text: "" });
    const body = JSON.stringify({ kind: "note", text: "x".repeat(LIMIT + 1 - Buffer.byteLength(empty)) });
    assert.equal(Buffer.byteLength(body), LIMIT + 1);
    const before = recordCount(s);
    const r = await fetch(`${s.url}/api/records`, {
      method: "POST",
      headers: { ...H, Origin: s.url, cookie },
      body,
      signal: timeout(),
    });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "too large" });
    assert.equal(recordCount(s), before);
    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    await health.text();
  });
});

test("a body that never finishes does not hold up other requests", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const u = new URL(s.url);
    const stalled = httpRequest({
      host: u.hostname,
      port: Number(u.port),
      path: "/api/records",
      method: "POST",
      headers: { ...H, Origin: s.url, cookie, "Content-Length": "1000" },
    });
    stalled.on("error", () => {});
    const reached = new Promise<void>((resolve) => {
      stalled.on("socket", (sock) => {
        if (sock.connecting) sock.once("connect", () => resolve());
        else resolve();
      });
    });
    stalled.write('{"kind":"note","text":"half');
    await reached;

    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    await health.text();

    const list = await fetch(`${s.url}/api/projects`, { headers: { cookie }, signal: timeout() });
    assert.equal(list.status, 200);
    await list.text();
    assert.equal(recordCount(s), 0);

    const closed = new Promise<void>((resolve) => stalled.once("close", () => resolve()));
    stalled.destroy();
    await closed;

    const after = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(after.status, 200);
    await after.text();
  });
});

test("JSON nested 10,000 deep is refused without crashing", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const nested = "[".repeat(10_000) + "]".repeat(10_000);
    const before = recordCount(s);
    const cases: Array<[string, Record<string, string>]> = [
      ["/api/session", { ...H, Origin: s.url }],
      ["/api/records", { ...H, Origin: s.url, cookie }],
    ];
    for (const [path, headers] of cases) {
      const r = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers,
        body: nested,
        signal: timeout(),
      });
      assert.equal(r.status, 400, path);
      const body = (await r.json()) as { error?: unknown };
      assert.equal(typeof body.error, "string", path);
    }
    assert.equal(recordCount(s), before);
    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    await health.text();
  });
});

test("a body that is not text is refused as not JSON", async () => {
  await withApp(async (s, t) => {
    const cookie = await signIn(s.url, t.data);
    const before = recordCount(s);
    const bytes = Uint8Array.from([0, 1, 2, 255, 254, 123, 125]);
    for (const type of ["text/plain", "application/octet-stream", "application/x-www-form-urlencoded"]) {
      const r = await fetch(`${s.url}/api/records`, {
        method: "POST",
        headers: { "Content-Type": type, "X-AGNTI": "1", Origin: s.url, cookie },
        body: bytes,
        signal: timeout(),
      });
      assert.equal(r.status, 400, type);
      assert.deepEqual(await r.json(), { error: "send JSON" }, type);
    }
    assert.equal(recordCount(s), before);
  });
});

test("200 requests at once to a signed-out address all answer and the server stays up", async () => {
  await withApp(async (s) => {
    const statuses = await Promise.all(Array.from({ length: 200 }, async () => {
      const r = await fetch(`${s.url}/api/projects`, { signal: timeout() });
      await r.text();
      return r.status;
    }));
    assert.equal(statuses.length, 200);
    for (const status of statuses) assert.equal(status, 401);
    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { ok?: unknown }).ok, true);
  });
});

test("an address with a query of 100,000 characters is refused and the server stays up", async () => {
  await withApp(async (s) => {
    const target = `/api/search?q=${"a".repeat(100_000)}`;
    const r = await rawReply(s.url, `GET ${target} HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n`);
    assert.ok(r.status >= 400 && r.status < 500, `query reply was ${r.status}`);
    const health = await fetch(`${s.url}/api/health`, { signal: timeout() });
    assert.equal(health.status, 200);
    await health.text();
  });
});

// Flagged: Node's own 400 and 431 replies to a malformed or oversized request line carry neither frame-ancestors 'none' nor X-Content-Type-Options: nosniff.
test("a request refused by the HTTP parser still carries the framing and type guards", { skip: "Flagged: Node's own 400 and 431 replies to a malformed or oversized request line carry neither frame-ancestors 'none' nor X-Content-Type-Options: nosniff." }, async () => {
  await withApp(async (s) => {
    const requests = [
      "GET / HTTP/1.1\r\nHost: local\r\nBad Header\r\n\r\n",
      `GET /api/search?q=${"a".repeat(100_000)} HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n`,
    ];
    for (const text of requests) {
      const r = await rawReply(s.url, text);
      assert.ok(r.status === 400 || r.status === 431, `parser reply was ${r.status}`);
      assert.match(r.headers["content-security-policy"] ?? "", /frame-ancestors 'none'/);
      assert.equal(r.headers["x-content-type-options"], "nosniff");
    }
  });
});
