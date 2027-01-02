// System's pages, the sentence over them, and what needs a look.
import test from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_BACK_LABEL, SYSTEM_PAGES, SYSTEM_SECTION_TITLES, systemHub, systemSection, systemSectionHref, systemSectionTitle, systemWorkersLine } from "../src/system-hub-model.ts";
import { runningView } from "../src/system-parts-model.ts";
import type { StatusTone, SystemWorkerView } from "../src/system-model.ts";

const worker = (key: string, name: string, tone: StatusTone): SystemWorkerView => ({ key, name, kinds: [], kindsWords: "", value: tone === "attention" ? "not reachable" : "reachable", tone, checkedAt: null });
const part = (key: string, title: string, state: string, line = "A line") => ({ key, title, state, line });

test("System has four pages beside the first, and a fifth only for whoever has a second computer", () => {
  assert.deepEqual(SYSTEM_PAGES.map((p) => SYSTEM_SECTION_TITLES[p]), ["Your AIs", "Mail and calendars", "Your notes", "Settings"]);
  assert.deepEqual([systemSectionTitle("overview"), systemSectionTitle("workers"), SYSTEM_BACK_LABEL], ["System", "Workers", "System"]);
});

test("an address names one page, those of earlier versions still lead somewhere, and anything else is the first", () => {
  for (const p of [...SYSTEM_PAGES, "workers" as const]) { assert.equal(systemSection(systemSectionHref(p).slice("/system".length)), p); assert.equal(systemSection(`?section=${p}`), p); }
  assert.equal(systemSectionHref("overview"), "/system");
  for (const [was, now] of [["calendars", "accounts"], ["mail", "accounts"], ["apps", "notes"], ["health", "overview"], ["parts", "overview"], ["setup", "overview"]]) assert.equal(systemSection(`?show=${was}`), now, was);
  for (const odd of ["", "?show=", "?show=nothing", "?show=constructor", "?other=ais", 7 as unknown as string]) assert.equal(systemSection(odd), "overview", String(odd));
});

test("what is off is no fault, and everything that is one is named once with the page it is seen to on", () => {
  const calm = systemHub({ running: runningView([part("app", "Your notes", "on"), part("notices", "Notices", "off")]), workers: [worker("a", "Desk", "good"), worker("b", "Shed", "unknown")] });
  assert.deepEqual(calm, { sentence: "Everything is working.", needs: [] });
  const one = systemHub({ running: runningView([part("backups", "Backups", "trouble", "None for 5 days")]), workers: [] });
  assert.deepEqual(one, { sentence: "1 thing needs a look.", needs: [{ key: "backups", title: "Backups", line: "None for 5 days", door: "notes" }] });
  const two = systemHub({ running: runningView([part("meetings", "Meetings into words", "trouble")]), workers: [worker("b", "Shed", "attention")] });
  assert.deepEqual([two.sentence, two.needs.map((n) => [n.title, n.door])], ["2 things need a look.", [["Meetings into words", null], ["Shed", "workers"]]]);
});

test("the Workers page says how many are connected and how many can't be reached", () => {
  assert.deepEqual([systemWorkersLine([]), systemWorkersLine([worker("a", "A", "good")]), systemWorkersLine([worker("a", "A", "good"), worker("b", "B", "attention")])], ["None connected.", "1 connected.", "2 connected, 1 not reachable."]);
});
