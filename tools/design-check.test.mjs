// Tests for the design-system check: one rule at a time, in small files in the temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./design-check.mjs", import.meta.url));

function runTool(files, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-design-check-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const run = spawnSync(process.execPath, [TOOL, "--src", dir, ...extra], { encoding: "utf8" });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const source = (body) => `export function Sample({ onAct, label }: { onAct: () => void; label: string }) {\n  return (\n${body}\n  );\n}\n`;

test("a clean file has no findings and exits 0", () => {
  const run = runTool({ "Clean.tsx": source(`    <div className="flex gap-2 rounded-card border border-border bg-surface p-4">
      <button type="button" onClick={onAct}>Save</button>
      <a href="/work" onClick={onAct}>Work</a>
      <input aria-label="Name" onChange={onAct} />
      <Button onClick={onAct}>Open</Button>
      <img src="/a.png" alt="A small picture" />
      <span className="text-text-secondary">{label}</span>
    </div>`) }, ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a hex colour in a class is reported", () => {
  const run = runTool({ "Hex.tsx": source(`    <div className="bg-[#ff0000]" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Hex\.tsx:3:/);
  assert.match(run.stdout, /#ff0000/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a named CSS colour in a class is reported", () => {
  const run = runTool({ "Named.tsx": source(`    <div className="text-red-500 hover:bg-white" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Named\.tsx:3:/);
  assert.match(run.stdout, /named colour red/);
  assert.match(run.stdout, /named colour white/);
  assert.match(run.stdout, /2 findings/);
});

test("a named CSS colour in a style is reported", () => {
  const run = runTool({ "StyleNamed.tsx": source(`    <div style={{ borderColor: "navy" }} />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /StyleNamed\.tsx:3:/);
  assert.match(run.stdout, /named colour navy/);
});

test("a hex colour in a style is reported", () => {
  const run = runTool({ "StyleHex.tsx": source(`    <div style={{ color: "#0a0a0a" }} />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /StyleHex\.tsx:3:/);
  assert.match(run.stdout, /#0a0a0a/);
});

test("an arbitrary px value in brackets is reported", () => {
  const run = runTool({ "Px.tsx": source(`    <span className="text-[13px]" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Px\.tsx:3:/);
  assert.match(run.stdout, /\[13px\]/);
  assert.match(run.stdout, /1 finding\b/);
});

test("arbitrary rem, em and percent values are reported", () => {
  const run = runTool({ "Units.tsx": source(`    <div className="w-[50%] gap-[1.5rem] tracking-[0.2em]" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /\[50%\]/);
  assert.match(run.stdout, /\[1\.5rem\]/);
  assert.match(run.stdout, /\[0\.2em\]/);
  assert.match(run.stdout, /3 findings/);
});

test("an inline style={{ is reported", () => {
  const run = runTool({ "Inline.tsx": source(`    <div style={{ gap: 4 }} />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Inline\.tsx:3:/);
  assert.match(run.stdout, /inline style/);
  assert.match(run.stdout, /1 finding\b/);
});

test("onClick on a non-control element is reported", () => {
  const run = runTool({ "Click.tsx": source(`    <div onClick={onAct}>Open</div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Click\.tsx:3:/);
  assert.match(run.stdout, /onClick on <div>/);
  assert.match(run.stdout, /1 finding\b/);
});

test("onClick on a button, a, input or design-system component is allowed", () => {
  const run = runTool({ "Allowed.tsx": source(`    <div>
      <button type="button" onClick={onAct}>Go</button>
      <a href="/go" onClick={onAct}>Go</a>
      <input onClick={onAct} aria-label="Pick" />
      <IconButton icon={X} label="Close" onClick={onAct} />
      <Card onClick={onAct}>Open</Card>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an img with no alt is reported", () => {
  const run = runTool({ "Img.tsx": source(`    <img src="/photo.png" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Img\.tsx:3:/);
  assert.match(run.stdout, /<img> has no alt/);
});

test("an img with an alt is allowed, even an empty decorative one", () => {
  const run = runTool({ "ImgOk.tsx": source(`    <div>
      <img src="/photo.png" alt="A photo" />
      <img src="/dot.png" alt="" />
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a button with neither text nor aria-label is reported", () => {
  const run = runTool({ "ButtonBad.tsx": source(`    <button type="button" onClick={onAct}><Icon aria-hidden /></button>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /ButtonBad\.tsx:3:/);
  assert.match(run.stdout, /<button> has neither text nor aria-label/);
});

test("a button with text or aria-label is allowed", () => {
  const run = runTool({ "ButtonOk.tsx": source(`    <div>
      <button type="button" onClick={onAct}>Save</button>
      <button type="button" onClick={onAct} aria-label="Save changes"><Icon aria-hidden /></button>
      <button type="button" onClick={onAct}>{label}</button>
      <button type="button" onClick={onAct}><span>Send</span></button>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("--strict makes a warning fail while plain mode exits 0", () => {
  const file = source(`    <div style={shared} />`);
  const plain = runTool({ "Warn.tsx": file });
  assert.equal(plain.status, 0, plain.stderr + plain.stdout);
  assert.match(plain.stdout, /Warn\.tsx:3:/);
  assert.match(plain.stdout, /\(warning\)/);
  assert.match(plain.stdout, /1 finding\b/);
  const strict = runTool({ "Warn.tsx": file }, ["--strict"]);
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /\(warning\)/);
});

test("several findings each get their own line and the count adds up", () => {
  const text = [
    "export function Many() {",
    "  return (",
    "    <div>",
    "      <div onClick={() => {}} className=\"w-[10px]\">One</div>",
    "      <img src=\"/a.png\" />",
    "    </div>",
    "  );",
    "}",
    "",
  ].join("\n");
  const run = runTool({ "Many.tsx": text }, ["--strict"]);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Many\.tsx:4:.*\[10px\]/);
  assert.match(run.stdout, /Many\.tsx:4:.*onClick on <div>/);
  assert.match(run.stdout, /Many\.tsx:5:.*<img> has no alt/);
  assert.match(run.stdout, /3 findings/);
});
