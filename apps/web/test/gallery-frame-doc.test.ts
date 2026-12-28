import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { galleryHref } from "../src/gallery/address-model.ts";
import {
  FRAME_ASSET_SELECTOR,
  GALLERY_FRAME_PREFIX,
  collectFrameAssets,
  galleryFrameAddress,
  galleryFrameDocument,
  galleryFrameName,
  galleryFrameStartPath,
  isGalleryFrame,
  safeFrameAssets,
} from "../src/gallery/frame-doc-model.ts";

const bare = galleryHref({
  surface: "Today", state: "Busy day", view: "one", theme: "dark", width: "phone", bare: true,
});

test("a frame name carries the bare address and reads back to the same state", () => {
  const name = galleryFrameName(bare);
  assert.equal(
    name,
    `${GALLERY_FRAME_PREFIX}surface=Today&state=Busy+day&view=one&theme=dark&width=phone&bare=1`,
  );
  assert.deepEqual(galleryFrameAddress(name, "about:"), {
    surface: "Today", state: "Busy day", view: "one", theme: "dark", width: "phone", bare: true,
  });
  assert.equal(galleryFrameName("/gallery"), GALLERY_FRAME_PREFIX);
});

test("only a frame this app wrote counts: the name alone is not enough", () => {
  const name = galleryFrameName(bare);
  assert.equal(isGalleryFrame(name, "about:"), true);
  assert.equal(isGalleryFrame(name, "http:"), false);
  assert.equal(isGalleryFrame(name, "https:"), false);
  assert.equal(isGalleryFrame("", "about:"), false);
  assert.equal(isGalleryFrame(undefined, "about:"), false);
  assert.equal(galleryFrameAddress(name, "https:"), null);
  assert.equal(galleryFrameAddress("someone-else", "about:"), null);
  assert.equal(galleryFrameStartPath(name, "about:", "srcdoc"), "/gallery");
  assert.equal(galleryFrameStartPath(name, "https:", "/today"), "/today");
  assert.equal(galleryFrameStartPath("", "https:", "/work"), "/work");
});

test("a frame always draws one bare state, whatever its name asks for", () => {
  const address = galleryFrameAddress(`${GALLERY_FRAME_PREFIX}surface=Work&state=Empty&view=all`, "about:");
  assert.equal(address?.view, "one");
  assert.equal(address?.bare, true);
  assert.equal(address?.surface, "Work");
  assert.equal(address?.state, "Empty");
});

test("only this app's own asset paths are kept, each once", () => {
  assert.deepEqual(safeFrameAssets([
    { kind: "style", url: "/assets/index-abc.css" },
    { kind: "style", url: "/assets/index-abc.css" },
    { kind: "script", url: "/assets/index-abc.js" },
    { kind: "script", url: "https://elsewhere.example/x.js" },
    { kind: "script", url: "//elsewhere.example/x.js" },
    { kind: "preload", url: "/assets/a\"><script>.js" },
    { kind: "preload", url: "/assets/ui-1.js" },
  ]), [
    { kind: "style", url: "/assets/index-abc.css" },
    { kind: "script", url: "/assets/index-abc.js" },
    { kind: "preload", url: "/assets/ui-1.js" },
  ]);
});

test("assets are read from the open page's own tags", () => {
  const node = (tagName: string, attrs: Record<string, string>) => ({
    tagName,
    getAttribute: (name: string): string | null => attrs[name] ?? null,
  });
  const nodes = [
    node("SCRIPT", { type: "module", src: "/assets/index-abc.js" }),
    node("LINK", { rel: "modulepreload", href: "/assets/ui-1.js" }),
    node("LINK", { rel: "stylesheet", href: "/assets/index-abc.css" }),
    node("LINK", { rel: "stylesheet", href: "https://elsewhere.example/a.css" }),
  ];
  assert.match(FRAME_ASSET_SELECTOR, /script\[type="module"\]\[src\]/);
  assert.deepEqual(collectFrameAssets(nodes), [
    { kind: "script", url: "/assets/index-abc.js" },
    { kind: "preload", url: "/assets/ui-1.js" },
    { kind: "style", url: "/assets/index-abc.css" },
  ]);
});

test("the frame document holds this app's tags, the theme and a root, and nothing from outside", () => {
  const html = galleryFrameDocument([
    { kind: "style", url: "/assets/index-abc.css" },
    { kind: "script", url: "/assets/index-abc.js" },
    { kind: "script", url: "https://elsewhere.example/x.js" },
  ], "dark");
  assert.match(html, /^<!doctype html><html lang="en-GB" data-theme="dark">/);
  assert.match(html, /<link rel="stylesheet" crossorigin href="\/assets\/index-abc\.css">/);
  assert.match(html, /<script type="module" crossorigin src="\/assets\/index-abc\.js"><\/script>/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.doesNotMatch(html, /elsewhere/);
  assert.doesNotMatch(html, /<base\b/);
  assert.match(galleryFrameDocument([], "light"), /data-theme="light"/);
  assert.match(galleryFrameDocument([], "sepia" as never), /data-theme="light"/);
});

test("the gallery writes both of its iframes itself, each with a frame name and document", () => {
  const source = readFileSync(
    fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url)),
    "utf8",
  );
  assert.equal((source.match(/<iframe\b/g) ?? []).length, 2);
  for (const part of source.split("<iframe").slice(1)) {
    const frame = part.slice(0, part.indexOf("/>"));
    assert.match(frame, /srcDoc=\{/);
    assert.match(frame, /name=\{galleryFrameName\(/);
  }
});

test("the gallery writes its own frames and never gives one an address to load", () => {
  for (const file of ["../src/gallery/overview.tsx", "../src/gallery/index.tsx"]) {
    const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
    assert.match(source, /srcDoc=\{/);
    assert.match(source, /name=\{galleryFrameName\(/);
    assert.doesNotMatch(source, /<iframe[^>]*\ssrc=\{/);
  }
  const app = readFileSync(fileURLToPath(new URL("../src/App.tsx", import.meta.url)), "utf8");
  assert.match(
    app,
    /galleryFrameStartPath\(window\.name, window\.location\.protocol, window\.location\.pathname\)/,
  );
});
