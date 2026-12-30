// Compare, the plans, the proof and the use on Your AIs: what the screens say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readAis, readProof } from "../src/ais-api.ts";
import type { AiProof } from "../src/ais-api.ts";
import { blindWords, companiesBy, planRead, proofWords } from "../src/ais-model.ts";
import { questionsWords, readUse, restWords, useLine, usedAis } from "../src/ai-use-model.ts";
import * as M from "../src/compare-model.ts";
import { MANY, USE } from "../src/gallery/ais-data.ts";
import { pageName, parsePages } from "../src/building-model.ts";
import { routeFromAddress } from "../src/route-model.ts";

const answer = (over: Record<string, unknown> = {}) => ({ letter: "A", state: "done", text: "One two three", name: null, model: null, problem: null, ms: null, ...over });
const reply = (over: Record<string, unknown> = {}) => ({ compared: { id: "00aa11bb22cc33dd", task: "Go", at: "2026-12-30T10:00:00Z", state: "ready", named: false, pick: null, answers: [answer(), answer({ letter: "B" })], best: null, ...over } });

test("a comparison has an address of its own under Work", () => {
  assert.deepEqual([M.readCompareLink("/compare"), M.readCompareLink("/compare/00aa11bb22cc33dd"), M.readCompareLink("/compare/x"), M.readCompareLink("/compared")], ["", "00aa11bb22cc33dd", null, null]);
  assert.equal(routeFromAddress("/compare").kind, "tab");
  assert.equal(routeFromAddress("/compare/../x").kind, "not-found");
});

test("an answer shows its letter until the names are out, and then whose it was", () => {
  const blind = M.readCompared(reply())!, a = blind.answers[0]!;
  assert.deepEqual([M.answerTitle(a), M.answerLine(a, blind)], ["Answer A", "3 words"]);
  const open = M.readCompared(reply({ named: true, pick: "A", answers: [answer({ name: "Northlight", model: "deep", ms: 4200 })] }))!, b = open.answers[0]!;
  assert.deepEqual([M.answerTitle(b), M.answerLine(b, open)], ["Northlight", "Your choice. It was answer A, by deep. 3 words. 4 seconds"]);
  assert.equal(M.readCompared({ compared: { id: 1 } }), null);
  assert.equal(M.readCompared(reply({ answers: [answer({ state: "odd" })] }))!.answers[0]!.state, "failed");
});

test("three that are ready begin chosen, one that waits for a model can be added, and what costs money is said", () => {
  assert.deepEqual(M.firstEntrants(MANY).map((e) => e.ai), ["local", "tool:northlight", "key-aaaaaaaaaa"]);
  const waits = { ...MANY, ais: MANY.ais.map((a) => (a.name === "Harbour" ? { ...a, state: "needs-model" as const, models: ["one"] } : a)) };
  assert.deepEqual([M.canCompare(waits).some((a) => a.name === "Harbour"), M.canAdd(waits).some((a) => a.name === "Harbour")], [false, true]);
  assert.match(M.paidLine(MANY, M.firstEntrants(MANY))!, /^Saltmarsh is paid by use/);
  assert.equal(M.paidLine(MANY, [{ ai: "local", model: null }]), null);
  assert.equal(M.otherModels(MANY.ais.find((a) => a.name === "Saltmarsh")!), false);
  assert.equal(M.combiners(MANY, ["local", "tool:northlight"])[0]!.name, "Saltmarsh");
});

test("the result stands apart from what was taken from which", () => {
  assert.deepEqual(M.bestParts("The plan.\n\n---\nFrom A the days."), { result: "The plan.", why: "From A the days." });
  assert.deepEqual(M.bestParts("One\n---\nTwo\n---\nWhy"), { result: "One\n---\nTwo", why: "Why" });
  assert.deepEqual(M.bestParts("The plan."), { result: "The plan.", why: null });
});

test("plans stand apart from what is paid by use, and one that can't be read is left out", () => {
  const [plans, use] = companiesBy(MANY.companies);
  assert.deepEqual([plans!.all.map((c) => c.id), use!.all.map((c) => c.id), use!.other], [["tidewater", "quayplan"], ["northlight", "saltmarsh", "beacon"], true]);
  assert.match(planRead(plans!.all[0]!.plan!), /^Read on the 30th of December/);
  const odd = { ...MANY, companies: [...MANY.companies, { id: "x", name: "X", keyPage: "https://x.example", plan: { costs: 4 } }] };
  assert.equal(readAis(odd)!.companies.some((c) => c.id === "x"), false);
});

test("proof is said as what it is, and never as more", () => {
  const p = (over: Partial<AiProof>): AiProof => ({ state: "none", at: null, did: 0, of: 6, tests: [], problem: null, picks: null, ...over }), ai = { name: "Northlight", model: "deep" };
  const tests = [true, true, false].map((ok, i) => ({ shows: String(i), must: false, ok, said: "" }));
  assert.equal(proofWords(ai, p({})), "Not proven yet with deep.");
  assert.equal(proofWords(ai, p({ state: "testing", did: 2 })), "Being tested: 2 of 6 answered.");
  assert.equal(proofWords({ ...ai, model: null }, p({ state: "failed", tests })), "Did not pass: 2 of 3 right, so it does nothing by itself.");
  assert.match(proofWords(ai, p({ state: "allowed", tests })), /You let it work by itself anyway/);
  assert.equal(blindWords(p({ picks: { won: 0, of: 1 } })), "When you compared AIs without seeing the names, you chose its answer 0 of 1 time.");
  assert.equal(readProof({ state: "trusted" }), null);
});

test("use is said by what it was for, the largest first", () => {
  assert.deepEqual(readUse(JSON.parse(JSON.stringify(USE))), USE);
  assert.equal(readUse({ share: 0, ais: [] }), null);
  assert.equal(useLine(USE.ais[0]!), "84 for changes to projects, 41 for your questions, 12 for standing jobs, 9 for summaries");
  assert.equal(useLine(USE.ais[1]!), "All for your questions");
  assert.deepEqual(usedAis(USE).map((a) => a.name), ["Northlight", "Saltmarsh"]);
  assert.deepEqual([questionsWords(1), questionsWords(1200)], ["1 question", "1,200 questions"]);
  const now = new Date(2026, 11, 30, 10);
  assert.match(restWords({ until: new Date(2026, 11, 30, 14, 5).toISOString() }, now), /until 14:05$/);
  assert.match(restWords({ until: new Date(2026, 11, 31, 0, 5).toISOString() }, now), /until tomorrow at 00:05$/);
});

test("the pages of a change have names a person would use", () => {
  assert.deepEqual(["index.html", "public/index.html", "privacy-policy.html", "about/team.html"].map(pageName), ["Home", "Home", "Privacy policy", "About/team"]);
  assert.deepEqual(parsePages({ pages: [{ path: "a.html", before: null, after: "x" }, { path: 3 }] }), [{ path: "a.html", before: null, after: "x" }]);
  assert.equal(parsePages({}), null);
});
