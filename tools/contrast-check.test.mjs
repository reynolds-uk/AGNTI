// Flagged: border on surface is under its 3 mark: light 1.19:1, dark 1.32:1.
// Tests for the colour contrast check: ratio maths, colour parsing and the report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  PAIRS,
  BORDER_MARK,
  contrastRatio,
  checkCss,
  parseColour,
  parseThemes,
  relativeLuminance,
} from "./contrast-check.mjs";

const TOOL = fileURLToPath(new URL("./contrast-check.mjs", import.meta.url));

const BACKGROUNDS = new Set([
  "surface", "surface-raised", "action", "action-hover", "action-pressed",
  "accent-bg", "attention-bg", "danger-bg", "ok-bg",
]);

const ROLES = [...new Set(PAIRS.flatMap((pair) => [pair.fg, pair.bg]))].sort();

function baseValues() {
  const values = new Map();
  for (const role of ROLES) values.set(role, BACKGROUNDS.has(role) ? "#ffffff" : "#000000");
  values.set("danger-text-on", "#ffffff");
  return values;
}

function makeCss({ light = {}, dark = {}, omitLight = [], omitDark = [], includeDark = true } = {}) {
  const block = (overrides, omit) => {
    const values = baseValues();
    for (const [name, value] of Object.entries(overrides)) values.set(name, value);
    for (const name of omit) values.delete(name);
    return [...values.entries()].map(([name, value]) => `  --${name}: ${value};`).join("\n");
  };
  const lightBlock = `:root, [data-theme='light'] {\n${block(light, omitLight)}\n}`;
  if (!includeDark) return `${lightBlock}\n`;
  return `${lightBlock}\n[data-theme='dark'] {\n${block(dark, omitDark)}\n}\n`;
}

function runCli(css, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-contrast-check-"));
  try {
    const file = join(dir, "tokens.css");
    writeFileSync(file, css);
    const run = spawnSync(process.execPath, [TOOL, "--tokens", file, ...extra], { encoding: "utf8" });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const closeTo = (actual, expected, tolerance) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be within ${tolerance} of ${expected}`);
};

test("contrast ratios match known values", () => {
  closeTo(contrastRatio("#000000", "#ffffff"), 21, 0.0001);
  closeTo(contrastRatio("#ffffff", "#ffffff"), 1, 0.0001);
  closeTo(contrastRatio("#777777", "#ffffff"), 4.478, 0.002);
  closeTo(contrastRatio("#767676", "#ffffff"), 4.542, 0.002);
  closeTo(contrastRatio("#ff0000", "#000000"), 5.252, 0.002);
});

test("relative luminance matches the primary colours", () => {
  closeTo(relativeLuminance("#ff0000"), 0.2126, 0.0001);
  closeTo(relativeLuminance("#00ff00"), 0.7152, 0.0001);
  closeTo(relativeLuminance("#0000ff"), 0.0722, 0.0001);
  closeTo(relativeLuminance("#ffffff"), 1, 0.0001);
  closeTo(relativeLuminance("#000000"), 0, 0.0001);
});

test("hex and rgb colours are parsed in their written forms", () => {
  assert.deepEqual(parseColour("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColour("#171717"), { r: 23, g: 23, b: 23, a: 1 });
  closeTo(parseColour("#11223380").a, 128 / 255, 0.0001);
  assert.deepEqual(parseColour("rgb(255 0 0)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColour("rgba(0, 128, 0, 1)"), { r: 0, g: 128, b: 0, a: 1 });
  assert.deepEqual(parseColour("rgb(0 0 0 / 40%)"), { r: 0, g: 0, b: 0, a: 0.4 });
  assert.equal(parseColour("not-a-colour"), null);
  assert.equal(parseColour("#12"), null);
});

test("hsl colours are converted to rgb", () => {
  const red = parseColour("hsl(0 100% 50%)");
  closeTo(red.r, 255, 0.01);
  closeTo(red.g, 0, 0.01);
  closeTo(red.b, 0, 0.01);
  const green = parseColour("hsl(120deg 100% 25%)");
  closeTo(green.r, 0, 0.01);
  closeTo(green.g, 127.5, 0.01);
  closeTo(green.b, 0, 0.01);
  const blue = parseColour("hsla(240, 100%, 50%, 0.5)");
  closeTo(blue.r, 0, 0.01);
  closeTo(blue.g, 0, 0.01);
  closeTo(blue.b, 255, 0.01);
  closeTo(blue.a, 0.5, 0.0001);
});

test("oklch colours are converted to rgb", () => {
  const white = parseColour("oklch(1 0 0)");
  closeTo(white.r, 255, 0.01);
  closeTo(white.g, 255, 0.01);
  closeTo(white.b, 255, 0.01);
  const black = parseColour("oklch(0 0 0)");
  closeTo(black.r, 0, 0.01);
  closeTo(black.g, 0, 0.01);
  closeTo(black.b, 0, 0.01);
  const red = parseColour("oklch(0.627955 0.257683 29.2339)");
  closeTo(red.r, 255, 0.1);
  closeTo(red.g, 0, 0.1);
  closeTo(red.b, 0, 0.1);
  const grey = parseColour("oklch(50% 0 0)");
  closeTo(grey.r, grey.g, 0.01);
  closeTo(grey.g, grey.b, 0.01);
});

test("the light and dark blocks are read and comments are ignored", () => {
  const css = `/* --text: #abcdef; */
:root, [data-theme='light'] {
  --surface: #ffffff;
  --text: #111111;
  --link: var(--text);
}
[data-theme='dark'] {
  --surface: #000000;
  --text: #eeeeee;
  --link: var(--text);
}
`;
  const parsed = parseThemes(css);
  assert.deepEqual(parsed.missing, []);
  assert.equal(parsed.themes.light.get("--surface"), "#ffffff");
  assert.equal(parsed.themes.light.get("--text"), "#111111");
  assert.equal(parsed.themes.dark.get("--text"), "#eeeeee");
  const custom = [{ name: "link on surface", fg: "link", bg: "surface", mark: 4.5 }];
  const checked = checkCss(css, custom);
  assert.equal(checked.errors.length, 0);
  assert.equal(checked.rows.length, 2);
  assert.ok(checked.rows.every((row) => row.pass));
});

test("checkCss reports every pair for both themes when all pass", () => {
  const result = checkCss(makeCss());
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, PAIRS.length * 2);
  assert.ok(result.rows.every((row) => row.pass));
  assert.ok(result.rows.some((row) => row.theme === "light" && row.mark === 4.5));
  assert.ok(result.rows.some((row) => row.theme === "dark" && row.mark === BORDER_MARK));
});

test("the command prints one line per pair and theme and strict passes when all pass", () => {
  const run = runCli(makeCss(), ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const lines = run.stdout.split("\n").filter((line) => /^(light|dark)\s/.test(line));
  assert.equal(lines.length, PAIRS.length * 2);
  assert.match(run.stdout, /light\s+text on surface\s+21\.00:1\s+needs 4\.5\s+pass/);
  assert.match(run.stdout, /dark\s+border on surface\s+21\.00:1\s+needs 3\s+pass/);
  assert.match(run.stdout, /0 pairs under their mark/);
});

test("a failing pair is listed, exits 0 without strict and exits 1 with strict", () => {
  const css = makeCss({ light: { "text-tertiary": "#777777" } });
  const loose = runCli(css);
  assert.equal(loose.status, 0, loose.stderr + loose.stdout);
  assert.match(loose.stdout, /light\s+tertiary text on surface\s+4\.48:1\s+needs 4\.5\s+FAIL/);
  assert.match(loose.stdout, /1 pair under their mark/);

  const strict = runCli(css, ["--strict"]);
  assert.equal(strict.status, 1, strict.stderr + strict.stdout);
  assert.match(strict.stdout, /tertiary text on surface\s+4\.48:1\s+needs 4\.5\s+FAIL/);
});

test("a border under its 3 mark is reported as a border failure", () => {
  const css = makeCss({ light: { border: "#EBEBEB" } });
  const run = runCli(css, ["--strict"]);
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /light\s+border on surface\s+1\.19:1\s+needs 3\s+FAIL/);
  assert.match(run.stdout, /dark\s+border on surface\s+21\.00:1\s+needs 3\s+pass/);
  assert.match(run.stdout, /1 pair under their mark/);
});

test("a missing colour token is reported plainly and exits 1", () => {
  const run = runCli(makeCss({ omitLight: ["ok"] }));
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /light: missing token: --ok/);
  assert.match(run.stdout, /1 missing or invalid colour tokens/);
});

test("a missing theme is reported plainly and exits 1", () => {
  const run = runCli(makeCss({ includeDark: false }));
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /missing theme: dark/);
});

test("the real tokens file is read and lists a line for every pair and theme", () => {
  const run = spawnSync(process.execPath, [TOOL], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const lines = run.stdout.split("\n").filter((line) => /^(light|dark)\s/.test(line));
  assert.equal(lines.length, PAIRS.length * 2);
  assert.match(run.stdout, /light\s+text on surface\s+\d+\.\d+\S*\s+needs 4\.5\s+pass/);
  assert.match(run.stdout, /dark\s+focus ring on surface\s+\d+\.\d+\S*\s+needs 3\s+pass/);
});
