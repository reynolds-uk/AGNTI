// The Factory has its own address: /factory opens the Factory sheet over Today.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FACTORY_PATH, isKnownAddress, routeFromAddress, routeTab } from "../src/route-model.ts";
import { paletteRows, paletteKey, filterPalette } from "../src/palette-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

test("the factory address is known and opens Today with the factory sheet", () => {
  assert.equal(FACTORY_PATH, "/factory");
  const route = routeFromAddress(FACTORY_PATH);
  assert.deepEqual(route, { kind: "factory", path: "/factory" });
  assert.equal(routeTab(route), "today");
  assert.equal(isKnownAddress(FACTORY_PATH), true);
  for (const path of ["/factory/", "/factory/1", "/factory?next=today", "/factory/nowhere"]) {
    assert.equal(isKnownAddress(path), false, path);
    assert.equal(routeFromAddress(path).kind, "not-found", path);
  }
});

test("the palette has Open the factory only when the factory is set up", () => {
  const closed = paletteRows("", { factory: false });
  const open = paletteRows("", { factory: true });
  assert.equal(closed.some((row) => row.id === "factory"), false);
  assert.equal(open.some((row) => row.id === "factory"), true);
  const row = open.find((item) => item.id === "factory");
  assert.equal(row?.label, "Open the factory");
  assert.deepEqual(row?.action, { type: "factory" });
  assert.equal(filterPalette("factory", true)[0]?.id, "factory");
  assert.equal(filterPalette("factory", false).some((command) => command.id === "factory"), false);
  const at = open.findIndex((item) => item.id === "factory");
  const enter = paletteKey({ query: "", active: at }, "Enter", { factory: true });
  assert.equal(enter.kind, "run");
  if (enter.kind !== "run") throw new Error("expected run");
  assert.deepEqual(enter.action, { type: "factory" });
});

test("App opens the factory at /factory through the address helper and closes back", () => {
  const app = [source("App.tsx"), source("account-sheet.tsx")].join("\n");
  assert.match(app, /import \{[^}]*FACTORY_PATH[^}]*\} from "\.\/route-model\.ts";/);
  assert.match(app, /useState\(\(\) => routeFromPath\(path\)\.kind === "factory"\)/);
  assert.match(app, /pushAddress\(FACTORY_PATH\)/);
  assert.doesNotMatch(app, /history\.(?:pushState|replaceState)\(/);
  assert.match(app, /const openFactory = \(\) => \{/);
  assert.match(app, /const closeFactory = \(\) => \{/);
  assert.match(app, /const back = factoryFrom \?\? "\/";/);
  assert.match(app, /replaceAddress\(back\)/);
  assert.match(app, /window\.dispatchEvent\(new PopStateEvent\("popstate"\)\)/);
  assert.match(app, /onClick=\{openFactory\}/);
  assert.match(app, /<BeingBuiltSheet[^>]*open=\{beingBuilt\}[\s\S]*?onClose=\{closeFactory\}/);
  assert.match(app, /<BeingBuiltSheet[^>]*initialFactory=\{factoryChoice\}/);
  assert.match(app, /if \(action\.type === "factory"\) \{ openFactoryFor\(action\.name\); return; \}/);
  assert.match(app, /rememberChosenFactory\(name\)/);
  assert.match(app, /setActiveFactory\(name\)/);
  assert.match(app, /const nextBeingBuilt = nextRoute\.kind === "factory";/);
  assert.match(app, /setBeingBuilt\(nextBeingBuilt\)/);
  // Signed out shows the sign-in screen before the app frame that holds the sheet.
  const signIn = app.indexOf('if (frame.kind === "sign-in") return <SignIn');
  const sheet = app.indexOf("<BeingBuiltSheet ");
  assert.ok(signIn >= 0 && sheet > signIn);
});

test("the palette reads the same factory reply condition as the account sheet", () => {
  const palette = source("palette.tsx");
  const app = [source("App.tsx"), source("account-sheet.tsx")].join("\n");
  assert.match(palette, /useFactory\(open\)/);
  assert.match(palette, /factory\.error === null && factoryEntryLine\(factory\.reply\) !== null/);
  assert.match(palette, /paletteRows\(state\.query, options\)/);
  assert.match(palette, /paletteKey\(state, event\.key, options\)/);
  assert.match(app, /factoryEntryLine\(factory\.reply\)/);
  assert.match(app, /builtLine !== null/);
});
