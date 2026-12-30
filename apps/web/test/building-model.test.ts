import { test } from "node:test";
import assert from "node:assert/strict";
import { askAgain, builderFor, checkTitle, checkWords, checksWords, noBuilderWords, parseBuilding, parseChange, readBuildLink, rowWords, sinceWords, stepWords, textToChecks, untried } from "../src/building-model.ts";
import type { Builder, ChangeCheck, ChangeRow } from "../src/building-model.ts";
import { routeFromPath } from "../src/route-model.ts";

const ID = "00000000-0000-4000-8000-000000000000";
const check = (passed: boolean, before: boolean | null): ChangeCheck => ({ name: "npm test", passed, before, timedOut: false, output: "" });
const ai = (id: string, why: string | null = null): Builder => ({ id, name: id, company: id, model: null, why });

test("the checks are said in one sentence that a person who reads no code can go by", () => {
  assert.deepEqual(checksWords([check(true, true), check(true, false)]), { words: "Both of your checks pass.", bad: false });
  assert.deepEqual(checksWords([check(true, true), check(false, true)]), { words: "One of your checks fails with this change.", bad: true });
  assert.deepEqual(checksWords([check(true, true), check(false, false)]), { words: "One of your checks fails, and failed before this change too.", bad: false });
  assert.equal(checksWords([check(false, false)]).bad, true, "nothing has tried it out when no check could pass");
  assert.equal(checksWords([check(false, null)]).bad, true, "one that could not be tried before counts as broken");
  assert.equal(checksWords([]).bad, true);
  assert.equal(checksWords([{ ...check(true, true), name: "npx tsc --noEmit" }]).words, "Your check passes. It reads the code and does not try it out.");
  assert.equal(checksWords([{ ...check(true, true), name: "npm run lint" }, check(true, true)]).words, "Both of your checks pass.");
  assert.deepEqual([untried([]), untried([check(false, false)]), untried([check(true, true)]), untried([check(false, true)])], [true, true, false, false]);
  assert.match(checkWords({ ...check(false, false), timedOut: true }), /never ended .* not run again/);
  assert.deepEqual(["npx tsc -b --noEmit", "pnpm run type-check", "npm run lint", "yarn run test", "npm test", "node checks.js"].map(checkTitle), ["Types", "Types", "Style", "Tests", "Tests", null]);
});

test("a change is read whole, or its code is not shown at all", () => {
  const change = { id: ID, title: "A", state: "ready", url: "javascript:alert(1)", diff: { files: [{ path: "a", hunks: [] }], added: 1, removed: 0, cut: false }, checks: [{ name: "x", passed: "yes" }] };
  const c = parseChange({ change })!;
  assert.deepEqual([c.url, c.diff?.files.length, c.checks[0]!.passed, c.aiName], [null, 1, false, "The AI"]);
  assert.equal(parseChange({ change: { ...change, diff: { files: [{ path: "a", hunks: [] }, { path: "b" }] } } })!.diff, null);
  assert.equal(parseChange({ change: { ...change, state: "new" } }), null);
  assert.equal(parseBuilding({ changes: [] }), null);
  assert.equal(parseBuilding({ changes: [change, {}], host: {} })!.changes.length, 1);
});

test("who builds, and why nobody can", () => {
  const ais = [ai("a", "It is signed out."), ai("b"), ai("c")];
  assert.deepEqual([builderFor({ ais, chat: "c" }, "")?.id, builderFor({ ais, chat: "a" }, "")?.id, builderFor({ ais, chat: "c" }, "b")?.id, builderFor({ ais: [ais[0]!], chat: "a" }, "a")], ["c", "b", "b", null]);
  assert.equal(noBuilderWords({ ais, tools: "open" }), null);
  assert.equal(noBuilderWords({ ais: [ais[0]!], tools: "open" }), "a: It is signed out.");
  assert.match(noBuilderWords({ ais: [], tools: "closed" })!, /not running/);
});

test("the words while it works, its address, and the checks as typed", () => {
  const row = { state: "working", step: "build", round: 2, did: 3, aiName: "Strong AI", problem: null, sound: null } as ChangeRow;
  assert.equal(stepWords(row), "Strong AI is putting right what the checks found, try 2 of 3");
  assert.deepEqual([sinceWords(9), sinceWords(125)], ["9 seconds so far.", "2 min 5 s so far."]);
  const asked = { ask: "Now blue", earlier: { id: ID, ask: "A button", there: false } };
  assert.deepEqual([askAgain(asked, true), askAgain(asked, false), askAgain({ ...asked, earlier: null }, true)], ["A button\n\nThen: Now blue", "Now blue", "Now blue"]);
  assert.equal(rowWords({ ...row, state: "failed", problem: "No.\nlong" }).words, "No.");
  assert.deepEqual([readBuildLink(`/build/${ID}`), readBuildLink("/build/x"), readBuildLink("/build")], [ID, null, null]);
  assert.equal(routeFromPath(`/build/${ID}`).kind, "tab");
  assert.deepEqual([textToChecks(" npm test \n\n"), textToChecks(" \n")], [["npm test"], null]);
});
