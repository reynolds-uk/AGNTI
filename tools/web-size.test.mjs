// Proves the size reporter counts raw and gzip bytes, follows index.html for
// the first load of `/`, keeps later and gallery chunks apart, and that the
// verdict fails over the stated budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BUDGET_DATE, BUDGET_KB, sizes, verdict } from "./web-size.mjs";

function fixture(files, html) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-size-"));
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "a".repeat(bytes));
  }
  if (html !== undefined) writeFileSync(join(dir, "index.html"), html);
  return dir;
}

test("sizes adds raw and gzip bytes by kind", () => {
  const dir = fixture({ "assets/app.js": 1000, "assets/app.css": 500 });
  try {
    const s = sizes(join(dir, "assets"));
    assert.equal(s.js.raw, 1000);
    assert.equal(s.css.raw, 500);
    assert.equal(s.woff2.raw, 0);
    assert.equal(s.gallery.raw, 0);
    assert.equal(s.later.raw, 0);
    assert.ok(s.js.gzip > 0);
    assert.ok(s.css.gzip > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sizes counts only what index.html needs as the first load", () => {
  const html = `<!doctype html>
    <link rel="stylesheet" crossorigin href="/assets/index-def.css">
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/runtime.js">`;
  const dir = fixture({
    "assets/index-abc.js": 1000,
    "assets/runtime.js": 200,
    "assets/index-def.css": 500,
    "assets/palette-ghi.js": 4000,
    "assets/system-jkl.js": 3000,
    "assets/gallery-mno.js": 4000,
  }, html);
  try {
    const s = sizes(dir);
    assert.equal(s.js.raw, 1200);
    assert.equal(s.css.raw, 500);
    assert.equal(s.later.raw, 7000);
    assert.ok(s.later.gzip > 0);
    assert.equal(s.gallery.raw, 4000);
    assert.ok(s.gallery.gzip > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sizes reports gallery chunks apart from the app's first load", () => {
  const dir = fixture({ "index-abc.js": 1000, "index-def.css": 500, "gallery-ghi.js": 4000 });
  try {
    const s = sizes(dir);
    assert.equal(s.js.raw, 1000);
    assert.equal(s.css.raw, 500);
    assert.equal(s.gallery.raw, 4000);
    assert.ok(s.gallery.gzip > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verdict allows the budget and not more", () => {
  assert.equal(verdict({ js: { raw: 1000, gzip: 0 } }, 1), 0);
  assert.equal(verdict({ js: { raw: 1001, gzip: 0 } }, 1), 1);
  assert.equal(verdict({ js: { raw: BUDGET_KB * 1000, gzip: 0 } }), 0);
  assert.equal(verdict({ js: { raw: BUDGET_KB * 1000 + 1, gzip: 0 } }), 1);
  assert.match(BUDGET_DATE, /2026/);
});

test("verdict ignores the gallery and later chunks", () => {
  assert.equal(verdict({
    js: { raw: 1000, gzip: 0 },
    gallery: { raw: 9000, gzip: 0 },
    later: { raw: 8000, gzip: 0 },
  }, 1), 0);
  assert.equal(verdict({ js: { raw: 1300, gzip: 0 }, gallery: { raw: 0, gzip: 0 } }, 1), 1);
});
