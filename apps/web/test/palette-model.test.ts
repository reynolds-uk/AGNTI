import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PALETTE_COMMANDS,
  PALETTE_FACTORY_COMMAND,
  PALETTE_QUERY_MAX,
  PALETTE_SEARCH_DETAIL,
  PALETTE_SEARCH_ROW_ID,
  changePaletteQuery,
  clampPaletteActive,
  filterPalette,
  initialPaletteState,
  movePaletteActive,
  paletteAnnouncement,
  paletteCommands,
  paletteKey,
  paletteRows,
  paletteSearchLabel,
} from "../src/palette-model.ts";

const IDS = [
  "today", "chat", "projects", "work", "later", "change",
  "search", "account", "record", "recordings", "calendar", "mail", "compare", "marked-wrong", "system",
  "system-ais", "system-calendars", "system-mail", "system-setup", "system-settings", "system-health", "system-workers", "system-parts", "system-apps",
  "shortcuts", "gallery",
];
/** With nothing typed: what there is to do, then the screens, then AGNTI itself. The gallery is for developers and waits for its name. */
const OPENED = ["add-note", "later", "change", "search", "record", "compare",
  "today", "chat", "projects", "work", "recordings", "calendar", "mail", "marked-wrong",
  "account", "system", "system-ais", "system-calendars", "system-mail", "system-setup", "system-settings", "system-health", "system-workers", "system-parts", "system-apps", "shortcuts"];

test("the fixed list names every screen, what can be begun, Search, Account, Compare, System and its pages, Shortcuts and the gallery", () => {
  assert.deepEqual(PALETTE_COMMANDS.map((command) => command.id), IDS);
  assert.equal(new Set(IDS).size, PALETTE_COMMANDS.length);
  for (const command of PALETTE_COMMANDS) {
    assert.ok(command.label.trim().length > 0, command.id);
    assert.ok(command.detail.trim().length > 0, command.id);
    assert.ok(command.keywords.length > 0, command.id);
    assert.doesNotMatch(`${command.label} ${command.detail}`, /!/, command.id);
    assert.doesNotMatch(command.label, /^[a-z]/, command.id);
  }
});

test("each command carries the action the palette runs", () => {
  const action = (id: string) => PALETTE_COMMANDS.find((command) => command.id === id)?.action;
  assert.deepEqual(action("today"), { type: "tab", tab: "today" });
  assert.deepEqual(action("chat"), { type: "tab", tab: "chat" });
  assert.deepEqual(action("projects"), { type: "tab", tab: "projects" });
  assert.deepEqual(action("work"), { type: "tab", tab: "work" });
  assert.deepEqual(action("later"), { type: "begin", what: "later" });
  assert.deepEqual(action("change"), { type: "begin", what: "change" });
  assert.deepEqual(action("search"), { type: "search", query: "" });
  assert.deepEqual(action("account"), { type: "account" });
  assert.deepEqual(action("compare"), { type: "compare" });
  assert.deepEqual(action("record"), { type: "record" });
  assert.deepEqual(action("recordings"), { type: "recordings" });
  assert.deepEqual(action("calendar"), { type: "page", page: "calendar" });
  assert.deepEqual(action("mail"), { type: "page", page: "mail" });
  assert.deepEqual(action("marked-wrong"), { type: "marked-wrong" });
  assert.deepEqual(action("system"), { type: "system" });
  assert.deepEqual(action("shortcuts"), { type: "shortcuts" });
  assert.deepEqual(action("gallery"), { type: "gallery" });
});

test("typing filters commands by words in any order", () => {
  assert.deepEqual(filterPalette("job new").map((command) => command.id).slice(0, 1), ["later"]);
  assert.deepEqual(filterPalette("notes find").map((command) => command.id).slice(0, 1), ["search"]);
  assert.deepEqual(filterPalette("go to work").map((command) => command.id), ["work"]);
  assert.deepEqual(filterPalette("keyboard").map((command) => command.id).slice(0, 1), ["shortcuts"]);
  assert.deepEqual(filterPalette("theme").map((command) => command.id).slice(0, 1), ["account"]);
  assert.deepEqual(filterPalette("workers").map((command) => command.id).slice(0, 2), ["system-workers", "system"]);
  assert.deepEqual(filterPalette("     ").map((command) => command.id), ["add-note", ...IDS]);
  assert.deepEqual(filterPalette("zzzz-not-a-command"), []);
});

test("Open the factory is available only when the factory is set up", () => {
  assert.equal(PALETTE_FACTORY_COMMAND.label, "Open the factory");
  assert.deepEqual(PALETTE_FACTORY_COMMAND.action, { type: "factory" });
  assert.equal(paletteCommands().some((command) => command.id === "factory"), false);
  assert.equal(paletteCommands({ factory: false }).some((command) => command.id === "factory"), false);
  assert.equal(paletteCommands({ factory: true }).some((command) => command.id === "factory"), true);
  assert.equal(paletteCommands(true).some((command) => command.id === "factory"), true);
  assert.equal(filterPalette("factory").some((command) => command.id === "factory"), false);
  const matched = filterPalette("open the factory", true);
  assert.equal(matched[0]?.id, "factory");
  assert.deepEqual(matched[0]?.action, { type: "factory" });
  assert.equal(filterPalette("factory", { factory: true })[0]?.id, "factory");
  assert.equal(paletteRows("", { factory: true }).length, paletteRows("").length + 1);
  assert.equal(paletteRows("factory", { factory: true })[0]?.label, "Open the factory");
  const rows = paletteRows("", true);
  const at = rows.findIndex((row) => row.id === "factory");
  assert.ok(at > 0);
  const state = { query: "", active: at };
  const enter = paletteKey(state, "Enter", true);
  assert.equal(enter.kind, "run");
  if (enter.kind !== "run") throw new Error("expected run");
  assert.deepEqual(enter.action, { type: "factory" });
  assert.equal(paletteAnnouncement(rows, 0), `Add a note. 1 of ${rows.length}.`);
});

test("the best match comes first and the fixed order breaks ties", () => {
  for (const command of PALETTE_COMMANDS) {
    const first = filterPalette(command.label)[0];
    assert.equal(first?.id, command.id, command.label);
  }
  assert.equal(filterPalette("new job")[0]?.id, "later");
  assert.equal(filterPalette("new job", { otherComputer: true }).some((command) => command.id === "new-job"), true);
  assert.equal(filterPalette("new job").some((command) => command.id === "new-job"), false, "only where another computer runs jobs");
  assert.equal(filterPalette("work")[0]?.id, "work");
  assert.deepEqual(filterPalette("settings").map((command) => command.id), ["system-settings", "account", "system"]);
  assert.deepEqual(filterPalette("").map((command) => command.id), ["add-note", ...IDS]);
  assert.deepEqual(filterPalette("!!!"), []);
});

test("text that matches no command can be searched for or asked, and a question is asked first", () => {
  const rows = paletteRows("  budget   review ");
  assert.deepEqual(rows.map((row) => row.id), [PALETTE_SEARCH_ROW_ID, "ask"]);
  assert.deepEqual(rows[1]?.action, { type: "ask", query: "budget review" });
  for (const asked of ["what is stuck", "budget review?", "Draft a note to Sam", "the rent for the second workshop"]) assert.equal(paletteRows(asked)[0]?.id, "ask", asked);
  assert.deepEqual(paletteRows("work").map((row) => row.id).slice(-2), [PALETTE_SEARCH_ROW_ID, "ask"]);
  assert.deepEqual(rows[0], {
    id: PALETTE_SEARCH_ROW_ID,
    label: "Search your notes for 'budget review'",
    detail: PALETTE_SEARCH_DETAIL,
    action: { type: "search", query: "budget review" },
  });
  assert.equal(paletteSearchLabel("review"), "Search your notes for 'review'");
  const punctuation = paletteRows("!!!");
  assert.equal(punctuation.length, 2);
  assert.equal(punctuation[0]?.label, "Search your notes for '!!!'");
  assert.deepEqual(punctuation[0]?.action, { type: "search", query: "!!!" });
  assert.deepEqual(paletteRows("   ").map((row) => row.id), OPENED);
});

test("arrows move around the rows, Home and End jump, and Enter runs the active row", () => {
  const start = initialPaletteState();
  assert.deepEqual(start, { query: "", active: 0 });
  assert.equal(movePaletteActive(0, -1, PALETTE_COMMANDS.length), PALETTE_COMMANDS.length - 1);
  assert.equal(movePaletteActive(PALETTE_COMMANDS.length - 1, 1, PALETTE_COMMANDS.length), 0);
  assert.equal(clampPaletteActive(99, 3), 2);
  assert.equal(movePaletteActive(0, 1, 0), 0);

  const down = paletteKey(start, "ArrowDown");
  assert.equal(down.kind, "stay");
  if (down.kind !== "stay") throw new Error("expected stay");
  assert.equal(down.state.active, 1);
  const up = paletteKey(down.state, "ArrowUp");
  if (up.kind !== "stay") throw new Error("expected stay");
  assert.equal(up.state.active, 0);
  const end = paletteKey(start, "End");
  if (end.kind !== "stay") throw new Error("expected stay");
  assert.equal(end.state.active, OPENED.length - 1);
  const home = paletteKey(end.state, "Home");
  if (home.kind !== "stay") throw new Error("expected stay");
  assert.equal(home.state.active, 0);
  const enter = paletteKey(down.state, "Enter");
  assert.equal(enter.kind, "run");
  if (enter.kind !== "run") throw new Error("expected run");
  assert.equal(enter.row.id, "later");
  assert.deepEqual(enter.action, { type: "begin", what: "later" });
});

test("Enter on the search fallback runs the search, and Escape closes", () => {
  const state = changePaletteQuery({ query: "", active: 4 }, "nothing matches");
  assert.deepEqual(state, { query: "nothing matches", active: 0 });
  const enter = paletteKey(state, "Enter");
  assert.equal(enter.kind, "run");
  if (enter.kind !== "run") throw new Error("expected run");
  assert.equal(enter.row.id, PALETTE_SEARCH_ROW_ID);
  assert.equal(enter.row.label, "Search your notes for 'nothing matches'");
  assert.deepEqual(enter.action, { type: "search", query: "nothing matches" });
  assert.deepEqual(paletteKey(state, "Escape"), { kind: "close" });
  const ignored = paletteKey(state, "x");
  if (ignored.kind !== "stay") throw new Error("expected stay");
  assert.deepEqual(ignored.state, state);
});

test("the query is capped, reset to the first row, and safe for odd input", () => {
  const long = "word ".repeat(100);
  const changed = changePaletteQuery({ query: "today", active: 8 }, long);
  assert.equal(changed.query.length, PALETTE_QUERY_MAX);
  assert.equal(changed.active, 0);
  assert.deepEqual(changePaletteQuery({ query: "today", active: 2 }, 7 as unknown as string), { query: "", active: 0 });
  assert.deepEqual(changePaletteQuery({ query: "today", active: 2 }, null as unknown as string), { query: "", active: 0 });
  const rows = paletteRows("😀");
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.label, "Search your notes for '😀'");
  const announced = paletteAnnouncement(paletteRows(""), 0);
  assert.equal(announced, `Add a note. 1 of ${OPENED.length}.`);
  assert.equal(paletteAnnouncement([], 0), "");
});
