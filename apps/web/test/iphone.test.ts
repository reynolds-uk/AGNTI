// What Safari on an iPhone does otherwise than the browser the walks run in. The oldest one that AGNTI is made for is 17.4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { copyText } from "../src/copy-words.ts";
import { keyboardOver } from "../src/keyboard.ts";
import { closeBeside } from "../src/menu-beside.ts";

const SRC = new URL("../src/", import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, SRC), "utf8");
const files = readdirSync(SRC, { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name));

/** What came to Safari after 17.4, or has not come. A build does not add any of it. */
const TOO_NEW: [string, RegExp][] = [
  ["a pattern with its own flags, (?i:", /\(\?[ims]*-?[ims]+:/],
  ["RegExp.escape", /\bRegExp\.escape\(/],
  ["Promise.try", /\bPromise\.try\(/],
  ["URL.parse", /\bURL\.parse\(/],
  ["requestIdleCallback", /\brequestIdleCallback\b/],
  ["a step over an iterator, such as map.keys().filter", /\.(?:keys|values|entries)\(\)\s*\.(?:map|filter|some|every|find|reduce|toArray|take|drop|forEach|flatMap)\(/],
  ["Iterator.from", /\bIterator\.from\(/],
  ["a stream read with for await", /for await \([^)]*\.body\b/],
  ["base64 or hex of bytes", /\.(?:fromBase64|toBase64|fromHex|toHex|setFromBase64)\(/],
  ["the command of a button", /\bcommandFor=|\bcommandfor=/],
  ["closedby", /\bclosed[bB]y=/],
  ["popover hint", /popover="hint"/],
  ["scrollend", /["']scrollend["']/],
  ["a move that keeps state", /\.moveBefore\(/],
];

test("the web app uses nothing that the oldest iPhone it is made for does not have", () => {
  for (const name of files) {
    const words = read(name);
    for (const [what, pattern] of TOO_NEW) assert.doesNotMatch(words, pattern, `${name}: ${what}`);
  }
});

test("the patterns above find what they are for", () => {
  const found = (words: string): boolean => TOO_NEW.some(([, pattern]) => pattern.test(words));
  for (const words of ["/(?i:a)b/", "/(?-i:a)/", "seen.keys().filter(x)", "for await (const part of res.body) {", "bytes.toBase64()"]) assert.equal(found(words), true, words);
  for (const words of ["/(?:a)b/", "/(?<=a)b/", "[...seen.keys()].filter(x)", "for (const part of parts) {", "Object.keys(a).map(b)"]) assert.equal(found(words), false, words);
});

test("no box to type in has words under 16 px on a phone: Safari would enlarge the page", () => {
  const small = /(?<![:\w-])text-(?:xs|sm|meta)\b/;
  let boxes = 0;
  for (const name of files.filter((f) => f.endsWith(".tsx"))) {
    const words = read(name);
    for (const found of words.matchAll(/<(?:input|textarea|select)\s/g)) {
      // The tag alone: up to the first > that closes no arrow and stands in no braces.
      let depth = 0;
      let end = found.index;
      for (; end < words.length; end += 1) {
        if (words[end] === "{") depth += 1;
        else if (words[end] === "}") depth -= 1;
        else if (words[end] === ">" && depth === 0) break;
      }
      const tag = words.slice(found.index, end);
      if (/type="(?:checkbox|radio|file)"/.test(tag)) continue;
      boxes += 1;
      assert.doesNotMatch(tag, small, `${name}: ${tag.slice(0, 120)}`);
    }
  }
  assert.ok(boxes > 15);
  assert.doesNotMatch(/export const fieldBase = cx\(([\s\S]*?)\);/.exec(read("ui.tsx"))![1]!, small);
});

test("a keyboard that lies over the page is measured, and nothing else is taken for one", () => {
  assert.deepEqual(keyboardOver({ page: 844, height: 508, top: 0, scale: 1 }), { foot: 336, tall: 336, free: 508 });
  assert.deepEqual(keyboardOver({ page: 844, height: 508, top: 336, scale: 1 }), { foot: 0, tall: 336, free: 508 }, "pushed up, the foot of the page stands on it already");
  assert.deepEqual(keyboardOver({ page: 844, height: 508, top: 360, scale: 1 })?.foot, 0, "never under it");
  assert.equal(keyboardOver({ page: 844, height: 844, top: 0, scale: 1 }), null);
  assert.equal(keyboardOver({ page: 508, height: 508, top: 0, scale: 1 }), null, "where the page itself gets shorter");
  assert.equal(keyboardOver({ page: 844, height: 788, top: 0, scale: 1 }), null, "the bar of a browser");
  assert.equal(keyboardOver({ page: 844, height: 422, top: 100, scale: 2 }), null, "enlarged with two fingers");
  assert.equal(keyboardOver({ page: 844, height: Number.NaN, top: 0, scale: 1 }), null);
});

test("a press beside a menu closes it, and one in it or on its button does not", () => {
  const press = (inside: string | null, button: string | null): string[] => {
    const closed: string[] = [];
    const at = { closest: () => (button === null ? null : { getAttribute: () => button }) } as unknown as Element;
    closeBeside(at, ["one", "two"].map((id) => ({ id, contains: () => id === inside, hidePopover: () => { closed.push(id); } })));
    return closed;
  };
  assert.deepEqual(press(null, null), ["one", "two"]);
  assert.deepEqual(press("one", null), ["two"]);
  assert.deepEqual(press(null, "two"), ["one"]);
});

test("words that are still being fetched are promised to the clipboard within the press", async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const before = Object.getOwnPropertyDescriptor(globalThis, "navigator"), item = g.ClipboardItem;
  let given: Promise<Blob> | null = null;
  const later = Promise.withResolvers<string>();
  try {
    g.ClipboardItem = class { constructor(parts: Record<string, Promise<Blob>>) { given = parts["text/plain"]!; } };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async () => { throw new Error("too late"); }, write: async () => { await given; } } } });
    const done = copyText(later.promise);
    assert.notEqual(given, null, "before the words are there");
    later.resolve("a summary");
    assert.equal(await done, true);
    assert.equal(await (await given!).text(), "a summary");
    assert.equal(await copyText(Promise.reject(new Error("not read"))), false);
    g.ClipboardItem = undefined;
    assert.equal(await copyText(Promise.resolve("words")), false, "an older browser is asked in the old way, and may refuse");
  } finally {
    g.ClipboardItem = item;
    if (before) Object.defineProperty(globalThis, "navigator", before);
  }
  assert.match(read("diagnostics.tsx"), /await copy\(readDiagnostics\(\)\)/);
});

test("the Home Screen has a picture an iPhone can draw, and the clock over the app can be read", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  // It draws no SVG there, and its clock is always white over a page that reaches under it.
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/);
  assert.match(html, /name="apple-mobile-web-app-status-bar-style" content="default"/);
  const icon = new URL("../public/apple-touch-icon.png", import.meta.url);
  assert.ok(existsSync(icon));
  const bytes = readFileSync(icon);
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]], [180, 180, 2], "180 px, and no part of it see-through");
});

test("the app opens on its own picture on every size of iPhone, by day and by night, and with nothing else on the page", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const links = [...html.matchAll(/media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: portrait\) and \(prefers-color-scheme: (light|dark)\)" href="\/(open\/[^"]+)"/g)];
  assert.equal(links.length, html.match(/apple-touch-startup-image/g)?.length);
  for (const [, w, h, scale, theme, file] of links) {
    const bytes = readFileSync(new URL(`../public/${file}`, import.meta.url));
    // One that is a pixel out is not shown at all.
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [Number(w) * Number(scale), Number(h) * Number(scale)], file);
    assert.ok(links.some((l) => l[1] === w && l[2] === h && l[3] === scale && l[4] !== theme), file);
  }
  const drawing = (s: string): string[] => [...s.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(drawing(html), drawing(readFileSync(new URL("../public/icon.svg", import.meta.url), "utf8")), "one drawing, in both places");
});

test("the question box is given the focus within the press, and hover colours only where something hovers", () => {
  assert.match(read("App.tsx"), /comes later\.\n {4}fill\(\);/);
  const css = read("styles.css");
  for (const line of css.split("\n").filter((l) => /^\s*(?:@media[^{]*\{ )?(?:\[data-theme='dark'\] )?\.(?:answer-action|btn-danger):enabled:hover/.test(l))) assert.match(line, /@media \(hover: hover\)/, line);
});
