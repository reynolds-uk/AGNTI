import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MODEL_PROGRAM, ModelProgram, howFar } from "../src/ai-door/model-program.ts";
import type { ModelProgramParts } from "../src/ai-door/model-program.ts";

const until = async (p: ModelProgram): Promise<void> => { for (let i = 0; i < 400; i++) { if (p.view().doing === null) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error("it never ended"); };
/** A computer with or without the program, where an installer puts it there and opening it makes it answer. */
function computer(o: Partial<ModelProgramParts> & { there?: boolean; answersAfter?: "opened" | "never" } = {}) {
  const bin = mkdtempSync(join(tmpdir(), "agnti-models-"));
  const put = (): void => { const f = join(bin, "ollama"); writeFileSync(f, "#!/bin/sh\n"); chmodSync(f, 0o755); };
  if (o.there) put();
  const did: string[] = [];
  let open = false;
  const { there: _t, answersAfter, ...parts } = o;
  const p = new ModelProgram({
    folders: [bin], wall: [], signal: new AbortController().signal, log: () => {}, platform: "darwin", waitMs: 700, program: { ...MODEL_PROGRAM, bins: ["ollama"] },
    installs: async (_tool, _folders, _signal, _fetcher, _wall, hear) => { did.push("got"); hear?.("##   12.3%\r####  61.0%"); put(); return null; },
    opens: () => { did.push("opened"); open = answersAfter !== "never"; }, answers: async () => open, ...parts,
  });
  return { p, did, away: () => rmSync(bin, { recursive: true, force: true }) };
}

test("what is missing is got and then opened, and what is there is only opened", async () => {
  const a = computer();
  assert.deepEqual(a.p.view(), { installed: false, gets: true, doing: null, done: 0, wrong: null });
  assert.equal(a.p.ready(), true);
  assert.equal(a.p.ready(), true, "pressed twice, it is done once");
  await until(a.p);
  assert.deepEqual([a.did, a.p.view().installed, a.p.view().wrong], [["got", "opened"], true, null]);
  a.away();
  const b = computer({ there: true });
  b.p.ready();
  await until(b.p);
  assert.deepEqual(b.did, ["opened"], "a program that is there is never put there again");
  b.away();
});

test("it is not got where its installer would ask for a password, and is opened there all the same", async () => {
  const a = computer({ platform: "linux" });
  assert.equal(a.p.ready(), false);
  assert.deepEqual(a.did, []);
  a.away();
  const b = computer({ platform: "linux", there: true });
  assert.equal(b.p.ready(), true);
  await until(b.p);
  assert.deepEqual(b.did, ["opened"]);
  b.away();
});

test("one that answers already is left as it is", async () => {
  const a = computer({ there: true, answers: async () => true });
  a.p.ready();
  await until(a.p);
  assert.deepEqual([a.did, a.p.view().wrong], [[], null]);
  a.away();
});

test("what went wrong is said, and a new try forgets it", async () => {
  const a = computer({ installs: async () => "its installer could not be fetched" });
  a.p.ready();
  await until(a.p);
  assert.equal(a.p.view().wrong, "its installer could not be fetched");
  assert.deepEqual(a.did, [], "nothing is opened that is not there");
  a.away();
  const b = computer({ there: true, answersAfter: "never" });
  b.p.ready();
  assert.equal(b.p.view().wrong, null);
  await until(b.p);
  assert.match(b.p.view().wrong ?? "", /does not answer/);
  b.away();
});

test("the getting can be stopped, and then nothing is wrong and nothing is opened", async () => {
  const a = computer({ installs: (_t, _f, signal) => new Promise((ok) => signal.addEventListener("abort", () => ok("stopped"), { once: true })) });
  a.p.ready();
  assert.equal(a.p.view().doing, "get");
  a.p.stop();
  await until(a.p);
  assert.deepEqual([a.p.view().wrong, a.did], [null, []]);
  a.away();
});

test("how far a download is comes from the line its installer draws", () => {
  assert.equal(howFar("######                 26.4%\r########      41.9%"), 41);
  assert.equal(howFar("#=#=#   "), null);
  assert.equal(howFar("100.0%"), 100);
});
