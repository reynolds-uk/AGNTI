// The browser tab's title for every screen: fixed words only, never anything from the record.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FRAME_ACCOUNT_LABEL,
  FRAME_ADD_NOTE_LABEL,
  FRAME_FACTORY_LABEL,
  FRAME_GALLERY_LABEL,
  FRAME_NOT_FOUND_LABEL,
  FRAME_SEARCH_NAV_LABEL,
  FRAME_SHARE_LABEL,
  FRAME_SYSTEM_LABEL,
  FRAME_TABS,
  frameMap,
  pageTitle,
} from "../src/frame-model.ts";
import type { PageTitleScreen } from "../src/frame-model.ts";
import type { FactoryReply } from "../src/factory-model.ts";
import { SIGN_IN_BUTTON_LABEL } from "../src/sign-in-model.ts";

const FACTORY_READY: FactoryReply = {
  on: true,
  status: {
    updatedAt: "2026-12-20T11:55:00.000Z",
    loop: "running",
    today: { passed: 4, failed: 0 },
    tasks: [],
  },
};

test("every screen gets its fixed title with the AGNTI name", () => {
  assert.equal(pageTitle("today"), "Today · AGNTI");
  assert.equal(pageTitle("work"), "Work · AGNTI");
  assert.equal(pageTitle("chat"), "Chat · AGNTI");
  assert.equal(pageTitle("projects"), "Projects · AGNTI");
  assert.equal(pageTitle("search"), "Search · AGNTI");
  assert.equal(pageTitle("system"), "System · AGNTI");
  assert.equal(pageTitle("gallery"), "Gallery · AGNTI");
  assert.equal(pageTitle("sign-in"), "Sign in · AGNTI");
  assert.equal(pageTitle("not-found"), "Not found · AGNTI");
  assert.equal(pageTitle("factory"), "Factory · AGNTI");
  assert.equal(pageTitle("share"), "Share · AGNTI");
});

test("the names come from the frame's own labels, not a second list", () => {
  for (const { tab, label } of FRAME_TABS) {
    assert.equal(pageTitle(tab), `${label} · AGNTI`, tab);
  }
  assert.equal(pageTitle("search"), `${FRAME_SEARCH_NAV_LABEL} · AGNTI`);
  assert.equal(pageTitle("system"), `${FRAME_SYSTEM_LABEL} · AGNTI`);
  assert.equal(pageTitle("factory"), `${FRAME_FACTORY_LABEL} · AGNTI`);
  assert.equal(pageTitle("add-note"), `${FRAME_ADD_NOTE_LABEL} · AGNTI`);
  assert.equal(pageTitle("account"), `${FRAME_ACCOUNT_LABEL} · AGNTI`);
  assert.equal(pageTitle("gallery"), `${FRAME_GALLERY_LABEL} · AGNTI`);
  assert.equal(pageTitle("sign-in"), `${SIGN_IN_BUTTON_LABEL} · AGNTI`);
  assert.equal(pageTitle("not-found"), `${FRAME_NOT_FOUND_LABEL} · AGNTI`);
  assert.equal(pageTitle("share"), `${FRAME_SHARE_LABEL} · AGNTI`);
});

test("every destination the frame has gets a title, not the not-found fallback", () => {
  for (const layout of ["phone", "desk"] as const) {
    const map = frameMap(layout, { factory: FACTORY_READY });
    for (const item of map.controls) {
      assert.equal(pageTitle(item.id), `${item.label} · AGNTI`, `${layout} ${item.id}`);
    }
  }
});

test("an unknown screen gets the not-found title and never throws", () => {
  const unknownScreens: unknown[] = [
    "elsewhere",
    "/nowhere",
    "",
    null,
    undefined,
    42,
    true,
    {},
    [],
    Symbol("screen"),
    () => undefined,
  ];
  for (const screen of unknownScreens) {
    assert.equal(pageTitle(screen as PageTitleScreen), "Not found · AGNTI");
  }
});

test("no title is longer than 40 characters", () => {
  const screens: PageTitleScreen[] = [
    ...FRAME_TABS.map((item) => item.tab),
    "search",
    "system",
    "factory",
    "add-note",
    "account",
    "gallery",
    "sign-in",
    "not-found",
    "share",
  ];
  for (const screen of screens) {
    const title = pageTitle(screen);
    assert.ok(title.length <= 40, `${screen}: ${title.length}`);
  }
});

test("the function's input type has no free text from the record", () => {
  const source = readFileSync(new URL("../src/frame-model.ts", import.meta.url), "utf8");
  const alias = /export type PageTitleScreen\s*=([\s\S]*?);/.exec(source);
  assert.ok(alias, "PageTitleScreen must be a named union type");
  assert.doesNotMatch(alias[1], /\bstring\b/, "the input must not accept free text");
  assert.match(source, /export function pageTitle\(screen: PageTitleScreen\): string/);
});
