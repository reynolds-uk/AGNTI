import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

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
  const root = mkdtempSync(join(tmpdir(), "agnti-api-headers-"));
  const web = join(root, "web");
  mkdirSync(web, { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>AGNTI</title>");
  return {
    data: join(root, "data"),
    web,
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  await r.text();
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("every answer carries the server's security headers and API answers are not stored", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);

    const check = async (label: string, path: string, init: RequestInit, status: number, api: boolean) => {
      const r = await fetch(`${s.url}${path}`, init);
      await r.text();
      assert.equal(r.status, status, `${label} status`);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        assert.equal(r.headers.get(name), value, `${label} ${name}`);
      }
      if (api) assert.match(r.headers.get("cache-control") ?? "", /no-store/, `${label} cache-control`);
    };

    await check("health", "/api/health", undefined, 200, true);
    await check("signed-in jobs", "/api/jobs", { headers: { cookie } }, 200, true);
    await check("401", "/api/jobs", undefined, 401, true);
    await check("404", "/api/no-such-address", { headers: { cookie } }, 404, true);
    await check("app page", "/", undefined, 200, false);
  } finally {
    await s.close();
    t.done();
  }
});
