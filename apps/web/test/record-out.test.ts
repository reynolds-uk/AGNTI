// The Status page's block on taking everything out: its words, its steps, how the file is handed over, and the command beside it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as M from "../src/record-out-model.ts";
import { saveFile } from "../src/record-out-save.ts";
import type { Place } from "../src/record-out-save.ts";
import { states } from "../src/gallery/system-data.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function firstCodeBlock(section: string): string {
  const match = /```[^\n]*\n([^\n]+)\n```/.exec(section);
  if (!match || match[1] === undefined) throw new Error("missing code block");
  return match[1];
}

const out = (size: number, holds: M.Holds | null): M.TakenOut => ({ file: new Blob([new Uint8Array(size)]), name: "agnti-2027-01-03.zip", holds });

test("the block says what is in the file and what is not", () => {
  for (const what of ["projects", "notes", "decisions", "promises", "conversations"]) assert.ok(M.RECORD_OUT_IN.includes(what), what);
  for (const what of ["keys", "calendars", "mail"]) assert.ok(M.RECORD_OUT_NOT_IN.includes(what), what);
  assert.match(M.RECORD_OUT_CLOSED_OFF, /leaves out your confidential notes/);
  assert.match(M.RECORD_OUT_CLOSED_ON, /holds your confidential notes too/);
  assert.equal(M.RECORD_OUT_DOCS_HREF, "https://agnti.ai/docs/export");
});

test("every step has its own plain line", () => {
  const MB = 1024 * 1024;
  assert.equal(M.recordOutLine({ is: "rest" }), null);
  assert.match(M.recordOutLine({ is: "making" })!, /^Making the file/);
  assert.match(M.recordOutLine({ is: "coming", got: 10, all: 2 * MB })!, /^Making the file/, "a small one is not counted");
  assert.equal(M.recordOutLine({ is: "coming", got: 3.9 * MB, all: 12 * MB }), "Fetching it to this device: 3 of 12 MB.");
  assert.equal(M.recordOutLine({ is: "ready", out: out(2048, { notes: 1, chats: 0, leftOut: 0 }), closed: false }),
    "agnti-2027-01-03.zip is ready. Press Save the file, then choose Save to Files.");
  assert.match(M.recordOutLine({ is: "ready", out: out(1, null), closed: true })!, /is not saved yet/);
  assert.equal(M.recordOutLine({ is: "done", out: out(1.5 * MB, { notes: 1204, chats: 12, leftOut: 3 }), shared: false }),
    "Done. Look for agnti-2027-01-03.zip in your downloads. 1.5 MB, with 1,204 notes and 12 conversations. 3 confidential notes were left out.");
  assert.match(M.recordOutLine({ is: "done", out: out(1, { notes: 2, chats: 1, leftOut: 1 }), shared: true })!, /is where you put it\. 1 KB, with 2 notes and 1 conversation\. 1 confidential note was left out\.$/);
  assert.equal(M.recordOutLine({ is: "failed", words: "No room." }), "No room.");
});

test("what the server says of the file is read with care", () => {
  assert.deepEqual(M.parseHolds('{"notes":3,"chats":0,"leftOut":1}'), { notes: 3, chats: 0, leftOut: 1 });
  for (const odd of [null, "", "null", "[]", "{}", '{"notes":"3","chats":0,"leftOut":1}', '{"notes":-1,"chats":0,"leftOut":1}']) assert.equal(M.parseHolds(odd), null, String(odd));
});

test("a browser saves from a link, and an app on an iPhone's Home Screen gives the file to the phone's sheet", async () => {
  const fail = (name: string) => async () => { throw Object.assign(new Error("x"), { name }); };
  const cases: [string, Place, string, number][] = [
    ["a browser", {}, "saved", 1],
    ["a browser that could share", { canShare: () => true, share: async () => {} }, "saved", 1],
    ["the Home Screen", { standalone: true, canShare: () => true, share: async () => {} }, "shared", 0],
    ["the press is too long ago", { standalone: true, canShare: () => true, share: fail("NotAllowedError") }, "press", 0],
    ["the sheet was closed", { standalone: true, canShare: () => true, share: fail("AbortError") }, "closed", 0],
    ["the sheet did not open", { standalone: true, canShare: () => true, share: fail("DataError") }, "saved", 1],
    ["an old iPhone that shares no files", { standalone: true, canShare: () => false, share: async () => {} }, "saved", 1],
    ["an older one that can't say", { standalone: true, share: async () => {} }, "saved", 1],
  ];
  for (const [name, place, how, links] of cases) {
    const linked: File[] = [];
    assert.equal(await saveFile(new Blob(["PK"]), "agnti-2027-01-03.zip", place, (f) => linked.push(f)), how, name);
    assert.equal(linked.length, links, name);
    for (const f of linked) { assert.equal(f.name, "agnti-2027-01-03.zip"); assert.equal(f.type, "application/zip"); }
  }
});

test("the command shown is the command in the export docs page, word for word", () => {
  const docs = read("../../../docs/site/src/content/docs/run/export.md");
  const section = docs.slice(docs.indexOf("## The command"));
  assert.ok(section.length > 0, "export docs must have The command section");
  assert.equal(M.RECORD_OUT_COMMAND, firstCodeBlock(section));
});

test("the command shown keeps the export command's own usage and confidential words", () => {
  const cli = read("../../../apps/server/src/record/export-all-cli.ts");
  const usage = /const USAGE =\s*"([^"]+)"/.exec(cli);
  assert.ok(usage && usage[1] !== undefined, "export-all-cli.ts must declare its usage line");
  assert.ok(usage[1].startsWith("usage: "));
  assert.ok(M.RECORD_OUT_COMMAND.endsWith(usage[1].slice("usage: ".length)), "the block's command must end with the CLI's own usage");
  assert.match(M.RECORD_OUT_CONFIDENTIAL, /left out, unless/);
});

test("nothing is asked of the server until the button is pressed, and leaving the page ends it", () => {
  const block = read("../src/record-out.tsx");
  assert.equal(block.match(/api\.takeOut\(/g)?.length, 1);
  assert.match(block, /useEffect\(\(\) => \(\) => running\.current\?\.abort\(\), \[\]\)/);
  assert.match(block, /useState\(false\)/, "confidential notes are left out unless the owner says so");
  assert.match(block, /<details[\s\S]*RECORD_OUT_COMMAND_TITLE[\s\S]*<code[^>]*>\{M\.RECORD_OUT_COMMAND\}<\/code>/, "the command is folded away");
});

test("the Status page ends with the block and the gallery's Status state shows it", () => {
  const system = read("../src/system.tsx");
  const healthStart = system.indexOf('{section === "health" &&');
  assert.ok(healthStart >= 0, "the Status page branch must exist");
  const health = system.slice(healthStart, system.indexOf('{section === "workers"', healthStart));
  const diagnostics = health.indexOf("<Diagnostics />");
  assert.ok(diagnostics >= 0, "the Status page keeps Copy diagnostics");
  assert.ok(health.indexOf("<RecordOutBlock />") > diagnostics, "the record-out block comes after everything else on Status");
  const status = states.find((state) => state.state === "Status");
  assert.ok(status, "the gallery has a Status state");
  assert.equal(status.section, "health");
});
