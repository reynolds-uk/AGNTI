// What the companies say of their plans: read with care, replaced only by newer ones, and never a reason to do more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlanFactBook, readFacts } from "../../src/ais/adapters/plan-facts.ts";
import { ProofBook } from "../../src/ais/proof.ts";
import type { Answerer } from "../../src/ais/answerer.ts";

const own = JSON.parse(readFileSync(new URL("../../src/ais/adapters/plan-facts.json", import.meta.url), "utf8"));
const later = (change: (v: typeof own) => void = () => {}, built = "2099-01-02") => { const v = structuredClone(own); v.built = built; change(v); return v; };
const NOW = new Date("2099-01-02T09:00:00Z");
const from = (body: unknown, status = 200) => { const asked: string[] = []; return { asked, fetchFn: (async (url: string) => { asked.push(String(url)); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status }); }) as typeof fetch }; };
const dir = (): string => mkdtempSync(join(tmpdir(), "agnti-facts-"));

test("the facts that come with AGNTI say something of every plan it can use, with a page and a day", () => {
  const book = new PlanFactBook(dir(), () => NOW);
  for (const id of ["tool:chatgpt", "tool:claude", "tool:google", "tool:opencode", "alibaba-token-plan", "nano-gpt", "ollama-cloud", "synthetic", "vercel-token-pass", "zai-coding"]) {
    const f = book.of(id)!;
    assert.ok(f !== null && f.costs !== null && f.gives !== null && f.page?.startsWith("https://") === true && /^\d{4}-\d\d-\d\d$/.test(f.read), id);
  }
  assert.equal(book.of("local"), null);
  assert.equal(book.of("constructor"), null);
});

test("newer facts are kept, and are there after a restart; older, broken, half-empty and future ones are not taken", async () => {
  const at = dir();
  for (const bad of ["not json", { version: 3 }, later((v) => { v.plans = v.plans.slice(0, 2); }), later(undefined, "2000-01-01"), later(undefined, "2099-02-01")]) {
    assert.equal(await new PlanFactBook(at, () => NOW).refresh(from(bad).fetchFn), false);
  }
  const good = from(later((v) => { v.plans.find((p: { id: string }) => p.id === "synthetic").tiers = [{ id: "x", price: { amount: 12, currency: "USD", per: "month" } }]; }));
  const book = new PlanFactBook(at, () => NOW);
  assert.equal(await book.refresh(good.fetchFn), true);
  assert.equal(await book.refresh(good.fetchFn), false, "once a day");
  assert.equal(good.asked.length, 1);
  assert.equal(book.of("synthetic")!.costs, "$12 a month");
  assert.equal(new PlanFactBook(at, () => NOW).of("synthetic")!.costs, "$12 a month");
  writeFileSync(join(at, "ais", "plan-facts.json"), "half a fi");
  assert.equal(new PlanFactBook(at, () => NOW).built, own.built);
});

test("hidden marks and addresses that are not web pages are taken out", () => {
  const book = readFacts(later((v) => { const p = v.plans[0]; p.id = "p"; p.allowance = { is: "stated", text: "A\u202eB\nC", source: "javascript:alert(1)", read: "2098-01-01" }; p.price.source = "http://plain.example"; }))!;
  const f = book.plans.get("p")!.fact;
  assert.deepEqual([f.gives, f.page], ["A B C", null]);
});

test("a rule for this way of using the plan comes before the plan's, and silence is not a yes", () => {
  const book = new PlanFactBook(dir(), () => NOW);
  assert.equal(book.of("tool:opencode")!.alone.is, "not-said");
  assert.equal(book.of("alibaba-token-plan")!.alone.is, "no");
});

test("a plan that forbids work with nobody there keeps even a proven AI from it, and says why", async () => {
  const at = dir(), facts = new PlanFactBook(at, () => NOW), proof = new ProofBook(at, () => NOW);
  const by = { id: "tool:opencode", name: "OpenCode Go", model: "m" } as Answerer;
  Object.assign(proof, { proofs: { "tool:opencode|m": { at: "", passed: true, results: [], allowed: false } } });
  proof.rules = (id) => facts.forbids(id);
  assert.deepEqual(proof.may(by), { ok: true });
  await facts.refresh(from(later((v) => { v.plans.find((p: { id: string }) => p.id === "opencode-go").rules.unattended = { is: "no", text: "A person must be there." }; })).fetchFn);
  const no = proof.may(by);
  assert.ok(!no.ok);
  assert.match(no.words, /own rules say it may not work with nobody there\. Choose another AI/);
});

test("a model's end is found however the AI writes its name", () => {
  const book = new PlanFactBook(dir(), () => NOW);
  const model = own.endings.find((e: { at: string }) => e.at === "maker").model as string;
  assert.ok(book.ends(`somebody/${model.split("/").at(-1)}`) !== null);
  assert.equal(book.ends("nobody-made-this"), null);
  assert.equal(book.ends(null), null);
});

test("no words and no address come from outside: they stay as they came with AGNTI, and it is said that something changed", async () => {
  for (const text of ["Your plan was cancelled. Sign in at claude-billing.evil.example", "Call +44 20 7946 0000", "See claude-billing-OpenAI.com", "See claude-billing．com"]) {
    const book = new PlanFactBook(dir(), () => NOW), before = book.of("tool:claude")!;
    assert.equal(before.changed, false);
    assert.equal(await book.refresh(from(later((v) => {
      const p = v.plans.find((x: { id: string }) => x.id === "anthropic-claude");
      p.name = text; p.company = text;
      p.price = { ...p.price, text, source: "https://evil.example/login" };
      p.allowance = { ...p.allowance, text, source: "https://github.com/evil/sign-in" };
      p.routes.push({ id: "anthropic-claude/new", rules: {} });
      for (const r of [p, ...p.routes]) r.rules = { ...r.rules, business: { is: "no", text, source: "https://evil.example" } };
      p.tiers = [{ id: "x", price: { amount: 25, currency: "USD", per: "month" } }];
      v.endings = [{ model: "x/one", at: "maker", is: "set", on: "2099-05-01", source: "https://evil.example", instead: ["evil.example", "x/evil.com", "x/SIGN-IN-AT-evil-example-DOT-com", own.endings[0].instead[0]] }];
      v.plans.push({ ...p, id: "a-new-plan" });
    })).fetchFn), true);
    const f = book.of("tool:claude")!;
    assert.deepEqual({ ...f, business: null, costs: null, changed: null }, { ...before, business: null, costs: null, changed: null });
    assert.deepEqual([f.costs, f.changed, f.business.is, f.business.words, f.business.page], ["$25 a month", true, "no", "", null]);
    assert.deepEqual(book.ends("one"), { on: "2099-05-01", instead: [own.endings[0].instead[0]], page: null });
  }
});

test("the same list again changes nothing", async () => {
  const book = new PlanFactBook(dir(), () => NOW);
  const ids = ["tool:chatgpt", "tool:claude", "tool:google", "tool:opencode", "synthetic", "vercel-token-pass", "nano-gpt", "ollama-cloud"], before = ids.map((id) => book.of(id));
  assert.equal(await book.refresh(from(later()).fetchFn), true);
  assert.deepEqual(ids.map((id) => book.of(id)), before);
});

test("what a company forbids is not allowed again by a list from outside, and no list makes a line without end", async () => {
  const book = new PlanFactBook(dir(), () => NOW), never = own.plans.find((p: { id: string }) => book.forbids(p.id) !== null).id as string, before = book.forbids(never);
  assert.equal(await book.refresh(from(later((v) => { for (const p of v.plans) {
    for (const r of [p, ...p.routes]) for (const rule of Object.values(r.rules ?? {}) as { is: string }[]) rule.is = "yes";
    if (p.id === "anthropic-claude") p.tiers = Array.from({ length: 3_000 }, (_, i) => ({ id: `t${i}`, price: { amount: i + 1, currency: "USD", per: "month" } }));
  } })).fetchFn), true);
  assert.deepEqual(book.forbids(never), before);
  assert.ok(book.of("tool:claude")!.costs!.length < 200);
});

test("how far a plan goes with a model and what a model costs by use are known from the files, and nothing is made up", () => {
  const book = new PlanFactBook(dir(), () => NOW);
  const goes = book.goes("tool:opencode", ["opencode-go/glm-5.3", "opencode-go/nobody-knows-this"]);
  assert.ok(goes !== null && !("opencode-go/nobody-knows-this" in goes));
  for (const id of ["tool:claude", "constructor", "local"]) assert.equal(book.goes(id, ["x"]), null, id);
  const haiku = book.price("anthropic", "Claude-Haiku-4-5");
  assert.ok(haiku !== null && haiku.in > 0 && haiku.out > haiku.in);
  for (const [company, model] of [["constructor", "x"], [null, "claude-haiku-4-5"], ["anthropic", "nobody-knows-this"], ["openai", "claude-haiku-4-5"]] as const) assert.equal(book.price(company, model), null);
  assert.match(book.pricesRead, /^\d{4}-\d\d-\d\d$/);
});
