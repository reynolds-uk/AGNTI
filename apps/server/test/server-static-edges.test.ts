import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { startServer } from "../src/index.ts";
import type { ServerOptions, Running } from "../src/index.ts";

const OUTSIDE = "outside the app";

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-static-edges-"));
  const data = join(root, "data");
  const web = join(root, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>AGNTI</title><div id=root></div>");
  writeFileSync(join(web, "assets", "app.js"), "console.log(1)");
  const outsideFile = join(root, "outside.txt");
  writeFileSync(outsideFile, OUTSIDE);
  return { root, data, web, outsideFile, done: () => rmSync(root, { recursive: true, force: true }) };
}

type Temp = ReturnType<typeof tmp>;

async function withServer(t: Temp, opts: Partial<ServerOptions>, run: (s: Running) => Promise<void>): Promise<void> {
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0, ...opts });
    await run(s);
  } finally {
    if (s) await s.close();
    t.done();
  }
}

function rawGet(url: string, path: string, method = "GET"): Promise<{ status: number; body: string; type: string }> {
  const u = new URL(url);
  return new Promise((ok, fail) => {
    const r = httpRequest({ host: u.hostname, port: u.port, path, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => ok({
        status: res.statusCode ?? 0,
        body: Buffer.concat(chunks).toString("utf8"),
        type: String(res.headers["content-type"] ?? ""),
      }));
    });
    r.on("error", fail);
    r.end();
  });
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}

test("the root path serves the app page for an empty relative path", async () => {
  const t = tmp();
  await withServer(t, {}, async (s) => {
    const r = await fetch(`${s.url}/`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(await r.text(), /<title>AGNTI<\/title>/);
  });
});

test("the largest allowed file name is served and one more letter is a plain 404", async () => {
  const t = tmp();
  const longest = "a".repeat(251) + ".txt";
  const tooLong = "a".repeat(252) + ".txt";
  writeFileSync(join(t.web, longest), "longest name");
  await withServer(t, {}, async (s) => {
    const ok = await rawGet(s.url, "/" + longest);
    assert.equal(ok.status, 200);
    assert.equal(ok.body, "longest name");
    const past = await rawGet(s.url, "/" + tooLong);
    assert.equal(past.status, 404);
    assert.equal(past.type, "text/plain; charset=utf-8");
  });
});

// Fault: malformed percent-encoding and bad URLs threw and answered 500 instead of a plain 400 or 404.
test("wrong methods and malformed path shapes answer plain errors without throwing", async () => {
  const t = tmp();
  await withServer(t, {}, async (s) => {
    for (const method of ["POST", "PUT", "DELETE"]) {
      const r = await rawGet(s.url, "/assets/app.js", method);
      assert.equal(r.status, 405, method);
      assert.equal(r.type, "text/plain; charset=utf-8", method);
    }
    for (const p of ["/%", "/%E0%A4%A", "/%ZZ", "//[", "http://local/etc/passwd"]) {
      const r = await rawGet(s.url, p);
      assert.ok(r.status === 400 || r.status === 404, `${p} -> ${r.status}`);
      assert.equal(r.type, "text/plain; charset=utf-8", p);
    }
    const head = await rawGet(s.url, "/assets/app.js", "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, "");
    assert.equal(head.type, "text/javascript; charset=utf-8");
  });
});

// Fault: a missing asset fell back to the app page instead of answering 404.
test("missing files answer the app page only for page addresses and 404 for assets", async () => {
  const t = tmp();
  await withServer(t, {}, async (s) => {
    const page = await fetch(`${s.url}/projects/42/notes`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>AGNTI<\/title>/);
    const nested = await fetch(`${s.url}/some/deep/page?q=1`);
    assert.equal(nested.status, 200);
    assert.match(await nested.text(), /<title>AGNTI<\/title>/);
    for (const p of ["/assets/missing.js", "/assets/missing", "/missing.txt"]) {
      const r = await fetch(`${s.url}${p}`);
      assert.equal(r.status, 404, p);
      assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8", p);
    }
  });
});

test("file names with quotes, emoji and non-English letters are served", async () => {
  const t = tmp();
  const name = `say-"hi"-café-日本-😀.txt`;
  writeFileSync(join(t.web, name), "words with care");
  await withServer(t, {}, async (s) => {
    const r = await rawGet(s.url, "/" + encodeURIComponent(name));
    assert.equal(r.status, 200);
    assert.equal(r.body, "words with care");
    assert.equal(r.type, "text/plain; charset=utf-8");
  });
});

test("names such as toString and __proto__ are served as ordinary files", async () => {
  const t = tmp();
  writeFileSync(join(t.web, "toString"), "string name");
  writeFileSync(join(t.web, "__proto__"), "proto name");
  await withServer(t, {}, async (s) => {
    const a = await fetch(`${s.url}/toString`);
    assert.equal(a.status, 200);
    assert.equal(a.headers.get("content-type"), "application/octet-stream");
    assert.equal(await a.text(), "string name");
    const b = await fetch(`${s.url}/__proto__`);
    assert.equal(b.status, 200);
    assert.equal(b.headers.get("content-type"), "application/octet-stream");
    assert.equal(await b.text(), "proto name");
  });
});

test("repeated calls for the same file give the same answer", async () => {
  const t = tmp();
  await withServer(t, {}, async (s) => {
    const one = await fetch(`${s.url}/assets/app.js`);
    const first = await one.text();
    const two = await fetch(`${s.url}/assets/app.js`);
    const second = await two.text();
    assert.equal(one.status, two.status);
    assert.equal(one.headers.get("content-type"), two.headers.get("content-type"));
    assert.equal(one.headers.get("cache-control"), two.headers.get("cache-control"));
    assert.equal(first, second);
    const badOne = await rawGet(s.url, "/%2e%2e/outside.txt");
    const badTwo = await rawGet(s.url, "/%2e%2e/outside.txt");
    assert.equal(badOne.status, badTwo.status);
    assert.equal(badOne.body, badTwo.body);
  });
});

// Fault: dot-dot, encoded dot-dot, backslash and absolute paths could be normalised into a page answer.
test("paths with dot-dot, encoded dot-dot, backslash, null byte or absolute form answer 404 or 400", async () => {
  const t = tmp();
  await withServer(t, {}, async (s) => {
    const bad = [
      "/../outside.txt",
      "/assets/../../outside.txt",
      "/%2e%2e/outside.txt",
      "/%2E%2E%2Foutside.txt",
      "/..%2foutside.txt",
      "/assets/%2e%2e/%2e%2e/outside.txt",
      "/..\\outside.txt",
      "/assets\\..\\outside.txt",
      "/%5coutside.txt",
      "/outside%00.txt",
      "/%00",
      "//etc/passwd",
      "/%2fetc%2fpasswd",
      "http://local/etc/passwd",
    ];
    for (const p of bad) {
      const r = await rawGet(s.url, p);
      assert.ok(r.status === 400 || r.status === 404, `${p} -> ${r.status}`);
      assert.doesNotMatch(r.body, new RegExp(OUTSIDE), p);
    }
  });
});

test("a symbolic link inside the web folder pointing outside is not followed", async () => {
  const t = tmp();
  const outsideDir = join(t.root, "outside-dir");
  mkdirSync(outsideDir, { recursive: true });
  writeFileSync(join(outsideDir, "index.html"), OUTSIDE);
  symlinkSync(t.outsideFile, join(t.web, "linked.txt"));
  symlinkSync(outsideDir, join(t.web, "linked-dir"));
  await withServer(t, {}, async (s) => {
    for (const p of ["/linked.txt", "/linked-dir/", "/linked-dir"]) {
      const r = await fetch(`${s.url}${p}`);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(await r.text(), new RegExp(OUTSIDE), p);
    }
  });
});

// Fault: asking for a folder served the app page instead of answering 404.
test("asking for a folder answers 404 and never lists its files", async () => {
  const t = tmp();
  mkdirSync(join(t.web, "folder"), { recursive: true });
  writeFileSync(join(t.web, "folder", "inside.txt"), "inside the folder");
  await withServer(t, {}, async (s) => {
    for (const p of ["/folder", "/folder/", "/assets"]) {
      const r = await fetch(`${s.url}${p}`);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(await r.text(), /inside the folder/, p);
    }
  });
});

test("a missing web folder still lets the API work while pages answer a plain 404", async () => {
  const t = tmp();
  await withServer(t, { staticDir: undefined }, async (s) => {
    const health = await fetch(`${s.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
    const page = await fetch(`${s.url}/`);
    assert.equal(page.status, 404);
    assert.equal(page.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.match(await page.text(), /not built/);
  });
  const t2 = tmp();
  await withServer(t2, { staticDir: join(t2.root, "missing-web") }, async (s) => {
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);
    assert.equal((await fetch(`${s.url}/`)).status, 404);
  });
});

test("a web folder without index.html serves files but answers pages with 404", async () => {
  const t = tmp();
  rmSync(join(t.web, "index.html"));
  await withServer(t, {}, async (s) => {
    const page = await fetch(`${s.url}/`);
    assert.equal(page.status, 404);
    assert.equal(page.headers.get("content-type"), "text/plain; charset=utf-8");
    const asset = await fetch(`${s.url}/assets/app.js`);
    assert.equal(asset.status, 200);
    assert.equal(await asset.text(), "console.log(1)");
  });
});

test("every file type the app ships is served with the right content type", async () => {
  const t = tmp();
  const files: Array<[string, string, string]> = [
    ["index.html", "text/html; charset=utf-8", "<!doctype html><title>AGNTI</title><div id=root></div>"],
    ["assets/app.js", "text/javascript; charset=utf-8", "console.log(1)"],
    ["styles.css", "text/css; charset=utf-8", "body { margin: 0 }"],
    ["data.json", "application/json", "{}"],
    ["icon.svg", "image/svg+xml", "<svg></svg>"],
    ["favicon.ico", "image/x-icon", "ico"],
    ["photo.png", "image/png", "png"],
    ["font.woff2", "font/woff2", "font"],
    ["manifest.webmanifest", "application/manifest+json", "{}"],
    ["notes.txt", "text/plain; charset=utf-8", "notes"],
  ];
  for (const [name, , body] of files) {
    if (name !== "index.html" && name !== "assets/app.js") {
      writeFileSync(join(t.web, name), body);
    }
  }
  await withServer(t, {}, async (s) => {
    for (const [name, type, body] of files) {
      const r = await fetch(`${s.url}/${name}`);
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get("content-type"), type, name);
      assert.equal(await r.text(), body, name);
    }
    const asset = await fetch(`${s.url}/assets/app.js`);
    assert.match(asset.headers.get("cache-control") ?? "", /immutable/);
    const page = await fetch(`${s.url}/`);
    assert.equal(page.headers.get("cache-control"), "no-cache");
  });
});

// Fault: an encoded /api/ address could reach the static handler and serve a file.
test("unknown paths never answer the app page for /api/ addresses, even encoded ones", async () => {
  const t = tmp();
  writeFileSync(join(t.web, "api-leak.js"), OUTSIDE);
  mkdirSync(join(t.web, "api"), { recursive: true });
  writeFileSync(join(t.web, "api", "leak.js"), OUTSIDE);
  await withServer(t, {}, async (s) => {
    const unsigned = await fetch(`${s.url}/api/no-such-address`);
    assert.equal(unsigned.status, 401);
    assert.equal(unsigned.headers.get("content-type"), "application/json");
    assert.doesNotMatch(await unsigned.text(), /<title>AGNTI<\/title>/);

    const cookie = await signIn(s.url, t.data);
    for (const p of ["/api/no-such-address", "/api", "/api/leak.js", "/%61pi/leak.js", "/api%2fleak.js"]) {
      const r = await fetch(`${s.url}${p}`, { headers: { cookie } });
      assert.ok(r.status === 404 || r.status === 401, `${p} -> ${r.status}`);
      assert.equal(r.headers.get("content-type"), "application/json", p);
      const body = await r.text();
      assert.doesNotMatch(body, /<title>AGNTI<\/title>/, p);
      assert.doesNotMatch(body, new RegExp(OUTSIDE), p);
    }
  });
});

test("every failure path leaves the server answering plain errors and still healthy", async () => {
  const t = tmp();
  symlinkSync(t.outsideFile, join(t.web, "linked.txt"));
  await withServer(t, {}, async (s) => {
    const failures = [
      "/%",
      "/../outside.txt",
      "/%00",
      "/linked.txt",
      "/assets",
      "/assets/nope.js",
      "/outside.txt",
    ];
    for (const p of failures) {
      const r = await rawGet(s.url, p);
      assert.ok(r.status === 400 || r.status === 404, `${p} -> ${r.status}`);
      assert.doesNotMatch(r.body, new RegExp(OUTSIDE), p);
    }
    const health = await fetch(`${s.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
  });
});
