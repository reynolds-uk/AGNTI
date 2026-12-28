// The Status page's quiet block on taking the record out, kept in step with the export docs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RECORD_OUT_COMMAND,
  RECORD_OUT_CONFIDENTIAL,
  RECORD_OUT_DOCS_HREF,
  RECORD_OUT_DOCS_LABEL,
  RECORD_OUT_LEAD,
  RECORD_OUT_TITLE,
} from "../src/record-out-model.ts";
import { states } from "../src/gallery/system-data.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function firstCodeBlock(section: string): string {
  const match = /```[^\n]*\n([^\n]+)\n```/.exec(section);
  if (!match || match[1] === undefined) throw new Error("missing code block");
  return match[1];
}

test("the block says plainly what the command does and leaves the running to the person", () => {
  assert.equal(RECORD_OUT_TITLE, "Your record is yours to take");
  assert.match(RECORD_OUT_LEAD, /plain files, or as notes\./);
  assert.match(RECORD_OUT_LEAD, /machine that holds the record\./);
  assert.equal(RECORD_OUT_LEAD.split(/[.!?](?:\s|$)/).filter((part) => part.trim() !== "").length, 2);
  assert.match(RECORD_OUT_CONFIDENTIAL, /Confidential items are left out/);
  assert.match(RECORD_OUT_CONFIDENTIAL, /--include-confidential/);
  assert.equal(RECORD_OUT_DOCS_HREF, "/run/export/");
  assert.ok(RECORD_OUT_DOCS_LABEL.trim().length > 0);
});

test("the command shown is the command in the export docs page, word for word", () => {
  const docs = read("../../../docs/site/src/content/docs/run/export.md");
  const section = docs.slice(docs.indexOf("## The command"));
  assert.ok(section.length > 0, "export docs must have The command section");
  assert.equal(RECORD_OUT_COMMAND, firstCodeBlock(section));
});

test("the command shown keeps the export command's own usage and confidential words", () => {
  const cli = read("../../../apps/server/src/record/export-all-cli.ts");
  const usage = /const USAGE =\s*"([^"]+)"/.exec(cli);
  assert.ok(usage && usage[1] !== undefined, "export-all-cli.ts must declare its usage line");
  assert.ok(usage[1].startsWith("usage: "));
  assert.ok(
    RECORD_OUT_COMMAND.endsWith(usage[1].slice("usage: ".length)),
    "the block's command must end with the CLI's own usage",
  );
  assert.match(RECORD_OUT_CONFIDENTIAL, /unless the command asks for them/);
});

test("the block makes no request to the server", () => {
  const model = read("../src/record-out-model.ts");
  assert.doesNotMatch(model, /\bfetch\s*\(/);
  assert.doesNotMatch(model, /\/api\//);
  assert.doesNotMatch(model, /system-api|useEffect|useState/);
});

test("the Status page ends with the block and the gallery's Status state shows it", () => {
  const system = read("../src/system.tsx");
  const healthStart = system.indexOf('{section === "health" &&');
  assert.ok(healthStart >= 0, "the Status page branch must exist");
  const healthEnd = system.indexOf('{section === "workers"', healthStart);
  const health = system.slice(healthStart, healthEnd);
  const diagnostics = health.indexOf("<Diagnostics />");
  const recordOut = health.indexOf("<RecordOutBlock />");
  assert.ok(diagnostics >= 0, "the Status page keeps Copy diagnostics");
  assert.ok(recordOut > diagnostics, "the record-out block comes after everything else on Status");
  assert.match(system, /function RecordOutBlock\(\)/);
  assert.match(system, /<SectionHeader title=\{RECORD_OUT_TITLE\} \/>/);
  assert.match(system, /<code[^>]*>\{RECORD_OUT_COMMAND\}<\/code>/);
  assert.match(system, /copyLabel\(state\)/);
  assert.match(system, /<a href=\{RECORD_OUT_DOCS_HREF\}/);

  const status = states.find((state) => state.state === "Status");
  assert.ok(status, "the gallery has a Status state");
  assert.equal(status.section, "health");
  assert.ok("GET /api/system" in status.replies);
});
