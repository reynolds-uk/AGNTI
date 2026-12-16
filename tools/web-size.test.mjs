// Proves the size reporter counts raw and gzip bytes, and that the verdict
// allows 120% of the baseline but no more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sizes, verdict } from "./web-size.mjs";

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-size-"));
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), "a".repeat(bytes));
  return dir;
}

test("sizes adds raw and gzip bytes by kind", () => {
  const dir = fixture({ "app.js": 1000, "app.css": 500 });
  try {
    const s = sizes(dir);
    assert.equal(s.js.raw, 1000);
    assert.equal(s.css.raw, 500);
    assert.equal(s.woff2.raw, 0);
    assert.ok(s.js.gzip > 0);
    assert.ok(s.css.gzip > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verdict allows the baseline and 120%, not more", () => {
  assert.equal(verdict({ js: { raw: 1000, gzip: 0 } }, 1), 0);
  assert.equal(verdict({ js: { raw: 1300, gzip: 0 } }, 1), 1);
});
