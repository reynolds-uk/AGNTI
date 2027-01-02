// "Your notes", "Settings" and "Mail and calendars" under System: what the server says is read with care, and said in plain words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appConfig, copiesLine, diskLine, freeWords, parseApps, parseCopies, readsLine } from "../src/own-notes-model.ts";
import type { CopiesView } from "../src/own-notes-model.ts";
import { choiceOf, noticeSwitches } from "../src/settings-page-model.ts";
import { accountsOf } from "../src/mail-model.ts";
import type { MailboxRow } from "../src/mail-model.ts";
import type { CalendarRow } from "../src/calendar-model.ts";
import { captureSummary } from "../src/capture-model.ts";
import type { SystemView } from "../src/system-model.ts";

const NOW = new Date(2027, 0, 5, 10, 0), AT = new Date(2027, 0, 5, 4, 2).toISOString();
const other = (o: Partial<CopiesView["other"]> = {}): CopiesView["other"] => ({ disk: "/Volumes/Garden", name: "Garden", here: true, lastAt: AT, problem: null, copies: 2, ...o });

test("a reply about the copies or the other apps that makes no sense is none", () => {
  for (const bad of [null, 3, [], {}, { other: {} }, { on: "yes", offers: "all", path: "/mcp" }, { on: true, offers: "everything", path: "/mcp" }, { on: true, offers: "all", path: "https://evil.example" }]) assert.deepEqual([parseCopies(bad), parseApps(bad)], [null, null], JSON.stringify(bad));
  const c = parseCopies({ lastAt: "never", copies: -1, other: { disk: 7, here: "yes" }, disks: [{ path: "/a", name: "A" }, { path: "/b" }, null] })!;
  assert.deepEqual(c, { lastAt: null, copies: 0, other: { disk: null, name: null, here: false, lastAt: null, problem: null, copies: 0 }, disks: [{ path: "/a", name: "A", free: 0 }] });
  assert.deepEqual(parseApps({ on: true, offers: "all", path: "/mcp", readsToday: 2.5, lastReadAt: "x", key: "k" }), { on: true, reason: null, offers: "all", path: "/mcp", readsToday: 0, lastReadAt: null, byFile: false, key: "k" });
});

test("when the last copy was made, and why there is none on the other disk, is said in a line", () => {
  assert.deepEqual([copiesLine({ lastAt: null, copies: 0 }, NOW), copiesLine({ lastAt: AT, copies: 1 }, NOW), copiesLine({ lastAt: AT, copies: 7 }, NOW)],
    ["None yet. The first is made tonight.", "The last one was made today at 04:02. 1 copy is kept.", "The last one was made today at 04:02. 7 copies are kept."]);
  assert.deepEqual(diskLine(other(), NOW), { words: "The last copy there was made today at 04:02.", bad: false });
  assert.deepEqual(diskLine(other({ lastAt: null }), NOW), { words: "The first copy is made tonight.", bad: false });
  assert.match(diskLine(other({ here: false }), NOW).words, /isn't connected now.*goes on when it is back/);
  assert.deepEqual(diskLine(other({ problem: "There is not enough room on that disk." }), NOW), { words: "There is not enough room on that disk. The last copy there was made today at 04:02.", bad: true });
  assert.deepEqual([412e9, 3.96e12, 134e6].map(freeWords), ["412 GB free", "4.0 TB free", "134 MB free"]);
  assert.deepEqual([readsLine({ readsToday: 0, lastReadAt: null }, NOW), readsLine({ readsToday: 1, lastReadAt: AT }, NOW)], ["Nothing has read them yet.", "1 read today. The last time was today at 04:02."]);
});

test("what is copied for another app is whole and can be read by it", () => {
  const made = JSON.parse(appConfig("https://agnti.example/mcp", "agnti_x")) as { mcpServers: { agnti: { type: string; url: string; headers: Record<string, string> } } };
  assert.deepEqual(made.mcpServers.agnti, { type: "http", url: "https://agnti.example/mcp", headers: { Authorization: "Bearer agnti_x" } });
});

const settings = (values: Record<string, string | null>): Pick<SystemView, "groups"> => ({ groups: [{ group: "notices", title: "N", settings: Object.entries(values).map(([name, value]) => ({ name, setting: { name, value, default: "true" } })) }] as unknown as SystemView["groups"] });

test("only the notices about what is here are offered, and one set by hand to something else says what it is", () => {
  const view = settings({ AGNTI_NOTICE_JOB_FINISHED: null, AGNTI_NOTICE_BRIEF: "false", AGNTI_NOTICE_FACTORY: null, AGNTI_NOTICE_APPROVAL: null, AGNTI_CONTEXT_WORDS: "900", AGNTI_MODEL_MAX_TOKENS: "2000" });
  assert.deepEqual(noticeSwitches(view, { factory: false, workshop: false }).map((s) => [s.name, s.on]), [["AGNTI_NOTICE_JOB_FINISHED", true], ["AGNTI_NOTICE_BRIEF", false]]);
  assert.equal(noticeSwitches(view, { factory: true, workshop: true }).length, 4);
  assert.deepEqual([choiceOf(view, "length")?.value, choiceOf(view, "length")?.own, choiceOf(view, "notes")?.value, choiceOf(view, "notes")?.own, choiceOf(view, "quiet")], ["2000", null, null, "900", null]);
});

test("each account stands with its own calendars, and the rest apart", () => {
  const box = (id: string) => ({ id }) as MailboxRow, cal = (id: string, of: string | null) => ({ id, box: of }) as CalendarRow;
  const { accounts, apart } = accountsOf([box("a"), box("b")], [cal("1", "a"), cal("2", null), cal("3", "a"), cal("4", "gone")]);
  assert.deepEqual([accounts.map((x) => x.its.map((c) => c.id)), apart.map((c) => c.id)], [[["1", "3"], []], ["2", "4"]]);
});

test("what a note will be is said in one line", () => {
  assert.deepEqual([captureSummary({ kind: "note", projectName: "" }), captureSummary({ kind: "decision", projectName: " Garden room " })], ["A note, in no project", "A decision, in Garden room"]);
});
