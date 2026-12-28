import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as brief from "../src/gallery/brief-data.ts";
import * as capture from "../src/gallery/capture-data.ts";
import * as changeOpen from "../src/gallery/change-open-data.ts";
import * as changeReview from "../src/gallery/change-review-data.ts";
import * as chat from "../src/gallery/chat-data.ts";
import * as chooseNotes from "../src/gallery/choose-notes-data.ts";
import * as factory from "../src/gallery/factory-data.ts";
import * as frame from "../src/gallery/frame-data.ts";
import * as guard from "../src/gallery/guard-data.ts";
import * as installHint from "../src/gallery/install-hint-data.ts";
import * as itemReader from "../src/gallery/item-reader-data.ts";
import * as jobDetail from "../src/gallery/job-detail-data.ts";
import * as newJob from "../src/gallery/new-job-data.ts";
import * as noticeTest from "../src/gallery/notice-test-data.ts";
import * as palette from "../src/gallery/palette-data.ts";
import * as projectPage from "../src/gallery/project-page-data.ts";
import * as projects from "../src/gallery/projects-data.ts";
import * as scheduleSheet from "../src/gallery/schedule-sheet-data.ts";
import * as search from "../src/gallery/search-data.ts";
import * as settings from "../src/gallery/settings-data.ts";
import * as share from "../src/gallery/share-data.ts";
import * as signIn from "../src/gallery/sign-in-data.ts";
import * as small from "../src/gallery/small-data.ts";
import * as system from "../src/gallery/system-data.ts";
import * as today from "../src/gallery/today-data.ts";
import * as work from "../src/gallery/work-data.ts";
import {
  readGalleryAddress,
  resolveGalleryAddress,
  writeGalleryAddress,
} from "../src/gallery/address-model.ts";
import {
  overviewFrameHref,
  overviewLead,
  overviewOpenHref,
  overviewProblems,
  overviewTiles,
} from "../src/gallery/overview-model.ts";
import type { OverviewEntry, OverviewSurface, OverviewTile } from "../src/gallery/overview-model.ts";

interface DataState extends OverviewEntry {
  surface: string;
}

const DATA_SETS: readonly (readonly DataState[])[] = [
  brief.states,
  capture.states,
  changeOpen.states,
  changeReview.states,
  chat.states,
  chooseNotes.states,
  factory.states,
  frame.states,
  guard.states,
  installHint.states,
  itemReader.states,
  jobDetail.states,
  newJob.states,
  noticeTest.states,
  palette.states,
  projectPage.states,
  projects.states,
  scheduleSheet.states,
  search.states,
  settings.states,
  share.states,
  signIn.states,
  small.states,
  system.states,
  today.states,
  work.states,
];

const ADDRESS_SURFACES = [
  {
    name: "Today",
    entries: [
      { state: "Loading" },
      { state: "Busy day", note: "Three things need you." },
    ],
  },
];

function gallerySurfaces(): OverviewSurface[] {
  const byName = new Map<string, OverviewEntry[]>();
  for (const set of DATA_SETS) {
    for (const state of set) {
      const entries = byName.get(state.surface) ?? [];
      entries.push({ state: state.state, note: state.note, lead: state.lead });
      byName.set(state.surface, entries);
    }
  }
  return [...byName].map(([name, entries]) => ({ name, entries }));
}

test("every gallery surface marks exactly one lead state", () => {
  const surfaces = gallerySurfaces();
  assert.ok(surfaces.length >= 20);
  assert.deepEqual(overviewProblems(surfaces), []);
  for (const surface of surfaces) {
    const leads = surface.entries.filter((entry) => entry.lead === true);
    assert.equal(leads.length, 1, surface.name);
    assert.equal(typeof leads[0]?.state, "string", surface.name);
    assert.ok((leads[0]?.state.length ?? 0) > 0, surface.name);
  }
});

test("every surface's overview tile is its lead state", () => {
  const surfaces = gallerySurfaces();
  const tiles = overviewTiles(surfaces);
  assert.equal(tiles.length, surfaces.length);
  for (const surface of surfaces) {
    const tile = tiles.find((item) => item.surface === surface.name);
    const lead = surface.entries.find((entry) => entry.lead === true);
    assert.ok(tile, surface.name);
    assert.ok(lead, surface.name);
    assert.equal(tile.state, lead.state, surface.name);
    assert.equal(tile.note, lead.note, surface.name);
  }
});

test("overviewLead picks the single lead and refuses missing or repeated marks", () => {
  assert.equal(overviewLead([{ state: "One" }, { state: "Two", lead: true }])?.state, "Two");
  assert.equal(overviewLead([{ state: "One" }]), null);
  assert.equal(overviewLead([{ state: "One", lead: true }, { state: "Two", lead: true }]), null);
  assert.equal(overviewLead([]), null);
  assert.deepEqual(overviewProblems([
    { name: "Fine", entries: [{ state: "One", lead: true }, { state: "Two" }] },
    { name: "Missing", entries: [{ state: "One" }] },
    { name: "Repeated", entries: [{ state: "One", lead: true }, { state: "Two", lead: true }] },
  ]), ["Missing has no lead state.", "Repeated has 2 lead states."]);
});

test("overviewTiles uses the lead state, carries its note and falls back to the first state", () => {
  const surfaces: OverviewSurface[] = [
    {
      name: "Today",
      entries: [
        { state: "Loading" },
        { state: "Busy day", note: "Three things need you.", lead: true },
        { state: "Offline" },
      ],
    },
    {
      name: "Work",
      entries: [
        { state: "A full day", note: "Many jobs.", lead: true },
        { state: "Error" },
      ],
    },
    { name: "Empty", entries: [] },
    {
      name: "Unmarked",
      entries: [{ state: "First", note: "Shown." }, { state: "Second" }],
    },
    {
      name: "Repeated",
      entries: [{ state: "One", lead: true }, { state: "Two", lead: true }],
    },
  ];
  assert.deepEqual(overviewTiles(surfaces), [
    { surface: "Today", state: "Busy day", note: "Three things need you." },
    { surface: "Work", state: "A full day", note: "Many jobs." },
    { surface: "Unmarked", state: "First", note: "Shown." },
    { surface: "Repeated", state: "One" },
  ]);
});

test("overview frames keep the sheet theme and width, and tiles open all states", () => {
  const tile: OverviewTile = { surface: "Today", state: "Busy day" };
  assert.equal(
    overviewFrameHref(tile, { theme: "dark", width: "desk" }),
    "/gallery?surface=Today&state=Busy+day&view=one&theme=dark&width=desk&bare=1",
  );
  assert.equal(
    overviewFrameHref(tile, { theme: "light", width: "phone" }),
    "/gallery?surface=Today&state=Busy+day&view=one&theme=light&width=phone&bare=1",
  );
  assert.equal(
    overviewOpenHref(tile, { theme: "dark", width: "desk" }),
    "/gallery?surface=Today&state=Busy+day&view=all&theme=dark&width=phone",
  );
});

test("overview is an address view that keeps its phone or desk width", () => {
  const read = readGalleryAddress("?surface=Today&state=Busy+day&view=overview&theme=dark&width=desk");
  assert.deepEqual(read, {
    surface: "Today",
    state: "Busy day",
    view: "overview",
    theme: "dark",
    width: "desk",
    bare: false,
  });
  assert.equal(
    writeGalleryAddress(read),
    "surface=Today&state=Busy+day&view=overview&theme=dark&width=desk",
  );
  assert.equal(readGalleryAddress("", { view: "overview" }).view, "overview");

  const resolved = resolveGalleryAddress(
    ADDRESS_SURFACES,
    "?surface=Today&view=overview&width=desk",
    { view: "one" },
  );
  assert.equal(resolved.kind, "state");
  if (resolved.kind !== "state") throw new Error("expected a state");
  assert.equal(resolved.address.view, "overview");
  assert.equal(resolved.address.width, "desk");

  const all = resolveGalleryAddress(ADDRESS_SURFACES, "?surface=Today&view=all&width=desk");
  assert.equal(all.kind, "state");
  if (all.kind !== "state") throw new Error("expected a state");
  assert.equal(all.address.width, "phone");

  const bare = resolveGalleryAddress(
    ADDRESS_SURFACES,
    "?surface=Today&state=Busy+day&view=overview&bare=1",
  );
  assert.equal(bare.kind, "state");
  if (bare.kind !== "state") throw new Error("expected a state");
  assert.equal(bare.address.view, "one");
});

test("the overview loads frames as they scroll into view and applies theme and width", () => {
  const path = fileURLToPath(new URL("../src/gallery/overview.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /from "\.\/overview-model\.ts"/);
  assert.match(source, /new IntersectionObserver\(/);
  assert.match(source, /setSeen\(true\)/);
  assert.match(source, /loading="lazy"/);
  assert.match(source, /overviewFrameHref\(tile, \{ theme, width \}\)/);
  assert.match(source, /<iframe\b/);
  assert.match(source, /overviewOpenHref\(tile, look\)/);
  assert.match(source, /window\.print\(\)/);
  assert.match(source, /addEventListener\("beforeprint"/);
  assert.match(source, /<ul className=\{cx\("gallery-overview-grid/);
  assert.match(source, /window\.addEventListener\("resize", fit\)/);
});

test("the gallery opens on the overview and offers the Overview control at the top", () => {
  const path = fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /from "\.\/overview\.tsx"/);
  assert.match(source, /\{ value: "overview" as const, label: "Overview" \}/);
  assert.match(source, /view: "overview", theme: documentTheme\(\), width: "phone"/);
  assert.match(source, /<Overview surfaces=\{SURFACES\} theme=\{resolved\.theme\} width=\{resolved\.width\}/);
  assert.match(source, /resolved\.view === "overview"/);
  assert.match(source, /resolved\.view !== "all"/);
  assert.match(source, /const openOverviewTile = \(tile: OverviewTile\) =>/);
  assert.match(source, /view: "all", width: "phone"/);
});

test("the overview prints four to a row with the gallery controls left off", () => {
  const cssPath = fileURLToPath(new URL("../src/styles.css", import.meta.url));
  const css = readFileSync(cssPath, "utf8");
  assert.match(css, /@media print \{[\s\S]*?\.gallery-chrome[\s\S]*?display: none/);
  assert.match(css, /@media print \{[\s\S]*?\.gallery-overview-grid[\s\S]*?repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.gallery-overview-shot[\s\S]*?aspect-ratio: 9 \/ 19/);
  const docsPath = fileURLToPath(new URL("../../../docs/site/src/content/docs/build/gallery.md", import.meta.url));
  const docs = readFileSync(docsPath, "utf8");
  assert.match(docs, /Overview:/);
  assert.match(docs, /lead: true/);
  assert.match(docs, /Print prints the sheet four to a row/);
});
