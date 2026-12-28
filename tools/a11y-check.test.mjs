// Tests for the accessibility check: one rule at a time, in small files in the temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./a11y-check.mjs", import.meta.url));

function runTool(files, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-a11y-check-"));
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
  const run = runTool({ "Clean.tsx": source(`    <main>
      <h1>Today</h1>
      <h2>Work</h2>
      <h3>Details</h3>
      <label htmlFor="name">Name</label>
      <input id="name" onChange={onAct} />
      <input aria-label="Find" onChange={onAct} />
      <label>Note <textarea onChange={onAct} /></label>
      <select aria-labelledby="pick-label" onChange={onAct}><option>One</option></select>
      <span id="pick-label">Pick</span>
      <button type="button" onClick={onAct}>Save</button>
      <div title="Note"><span>{label}</span></div>
      <p role="status">{label}</p>
      <ul>{[1, 2].map((n) => <li key={n}><button type="button" onClick={onAct}>{n}</button></li>)}</ul>
    </main>`) }, ["--strict"]);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an input with no label is reported", () => {
  const run = runTool({ "Input.tsx": source(`    <input onChange={onAct} />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Input\.tsx:3:/);
  assert.match(run.stdout, /<input> has no label/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a textarea or select with no label is reported", () => {
  const run = runTool({ "Fields.tsx": source(`    <div>
      <textarea onChange={onAct} />
      <select onChange={onAct}><option>One</option></select>
    </div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Fields\.tsx:4:.*<textarea> has no label/);
  assert.match(run.stdout, /Fields\.tsx:5:.*<select> has no label/);
  assert.match(run.stdout, /2 findings/);
});

test("a label with htmlFor pointing at an id names the control", () => {
  const run = runTool({ "Labelled.tsx": source(`    <div>
      <label htmlFor="share-note">Note</label>
      <textarea id="share-note" onChange={onAct} />
      <label htmlFor={label}>Words</label>
      <input id={label} onChange={onAct} />
      <label><input onChange={onAct} /></label>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a positive tabIndex is reported", () => {
  const run = runTool({ "Tab.tsx": source(`    <button type="button" tabIndex={2} onClick={onAct}>Save</button>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Tab\.tsx:3:/);
  assert.match(run.stdout, /positive tabIndex 2/);
  assert.match(run.stdout, /1 finding\b/);
});

test("tabIndex 0 and negative values are allowed", () => {
  const run = runTool({ "TabOk.tsx": source(`    <div>
      <button type="button" tabIndex={0} onClick={onAct}>Save</button>
      <button type="button" tabIndex={-1} onClick={onAct}>Close</button>
      <button type="button" tabIndex={label ? 0 : -1} onClick={onAct}>Other</button>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("autoFocus outside a sheet or dialog is reported", () => {
  const run = runTool({ "Focus.tsx": source(`    <input aria-label="Name" autoFocus onChange={onAct} />`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Focus\.tsx:3:/);
  assert.match(run.stdout, /autoFocus outside a sheet or dialog/);
  assert.match(run.stdout, /1 finding\b/);
});

test("autoFocus inside a Sheet, Dialog or dialog is allowed", () => {
  const run = runTool({ "FocusOk.tsx": source(`    <div>
      <Sheet open title="Add"><input aria-label="Name" autoFocus onChange={onAct} /></Sheet>
      <Dialog open title="Sure" body="Keep going?" action="Yes" onAction={onAct} onCancel={onAct}>
        <input aria-label="Why" autoFocus onChange={onAct} />
      </Dialog>
      <dialog open><input aria-label="Search" autoFocus onChange={onAct} /></dialog>
      <div role="dialog"><input aria-label="Inside" autoFocus onChange={onAct} /></div>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a heading level that jumps by more than one is reported", () => {
  const run = runTool({ "Headings.tsx": source(`    <div>
      <h1>Today</h1>
      <h3>Details</h3>
    </div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Headings\.tsx:5:/);
  assert.match(run.stdout, /heading jumps from <h1> to <h3>/);
  assert.match(run.stdout, /1 finding\b/);
});

test("headings that rise by one level are allowed", () => {
  const run = runTool({ "HeadingsOk.tsx": source(`    <div>
      <h1>Today</h1>
      <h2>Work</h2>
      <h3>Details</h3>
      <h2>More</h2>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a map into clickable divs with no list is reported", () => {
  const run = runTool({ "Rows.tsx": source(`    <div>
      {[1, 2].map((n) => <div key={n} onClick={onAct}>{n}</div>)}
    </div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Rows\.tsx:4:/);
  assert.match(run.stdout, /list rows drawn with <div>s/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a map into divs that hold buttons with no list is reported", () => {
  const run = runTool({ "RowButtons.tsx": source(`    <div>
      {[1, 2].map((n) => <div key={n}><button type="button" onClick={onAct}>{n}</button></div>)}
    </div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /RowButtons\.tsx:4:/);
  assert.match(run.stdout, /list rows drawn with <div>s/);
  assert.match(run.stdout, /1 finding\b/);
});

test("mapped div rows inside a ul, ol or role list are allowed", () => {
  const run = runTool({ "RowsOk.tsx": source(`    <div>
      <ul>{[1].map((n) => <div key={n} onClick={onAct}>{n}</div>)}</ul>
      <ol>{[1].map((n) => <div key={n}><button type="button" onClick={onAct}>{n}</button></div>)}</ol>
      <div role="list">{[1].map((n) => <div key={n} onClick={onAct}>{n}</div>)}</div>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("mapped divs with no click or button are allowed without a list", () => {
  const run = runTool({ "PlainRows.tsx": source(`    <div>
      {[1, 2].map((n) => <div key={n}>{n}</div>)}
      <div role="radiogroup">{[1, 2].map((n) => <button key={n} type="button" role="radio" aria-checked={false} onClick={onAct}>{n}</button>)}</div>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a loading state shown as text with no live region is reported", () => {
  const run = runTool({ "Loading.tsx": `export function Sample() {\n  const [loading, setLoading] = useState(false);\n  const load = async () => { setLoading(true); await fetch("/api"); setLoading(false); };\n  return <div><button type="button" onClick={() => void load()}>Load</button><p>{loading ? "Loading" : "Ready"}</p></div>;\n}\n` });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Loading\.tsx:4:/);
  assert.match(run.stdout, /state "loading"/);
  assert.match(run.stdout, /1 finding\b/);
});

test("saved, failed, copied and sent states are reported too", () => {
  const run = runTool({ "States.tsx": `export function Sample() {\n  const [saved, setSaved] = useState(false);\n  const [failed, setFailed] = useState(false);\n  const [copied, setCopied] = useState(false);\n  const [sent, setSent] = useState(false);\n  return <div>{saved} {failed} {copied} {sent}</div>;\n}\n` });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /States\.tsx:6:.*state "saved"/);
  assert.match(run.stdout, /States\.tsx:6:.*state "failed"/);
  assert.match(run.stdout, /States\.tsx:6:.*state "copied"/);
  assert.match(run.stdout, /States\.tsx:6:.*state "sent"/);
  assert.match(run.stdout, /4 findings/);
});

test("a state shown inside a status or alert region is allowed", () => {
  const run = runTool({ "LiveOk.tsx": `export function Sample() {\n  const [saved, setSaved] = useState(false);\n  return <p role="status">{saved ? "Saved" : ""}</p>;\n}\n` });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("aria-live anywhere in the file is enough", () => {
  const run = runTool({ "AriaLive.tsx": `export function Sample() {\n  const [loading, setLoading] = useState(false);\n  return <div aria-live="polite"><p>{loading ? "Loading" : "Ready"}</p></div>;\n}\n` });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a state used only as an attribute is not text", () => {
  const run = runTool({ "AttrOnly.tsx": `export function Sample() {\n  const [loading, setLoading] = useState(false);\n  return <button type="button" aria-busy={loading} onClick={() => setLoading(true)}>Load</button>;\n}\n` });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a title used as the only name of a control is reported", () => {
  const run = runTool({ "Title.tsx": source(`    <button type="button" title="Close" onClick={onAct}><span aria-hidden /></button>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Title\.tsx:3:/);
  assert.match(run.stdout, /title is the only accessible name on <button>/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a title on a control that already has a name is allowed", () => {
  const run = runTool({ "TitleOk.tsx": source(`    <div>
      <button type="button" title="Close" onClick={onAct}>Close</button>
      <button type="button" title="Close" aria-label="Close" onClick={onAct}><span aria-hidden /></button>
      <button type="button" title="Close" aria-labelledby="close-word" onClick={onAct}><span aria-hidden /></button>
      <span id="close-word">Close</span>
      <label htmlFor="title-input">Name</label>
      <input id="title-input" title="Name" onChange={onAct} />
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a title on a non-control is allowed", () => {
  const run = runTool({ "TitleText.tsx": source(`    <span title={label}>{label}</span>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("a button whose aria-label differs from its visible text is reported", () => {
  const run = runTool({ "LabelMismatch.tsx": source(`    <button type="button" aria-label="Dismiss" onClick={onAct}>Close</button>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /LabelMismatch\.tsx:3:/);
  assert.match(run.stdout, /aria-label "Dismiss" differs from its text "Close"/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a button whose aria-label matches its visible text is allowed", () => {
  const run = runTool({ "LabelSame.tsx": source(`    <div>
      <button type="button" aria-label="Save" onClick={onAct}>Save</button>
      <button type="button" aria-label="Keep" onClick={onAct}><span>Keep</span></button>
      <button type="button" aria-label="Try again" onClick={onAct}>
        Try   again
      </button>
    </div>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("an icon-only button with an aria-label is allowed", () => {
  const run = runTool({ "IconOnly.tsx": source(`    <button type="button" aria-label="Close" onClick={onAct}><span aria-hidden /></button>`) });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /0 findings/);
});

test("aria-label and visible text written as static string expressions are compared", () => {
  const run = runTool({ "LabelExpr.tsx": source(`    <div>
      <button type="button" aria-label={"Save"} onClick={onAct}>{"Save"}</button>
      <button type="button" aria-label={"Dismiss"} onClick={onAct}>{"Close"}</button>
    </div>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /LabelExpr\.tsx:5:.*aria-label "Dismiss" differs from its text "Close"/);
  assert.match(run.stdout, /1 finding\b/);
});

test("a Button component whose label differs from its text is reported too", () => {
  const run = runTool({ "LabelButton.tsx": source(`    <Button label="Dismiss" onClick={onAct}>Close</Button>`) });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /LabelButton\.tsx:3:/);
  assert.match(run.stdout, /aria-label "Dismiss" differs from its text "Close"/);
  assert.match(run.stdout, /1 finding\b/);
});

test("several findings each get their own line and the count adds up", () => {
  const text = [
    "export function Many() {",
    "  const [sent, setSent] = useState(false);",
    "  return (",
    "    <div>",
    "      <input onChange={() => setSent(true)} />",
    "      <button type=\"button\" title=\"Close\" onClick={() => setSent(true)}><span aria-hidden /></button>",
    "      <h2>One</h2>",
    "      <h4>Two</h4>",
    "      <p>{sent ? \"Sent\" : \"\"}</p>",
    "    </div>",
    "  );",
    "}",
    "",
  ].join("\n");
  const run = runTool({ "Many.tsx": text }, ["--strict"]);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Many\.tsx:5:.*<input> has no label/);
  assert.match(run.stdout, /Many\.tsx:6:.*title is the only accessible name/);
  assert.match(run.stdout, /Many\.tsx:8:.*heading jumps from <h2> to <h4>/);
  assert.match(run.stdout, /Many\.tsx:9:.*state "sent"/);
  assert.match(run.stdout, /4 findings/);
});
