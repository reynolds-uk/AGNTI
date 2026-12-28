// A desk shows the page and one side panel, or two from 1600 px; the newest take the room and the rest wait.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TWO_PANELS_QUERY, columnsShown, panelInFront, panelOrder } from "../src/panel-room-model.ts";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const alone = (panel: string) => panel;

test("panels keep the order they opened in, wherever they are drawn, and closed ones leave it", () => {
  assert.deepEqual(panelOrder([], ["job"]), ["job"]);
  assert.deepEqual(panelOrder(["job"], ["new job", "job"]), ["job", "new job"]);
  assert.deepEqual(panelOrder(["job", "note", "new job"], ["new job", "job"]), ["job", "new job"]);
});

test("the newest panel takes the place of the one before it, and closing it brings that one back", () => {
  let order = panelOrder([], ["job"]);
  order = panelOrder(order, ["job", "note"]);
  assert.deepEqual(columnsShown(order, alone, 1), ["note"]);
  assert.deepEqual(columnsShown(order, alone, 2), ["note", "job"]);
  order = panelOrder(order, ["job"]);
  assert.deepEqual(columnsShown(order, alone, 1), ["job"]);
});

test("a panel asked for again comes to the front, and one that is not open changes nothing", () => {
  assert.deepEqual(panelInFront(["job", "note"], "job"), ["note", "job"]);
  assert.deepEqual(panelInFront(["job", "note"], "search"), ["job", "note"]);
});

test("a panel inside another shares its column, so the outer one is never put away under it", () => {
  const column = (panel: string) => panel === "correct" ? "note" : panel;
  assert.deepEqual(columnsShown(["job", "note", "correct"], column, 1), ["note"]);
  assert.deepEqual(columnsShown(["job", "note", "correct"], column, 2), ["note", "job"]);
});

test("one panel is always shown and none is shown when none is open", () => {
  assert.deepEqual(columnsShown(["job"], alone, 0), ["job"]);
  assert.deepEqual(columnsShown([], alone, 2), []);
});

test("a second panel needs a window that leaves the page as wide as the narrowest desk does beside one", () => {
  const px = (name: string) => Number(new RegExp(`--spacing-${name}: (\\d+)px`).exec(source("tokens.css"))?.[1]);
  const panel = px("detail-pane");
  const narrowest = 1024 - px("side-bar-rail") - panel;
  const wide = Number(/min-width: (\d+)rem/.exec(TWO_PANELS_QUERY)?.[1]) * 16;
  assert.equal(wide - px("side-bar") - 2 * panel, narrowest);
});

test("the watcher knows a panel by the width token that every sheet on a desk has", () => {
  assert.match(source("panel-room.ts"), /const PANEL = "aside\.w-detail-pane";/);
  assert.match(source("overlays.tsx"), /<aside ref=\{asideRef\} aria-label=\{title\} className=\{cx\(\s*"[^"]*\bw-detail-pane\b/);
  assert.match(source("App.tsx"), /\n  usePanelRoom\(\);/);
  assert.match(source("gallery/index.tsx"), /\n  usePanelRoom\(\);/);
});

test("a put-away panel is hidden, never closed, and gives back its scroll and focus", () => {
  const room = source("panel-room.ts");
  assert.match(room, /panel\.hidden = true;/);
  assert.match(room, /part\.scrollTop = top;/);
  assert.match(room, /place\.focus\.focus\(\{ preventScroll: true \}\)/);
});

test("what opens a panel shows it again when it is open but put away", () => {
  assert.match(source("item-reader.tsx"), /frontPanel\("item"\)/);
  assert.match(source("item-reader.tsx"), /data-panel="item"/);
  assert.match(source("screens/Work.tsx"), /setSelectedId\(id\); frontPanel\("job"\);/);
  assert.match(source("project-page.tsx"), /frontPanel\("job"\)/);
  assert.match(source("job-detail.tsx"), /data-panel="job"/);
  assert.match(source("schedule-sheet.tsx"), /data-panel="schedule"/);
  for (const name of ["New job", "Account", "Find in your record", "Keyboard shortcuts"]) {
    assert.ok(source("App.tsx").includes(`frontPanel("${name}")`), name);
  }
});

// Fault: on a desk the schedule sheets and Rename opened inside the page, under what they belong to.
test("Work's schedule sheets and a project's Rename open beside the page", () => {
  assert.match(source("screens/Work.tsx"), /<SchedulesSection beside=\{beside\} \/>/);
  assert.match(source("schedules.tsx"), /desk && beside \? createPortal\(sheets, beside\) : sheets/);
  const page = source("project-page.tsx");
  assert.ok(page.indexOf("<ProjectRenameSheet") > page.lastIndexOf("</Page>"));
});

test("every side panel on a desk opens beside the page, and one opened inside another covers it", () => {
  const overlays = source("overlays.tsx");
  assert.match(overlays, /placeRef\.current = inPanel \? null : deskPanels\(\);/);
  assert.match(overlays, /placeRef\.current \? createPortal\(panel, placeRef\.current\) : panel;/);
  assert.match(overlays, /inPanel \? "absolute -left-px top-0 z-10 min-h-full" : "sticky top-top-bar self-start"/);
  assert.match(source("App.tsx"), /<div id=\{DESK_PANELS_ID\} className="contents" \/>/);
});

test("a panel's buttons sit one above the other, so two full-width buttons both stay in view", () => {
  const overlays = source("overlays.tsx");
  assert.match(overlays, /<div className="flex flex-col gap-2 border-t border-border p-4">\{footer\}<\/div>/);
  assert.doesNotMatch(overlays, /justify-end gap-2 border-t/);
});
