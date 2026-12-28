// The command palette goes straight to jobs waiting for an answer, before the screens.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PALETTE_COMMANDS,
  PALETTE_NEEDS_YOU_DETAIL,
  PALETTE_NEEDS_YOU_MAX,
  PALETTE_NEEDS_YOU_PREFIX,
  filterPalette,
  paletteKey,
  paletteNeedsYouCommands,
  paletteNeedsYouLoader,
  paletteRows,
} from "../src/palette-model.ts";
import type { PaletteNeedsYouJob, PaletteOptions } from "../src/palette-model.ts";
import { JOB_NEEDS_YOU_LINE } from "../src/job-detail-model.ts";
import { workJobAddress } from "../src/work-focus-model.ts";
import { states } from "../src/gallery/palette-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

function job(id: string, title: string): PaletteNeedsYouJob {
  return { id, title };
}

function optionsWith(needsYou: readonly PaletteNeedsYouJob[]): PaletteOptions {
  return { needsYou };
}

test("jobs that need an answer come first, before the screens, with the words Work uses", () => {
  const jobs = [job("j1", "Order the bathroom tiles"), job("j2", "Price the roof")];
  const rows = paletteRows("", optionsWith(jobs));
  assert.equal(PALETTE_NEEDS_YOU_MAX, 3);
  assert.equal(PALETTE_NEEDS_YOU_PREFIX, "Needs you: ");
  assert.equal(PALETTE_NEEDS_YOU_DETAIL, JOB_NEEDS_YOU_LINE);
  assert.deepEqual(rows.slice(0, 2).map((row) => row.label), [
    "Needs you: Order the bathroom tiles",
    "Needs you: Price the roof",
  ]);
  assert.deepEqual(rows.slice(0, 2).map((row) => row.detail), [
    "It asks for an answer before it goes on.",
    "It asks for an answer before it goes on.",
  ]);
  assert.deepEqual(rows[0]?.action, { type: "job", id: "j1" });
  assert.equal(rows[2]?.id, "today");
  assert.equal(rows.length, PALETTE_COMMANDS.length + 2);
  assert.equal(rows[0]?.singleLine, true);

  const enter = paletteKey({ query: "", active: 1 }, "Enter", optionsWith(jobs));
  assert.equal(enter.kind, "run");
  if (enter.kind !== "run") throw new Error("expected run");
  assert.deepEqual(enter.action, { type: "job", id: "j2" });
});

test("at most three jobs are offered, and a last line counts the rest and opens Work", () => {
  const many = Array.from({ length: 5 }, (_, index) => job(`j${index + 1}`, `Job ${index + 1}`));
  const commands = paletteNeedsYouCommands(many);
  assert.equal(commands.length, 4);
  assert.deepEqual(commands.slice(0, 3).map((command) => command.label), [
    "Needs you: Job 1",
    "Needs you: Job 2",
    "Needs you: Job 3",
  ]);
  const more = commands[3];
  assert.ok(more);
  assert.match(more.label, /2 more/);
  assert.match(more.label, /need you/);
  assert.deepEqual(more.action, { type: "tab", tab: "work" });

  const rows = paletteRows("", optionsWith(many));
  assert.equal(rows.filter((row) => row.action.type === "job").length, 3);
  assert.equal(rows[3]?.id, "needs-you-more");
  assert.deepEqual(rows[3]?.action, { type: "tab", tab: "work" });
});

test("a long title is kept as written and cut to one line, and no title uses Job", () => {
  const long = "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit";
  const rows = paletteRows("", optionsWith([
    job("long", long),
    job("blank", ""),
    job("spaces", "   "),
  ]));
  assert.equal(rows[0]?.label, `Needs you: ${long}`);
  assert.equal(rows[0]?.singleLine, true);
  assert.equal(rows[1]?.label, "Needs you: Job");
  assert.equal(rows[2]?.label, "Needs you: Job");

  const palette = source("palette.tsx");
  assert.match(palette, /row\.singleLine === true\s*\?\s*"truncate"/);
});

test("a job's ask and result are never shown, only the title and Work's one line", () => {
  const loaded = paletteNeedsYouLoader(async () => ({
    jobs: [
      {
        id: "j1",
        title: "Order the tiles",
        lane: "build",
        status: "needs-you",
        ask: "Secret request text",
        result: "Secret result text",
        verdict: "Secret verdict text",
      },
    ],
  }));
  return loaded.load().then((jobs) => {
    assert.deepEqual(jobs, [{ id: "j1", title: "Order the tiles" }]);
    const rows = paletteRows("", optionsWith(jobs));
    const spoken = JSON.stringify(rows);
    assert.equal(spoken.includes("Secret request text"), false);
    assert.equal(spoken.includes("Secret result text"), false);
    assert.equal(spoken.includes("Secret verdict text"), false);
  });
});

test("typing finds the commands by title and by needs you, answer, approve and waiting", () => {
  const options = optionsWith([job("j1", "Order the bathroom tiles")]);
  for (const query of ["bathroom", "tiles", "needs you", "answer", "approve", "waiting"]) {
    const found = filterPalette(query, options);
    assert.equal(found[0]?.id, "job-j1", query);
    assert.equal(paletteRows(query, options)[0]?.id, "job-j1", query);
  }
  assert.equal(filterPalette("needs you").some((command) => command.id === "job-j1"), false);
});

test("the job list loader asks once, keeps the list and never reports an error", async () => {
  let calls = 0;
  const loader = paletteNeedsYouLoader(async () => {
    calls += 1;
    return {
      jobs: [
        { id: "j1", title: "Order the tiles", status: "needs-you", ask: "Hidden" },
        { id: "j2", title: "Not waiting", status: "running" },
        null,
        { id: "", title: "No id" },
        { id: "j3", title: 42 },
      ],
    };
  });
  const [first, together] = await Promise.all([loader.load(), loader.load()]);
  assert.equal(calls, 1);
  const again = await loader.load();
  assert.equal(calls, 1);
  assert.deepEqual(first, [{ id: "j1", title: "Order the tiles" }]);
  assert.deepEqual(together, first);
  assert.deepEqual(again, first);

  let failedCalls = 0;
  const failed = paletteNeedsYouLoader(async () => {
    failedCalls += 1;
    throw new Error("offline");
  });
  assert.deepEqual(await failed.load(), []);
  assert.deepEqual(await failed.load(), []);
  assert.equal(failedCalls, 1);
  assert.deepEqual(await paletteNeedsYouLoader(async () => ({ jobs: "not a list" })).load(), []);
  assert.deepEqual(await paletteNeedsYouLoader(async () => null).load(), []);
  assert.deepEqual(await paletteNeedsYouLoader(async () => ({ jobs: [] })).load(), []);
});

test("an unreadable or empty list leaves the palette exactly as it is today", () => {
  const empty = paletteRows("", optionsWith([]));
  assert.deepEqual(empty, paletteRows(""));
  assert.deepEqual(paletteNeedsYouCommands(null), []);
  assert.deepEqual(paletteNeedsYouCommands(undefined), []);
  const odd = paletteRows("", optionsWith([null, { id: 7, title: "No" }] as unknown as PaletteNeedsYouJob[]));
  assert.deepEqual(odd, paletteRows(""));
});

test("the palette asks for the jobs once when it opens, never on a timer", () => {
  const palette = source("palette.tsx");
  assert.match(palette, /paletteNeedsYouLoader\(\)/);
  assert.match(palette, /usePaletteNeedsYou\(open\)/);
  assert.match(palette, /paletteNeedsYou\.load\(\)/);
  assert.match(palette, /\(\) => \(\{ factory: factoryReady, factories, settings, needsYou \}\)/);
  assert.doesNotMatch(palette, /setInterval|setTimeout/);
});

test("App opens the job where Work answers it, as a Today row does", () => {
  assert.equal(workJobAddress("job/one two"), "/work?job=job%2Fone%20two");
  const app = source("App.tsx");
  assert.match(app, /import \{ parseWorkFocus, workJobAddress \} from "\.\/work-focus-model\.ts";/);
  assert.match(app, /const openWorkJob = \(id: string\) => \{/);
  assert.match(app, /pushAddress\(workJobAddress\(id\)\)/);
  assert.match(app, /window\.dispatchEvent\(new PopStateEvent\("popstate"\)\)/);
  assert.match(app, /if \(action\.type === "job"\) \{ openWorkJob\(action\.id\); return; \}/);
});

test("the gallery's palette surface has one state with a job that needs you", async () => {
  const state = states.find((entry) => entry.state === "A job needs you");
  assert.ok(state, "missing needs-you palette gallery state");
  assert.equal(state.query, "");
  assert.deepEqual(Object.keys(state.replies), ["GET /api/jobs?filter=needs-you"]);
  // The gallery reply is a complete jobs reply and makes the first row the waiting job.
  const reply = await fetchFromGallery(state.replies, "/api/jobs?filter=needs-you", { method: "GET" });
  const body = await reply.json();
  const jobs = paletteNeedsYouLoader(async () => body);
  const rows = paletteRows("", optionsWith(await jobs.load()));
  assert.match(rows[0]?.label ?? "", /^Needs you: /);
  assert.equal(rows[0]?.action.type, "job");
});
