// The command palette offers one Factory command per factory when several are set up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PALETTE_FACTORY_MAX,
  filterPalette,
  paletteCommands,
  paletteKey,
  paletteRows,
} from "../src/palette-model.ts";
import type { PaletteOptions } from "../src/palette-model.ts";
import { paletteFactoriesLoader } from "../src/palette-settings-model.ts";
import type { FactoryChoice } from "../src/factories-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

const FACTORIES: FactoryChoice[] = [
  { name: "desk-two", line: "Idle" },
  { name: "cloud-runner", line: "Working: 2 running" },
  { name: "garden-room", line: "Needs you: 1" },
];

function optionsWith(factories: readonly FactoryChoice[]): PaletteOptions {
  return { factory: true, factories };
}

test("with one factory the palette is exactly as it is today", () => {
  const one = [{ name: "desk-two", line: "Idle" }];
  assert.deepEqual(paletteCommands({ factory: true, factories: one }), paletteCommands({ factory: true }));
  assert.deepEqual(paletteRows("", { factory: true, factories: one }), paletteRows("", { factory: true }));
  const rows = paletteRows("", optionsWith(one));
  assert.equal(rows.some((row) => row.id.startsWith("factory-")), false);
  assert.equal(rows.some((row) => row.id === "factory"), true);
  assert.equal(paletteCommands({ factory: true, factories: [] }).some((command) => command.id.startsWith("factory-")), false);
});

test("two or more factories add one command each with its name and one plain line", () => {
  const options = optionsWith(FACTORIES);
  const commands = paletteCommands(options);
  const base = commands.findIndex((command) => command.id === "factory");
  assert.ok(base >= 0);
  assert.deepEqual(
    commands.slice(base + 1, base + 4).map((command) => command.label),
    ["Factory: desk-two", "Factory: cloud-runner", "Factory: garden-room"],
  );
  assert.deepEqual(
    commands.slice(base + 1, base + 4).map((command) => command.detail),
    ["Idle", "Working: 2 running", "Needs you: 1"],
  );
  assert.deepEqual(commands[base + 1]?.action, { type: "factory", name: "desk-two" });
  assert.equal(commands[base + 1]?.id, "factory-desk-two");

  const rows = paletteRows("", options);
  const named = rows.find((row) => row.id === "factory-desk-two");
  assert.equal(named?.label, "Factory: desk-two");
  assert.equal(named?.detail, "Idle");
  assert.deepEqual(named?.action, { type: "factory", name: "desk-two" });
});

test("typing part of a factory name finds that factory and Enter opens it", () => {
  const options = optionsWith(FACTORIES);
  assert.equal(filterPalette("desk", options)[0]?.id, "factory-desk-two");
  assert.equal(filterPalette("desk-two", options)[0]?.id, "factory-desk-two");
  assert.equal(filterPalette("runner", options)[0]?.id, "factory-cloud-runner");
  assert.equal(paletteRows("garden", options)[0]?.label, "Factory: garden-room");

  const query = "desk-two";
  const rows = paletteRows(query, options);
  const at = rows.findIndex((row) => row.id === "factory-desk-two");
  assert.ok(at >= 0);
  const press = paletteKey({ query, active: at }, "Enter", options);
  assert.equal(press.kind, "run");
  if (press.kind !== "run") throw new Error("expected run");
  assert.deepEqual(press.action, { type: "factory", name: "desk-two" });
  assert.equal(press.row.label, "Factory: desk-two");
});

test("at most the first eight factories are offered, with names as written", () => {
  const many: FactoryChoice[] = Array.from({ length: 10 }, (_, index) => ({
    name: `desk-${index + 1}`,
    line: `Line ${index + 1}`,
  }));
  assert.equal(PALETTE_FACTORY_MAX, 8);
  const named = paletteCommands(optionsWith(many))
    .filter((command) => command.id.startsWith("factory-"));
  assert.equal(named.length, 8);
  assert.deepEqual(named.map((command) => command.label), [
    "Factory: desk-1", "Factory: desk-2", "Factory: desk-3", "Factory: desk-4",
    "Factory: desk-5", "Factory: desk-6", "Factory: desk-7", "Factory: desk-8",
  ]);
  assert.equal(named.some((command) => command.label === "Factory: desk-9"), false);
  assert.equal(named[0]?.detail, "Line 1");
});

test("the factory list loader asks once, keeps the list and never reports an error", async () => {
  let calls = 0;
  const reply = {
    factories: [
      {
        name: "desk-two",
        on: true,
        loop: "running",
        updatedAt: "2026-12-26T08:00:00.000Z",
        running: 2,
        waiting: 0,
        needsYou: 0,
      },
      { name: "garden-room", on: false },
    ],
    more: 0,
    problem: null,
  };
  const loader = paletteFactoriesLoader(async () => {
    calls += 1;
    return reply;
  });
  const [first, together] = await Promise.all([loader.load(), loader.load()]);
  assert.equal(calls, 1);
  const again = await loader.load();
  assert.equal(calls, 1);
  assert.deepEqual(first, [
    { name: "desk-two", line: "Working: 2 running" },
    { name: "garden-room", line: "Stopped" },
  ]);
  assert.deepEqual(together, first);
  assert.deepEqual(again, first);
});

test("a factory list that cannot be read leaves only the one Factory command", async () => {
  let calls = 0;
  const offline = paletteFactoriesLoader(async () => {
    calls += 1;
    throw new Error("offline");
  });
  assert.deepEqual(await offline.load(), []);
  assert.deepEqual(await offline.load(), []);
  assert.equal(calls, 1);

  const odd = paletteFactoriesLoader(async () => ({ factories: "not a list" }));
  assert.deepEqual(await odd.load(), []);
  const nothing = paletteFactoriesLoader(async () => null);
  assert.deepEqual(await nothing.load(), []);
});

test("the palette asks for its factory list once when it opens and passes it to the model", () => {
  const palette = source("palette.tsx");
  assert.match(palette, /paletteFactoriesLoader\(\)/);
  assert.match(palette, /usePaletteFactories\(open\)/);
  assert.match(palette, /paletteFactories\.load\(\)/);
  assert.match(palette, /\(\) => \(\{ factory: factoryReady, factories, settings, needsYou \}\)/);
  assert.doesNotMatch(palette, /setInterval|setTimeout/);

  const app = source("App.tsx");
  assert.match(app, /const openFactoryFor = \(name\?: string\) => \{/);
  assert.match(app, /rememberChosenFactory\(name\)/);
  assert.match(app, /setActiveFactory\(name\)/);
  assert.match(app, /if \(action\.type === "factory"\) \{ openFactoryFor\(action\.name\); return; \}/);
  assert.match(app, /<BeingBuiltSheet[^>]*initialFactory=\{factoryChoice\}/);

  const factory = source("factory.tsx");
  assert.match(factory, /initialFactory\?: string \| null;/);
  assert.match(factory, /factoriesView\(factoriesReply, chosenName\)/);
});
