// The app's own files are sent packed to a browser that can unpack them, and nothing else changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { PackedFiles, takesGzip } from "../src/http/packed.ts";
import { startServer } from "../src/index.ts";

const APP = "export const words = 'a quiet instrument';\n".repeat(2000);
const PICTURE = Buffer.alloc(4000, 7);

interface Got { status: number; headers: IncomingHttpHeaders; body: Buffer }

function get(url: string, path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Got> {
  const u = new URL(url);
  return new Promise((ok, fail) => {
    const req = httpRequest({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts) }));
    });
    req.on("error", fail);
    req.end();
  });
}

async function withApp(run: (url: string, web: string, data: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-packed-"));
  const web = join(root, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>AGNTI</title>");
  writeFileSync(join(web, "assets", "app.js"), APP);
  writeFileSync(join(web, "assets", "small.js"), "console.log(1)");
  writeFileSync(join(web, "assets", "font.woff2"), PICTURE);
  const s = await startServer({ dataDir: join(root, "data"), staticDir: web, port: 0 });
  try {
    await run(s.url, web, join(root, "data"));
  } finally {
    await s.close();
    rmSync(root, { recursive: true, force: true });
  }
}

test("only a header that allows gzip counts", () => {
  for (const yes of ["gzip", "gzip, deflate, br, zstd", "br;q=1.0, GZIP;q=0.8", "*", "x-gzip", "identity, gzip;q=0.001"]) {
    assert.equal(takesGzip(yes), true, yes);
  }
  for (const no of [undefined, "", "br", "identity", "gzip;q=0", "gzip; q=0.0, br", "*;q=0", "gzip;q=0, *", "gzipped"]) {
    assert.equal(takesGzip(no), false, String(no));
  }
  assert.equal(takesGzip(["br", "gzip"]), true);
});

test("a browser that can unpack gets the same file in far fewer bytes, with every other header as it was", async () => {
  await withApp(async (url) => {
    const plain = await get(url, "/assets/app.js");
    const small = await get(url, "/assets/app.js", { "Accept-Encoding": "gzip, deflate, br" });
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.body.toString("utf8"), APP);
    assert.equal(small.status, 200);
    assert.equal(small.headers["content-encoding"], "gzip");
    assert.equal(gunzipSync(small.body).toString("utf8"), APP);
    assert.ok(small.body.length * 10 < plain.body.length, `${small.body.length} of ${plain.body.length}`);
    for (const got of [plain, small]) assert.equal(got.headers.vary, "Accept-Encoding");
    const same = (headers: IncomingHttpHeaders) => {
      const { date: _date, "content-encoding": _encoding, "content-length": _length, "transfer-encoding": _transfer, ...rest } = headers;
      return rest;
    };
    assert.deepEqual(same(small.headers), same(plain.headers));
    assert.match(String(small.headers["cache-control"]), /immutable/);
  });
});

test("a picture, a font and a very small file go as they are", async () => {
  await withApp(async (url) => {
    const font = await get(url, "/assets/font.woff2", { "Accept-Encoding": "gzip" });
    assert.equal(font.headers["content-encoding"], undefined);
    assert.deepEqual(font.body, PICTURE);
    const small = await get(url, "/assets/small.js", { "Accept-Encoding": "gzip" });
    assert.equal(small.headers["content-encoding"], undefined);
    assert.equal(small.body.toString("utf8"), "console.log(1)");
  });
});

test("HEAD names the packed form and sends no body", async () => {
  await withApp(async (url) => {
    const head = await get(url, "/assets/app.js", { "Accept-Encoding": "gzip" }, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.headers["content-encoding"], "gzip");
    assert.equal(head.body.length, 0);
  });
});

test("a file that changes is packed again, never served from before", async () => {
  await withApp(async (url, web) => {
    await get(url, "/assets/app.js", { "Accept-Encoding": "gzip" });
    const next = APP.replaceAll("quiet", "newer");
    writeFileSync(join(web, "assets", "app.js"), next);
    const again = await get(url, "/assets/app.js", { "Accept-Encoding": "gzip" });
    assert.equal(gunzipSync(again.body).toString("utf8"), next);
  });
});

test("a reply that holds the owner's own words is never packed", async () => {
  await withApp(async (url, _web, data) => {
    const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
    const signedIn = await fetch(`${url}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
      body: JSON.stringify({ code }),
    });
    const cookie = String(signedIn.headers.get("set-cookie")).split(";")[0];
    for (const path of ["/api/health", "/api/system", "/api/today"]) {
      const got = await get(url, path, { "Accept-Encoding": "gzip", Cookie: cookie });
      assert.equal(got.status, 200, path);
      assert.equal(got.headers["content-encoding"], undefined, path);
    }
  });
});

test("what is kept in memory stays bounded, and a file packing makes no smaller is sent as it is", () => {
  const files = new PackedFiles();
  const kept = (files as unknown as { kept: Map<string, unknown> }).kept;
  for (let n = 0; n < 450; n += 1) files.reply(`/f${n}`, Buffer.from(APP.slice(0, 2000)), "text/css", "gzip");
  assert.ok(kept.size <= 200, String(kept.size));
  const noise = Buffer.from(Array.from({ length: 1100 }, (_, n) => (n * 7919 + (n * n) % 251) % 256));
  const sent = files.reply("/noise", noise, "text/plain", "gzip");
  if (sent.headers["Content-Encoding"] === "gzip") assert.ok(sent.body.length < noise.length);
  else assert.deepEqual(sent.body, noise);
});
