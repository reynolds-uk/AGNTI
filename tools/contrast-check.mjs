#!/usr/bin/env node
// Checks that colour pairs used by the design system meet WCAG contrast in both themes.
// Plain Node, no packages.
//
//   node tools/contrast-check.mjs [--tokens <css file>] [--strict]
//
// Prints one line per theme and pair with its ratio, the mark it needs and pass or FAIL.
// Exits 1 for a missing theme, missing colour or invalid colour, or with --strict
// when any pair is under its mark.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CSS = join(HERE, "..", "apps", "web", "src", "tokens.css");

export const TEXT_MARK = 4.5;
export const LARGE_TEXT_MARK = 3;
export const BORDER_MARK = 3;

/** Every pair the app actually paints together, with the mark it needs. */
export const PAIRS = [
  { name: "text on surface", fg: "text", bg: "surface", mark: TEXT_MARK },
  { name: "muted text on surface", fg: "text-secondary", bg: "surface", mark: TEXT_MARK },
  { name: "tertiary text on surface", fg: "text-tertiary", bg: "surface", mark: TEXT_MARK },
  { name: "text on raised surface", fg: "text", bg: "surface-raised", mark: TEXT_MARK },
  { name: "muted text on raised surface", fg: "text-secondary", bg: "surface-raised", mark: TEXT_MARK },
  { name: "primary button text on fill", fg: "action-text", bg: "action", mark: TEXT_MARK },
  { name: "primary button text on hover fill", fg: "action-text", bg: "action-hover", mark: TEXT_MARK },
  { name: "primary button text on pressed fill", fg: "action-text", bg: "action-pressed", mark: TEXT_MARK },
  { name: "accent text on tint", fg: "accent", bg: "accent-bg", mark: TEXT_MARK },
  { name: "attention text on tint", fg: "attention", bg: "attention-bg", mark: TEXT_MARK },
  { name: "danger text on tint", fg: "danger", bg: "danger-bg", mark: TEXT_MARK },
  { name: "ok text on tint", fg: "ok", bg: "ok-bg", mark: TEXT_MARK },
  { name: "danger button text on fill", fg: "danger-text-on", bg: "danger", mark: TEXT_MARK },
  { name: "border on surface", fg: "border", bg: "surface", mark: BORDER_MARK },
  { name: "control border on surface", fg: "border-control", bg: "surface", mark: BORDER_MARK },
  { name: "focus ring on surface", fg: "accent", bg: "surface", mark: BORDER_MARK },
];

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function parseAlpha(part) {
  if (part === undefined || part === null || part === "") return 1;
  const text = String(part).trim();
  if (text.endsWith("%")) {
    const value = Number.parseFloat(text.slice(0, -1));
    return Number.isFinite(value) ? clamp(value / 100, 0, 1) : null;
  }
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? clamp(value, 0, 1) : null;
}

function parseAngle(part) {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/.exec(String(part).trim().toLowerCase());
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2] ?? "deg";
  if (unit === "deg") return value;
  if (unit === "rad") return (value * 180) / Math.PI;
  if (unit === "grad") return value * 0.9;
  return value * 360;
}

function functionParts(body) {
  const slash = body.indexOf("/");
  const alphaText = slash === -1 ? null : body.slice(slash + 1).trim();
  const main = (slash === -1 ? body : body.slice(0, slash)).trim();
  const parts = main.includes(",")
    ? main.split(",").map((p) => p.trim()).filter(Boolean)
    : main.split(/\s+/).filter(Boolean);
  if (alphaText === null && parts.length === 4) {
    return { parts: parts.slice(0, 3), alphaText: parts[3] };
  }
  return { parts, alphaText };
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function linearToSrgb(value) {
  const v = clamp(value, 0, 1);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

function oklchToRgb(l, c, h) {
  const radians = (h * Math.PI) / 180;
  const a = c * Math.cos(radians);
  const b = c * Math.sin(radians);
  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.291485548 * b;
  const L = lPrime ** 3;
  const M = mPrime ** 3;
  const S = sPrime ** 3;
  const red = 4.0767416621 * L - 3.3077115913 * M + 0.2309699461 * S;
  const green = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S;
  const blue = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S;
  return [linearToSrgb(red) * 255, linearToSrgb(green) * 255, linearToSrgb(blue) * 255];
}

/** Parses hex, rgb/rgba, hsl/hsla and oklch to { r, g, b, a }. Returns null if invalid. */
export function parseColour(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().toLowerCase();
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    let r;
    let g;
    let b;
    let a = 1;
    if (hex.length === 3 || hex.length === 4) {
      r = Number.parseInt(hex[0] + hex[0], 16);
      g = Number.parseInt(hex[1] + hex[1], 16);
      b = Number.parseInt(hex[2] + hex[2], 16);
      if (hex.length === 4) a = Number.parseInt(hex[3] + hex[3], 16) / 255;
    } else if (hex.length === 6 || hex.length === 8) {
      r = Number.parseInt(hex.slice(0, 2), 16);
      g = Number.parseInt(hex.slice(2, 4), 16);
      b = Number.parseInt(hex.slice(4, 6), 16);
      if (hex.length === 8) a = Number.parseInt(hex.slice(6, 8), 16) / 255;
    } else {
      return null;
    }
    return { r, g, b, a };
  }

  const match = /^([a-z]+)\(([^()]*)\)$/.exec(text);
  if (!match) return null;
  const fn = match[1];
  const { parts, alphaText } = functionParts(match[2]);
  const alpha = parseAlpha(alphaText);
  if (alpha === null) return null;

  if ((fn === "rgb" || fn === "rgba") && parts.length === 3) {
    const channels = parts.map((part) => {
      if (part.endsWith("%")) {
        const value = Number.parseFloat(part);
        return Number.isFinite(value) ? clamp((value / 100) * 255, 0, 255) : null;
      }
      const value = Number.parseFloat(part);
      return Number.isFinite(value) ? clamp(value, 0, 255) : null;
    });
    if (channels.some((channel) => channel === null)) return null;
    return { r: channels[0], g: channels[1], b: channels[2], a: alpha };
  }

  if ((fn === "hsl" || fn === "hsla") && parts.length === 3) {
    const hue = parseAngle(parts[0]);
    const pct = (part) => {
      const value = Number.parseFloat(part);
      if (!Number.isFinite(value)) return null;
      return part.endsWith("%") ? value / 100 : value / 100;
    };
    const saturation = pct(parts[1]);
    const lightness = pct(parts[2]);
    if (hue === null || saturation === null || lightness === null) return null;
    const [r, g, b] = hslToRgb(hue, clamp(saturation, 0, 1), clamp(lightness, 0, 1));
    return { r, g, b, a: alpha };
  }

  if (fn === "oklch" && parts.length === 3) {
    const lightness = parts[0].endsWith("%")
      ? Number.parseFloat(parts[0]) / 100
      : Number.parseFloat(parts[0]);
    const chroma = parts[1].endsWith("%")
      ? (Number.parseFloat(parts[1]) / 100) * 0.4
      : Number.parseFloat(parts[1]);
    const hue = parseAngle(parts[2]);
    if (!Number.isFinite(lightness) || !Number.isFinite(chroma) || hue === null) return null;
    const [r, g, b] = oklchToRgb(clamp(lightness, 0, 1), Math.max(0, chroma), hue);
    return { r, g, b, a: alpha };
  }

  return null;
}

function linearChannel(channel) {
  const value = clamp(channel, 0, 255) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a colour string or parsed colour. */
export function relativeLuminance(colour) {
  const value = typeof colour === "string" ? parseColour(colour) : colour;
  if (!value) throw new Error(`invalid colour: ${String(colour)}`);
  return 0.2126 * linearChannel(value.r) + 0.7152 * linearChannel(value.g) + 0.0722 * linearChannel(value.b);
}

function composite(fg, bg) {
  const alpha = fg.a ?? 1;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

/** WCAG contrast ratio between a foreground and a background colour. */
export function contrastRatio(foreground, background) {
  const fg = typeof foreground === "string" ? parseColour(foreground) : foreground;
  const rawBg = typeof background === "string" ? parseColour(background) : background;
  if (!fg) throw new Error(`invalid colour: ${String(foreground)}`);
  if (!rawBg) throw new Error(`invalid colour: ${String(background)}`);
  const bg = rawBg.a < 1 ? composite(rawBg, { r: 255, g: 255, b: 255, a: 1 }) : rawBg;
  const top = fg.a < 1 ? composite(fg, bg) : fg;
  const one = relativeLuminance(top);
  const two = relativeLuminance(bg);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

function stripComments(css) {
  return String(css).replace(/\/\*[\s\S]*?\*\//g, " ");
}

function blockAfter(text, selectorPattern) {
  const found = selectorPattern.exec(text);
  if (!found) return null;
  const open = text.indexOf("{", found.index + found[0].length - 1);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null;
}

function declarations(block) {
  const values = new Map();
  for (const match of block.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g)) {
    values.set(match[1], match[2].trim());
  }
  return values;
}

/** Reads the light and dark colour declarations from tokens.css text. */
export function parseThemes(css) {
  const text = stripComments(css);
  const lightBlock = blockAfter(text, /(?:^|[,}\s])(?::root\s*,\s*)?\[data-theme\s*=\s*['"]?light['"]?\]/);
  const darkBlock = blockAfter(text, /\[data-theme\s*=\s*['"]?dark['"]?\]/);
  if (lightBlock === null || darkBlock === null) {
    return {
      themes: {},
      missing: [
        ...(lightBlock === null ? ["light"] : []),
        ...(darkBlock === null ? ["dark"] : []),
      ],
    };
  }
  const globalBlock = blockAfter(text, /:root\s*\{/);
  const globalValues = globalBlock === null ? new Map() : declarations(globalBlock);
  const themes = {};
  for (const [theme, block] of [["light", lightBlock], ["dark", darkBlock]]) {
    const merged = new Map(globalValues);
    for (const [name, value] of declarations(block)) merged.set(name, value);
    themes[theme] = merged;
  }
  return { themes, missing: [] };
}

function resolveColour(name, values, seen = new Set()) {
  if (seen.has(name)) return { error: `colour token ${name} refers to itself` };
  const value = values.get(name);
  if (value === undefined) return { error: `missing token: ${name}` };
  const reference = /^var\(\s*(--[A-Za-z0-9-]+)\s*\)$/.exec(value);
  if (reference) {
    seen.add(name);
    return resolveColour(reference[1], values, seen);
  }
  const colour = parseColour(value);
  if (!colour) return { error: `invalid colour for ${name}: ${value}` };
  return { colour };
}

/** Computes all pair results for the given tokens.css text. */
export function checkCss(css, pairs = PAIRS) {
  const parsed = parseThemes(css);
  const rows = [];
  const errors = [];
  for (const theme of parsed.missing) errors.push(`missing theme: ${theme}`);
  for (const theme of ["light", "dark"]) {
    const values = parsed.themes[theme];
    if (!values) continue;
    for (const pair of pairs) {
      const fg = resolveColour(`--${pair.fg}`, values);
      if (fg.error) {
        errors.push(`${theme}: ${fg.error}`);
        continue;
      }
      const bg = resolveColour(`--${pair.bg}`, values);
      if (bg.error) {
        errors.push(`${theme}: ${bg.error}`);
        continue;
      }
      const ratio = contrastRatio(fg.colour, bg.colour);
      rows.push({
        theme,
        name: pair.name,
        fg: pair.fg,
        bg: pair.bg,
        ratio,
        mark: pair.mark,
        pass: ratio >= pair.mark,
      });
    }
  }
  return { rows, errors };
}

function formatRow(row) {
  const ratio = `${row.ratio.toFixed(2)}:1`;
  const mark = String(row.mark);
  return `${row.theme.padEnd(5)}  ${row.name.padEnd(36)}  ${ratio.padStart(8)}  needs ${mark.padEnd(3)}  ${row.pass ? "pass" : "FAIL"}`;
}

function parseArgs(argv) {
  const args = { file: DEFAULT_CSS, strict: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") args.strict = true;
    else if (arg === "--tokens" || arg === "--css") {
      if (i + 1 >= argv.length) return null;
      args.file = resolve(argv[++i]);
    } else if (arg.startsWith("--tokens=")) args.file = resolve(arg.slice("--tokens=".length));
    else if (arg.startsWith("--css=")) args.file = resolve(arg.slice("--css=".length));
    else return null;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    process.stderr.write("contrast-check: usage: node tools/contrast-check.mjs [--tokens <file>] [--strict]\n");
    process.exit(1);
  }
  let css;
  try {
    css = readFileSync(args.file, "utf8");
  } catch (error) {
    process.stderr.write(`contrast-check: could not read ${args.file}: ${error.message}\n`);
    process.exit(1);
  }
  const { rows, errors } = checkCss(css);
  for (const error of errors) process.stdout.write(`${error}\n`);
  for (const row of rows) process.stdout.write(`${formatRow(row)}\n`);
  const failed = rows.filter((row) => !row.pass);
  if (errors.length > 0) {
    process.stdout.write(`${errors.length} missing or invalid colour tokens\n`);
    process.exit(1);
  }
  const noun = failed.length === 1 ? "pair" : "pairs";
  process.stdout.write(`${failed.length} ${noun} under their mark\n`);
  if (args.strict && failed.length > 0) process.exit(1);
  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
