// The desk: the side bar's lists, and when the AI stands beside a page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answeredSince, besideOpen, besideTitle, dayPages, iconCount, sideChats, sideProjects } from "../src/desk-model.ts";

test("the conversation beside a page is as the owner left it, and open from the start only where there is much room", () => {
  assert.equal(besideOpen(null, true, true), true);
  assert.equal(besideOpen(null, true, false), false, "an empty AGNTI has nothing to ask about yet");
  assert.equal(besideOpen("auto", true, false), true, "the next page does not wait for the projects");
  assert.equal(besideOpen("auto", false, true), false);
  assert.equal(besideOpen(null, false, true), false);
  assert.equal(besideOpen("open", false, false), true);
  assert.equal(besideOpen("closed", true, true), false);
  assert.equal(besideOpen("something else", false, true), false);
  assert.notEqual(besideTitle(true), besideTitle(false));
});

test("the side bar keeps every project in one place, whatever needs the owner, and says how many it leaves out", () => {
  const projects = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, name: `Project ${String.fromCharCode(65 + i)}`, life: i === 0 ? "personal" as const : "work" as const }));
  const { rows, more } = sideProjects(projects, null);
  assert.equal(rows.length, 12);
  assert.equal(more, 3);
  assert.equal(rows[0]?.name, "Project B");
  assert.ok(rows.every((row) => row.needs === false));
  const few = sideProjects(projects.slice(0, 3), null);
  assert.deepEqual(few.rows.map((row) => row.name), ["Project B", "Project C", "Project A"]);
  assert.equal(few.more, 0);
});

test("the side bar shows the last conversations and no more than fit", () => {
  const chats = Array.from({ length: 12 }, (_, i) => ({ id: String(i), title: `Talk ${i}` }));
  assert.deepEqual(sideChats(chats as never).map((chat) => chat.id), ["0", "1", "2", "3", "4", "5", "6", "7"]);
});

test("the calendar and the mail have a place of their own in the side bar", () => {
  assert.deepEqual(dayPages("mail").map((page) => [page.label, page.current]), [["Calendar", false], ["Mail", true]]);
  assert.ok(dayPages(null).every((page) => page.current === false));
});

test("the icon in the Dock counts what waits on Today and on Work, and a phone's icon never does", () => {
  assert.equal(iconCount({ today: 2, work: 1 }, true), 3);
  assert.equal(iconCount({ today: null, work: 1 }, true), 1);
  assert.equal(iconCount({ today: 2, work: 1 }, false), 0);
  assert.equal(iconCount(null, true), 0);
});

test("a conversation whose answer came while the owner looked elsewhere is marked until it is opened", () => {
  const chat = (id: string, writing = false) => ({ id, title: id, ...(writing ? { writing } : {}) }) as never;
  const none: ReadonlySet<string> = new Set();
  assert.deepEqual([...answeredSince(new Set(["a", "b"]), none, [chat("a"), chat("b", true)], null)], ["a"], "b is still being written");
  assert.deepEqual([...answeredSince(new Set(["a"]), none, [chat("a")], "a")], [], "it is open");
  assert.deepEqual([...answeredSince(none, new Set(["a", "gone"]), [chat("a"), chat("b")], "b")], ["a"], "the mark stays, and goes with its conversation");
});
