import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  GALLERY_BACK_LABEL,
  GALLERY_NOT_FOUND_TITLE,
  GALLERY_PATH,
  galleryHref,
  galleryPlace,
  readGalleryAddress,
  resolveGalleryAddress,
  writeGalleryAddress,
} from "../src/gallery/address-model.ts";
import type { GalleryAddress } from "../src/gallery/address-model.ts";

const SURFACES = [
  {
    name: "Today",
    entries: [
      { state: "Loading", note: "On its way." },
      { state: "Quiet day", note: "One promise due today." },
    ],
  },
  {
    name: "Job detail",
    entries: [
      { state: "Just started", note: "A queued job." },
      { state: "Finished with a good verdict" },
    ],
  },
];

function address(over: Partial<GalleryAddress> = {}): GalleryAddress {
  return {
    surface: "Today",
    state: "Loading",
    view: "one",
    theme: "light",
    width: "phone",
    bare: false,
    ...over,
  };
}

test("the address reads every query word including bare", () => {
  const read = readGalleryAddress(
    "?surface=Job+detail&state=Just+started&view=all&theme=dark&width=desk&bare=1",
  );
  assert.deepEqual(read, {
    surface: "Job detail",
    state: "Just started",
    view: "all",
    theme: "dark",
    width: "desk",
    bare: true,
  });
});

test("missing or unknown words fall back to safe defaults", () => {
  assert.deepEqual(readGalleryAddress("", { view: "all", theme: "dark", width: "desk" }), {
    surface: "",
    state: "",
    view: "all",
    theme: "dark",
    width: "desk",
    bare: false,
  });
  assert.deepEqual(readGalleryAddress("?view=wide&theme=neon&width=tablet&bare=yes", { theme: "dark" }), {
    surface: "",
    state: "",
    view: "one",
    theme: "dark",
    width: "phone",
    bare: false,
  });
});

test("the address writes all five words in one stable order", () => {
  const query = writeGalleryAddress(address({
    surface: "Job detail",
    state: "Just started",
    view: "all",
    theme: "dark",
    width: "phone",
  }));
  assert.equal(query, "surface=Job+detail&state=Just+started&view=all&theme=dark&width=phone");
});

test("the written words read back as the same address", () => {
  const original = address({
    surface: "Job detail",
    state: "Finished with a good verdict",
    theme: "dark",
    width: "desk",
    bare: true,
  });
  assert.deepEqual(readGalleryAddress(`?${writeGalleryAddress(original)}`), original);
});

test("bare is written only when it is set", () => {
  assert.doesNotMatch(writeGalleryAddress(address({ bare: false })), /bare=/);
  assert.match(writeGalleryAddress(address({ bare: true })), /(?:^|&)bare=1$/);
});

test("the full href uses /gallery by default and keeps a supplied path", () => {
  const shown = address({ surface: "Today", state: "Quiet day", theme: "dark" });
  const query = writeGalleryAddress(shown);
  assert.equal(galleryHref(shown), `/gallery?${query}`);
  assert.equal(galleryHref(shown, "/gallery/"), `/gallery/?${query}`);
  assert.equal(galleryHref(shown, "/gallery?old=1"), `/gallery?${query}`);
});

test("a named surface and state resolve to that state with every word shown", () => {
  const found = resolveGalleryAddress(
    SURFACES,
    "?surface=Job+detail&state=Finished+with+a+good+verdict&view=one&theme=dark&width=desk",
  );
  assert.equal(found.kind, "state");
  if (found.kind !== "state") throw new Error("expected a state");
  assert.equal(found.surface.name, "Job detail");
  assert.equal(found.entry.state, "Finished with a good verdict");
  assert.equal(found.entry.note, undefined);
  assert.deepEqual(found.address, {
    surface: "Job detail",
    state: "Finished with a good verdict",
    view: "one",
    theme: "dark",
    width: "desk",
    bare: false,
  });
});

test("a blank address opens the first state of the first surface", () => {
  const found = resolveGalleryAddress(SURFACES, "");
  assert.equal(found.kind, "state");
  if (found.kind !== "state") throw new Error("expected a state");
  assert.equal(found.address.surface, "Today");
  assert.equal(found.address.state, "Loading");
  assert.equal(found.address.view, "one");
  assert.equal(found.address.theme, "light");
  assert.equal(found.address.width, "phone");
  assert.equal(found.address.bare, false);
});

test("a surface without a state picks its first state", () => {
  const found = resolveGalleryAddress(SURFACES, "?surface=Job+detail");
  assert.equal(found.kind, "state");
  if (found.kind !== "state") throw new Error("expected a state");
  assert.equal(found.address.surface, "Job detail");
  assert.equal(found.address.state, "Just started");
});

test("an unknown surface is a plain not found with a link back", () => {
  const found = resolveGalleryAddress(SURFACES, "?surface=Missing&state=Loading");
  assert.equal(found.kind, "not-found");
  if (found.kind !== "not-found") throw new Error("expected not found");
  assert.match(found.message, /Missing/);
  assert.equal(found.href, GALLERY_PATH);
  assert.equal(GALLERY_NOT_FOUND_TITLE, "Not found");
  assert.equal(GALLERY_BACK_LABEL, "Back to the gallery");
});

test("an unknown state on a known surface is a plain not found with a link back", () => {
  const found = resolveGalleryAddress(SURFACES, "?surface=Today&state=Missing");
  assert.equal(found.kind, "not-found");
  if (found.kind !== "not-found") throw new Error("expected not found");
  assert.match(found.message, /Missing/);
  assert.match(found.message, /Today/);
  assert.equal(found.href, GALLERY_PATH);
  assert.equal(found.address.surface, "Today");
});

test("no surfaces at all is a plain not found with a link back", () => {
  const found = resolveGalleryAddress([], "");
  assert.equal(found.kind, "not-found");
  if (found.kind !== "not-found") throw new Error("expected not found");
  assert.equal(found.message, "No surfaces yet.");
  assert.equal(found.href, GALLERY_PATH);
});

test("a surface with no states is a plain not found", () => {
  const found = resolveGalleryAddress([{ name: "Empty", entries: [] }], "?surface=Empty");
  assert.equal(found.kind, "not-found");
  if (found.kind !== "not-found") throw new Error("expected not found");
  assert.match(found.message, /Empty/);
  assert.equal(found.href, GALLERY_PATH);
});

test("all states is always phone width and bare always shows the one state", () => {
  const all = resolveGalleryAddress(SURFACES, "?surface=Today&view=all&width=desk");
  assert.equal(all.kind, "state");
  if (all.kind !== "state") throw new Error("expected a state");
  assert.equal(all.address.view, "all");
  assert.equal(all.address.width, "phone");

  const bare = resolveGalleryAddress(SURFACES, "?surface=Today&state=Quiet+day&view=all&bare=1");
  assert.equal(bare.kind, "state");
  if (bare.kind !== "state") throw new Error("expected a state");
  assert.equal(bare.address.view, "one");
  assert.equal(bare.address.bare, true);
  assert.equal(bare.address.state, "Quiet day");
});

test("resolving does not change the surfaces it is given", () => {
  const before = structuredClone(SURFACES);
  galleryPlace(SURFACES, address({ surface: "Job detail", state: "Just started" }));
  resolveGalleryAddress(SURFACES, "?surface=Missing&state=Nothing");
  assert.deepEqual(SURFACES, before);
});

test("the gallery draws all states in titled iframes of the bare one-state address", () => {
  const path = fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /from "\.\/address-model\.ts"/);
  assert.match(source, /galleryPlace\(SURFACES, address\)/);
  assert.match(source, /resolved\.view === "all"/);
  assert.match(source, /<iframe\s+title=\{`\$\{surface\.name\}: \$\{item\.state\}`\}/);
  assert.match(source, /galleryHref\(\{ \.\.\.resolved, state: item\.state, view: "one", width: "phone", bare: true \}\)/);
  assert.match(source, /if \(!resolved\.bare && resolved\.view === "all"\) return;/);
  assert.match(source, /\{GALLERY_NOT_FOUND_TITLE\}/);
  assert.match(source, /\{GALLERY_BACK_LABEL\}/);
});
