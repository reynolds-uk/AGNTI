import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-manifest-type-"));
  const web = join(root, "web");
  mkdirSync(web, { recursive: true });
  writeFileSync(join(web, "manifest.webmanifest"), JSON.stringify({ name: "AGNTI" }));
  return { data: join(root, "data"), web, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("the web app manifest is served as application/manifest+json", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, staticDir: t.web, port: 0 });
  try {
    const response = await fetch(`${s.url}/manifest.webmanifest`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/manifest+json");
    assert.deepEqual(await response.json(), { name: "AGNTI" });
  } finally {
    await s.close();
    t.done();
  }
});
