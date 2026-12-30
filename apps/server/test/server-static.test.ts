import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { startServer } from "../src/index.ts";

const OUTSIDE = "outside the app";

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
};

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-static-"));
  const data = join(root, "data");
  const web = join(root, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>AGNTI</title><div id=root></div>");
  writeFileSync(join(web, "assets", "app.js"), "console.log(1)");
  const secret = join(root, "secret.txt");
  writeFileSync(secret, OUTSIDE);
  return { root, data, web, secret, done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
    body: JSON.stringify({ code: code(data) }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}

function rawGet(url: string, path: string): Promise<{ status: number; body: string }> {
  const u = new URL(url);
  return new Promise((ok, fail) => {
    const r = httpRequest({ host: u.hostname, port: u.port, path, method: "GET" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    r.on("error", fail);
    r.end();
  });
}

test("a static file is served with its type and every security header", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const js = await fetch(`${s.url}/assets/app.js`);
    assert.equal(js.status, 200);
    assert.equal(js.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.equal(await js.text(), "console.log(1)");
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(js.headers.get(name), value, name);

    const index = await fetch(`${s.url}/`);
    assert.equal(index.status, 200);
    assert.equal(index.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(await index.text(), /<title>AGNTI<\/title>/);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(index.headers.get(name), value, name);
  } finally {
    await s.close(); t.done();
  }
});

test("an unknown path under the app falls back to index.html", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const r = await fetch(`${s.url}/projects/42/notes`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(await r.text(), /<title>AGNTI<\/title>/);
  } finally {
    await s.close(); t.done();
  }
});

test("/../ and %2e%2e paths do not leak a file beside the static folder", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    for (const p of [
      "/../secret.txt",
      "/assets/../../secret.txt",
      "/%2e%2e/secret.txt",
      "/assets/%2e%2e/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/%2e%2e%2fsecret.txt",
    ]) {
      const r = await rawGet(s.url, p);
      assert.doesNotMatch(r.body, new RegExp(OUTSIDE), p);
    }
    for (const p of ["/..%2fsecret.txt", "/%2e%2e%2fsecret.txt"]) {
      assert.equal((await rawGet(s.url, p)).status, 404, p);
    }
  } finally {
    await s.close(); t.done();
  }
});

test("a symbolic link inside the static folder is not followed outside it", async () => {
  const t = tmp();
  symlinkSync(t.secret, join(t.web, "linked.txt"));
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const r = await fetch(`${s.url}/linked.txt`);
    assert.equal(r.status, 404);
    assert.doesNotMatch(await r.text(), new RegExp(OUTSIDE));
  } finally {
    await s.close(); t.done();
  }
});

test("/api paths are never served as static files", async () => {
  const t = tmp();
  mkdirSync(join(t.web, "api"), { recursive: true });
  writeFileSync(join(t.web, "api", "leak.js"), OUTSIDE);
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const anonymous = await fetch(`${s.url}/api/leak.js`);
    assert.notEqual(anonymous.status, 200);
    assert.equal(anonymous.headers.get("content-type"), "application/json");
    assert.doesNotMatch(await anonymous.text(), new RegExp(OUTSIDE));

    const cookie = await signIn(s.url, t.data);
    const signedIn = await fetch(`${s.url}/api/leak.js`, { headers: { cookie } });
    assert.equal(signedIn.status, 404);
    assert.equal(signedIn.headers.get("content-type"), "application/json");
    assert.doesNotMatch(await signedIn.text(), new RegExp(OUTSIDE));
  } finally {
    await s.close(); t.done();
  }
});
