// Edge tests for the design-system check: unusual ways to break a rule, and the
// things that must pass quietly. Each test uses only a temp folder and removes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./design-check.mjs", import.meta.url));

function runTool(files, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-design-edge-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    const started = Date.now();
    const run = spawnSync(process.execPath, [TOOL, "--src", dir, ...extra], { encoding: "utf8", timeout: 15000 });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, elapsedMs: Date.now() - started };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const source = (body) => `export function Sample({ onAct, shared, active }: { onAct: () => void; shared: object; active: boolean }) {\n  return (\n${body}\n  );\n}\n`;

test("an upper case hex colour in a class is reported", () => {
  const run = runTool({ "Upper.tsx": source(`    <div className="bg-[#FF00AA]" />`) });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Upper\.tsx:3:.*#FF00AA/);
});

test("a three digit hex colour in a style is reported", () => {
  const run = runTool({ "Three.tsx": source(`    <div style={{ borderColor: "#F0A" }} />`) });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Three\.tsx:3:.*#F0A/);
});

test("a hex colour inside a template string is reported, including in an interpolation choice", () => {
  const run = runTool({
    "Template.tsx": source("    <div className={`flex ${active ? \"bg-[#ABC]\" : \"text-[#F0F]\"}`} />"),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Template\.tsx:3:.*#ABC/);
  assert.match(run.stdout, /Template\.tsx:3:.*#F0F/);
});

test("an arbitrary value with a decimal and mixed case unit is reported", () => {
  const run = runTool({ "Decimal.tsx": source(`    <div className="p-[13.5PX] gap-[.25rem] w-[62.5%]" />`) });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Decimal\.tsx:3:.*\[13\.5PX\]/);
  assert.match(run.stdout, /Decimal\.tsx:3:.*\[\.25rem\]/);
  assert.match(run.stdout, /Decimal\.tsx:3:.*\[62\.5%\]/);
  assert.match(run.stdout, /3 findings/);
});

test("a style object passed through a variable is reported as an inline style warning", () => {
  const run = runTool({ "Shared.tsx": source(`    <div style={shared} />`) }, ["--strict"]);
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Shared\.tsx:3:.*inline style not using a literal style object/);
  assert.match(run.stdout, /\(warning\)/);
});

// Fault: a named colour after a variant and the ! important marker was missed (hover:!bg-white).
test("a named colour with an important marker after a variant is reported", () => {
  const run = runTool({
    "Important.tsx": source(`    <div className="hover:!bg-white dark:hover:!text-red-500/50" />`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Important\.tsx:3:.*named colour white/);
  assert.match(run.stdout, /Important\.tsx:3:.*named colour red/);
  assert.match(run.stdout, /2 findings/);
});

// Fault: a named colour inside a typed arbitrary value such as bg-[color:red] was missed.
test("a named colour inside a typed arbitrary value is reported", () => {
  const run = runTool({ "Typed.tsx": source(`    <div className="bg-[color:red] border-[color:blue]" />`) });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /Typed\.tsx:3:.*named colour red/);
  assert.match(run.stdout, /Typed\.tsx:3:.*named colour blue/);
});

// Fault: style={undefined} and style={null} were reported as inline styles when nothing is set.
test("style set to undefined or null is not reported", () => {
  const run = runTool({
    "NoStyle.tsx": source(`    <div>
      <div style={undefined} />
      <div style={null} />
      <div className="flex gap-2">Safe</div>
    </div>`),
  }, ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a hex-looking word in a link and an id like #12 are not reported", () => {
  const run = runTool({
    "Link.tsx": source(`    <a href="#section" id="#12" onClick={onAct}>Section 12</a>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("raw values and classes in comments are not reported", () => {
  const run = runTool({
    "Comments.tsx": `// <div className="bg-red-500" style={{ color: "red" }} />
/* bg-[#FFF] text-[13px] */
${source(`    <div>
      {/* <span className="bg-[#ABC] text-[9px]" /> */}
      <span className="flex gap-2">Safe</span>
    </div>`)}`,
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a test id is not treated as a class, style or image", () => {
  const run = runTool({
    "TestId.tsx": source(`    <div data-testid="bg-[#FFF] text-[13px]" data-note="red">
      <span data-testid="save-button" className="flex gap-2">Save</span>
    </div>`),
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a clean file using tokens and real controls has no findings", () => {
  const run = runTool({
    "Clean.tsx": source(`    <div className="flex gap-2 rounded-card border border-border bg-surface p-4">
      <button type="button" onClick={onAct}>Save</button>
      <input aria-label="Name" onChange={onAct} />
      <img src="/a.png" alt="" />
      <IconButton icon={X} label="Close" onClick={onAct} />
    </div>`),
  }, ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an empty file exits 0 with no findings", () => {
  const run = runTool({ "Empty.tsx": "" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a file that is not code is a plain message, not a crash", () => {
  const run = runTool({ "Message.tsx": "This is just a plain message, not code. It's fine.\n" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
  assert.equal(run.stderr, "");
});

test("unclosed code does not crash the checker", () => {
  const run = runTool({ "Broken.tsx": 'export function Broken() { return <div className="bg-[#ABC]">\n' });
  assert.ok(run.status === 0 || run.status === 1, run.stderr || run.stdout);
  assert.equal(run.stderr, "");
  assert.match(run.stdout, /finding/);
});

test("a folder with no .tsx file at all has no findings", () => {
  const run = runTool({ "notes.txt": "<div className=\"bg-red-500\">not tsx</div>\n" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a path with spaces is reported with its path and line", () => {
  const run = runTool({
    "folder with spaces/Spaced File.tsx": source(`    <div className="bg-[#A0B]" />`),
  });
  assert.equal(run.status, 1, run.stderr + run.stdout);
  assert.match(run.stdout, /folder with spaces\/Spaced File\.tsx:3:.*#A0B/);
  assert.match(run.stdout, /1 finding\b/);
});

test("500 files finish quickly", () => {
  const files = {};
  for (let i = 0; i < 500; i++) {
    files[`Many${String(i).padStart(3, "0")}.tsx`] = source(`    <div className="flex gap-2"><span>Save</span></div>`);
  }
  const run = runTool(files);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
  assert.ok(run.elapsedMs < 10000, `took ${run.elapsedMs}ms`);
});
