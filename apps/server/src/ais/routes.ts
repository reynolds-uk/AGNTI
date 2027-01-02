// The AIs screen's requests: what is connected, add one, change it, try it, take it away, and choose who answers in Chat.
import { atLimit } from "./use.ts";
import type { UseBook } from "./use.ts";
import type { ModelSettings } from "../model/client.ts";
import { ModelError } from "../model/client.ts";
import type { ChatSettings } from "../chat/settings.ts";
import { COMPANIES, companyOf, onPlan } from "./adapters/companies.ts";
import type { Company, PlanFacts } from "./adapters/companies.ts";
import { PASSED_ON, passedOn } from "../model/passed-on.ts";
import { isHere, readAddress, siteOf } from "./address.ts";
import type { Chosen } from "./answerer.ts";
import { TESTS } from "./proof.ts";
import type { ProofBook } from "./proof.ts";
import { LOCAL_NAME, OUTSIDE_TIMEOUT_MS, TOOL_PREFIX, askKeyed, chooseAnswerer } from "./answerer.ts";
import { OverLimit } from "./meter.ts";
import type { Meter } from "./meter.ts";
import type { DoorClient, DoorState, DoorTool } from "./door-client.ts";
import type { Ending, PlanFact, PlanFactBook, Rule } from "./adapters/plan-facts.ts";
import { PROGRAM } from "./adapters/local-models.ts";
import type { LocalFound, LocalModels } from "./adapters/local-models.ts";
import { LOCAL_ID, MAX_KEYED, readPrice } from "./store.ts";
import type { AiStore, Keyed, Price, Tried } from "./store.ts";
import { streamChat } from "../model/client.ts";
import { failureWords } from "./words.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";

export type AiState = "ready" | "untried" | "failing" | "sign-in" | "not-installed" | "needs-model" | "needs-price" | "off";

export interface AiView {
  id: string; kind: "local" | "tool" | "key"; name: string; by: string; outside: boolean; notes: boolean; state: AiState;
  /** Whether it is asked nothing until a model is chosen. */
  needsModel?: boolean;
  model: string | null; models: string[]; billed: "free" | "plan" | "use" | null; plan: string | null; note: string | null;
  /** Where the owner gets the company\'s tool. */
  page: string | null;
  signIn: DoorTool["signIn"] | null; tried: Tried | null; company: string | null;
  /** For a company's tool: whether it can be signed out here, and its installer, which AGNTI can run. */
  /** All it does. It answers no questions. */
  only?: "building";
  /** It can change the code of a project on this computer. */
  builds?: true;
  signsOut?: boolean; installer?: string | null; installing?: boolean; installWrong?: string | null;
  /** Dollars for a million tokens, for one that is paid by use. */
  price?: Price | null;
  /** What it showed in the test for working by itself, and how often the owner chose its answer without knowing whose it was. */
  proof?: ProofView;
  /** What its company says of the plan. */
  facts?: PlanView;
  /** For the AI on this computer, while it can't answer: what AGNTI found when it looked. */
  found?: LocalFound; /** The program to get or to open for it. */ program?: string;
  /** Which of its models AGNTI would begin with, and why: it goes furthest in the plan, or it is the largest that is on this computer. */
  suggests?: { model: string; why: "furthest" | "largest" };
  /** How far the plan goes with each model, beside the one it goes furthest with, which is 1. */
  goes?: Record<string, number>;
  /** When its maker ends the model that is chosen. */
  ends?: Ending;
  /** Its company says that its limit is reached: since when, and until when AGNTI leaves it alone. That may be over: then nobody has asked it since. */
  resting?: { since: string; until: string };
}
export interface ProofView {
  state: "none" | "testing" | "proven" | "failed" | "allowed"; at: string | null; /** Questions answered so far in a test that runs. */ did: number; of: number;
  tests: { shows: string; must: boolean; ok: boolean; said: string }[]; problem: string | null; picks: { won: number; of: number } | null;
}
export interface AisReply {
  chat: string; ais: AiView[]; door: DoorState["state"]; companies: { id: string; name: string; keyPage: string; note?: string; plan?: PlanFacts & Partial<PlanView> }[]; damaged: boolean; /** The tools are being asked again: this is what they said before. */ old?: true;
}
export interface Answer { status: number; body: unknown }
export interface AiDeps {
  store: AiStore; door: DoorClient; meter: Meter; ownModel: () => { settings: ChatSettings | null; offReason: string };
  /** Left out, nobody is tested and nothing is said about it. */
  proof?: ProofBook; named?: (id: string) => Chosen;
  /** What the companies say of their plans. */
  facts?: PlanFactBook;
  /** What was asked, and who has said that its limit is reached. */
  use?: UseBook;
  /** The model server on this computer. */
  onThis?: LocalModels;
  now: () => string; fetchFn?: typeof fetch; log?: (line: string) => void;
}

const MODEL = /^[^\s\u0000-\u001f\u007f][^\u0000-\u001f\u007f]{0,199}$/;
const LIST_MS = 15_000;
/** As long as Chat waits. */
const TRY_MS = OUTSIDE_TIMEOUT_MS;
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|transcri|realtime|audio|image|sora|veo|imagen|lyria|rerank|-ocr/i;
const bad = (error: string, status = 400): Answer => ({ status, body: { error } });

// One that had reached its limit was not broken: when that is over, nobody has tried it since.
function stateOf(tried: Tried | null): AiState { return tried === null || tried.limit === true ? "untried" : tried.ok ? "ready" : "failing"; }

function keyedView(k: Keyed): AiView {
  const here = isHere(k.root), plan = onPlan(k);
  return {
    id: k.id, kind: "key", name: k.name, by: siteOf(k.root), outside: !here, notes: k.notes, state: k.model === null || (here && passedOn(k.model)) ? "needs-model" : !here && !plan && k.price === null ? "needs-price" : stateOf(k.tried), ...(here || plan ? {} : { price: k.price }),
    model: here && passedOn(k.model ?? "") ? null : k.model, models: [], billed: here ? null : plan ? "plan" : "use", plan: null, note: companyOf(k.company)?.note ?? null, page: null, signIn: null, tried: k.tried, company: k.company,
  };
}

/** A plan as the screen shows it: what its company says, with where and when it was read. */
export interface PlanView { costs: string; gives: string; resets: string | null; atLimit: string | null; data: string | null; alone: Rule; business: Rule; page: string | null; read: string; changed: boolean }
const planView = (f: PlanFact): PlanView => ({ costs: f.costs ?? "", gives: f.gives ?? "", resets: f.resets, atLimit: f.atLimit, data: f.data, alone: f.alone, business: f.business, page: f.page, read: f.read, changed: f.changed });

function proofView(book: ProofBook, ai: Pick<AiView, "id" | "model">): ProofView {
  const { proof, testing, problem, picks } = book.of(ai);
  return {
    state: testing !== null ? "testing" : proof === null ? "none" : proof.passed ? "proven" : proof.allowed ? "allowed" : "failed", at: proof?.at ?? null, did: testing ?? 0, of: TESTS.length, problem, picks,
    tests: proof === null ? [] : TESTS.map((t) => { const r = proof.results.find((x) => x.id === t.id); return { shows: t.shows, must: t.must, ok: r?.ok === true, said: r?.said ?? "" }; }),
  };
}

/** A plan before its key is put in. */
const planOffer = (id: string, plan: PlanFacts, facts: PlanFactBook | undefined): PlanFacts & Partial<PlanView> => {
  const f = facts?.of(id) ?? null;
  return { ...plan, ...(f === null ? {} : planView(f)) };
};

/** The one AGNTI begins with, so that nobody has to choose among names that say nothing to them. Null where nothing speaks for any of them. */
export function suggested(d: Pick<AiDeps, "facts">, t: Pick<DoorTool, "id" | "models" | "needsModel" | "here">): { model: string; why: "furthest" | "largest" } | null {
  if (!t.needsModel || t.models.length === 0) return null;
  if (t.here) {
    // The number before the b is how many billion parts it has. Each was fetched by the owner, so it fits here.
    const size = (m: string): number => Number(/(?:^|[:_-])(\d+(?:\.\d+)?)b(?![a-z])/i.exec(m)?.[1] ?? 0);
    return { model: [...t.models].sort((a, b) => size(b) - size(a))[0]!, why: "largest" };
  }
  const goes = d.facts?.goes(`${TOOL_PREFIX}${t.id}`, t.models) ?? {};
  const best = Object.entries(goes).sort(([, a], [, b]) => b - a)[0];
  return best === undefined ? null : { model: best[0], why: "furthest" };
}

/** A tool that has to be told a model, and was told none that is there, is given the one AGNTI suggests. The owner changes it at any time.
 *  One that may read the notes of its owner is not moved to another model by itself: models differ in how long they keep what they are sent. */
function settle(d: AiDeps, door: DoorState): void {
  if (door.state !== "open" || d.store.damaged) return;
  const now = d.store.get().tools;
  const set = door.tools.flatMap((t) => {
    if (!t.installed || !t.needsModel || t.signedIn !== true || t.models.includes(now[t.id]?.model ?? "")) return [];
    const was = now[t.id];
    if (!t.here && was?.notes === true && was.model !== null) return [];
    const s = suggested(d, t);
    return s === null ? [] : [{ t, model: s.model }];
  });
  if (set.length > 0) d.store.change((s) => { for (const { t, model } of set) { const c = (s.tools[t.id] ??= { name: t.name, model: null, notes: false, tried: null }); c.model = model; c.tried = null; } });
}

/** With `quick`, the companies' tools are shown as they were last, and `old` says so when that is a while ago. */
export async function aisView(d: AiDeps, quick = false): Promise<AisReply> {
  const { settings } = d.ownModel();
  const [{ door, old }, found] = await Promise.all([quick ? d.door.lately() : d.door.look().then((door) => ({ door, old: false })), settings === null ? d.onThis?.look() : undefined]);
  settle(d, door);
  const ais = d.store.get();
  const list: AiView[] = [{
    id: LOCAL_ID, kind: "local", name: LOCAL_NAME, by: "Your own computer", outside: false, notes: true, state: settings === null ? "off" : "ready",
    model: settings?.model ?? null, models: [], billed: "free", plan: null, note: null, page: null, signIn: null, tried: null, company: null,
    ...(found === undefined ? {} : { found, program: PROGRAM, installing: d.onThis!.busy }),
  }];
  // With the door shut, the known tools are still named, so the owner can see what is possible.
  const tools: DoorTool[] = door.state === "open" ? door.tools : TOOLS.map((t) => ({
    id: t.id, name: t.name, company: t.company, installed: false, signedIn: null, billed: null, plan: null, models: [], needsModel: false, page: t.page, note: t.note, builds: false, buildsNot: null, here: t.here !== undefined, signIn: { how: "code" }, signsOut: false, installer: null, installing: false, installWrong: null,
  }));
  for (const t of tools) {
    const c = ais.tools[t.id];
    const state: AiState = door.state !== "open" ? "off" : !t.installed ? "not-installed" : t.signedIn === false || (t.needsModel && t.signedIn !== true) ? "sign-in" : t.needsModel && !t.models.includes(c?.model ?? "") ? "needs-model" : t.here ? "ready" : stateOf(c?.tried ?? null);
    list.push({
      id: `${TOOL_PREFIX}${t.id}`, kind: "tool", name: t.name, by: t.company, outside: !t.here, notes: c?.notes === true, state, ...(t.here ? { only: "building" as const } : {}), ...(t.builds && t.signedIn === true ? { builds: true as const } : {}),
      model: c?.model ?? null, models: t.models, needsModel: t.needsModel, billed: t.here ? "free" : t.billed, plan: t.plan, note: t.note, page: t.page, signIn: t.signIn.how === "none" ? null : t.signIn, tried: c?.tried ?? null, company: null,
      ...(suggested(d, t) === null ? {} : { suggests: suggested(d, t)! }), ...(t.here || d.facts === undefined || t.models.length === 0 ? {} : { goes: d.facts.goes(`${TOOL_PREFIX}${t.id}`, t.models) ?? {} }),
      signsOut: t.signsOut && t.signedIn === true, installer: t.installer, installing: t.installing, installWrong: t.installWrong,
    });
  }
  list.push(...ais.keyed.map(keyedView));
  if (d.proof !== undefined) for (const ai of list) if (ai.only === undefined) ai.proof = proofView(d.proof, ai);
  if (d.use !== undefined) for (const ai of list) { const r = ai.outside && (ai.state === "ready" || ai.state === "untried" || ai.state === "failing") ? d.use.limited(ai.id) : null; if (r !== null) ai.resting = r; }
  if (d.facts !== undefined) for (const ai of list) {
    if (ai.kind === "local" || ai.only !== undefined) continue;
    const f = d.facts.of(ai.kind === "key" ? ai.company : ai.id), ends = d.facts.ends(ai.model);
    // Signed in with a key, what the plan says is not said of it.
    if (f !== null && ai.billed !== "use") ai.facts = planView(f);
    if (ends !== null) ai.ends = ends;
  }
  // With the list damaged nobody is known to answer, so nobody is said to.
  return { chat: d.store.damaged ? "" : ais.chat, ais: list, door: door.state, companies: COMPANIES.map(({ id, name, keyPage, note, plan }) => ({ id, name, keyPage, ...(note === undefined ? {} : { note }), ...(plan === undefined ? {} : { plan: planOffer(id, plan, d.facts) }) })), damaged: d.store.damaged, ...(old ? { old: true as const } : {}) };
}

function readKey(raw: unknown): { ok: true; key: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, key: null };
  if (typeof raw !== "string") return { ok: false, error: "The key must be text." };
  const key = raw.trim();
  if (key === "") return { ok: true, key: null };
  if (key.length > 4_000 || /[^\u0021-\u007e]/.test(key)) return { ok: false, error: "That does not look like a key. Copy it again, whole and on one line." };
  return { ok: true, key };
}

/** One tiny question with a key, before the key is kept. What went wrong, or null. */
async function tryKey(d: AiDeps, ai: Keyed, key: string): Promise<string | null> {
  const signal = AbortSignal.timeout(TRY_MS);
  try {
    let said = "";
    for await (const p of askKeyed(d.store, d.meter, ai, key, QUESTION, signal)) said += p;
    return said.trim() !== "" ? null : signal.aborted ? `${ai.name} took too long to answer with the new key. Try again.` : `${ai.name} gave no answer with the new key.`;
  } catch (e) {
    // Over the limit it is not tried. The key is kept, and what is wrong with it shows at the first question.
    return e instanceof OverLimit ? null : failureWords(e, ai.name);
  }
}

/** The company's own prices, and those that Routes passes on where its list has none. */
const pricesFor = (d: AiDeps, company: string | null, listed: Extract<Listed, { kind: "models" }>): Record<string, Price> => ({
  ...Object.fromEntries(listed.models.flatMap((m) => { const p = d.facts?.price(company, m) ?? null; return p === null ? [] : [[m, p]]; })), ...listed.prices,
});

type Listed = { kind: "models"; models: string[]; /** What each costs, from the few that say so in their list. */ prices: Record<string, Price> } | { kind: "no-list" } | { kind: "refused"; error: string };

/** A price for one token, as a company that lists them writes it, turned into one for a million. */
function pricesIn(data: unknown[]): Record<string, Price> {
  const out: Record<string, Price> = {};
  for (const m of data as { id?: unknown; pricing?: { prompt?: unknown; completion?: unknown } | null }[]) {
    const one = (v: unknown): number => (typeof v === "string" && /^\d+(\.\d+)?(e-?\d+)?$/i.test(v) ? Math.round(Number(v) * 1e6 * 1e6) / 1e6 : Number.NaN);
    const price = typeof m?.pricing === "object" && m.pricing !== null ? readPrice({ in: one(m.pricing.prompt), out: one(m.pricing.completion) }) : null;
    if (typeof m?.id === "string" && price !== null) out[m.id] = price;
  }
  return out;
}

/** Asks an AI which models it has. It costs nothing, and it shows at once whether a key is right. */
export async function askForModels(root: string, key: string | null, company: Company | undefined, name: string, fetchFn: typeof fetch): Promise<Listed> {
  let res: Response;
  try {
    res = await fetchFn(`${root}/models`, {
      method: "GET", redirect: "manual", signal: AbortSignal.timeout(LIST_MS),
      headers: { Accept: "application/json", ...(key === null ? {} : { Authorization: `Bearer ${key}`, ...company?.listHeaders?.(key) }) },
    });
  } catch { return { kind: "refused", error: failureWords(new ModelError("unreachable", ""), name) }; }
  if (res.status === 401 || res.status === 403 || (res.status === 400 && key !== null && company !== undefined)) {
    void res.body?.cancel().catch(() => {});
    return { kind: "refused", error: key === null ? `${name} asks for a key.` : `${name} refused the key. Copy it again, whole.` };
  }
  // The names in a plan are known here too, for one that gives no list.
  const known = (): Listed => (company?.plan?.only === undefined ? { kind: "no-list" } : { kind: "models", models: [...company.plan.only], prices: {} });
  if (!res.ok) { void res.body?.cancel().catch(() => {}); return known(); }
  try {
    const text = await res.text();
    const data = (JSON.parse(text.length > 8_000_000 ? "" : text) as { data?: unknown }).data;
    if (!Array.isArray(data)) return { kind: "no-list" };
    const models = data.map((m: unknown) => (typeof m === "object" && m !== null ? (m as { id?: unknown }).id : null))
      .filter((m): m is string => typeof m === "string" && MODEL.test(m) && !NOT_CHAT.test(m) && !(isHere(root) && passedOn(m))).map((m) => m.replace(/^models\//, "")).filter((m) => company?.plan?.only === undefined || company.plan.only.includes(m));
    return models.length === 0 ? { kind: "no-list" } : { kind: "models", models: [...new Set(models)].slice(0, 1000), prices: pricesIn(data) };
  } catch { return { kind: "no-list" }; }
}

async function add(d: AiDeps, body: Record<string, unknown>): Promise<Answer> {
  const full = (): Answer | null => (d.store.get().keyed.length >= MAX_KEYED ? bad(`There is room for ${MAX_KEYED} AIs with a key. Take one away first.`) : null);
  const none = full();
  if (none !== null) return none;
  const company = COMPANIES.find((c) => c.id === body.company);
  if (company?.plan?.not !== undefined) return bad(company.plan.not, 409);
  // A key that is not made this way could cost more than the plan, and AGNTI would not see it.
  if (company?.plan !== undefined && body.agreed !== true) return bad(`Say first that the key is made as it says here. ${company.plan.key}`);
  if (body.company !== undefined && body.company !== null && !company) return bad("no such company");
  let root: string;
  if (company) root = company.root;
  else {
    const address = readAddress(body.address);
    if (!address.ok) return bad(address.error);
    root = address.root;
  }
  const typed = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (typed.length > 40) return bad("Keep the name to 40 characters.");
  const name = typed || company?.name || siteOf(root);
  const k = readKey(body.key);
  if (!k.ok) return bad(k.error);
  if (company && k.key === null) return bad(`Paste the key ${company.name} gave you.`);
  const listed = await askForModels(root, k.key, company, name, d.fetchFn ?? fetch);
  if (listed.kind === "refused") return bad(listed.error);
  // Another may have been added while this one's company was asked.
  const late = full();
  if (late !== null) return late;
  const id = d.store.newId();
  if (k.key !== null) d.store.saveKey(id, k.key);
  try {
    d.store.change((s) => { s.keyed.push({
      id, name: name.slice(0, 40), company: company?.id ?? null, root, model: null, notes: false, price: null, saysUsed: true, limitWord: "max_tokens", hasKey: k.key !== null, addedAt: d.now(), tried: null,
    }); });
  } catch (e) { d.store.removeKey(id); throw e; }
  d.log?.(`an AI was added: ${id}`);
  return { status: 201, body: { id, models: listed.kind === "models" ? listed.models : [], prices: listed.kind === "models" ? pricesFor(d, company?.id ?? null, listed) : {}, pricesRead: d.facts?.pricesRead ?? null } };
}

async function models(d: AiDeps, ai: Keyed): Promise<Answer> {
  const key = ai.hasKey ? d.store.readKey(ai.id) : null;
  const listed = await askForModels(ai.root, key, COMPANIES.find((c) => c.id === ai.company), ai.name, d.fetchFn ?? fetch);
  if (listed.kind === "refused") return bad(listed.error, 502);
  return { status: 200, body: { models: listed.kind === "models" ? listed.models : [], prices: listed.kind === "models" ? pricesFor(d, ai.company, listed) : {}, pricesRead: d.facts?.pricesRead ?? null } };
}

async function change(d: AiDeps, id: string, body: Record<string, unknown>): Promise<Answer> {
  if (id === LOCAL_ID) {
    if (d.onThis === undefined || typeof body.model !== "string" || Object.keys(body).length > 1) return bad("only its model can be changed");
    const r = await d.onThis.choose(body.model.trim());
    return r.ok ? { status: 200, body: {} } : bad(r.error);
  }
  const tool = id.startsWith(TOOL_PREFIX) ? await toolNamed(d, id) : null;
  const ai = d.store.get().keyed.find((k) => k.id === id);
  if (!tool && !ai) return bad("no such AI", 404);
  if (body.notes !== undefined && typeof body.notes !== "boolean") return bad("notes must be true or false");
  let model: string | null | undefined;
  if (body.model !== undefined) {
    if (body.model === null && tool) model = null;
    else if (typeof body.model === "string" && MODEL.test(body.model.trim())) model = body.model.trim();
    else return bad("That model name cannot be used.");
    if (ai && model && isHere(ai.root) && passedOn(model)) return bad(PASSED_ON);
    const only = ai && model ? companyOf(ai.company)?.plan?.only : undefined;
    if (only !== undefined && !only.includes(model!)) return bad(`${model} is not in this plan.`);
  }
  const price = body.price === undefined ? undefined : readPrice(body.price);
  if (price === null || (price !== undefined && !ai)) return bad("A price is two numbers, in dollars for a million tokens.");
  const name = body.name === undefined ? undefined : typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (name !== undefined && (!ai || name === "" || name.length > 40)) return bad("A name is 1 to 40 characters.");
  if (body.key !== undefined) {
    if (!ai) return bad("this AI has no key here");
    const plan = companyOf(ai.company)?.plan;
    if (plan !== undefined && body.agreed !== true) return bad(`Say first that the key is made as it says here. ${plan.key}`);
    const k = readKey(body.key);
    if (!k.ok) return bad(k.error);
    if (k.key === null) return bad("Paste the new key.");
    const listed = await askForModels(ai.root, k.key, COMPANIES.find((c) => c.id === ai.company), ai.name, d.fetchFn ?? fetch);
    if (listed.kind === "refused") return bad(listed.error);
    // A list of models may be open to anyone, so it does not show that a key is right. An answer does.
    const wrong = ai.model === null ? null : await tryKey(d, ai, k.key);
    if (wrong !== null) return bad(`${wrong} The old key was kept.`);
    // It may have been taken away while the key was tried. A key is never kept for an AI that is gone.
    if (!d.store.get().keyed.some((x) => x.id === id)) return bad("no such AI", 404);
    d.store.saveKey(id, k.key);
  }
  d.store.change((s) => {
    if (tool) {
      const t = (s.tools[tool.id] ??= { name: tool.name, model: null, notes: false, tried: null });
      t.name = tool.name;
      if (typeof body.notes === "boolean") t.notes = body.notes;
      if (model !== undefined && model !== t.model) { t.model = model; t.tried = null; }
      return;
    }
    const k = s.keyed.find((x) => x.id === id);
    if (!k) return;
    if (typeof body.notes === "boolean") k.notes = body.notes;
    if (name !== undefined) k.name = name;
    // Another model has another price.
    if (typeof model === "string" && model !== k.model) { k.model = model; k.tried = null; k.price = null; }
    if (price !== undefined) k.price = price;
    if (body.key !== undefined) { k.hasKey = true; k.tried = null; }
  });
  return { status: 200, body: {} };
}

async function toolNamed(d: AiDeps, id: string): Promise<DoorTool | null> {
  const door = await d.door.look();
  settle(d, door);
  return door.state === "open" ? door.tools.find((t) => `${TOOL_PREFIX}${t.id}` === id) ?? null : null;
}

const QUESTION = [
  { role: "system" as const, content: "Answer with one word." },
  { role: "user" as const, content: "Say the word ready." },
];

/** One tiny question, to the AI as it is set up now. None of the owner's words are in it. */
async function tryIt(d: AiDeps, id: string): Promise<Answer> {
  const start = performance.now();
  const signal = AbortSignal.timeout(TRY_MS);
  let name = LOCAL_NAME;
  let pieces: AsyncGenerator<string>;
  let keep: (t: Tried) => void = () => {};
  if (id === LOCAL_ID) {
    const { settings, offReason } = d.ownModel();
    if (settings === null) return bad(offReason, 409);
    pieces = streamChat(settings as ModelSettings, QUESTION, signal);
  } else if (id.startsWith(TOOL_PREFIX)) {
    const tool = await toolNamed(d, id);
    if (!tool) return bad("no such AI", 404);
    if (tool.here) return bad(`${tool.name} builds software, and answers no questions.`, 409);
    name = tool.name;
    const model = d.store.get().tools[tool.id]?.model ?? null;
    pieces = d.door.ask({ tool: tool.id, model, system: QUESTION[0].content, prompt: QUESTION[1].content }, signal);
    keep = (t) => { d.store.change((s) => { const c = (s.tools[tool.id] ??= { name: tool.name, model: null, notes: false, tried: null }); if (c.model === model) c.tried = t; }); };
  } else {
    const ai = d.store.get().keyed.find((k) => k.id === id);
    if (!ai) return bad("no such AI", 404);
    if (ai.model === null) return bad("Choose a model first.", 409);
    name = ai.name;
    const key = ai.hasKey ? d.store.readKey(id) : null;
    pieces = askKeyed(d.store, d.meter, ai, key, QUESTION, signal);
    keep = (t) => { d.store.change((s) => { const k = s.keyed.find((x) => x.id === id); // What was tried is said of nothing else: not of another model, and not of a key that was put in meanwhile.
      if (k && k.model === ai.model && (k.hasKey ? d.store.readKey(id) : null) === key) k.tried = t; }); };
  }
  let tried: Tried;
  try {
    let said = "";
    for await (const p of pieces) said += p;
    const ms = Math.round(performance.now() - start);
    tried = said.trim() === "" ? { at: d.now(), ok: false, ms, words: signal.aborted ? `${name} took too long to answer.` : `${name} gave no answer.` } : { at: d.now(), ok: true, ms, words: "" };
    if (tried.ok) d.use?.answered(id);
  } catch (e) {
    const limit = signal.aborted ? null : atLimit(e);
    if (limit !== null) d.use?.limit(id, limit);
    tried = { at: d.now(), ok: false, ms: null, words: signal.aborted ? `${name} took too long to answer.` : failureWords(e, name), ...(limit === null ? {} : { limit: true }) };
  }
  keep(tried);
  return { status: 200, body: { tried } };
}

async function choose(d: AiDeps, body: Record<string, unknown>): Promise<Answer> {
  const view = (await aisView(d)).ais.find((a) => a.id === body.id);
  if (!view) return bad("no such AI", 404);
  if (view.only !== undefined) return bad(`${view.name} builds software, and answers no questions.`, 409);
  if (view.state === "off" && view.kind === "tool") return bad("The part of AGNTI that talks to your subscriptions is not running.", 409);
  if (view.state === "not-installed") return bad(`${view.name} is not installed on this computer yet.`, 409);
  if (view.state === "sign-in") return bad(`Sign in to ${view.name} first.`, 409);
  if (view.state === "needs-model") return bad(`Choose a model for ${view.name} first.`, 409);
  if (view.state === "needs-price") return bad(`Say what ${view.name} costs first.`, 409);
  // Taken away while the others were looked up.
  if (view.kind === "key" && !d.store.get().keyed.some((k) => k.id === view.id)) return bad("no such AI", 404);
  d.store.change((s) => {
    s.chat = view.id;
    if (view.kind === "tool") {
      const id = view.id.slice(TOOL_PREFIX.length);
      s.tools[id] ??= { name: view.name, model: null, notes: false, tried: null };
    }
  });
  d.log?.(`Chat is now answered by ${view.id}`);
  return { status: 200, body: {} };
}

const AWAY = "The part of AGNTI that runs the companies' tools is not answering. Look back in a minute.";
const nameOf = (tool: string): string => TOOLS.find((t) => t.id === tool)?.name ?? "That AI";

/** What the company's page gave: a code for its tool, or the key of a plan. Neither is kept here or written in a log. */
async function bring(d: AiDeps, tool: string, body: Record<string, unknown>): Promise<Answer> {
  const typed = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && v.length <= 4_000 ? v.trim() : null);
  const code = typed(body.code), key = typed(body.key);
  if ((code === null) === (key === null)) return bad(body.key === undefined ? "Paste the code from the page." : "Paste the key.");
  const how = TOOLS.find((t) => t.id === tool)?.signIn;
  if (key !== null && how?.how === "key" && body.agreed !== true) return bad(`Say first that you have done this. ${how.first}`);
  const r = await d.door.bringBack(tool, code !== null ? { code } : { key: key! }).catch(() => null);
  if (r === null) return bad(AWAY, 502);
  if (r.ok) {
    // What was said of it when it was signed in as somebody else, or as nobody, is not said of it now.
    d.store.change((s) => { const t = s.tools[tool]; if (t) t.tried = null; });
    d.log?.(`signed in to ${tool}`);
    return { status: 200, body: {} };
  }
  const said = r.said === null ? "" : ` ${nameOf(tool)} said: ${r.said}`;
  if (r.status === 400) return bad(code !== null ? "That does not look like the code. Copy it again, whole." : "That does not look like a key. Copy it again, whole and on one line.");
  if (r.status === 409) return bad("That sign-in is over. Begin again.", 409);
  return bad(code !== null ? `The code was not taken. Begin again, and paste it soon after it is shown.${said}` : `${nameOf(tool)} showed no model of the plan with that key, so it was not kept. See that the plan is active and the key is whole.`, 502);
}

async function pressed(d: AiDeps, tool: string, act: "sign-out" | "install"): Promise<Answer> {
  const r = await (act === "install" ? d.door.install(tool) : d.door.signOut(tool)).catch(() => null);
  if (r === null) return bad(AWAY, 502);
  if (!r.ok) return r.status === 404 ? bad("no such AI", 404) : bad(act === "install" ? `AGNTI cannot install ${nameOf(tool)}'s program here. The company's own page has the steps.` : `${nameOf(tool)} could not be signed out from here.`, 502);
  if (act === "sign-out") d.store.change((s) => { const t = s.tools[tool]; if (t) t.tried = null; });
  d.log?.(act === "install" ? `the installer of ${tool} was started` : `signed out of ${tool}`);
  return { status: act === "install" ? 202 : 200, body: {} };
}

const ALLOWED: Record<string, readonly string[]> = {
  add: ["agreed", "company", "address", "name", "key"], change: ["agreed", "name", "model", "notes", "key", "price"], choose: ["id"], allow: ["allowed"], bring: ["code", "key", "agreed"], fetch: ["model"], none: [],
};

/** Answers a request under /api/ais, or null when it is not one. `read` gives the body, once the path is known. */
export async function aiRoute(d: AiDeps, method: string, path: string, read: (keys: readonly string[]) => Promise<Record<string, unknown> | string>, quick = false): Promise<Answer | null> {
  const m = /^\/api\/ais(?:\/([a-z0-9:-]{1,60})(?:\/(try|models|sign-in|sign-out|install|fetch|proof))?)?$/.exec(path);
  if (!m) return null;
  const [, id, act] = m;
  if (method === "GET" && id === undefined) return { status: 200, body: await aisView(d, quick) };
  if (method === "GET" && act === "models" && id === LOCAL_ID) return d.onThis === undefined ? null : { status: 200, body: await d.onThis.view() };
  if (method === "GET" && act === "models") {
    const ai = d.store.get().keyed.find((k) => k.id === id);
    return ai ? models(d, ai) : bad("no such AI", 404);
  }
  if (method === "GET") return null;
  if (d.store.damaged) return bad("The list of your AIs cannot be read, so it is left as it is. Look at ais/ais.json in AGNTI's data folder.", 500);
  const what = method === "POST" && id === undefined ? "add" : method === "PUT" && id === "chat" && act === undefined ? "choose"
    : method === "PUT" && id !== undefined && act === undefined ? "change" : method === "PUT" && act === "proof" ? "allow" : method === "PUT" && act === "sign-in" ? "bring" : method === "POST" && act === "fetch" ? "fetch" : "none";
  const body = await read(ALLOWED[what]);
  if (typeof body === "string") return bad(body);
  if (what === "add") return add(d, body);
  if (what === "choose") return choose(d, body);
  if (what === "change") return change(d, id, body);
  if (act === "proof" && d.proof !== undefined && d.named !== undefined) {
    const c = d.named(id);
    if (!c.ok) return bad(c.reason, 409);
    if (method === "POST") { d.proof.start(c.answerer); return { status: 202, body: { proof: proofView(d.proof, c.answerer) } }; }
    if (what !== "allow") return null;
    if (typeof body.allowed !== "boolean") return bad("allowed must be true or false");
    return d.proof.allow(c.answerer, body.allowed) ? { status: 200, body: { proof: proofView(d.proof, c.answerer) } } : bad("Test it first.", 409);
  }
  if (act === "fetch") {
    if (id !== LOCAL_ID || d.onThis === undefined) return null;
    if (method === "DELETE") { d.onThis.stop(); return { status: 200, body: {} }; }
    if (what !== "fetch") return null;
    const r = d.onThis.fetch(body.model === null ? null : typeof body.model === "string" ? body.model.trim() : "");
    if (r.ok) d.log?.(body.model === null ? "the program for models is being opened on this computer" : "a model is being fetched for this computer");
    return r.ok ? { status: 202, body: {} } : bad(r.error, 409);
  }
  if (method === "POST" && act === "try") return tryIt(d, id);
  if ((act === "sign-out" || act === "install") && method === "POST" && id.startsWith(TOOL_PREFIX)) return pressed(d, id.slice(TOOL_PREFIX.length), act);
  if (act === "sign-in" && id.startsWith(TOOL_PREFIX)) {
    const tool = id.slice(TOOL_PREFIX.length);
    if (method === "DELETE") { await d.door.stopSignIn(tool); return { status: 200, body: {} }; }
    if (what === "bring") return bring(d, tool, body);
    if (method === "POST") {
      const code = await d.door.signIn(tool).catch(() => null);
      return code === null ? bad("It did not give a sign-in code. Try again in a minute.", 502) : { status: 200, body: code };
    }
  }
  if (method === "DELETE" && id !== undefined && act === undefined) {
    if (!d.store.get().keyed.some((k) => k.id === id)) return bad("no such AI", 404);
    // The key goes first: if anything fails after this, no key is left behind for an AI that is gone.
    d.store.removeKey(id);
    d.store.change((s) => { s.keyed = s.keyed.filter((k) => k.id !== id); if (s.chat === id) s.chat = LOCAL_ID; });
    d.log?.(`an AI was taken away: ${id}`);
    return { status: 200, body: {} };
  }
  return null;
}

export { chooseAnswerer };
