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

test("a literal white or black class is reported with the token to use instead", () => {
  const run = runTool({ "Literal.tsx": source(`    <div className="bg-white text-black border-black/50" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Literal\.tsx:3:.*bg-surface token/);
  assert.match(run.stdout, /Literal\.tsx:3:.*text-text token/);
  assert.match(run.stdout, /Literal\.tsx:3:.*border-border-strong token/);
  assert.match(run.stdout, /3 findings/);
});

test("a numbered grey from the palette is reported with the token to use instead", () => {
  const run = runTool({ "Grey.tsx": source(`    <div className="bg-gray-100 text-slate-500 border-zinc-300" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Grey\.tsx:3:.*bg-surface-hover token/);
  assert.match(run.stdout, /Grey\.tsx:3:.*text-text-secondary token/);
  assert.match(run.stdout, /Grey\.tsx:3:.*border-border token/);
  assert.match(run.stdout, /3 findings/);
});

test("a numbered colour from the palette is reported with its token", () => {
  const run = runTool({ "Palette.tsx": source(`    <div className="bg-blue-500 text-red-700 ring-emerald-400" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /bg-accent token/);
  assert.match(run.stdout, /text-danger token/);
  assert.match(run.stdout, /ring-ok token/);
  assert.match(run.stdout, /3 findings/);
});

test("a palette colour with a variant and opacity is reported", () => {
  const run = runTool({ "Variant.tsx": source(`    <div className="hover:bg-slate-900/80 dark:text-gray-300" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Variant\.tsx:3:.*bg-surface-raised token/);
  assert.match(run.stdout, /Variant\.tsx:3:.*text-text-tertiary token/);
  assert.match(run.stdout, /2 findings/);
});

test("theme colour classes with variants, opacity and important stay quiet", () => {
  const run = runTool({
    "Tokens.tsx": source(`    <div className="bg-canvas/85 hover:bg-surface-hover active:bg-surface-selected border-border-strong border-t-border-control text-text-secondary placeholder:text-text-tertiary focus:outline-accent ring-accent ring-offset-canvas shadow-menu shadow-sheet fill-ok stroke-danger bg-transparent border-transparent text-current bg-text-tertiary !bg-surface" />`),
  }, ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a typed arbitrary named colour is reported once with its token", () => {
  const run = runTool({ "TypedToken.tsx": source(`    <div className="bg-[color:red] border-[color:blue]" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /named colour red in a class; use the bg-danger token/);
  assert.match(run.stdout, /named colour blue in a class; use the border-accent token/);
  assert.match(run.stdout, /2 findings/);
});

test("a hex colour class reports the token to use instead", () => {
  const run = runTool({ "HexToken.tsx": source(`    <div className="bg-[#fff] text-[#000]" />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /HexToken\.tsx:3:.*raw colour #fff.*bg-surface token/);
  assert.match(run.stdout, /HexToken\.tsx:3:.*raw colour #000.*text-text token/);
  assert.match(run.stdout, /2 findings/);
});
