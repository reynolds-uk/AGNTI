// The AIs screen's calls to the server, and the shape of what comes back.
import { signedOut } from "./signed-out.ts";
import { readUse } from "./ai-use-model.ts";
import type { UseView } from "./ai-use-model.ts";
import { readPlans } from "./plans-model.ts";
import type { Plans } from "./plans-model.ts";
import { readCompared, readComparedRows } from "./compare-model.ts";
import type { Compared, ComparedRow, Entrant } from "./compare-model.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

export type AiState = "ready" | "untried" | "failing" | "sign-in" | "not-installed" | "needs-model" | "needs-price" | "off";
/** Dollars for a million tokens, sent and written. */
export interface AiPrice { in: number; out: number }
export interface AiTried { at: string; ok: boolean; ms: number | null; words: string }
export type AiSignIn = { how: "code" } | { how: "paste"; command: string } | { how: "key"; page: string; command: string; first: string } | { how: "command"; command: string };
export interface Ai {
  id: string; kind: "local" | "tool" | "key"; name: string; by: string; outside: boolean; notes: boolean; state: AiState;
  model: string | null; models: string[]; needsModel?: boolean; billed: "free" | "plan" | "use" | null; plan: string | null; note: string | null;
  page: string | null; signIn: AiSignIn | null; tried: AiTried | null; company: string | null;
  /** Only for one that is paid by use: what it costs, or null while nobody said. */
  price?: AiPrice | null;
  /** What it showed before it may work by itself. */
  proof?: AiProof;
  /** What its company says of the plan it runs on. */
  facts?: AiFacts;
  /** When its maker ends the chosen model, and what it names instead. */
  ends?: { on: string; instead: string[]; page: string | null };
  /** Its limit is reached, and AGNTI leaves it alone until then. */
  resting?: { since: string; until: string };
  /** For a company's tool: whether it can be signed out here, the installer AGNTI can run, whether it runs now, and what went wrong. */
  /** All it does: it answers no questions. */
  only?: "building";
  builds?: boolean;
  /** Which of its models AGNTI would begin with, and why; and how far the plan goes with each, beside the best of them, which is 1. */
  suggests?: { model: string; why: "furthest" | "largest" }; goes?: Record<string, number>;
  signsOut?: boolean; installer?: string | null; installing?: boolean; installWrong?: string | null;
  /** For the AI on the owner's own computer, while it can't answer: what AGNTI found there, and the program it is about. */
  found?: LocalFound; program?: string;
}
export type LocalFound = "nothing" | "closed" | "no-model" | "models";
/** What a plan's own rules say of one thing. */
export interface AiRule { is: "yes" | "no" | "limited" | "not-said"; words: string; page: string | null }
/** What a company says of its plan, where, and the day it was read. */
export interface AiFacts { costs: string; gives: string; resets: string | null; atLimit: string | null; data: string | null; alone: AiRule; business: AiRule; page: string | null; read: string; changed?: boolean }
export interface AiPlan extends AiFacts { models: string; key: string; rules: string[]; not: string | null }
export interface AiCompany { id: string; name: string; keyPage: string; note?: string; plan?: AiPlan }
export interface AiProof {
  state: "none" | "testing" | "proven" | "failed" | "allowed"; at: string | null; did: number; of: number;
  tests: { shows: string; must: boolean; ok: boolean; said: string }[]; problem: string | null; picks: { won: number; of: number } | null;
}
export interface Ais { chat: string; ais: Ai[]; door: "open" | "closed" | "not-set-up"; companies: AiCompany[]; damaged: boolean; /** What the companies' tools said before. They are being asked again. */ old?: boolean }

export const AIS_UNREADABLE = "The answer from AGNTI could not be read. Try again.";
export const AIS_UNREACHABLE = "Can't reach AGNTI. Check you're on your private network and try again.";
const OFFLINE = "You're offline. Try again when you're back online.";
const STATES = new Set<string>(["ready", "untried", "failing", "sign-in", "not-installed", "needs-model", "needs-price", "off"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const orNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((m): m is string => typeof m === "string") : []);

function readTried(v: unknown): AiTried | null {
  if (!isObj(v) || typeof v.ok !== "boolean" || typeof v.at !== "string") return null;
  return { at: v.at, ok: v.ok, ms: typeof v.ms === "number" && Number.isFinite(v.ms) ? v.ms : null, words: orNull(v.words) ?? "" };
}

const readPrice = (v: unknown): AiPrice | null => (isObj(v) && typeof v.in === "number" && typeof v.out === "number" && v.in >= 0 && v.out >= 0 ? { in: v.in, out: v.out } : null);
const readPrices = (v: unknown): Record<string, AiPrice> => (isObj(v) ? Object.fromEntries(Object.entries(v).flatMap(([id, p]) => { const price = readPrice(p); return price === null ? [] : [[id, price]]; })) : {});
const webPage = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/[^\s]+$/.test(v) ? v : null);

const PROOFS = new Set<unknown>(["none", "testing", "proven", "failed", "allowed"]);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
export function readProof(v: unknown): AiProof | null {
  if (!isObj(v) || !PROOFS.has(v.state)) return null;
  return {
    state: v.state as AiProof["state"], at: orNull(v.at), did: count(v.did), of: count(v.of), problem: orNull(v.problem), picks: isObj(v.picks) ? { won: count(v.picks.won), of: count(v.picks.of) } : null,
    tests: (Array.isArray(v.tests) ? v.tests : []).flatMap((t) => (isObj(t) && typeof t.shows === "string" ? [{ shows: t.shows, must: t.must === true, ok: t.ok === true, said: orNull(t.said) ?? "" }] : [])),
  };
}
const RULES = new Set<unknown>(["yes", "no", "limited"]);
const readRule = (v: unknown): AiRule => (isObj(v) ? { is: RULES.has(v.is) ? v.is as AiRule["is"] : "not-said", words: orNull(v.words) ?? "", page: webPage(v.page) } : { is: "not-said", words: "", page: null });
const readFacts = (v: Record<string, unknown>): AiFacts => ({
  costs: orNull(v.costs) ?? "", gives: orNull(v.gives) ?? "", resets: orNull(v.resets), atLimit: orNull(v.atLimit), data: orNull(v.data), alone: readRule(v.alone), business: readRule(v.business), page: webPage(v.page), read: orNull(v.read) ?? "", ...(v.changed === true ? { changed: true } : {}),
});
function readPlan(v: unknown): AiPlan | null {
  if (!isObj(v) || typeof v.key !== "string") return null;
  return { ...readFacts(v), models: orNull(v.models) ?? "", key: orNull(v.key) ?? "", rules: strings(v.rules), not: orNull(v.not) };
}
function readCompany(c: unknown): AiCompany[] {
  if (!isObj(c) || typeof c.id !== "string" || typeof c.name !== "string" || webPage(c.keyPage) === null) return [];
  const plan = readPlan(c.plan);
  // One whose plan can't be read is left out: it would look like an AI that is paid by use.
  if (plan === null && c.plan !== undefined) return [];
  return [{ id: c.id, name: c.name, keyPage: String(c.keyPage), ...(typeof c.note === "string" ? { note: c.note } : {}), ...(plan === null ? {} : { plan }) }];
}

function readSignIn(v: unknown): AiSignIn | null {
  if (!isObj(v)) return null;
  if (typeof v.command !== "string" || v.how === "code") return { how: "code" };
  if (v.how === "paste") return { how: "paste", command: v.command };
  const page = webPage(v.page);
  return v.how === "key" && page !== null ? { how: "key", page, command: v.command, first: orNull(v.first) ?? "" } : { how: "command", command: v.command };
}

function readSuggests(v: Record<string, unknown>): Pick<Ai, "suggests" | "goes"> {
  const s = v.suggests, goes = isObj(v.goes) ? Object.fromEntries(Object.entries(v.goes).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > 0 && e[1] <= 1)) : {};
  return { ...(isObj(s) && typeof s.model === "string" && (s.why === "furthest" || s.why === "largest") ? { suggests: { model: s.model, why: s.why } } : {}), ...(Object.keys(goes).length === 0 ? {} : { goes }) };
}

const FOUND = new Set<unknown>(["nothing", "closed", "no-model", "models"]);
function readAi(v: unknown): Ai | null {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.name !== "string" || !STATES.has(String(v.state))) return null;
  if (v.kind !== "local" && v.kind !== "tool" && v.kind !== "key") return null;
  const proof = readProof(v.proof);
  return {
    id: v.id, kind: v.kind, name: v.name, by: orNull(v.by) ?? "", outside: v.outside !== false,
    // Only a plain yes is a yes: the screen never says an AI is kept from the notes when it cannot tell.
    notes: v.notes !== false, state: v.state as AiState, model: orNull(v.model), models: strings(v.models), ...(v.needsModel === true ? { needsModel: true } : {}), ...(v.only === "building" ? { only: "building" as const } : {}),
    billed: v.billed === "free" || v.billed === "plan" || v.billed === "use" ? v.billed : null, plan: orNull(v.plan), note: orNull(v.note), page: webPage(v.page),
    signIn: readSignIn(v.signIn), ...(v.kind === "tool" ? { signsOut: v.signsOut === true, installer: webPage(v.installer), installing: v.installing === true, installWrong: orNull(v.installWrong), ...(v.builds === true ? { builds: true } : {}), ...readSuggests(v) } : {}),
    ...(v.kind === "local" && FOUND.has(v.found) ? { found: v.found as LocalFound, installing: v.installing === true, ...(orNull(v.program) === null ? {} : { program: String(v.program) }) } : {}),
    tried: readTried(v.tried), company: orNull(v.company), ...("price" in v ? { price: readPrice(v.price) } : {}), ...(proof === null ? {} : { proof }),
    ...(isObj(v.resting) && Number.isFinite(Date.parse(String(v.resting.until))) ? { resting: { since: String(v.resting.since), until: String(v.resting.until) } } : {}),
    ...(isObj(v.facts) ? { facts: readFacts(v.facts) } : {}), ...(isObj(v.ends) && typeof v.ends.on === "string" ? { ends: { on: v.ends.on, instead: strings(v.ends.instead), page: webPage(v.ends.page) } } : {}),
  };
}

export function readAis(v: unknown): Ais | null {
  if (!isObj(v) || typeof v.chat !== "string" || !Array.isArray(v.ais)) return null;
  const ais = v.ais.map(readAi);
  if (ais.some((a) => a === null)) return null;
  const companies = (Array.isArray(v.companies) ? v.companies : []).flatMap(readCompany);
  return { chat: v.chat, ais: ais as Ai[], door: v.door === "open" || v.door === "closed" ? v.door : "not-set-up", companies, damaged: v.damaged === true, ...(v.old === true ? { old: true } : {}) };
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error(OFFLINE);
  let res: Response;
  try {
    res = await fetch(path, {
      method, credentials: "same-origin", headers: { "X-AGNTI": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch { throw new Error(AIS_UNREACHABLE); }
  let data: unknown = null;
  try { data = await res.json(); } catch { if (res.ok) throw new Error(AIS_UNREADABLE); }
  if (res.ok) return data;
  if (res.status === 401) signedOut();
  throw new Error(isObj(data) && typeof data.error === "string" && data.error.trim() !== "" ? plainReason(data.error) : statusReason(res.status));
}

const at = (id: string): string => `/api/ais/${encodeURIComponent(id).replace(/%3A/g, ":")}`;

/** With `quick`, the companies' tools stand as they were last, and the answer says so when that is a while ago. */
export async function getAis(quick = false): Promise<Ais> {
  const ais = readAis(await call("GET", quick ? "/api/ais?quick=1" : "/api/ais"));
  if (ais === null) throw new Error(AIS_UNREADABLE);
  return ais;
}
export async function addAi(o: { company: string | null; address?: string; name?: string; key: string; agreed?: boolean }): Promise<{ id: string; models: string[]; prices: Record<string, AiPrice> }> {
  const data = await call("POST", "/api/ais", o);
  if (!isObj(data) || typeof data.id !== "string") throw new Error(AIS_UNREADABLE);
  return { id: data.id, models: strings(data.models), prices: readPrices(data.prices) };
}
export async function changeAi(id: string, o: { model?: string | null; notes?: boolean; key?: string; agreed?: boolean; price?: AiPrice }): Promise<void> { await call("PUT", at(id), o); }
export async function takeAwayAi(id: string): Promise<void> { await call("DELETE", at(id)); }
export async function chooseForChat(id: string): Promise<void> { await call("PUT", "/api/ais/chat", { id }); }
export async function aiModels(id: string): Promise<{ models: string[]; prices: Record<string, AiPrice> }> {
  const data = await call("GET", `${at(id)}/models`);
  return isObj(data) ? { models: strings(data.models), prices: readPrices(data.prices) } : { models: [], prices: {} };
}
export async function tryAi(id: string): Promise<AiTried> {
  const data = await call("POST", `${at(id)}/try`);
  const tried = isObj(data) ? readTried(data.tried) : null;
  if (tried === null) throw new Error(AIS_UNREADABLE);
  return tried;
}
/** The company's page, and the code to put in there. Without a code, the page gives one to bring back. */
export async function signInAi(id: string): Promise<{ url: string; code: string | null }> {
  const data = await call("POST", `${at(id)}/sign-in`);
  if (!isObj(data) || webPage(data.url) === null || (data.code !== null && typeof data.code !== "string")) throw new Error(AIS_UNREADABLE);
  return { url: String(data.url), code: data.code };
}
/** The code from the company's page, or the key of a plan. */
export async function bringSignIn(id: string, what: { code: string } | { key: string; agreed: boolean }): Promise<void> { await call("PUT", `${at(id)}/sign-in`, what); }
export async function signOutAi(id: string): Promise<void> { await call("POST", `${at(id)}/sign-out`); }
/** The AI on the owner's own computer: what its model server has, and what could be fetched. */
export interface LocalAi {
  running: boolean; program: string; page: string | null; models: string[]; offers: { model: string; words: string; size: number }[]; /** The offer that suits the computer best. */ best: string | null;
  /** Where nothing answers: whether the program is there all the same, and whether AGNTI can get or open it. */
  found: boolean; can: boolean;
  /** What goes on. Without a model, only the program is seen to. */
  fetching: { model: string | null; done: number; step: LocalStep } | null; wrong: string | null;
}
export type LocalStep = "get" | "open" | "fetch";
export async function localAi(): Promise<LocalAi> {
  const v = await call("GET", "/api/ais/local/models");
  if (!isObj(v) || typeof v.running !== "boolean" || !Array.isArray(v.models)) throw new Error(AIS_UNREADABLE);
  return {
    running: v.running, program: orNull(v.program) ?? "", page: webPage(v.page), models: strings(v.models), wrong: orNull(v.wrong),
    offers: (Array.isArray(v.offers) ? v.offers : []).flatMap((o) => (isObj(o) && typeof o.model === "string" && typeof o.size === "number" ? [{ model: o.model, words: orNull(o.words) ?? "", size: o.size }] : [])),
    best: orNull(v.best), found: v.found === true, can: v.can === true,
    fetching: isObj(v.fetching) ? { model: orNull(v.fetching.model), done: count(v.fetching.done), step: v.fetching.step === "get" || v.fetching.step === "open" ? v.fetching.step : "fetch" } : null,
  };
}
/** Fetches a model, and sees to the program that runs it first where that is missing or closed. Without a model, only that. */
export async function fetchModel(model: string | null): Promise<void> { await call("POST", "/api/ais/local/fetch", { model }); }
export async function stopFetching(): Promise<void> { await call("DELETE", "/api/ais/local/fetch"); }
/** Starts the company's own installer. The list of AIs says how it goes. */
export async function installAi(id: string): Promise<void> { await call("POST", `${at(id)}/install`); }
export async function stopSignIn(id: string): Promise<void> { await call("DELETE", `${at(id)}/sign-in`).catch(() => {}); }

function proofIn(data: unknown): AiProof { const proof = isObj(data) ? readProof(data.proof) : null; if (proof === null) throw new Error(AIS_UNREADABLE); return proof; }
/** Begins the test for working by itself. */
export async function testAi(id: string): Promise<AiProof> { return proofIn(await call("POST", `${at(id)}/proof`)); }
export async function allowAi(id: string, allowed: boolean): Promise<AiProof> { return proofIn(await call("PUT", `${at(id)}/proof`, { allowed })); }

function useIn(data: unknown): UseView { const use = readUse(data); if (use === null) throw new Error(AIS_UNREADABLE); return use; }
export async function getUse(): Promise<UseView> { return useIn(await call("GET", "/api/use")); }
export async function setUseShare(share: number): Promise<UseView> { return useIn(await call("PUT", "/api/use", { share })); }

function plansIn(data: unknown): Plans { const p = readPlans(data); if (p === null) throw new Error(AIS_UNREADABLE); return p; }
export async function getPlans(): Promise<Plans> { return plansIn(await call("GET", "/api/plans")); }
export async function setPlans(o: { routes?: boolean; keep?: number; takeOver?: boolean }): Promise<Plans> { return plansIn(await call("PUT", "/api/plans", o)); }
/** Has Routes asked again now. */
export async function askRoutesAgain(): Promise<Plans> { return plansIn(await call("POST", "/api/plans/again")); }
export async function installRoutes(): Promise<Plans> { return plansIn(await call("POST", "/api/plans/routes")); }

function comparedIn(data: unknown): Compared { const c = readCompared(data); if (c === null) throw new Error(AIS_UNREADABLE); return c; }
export async function comparedAll(): Promise<ComparedRow[]> { const all = readComparedRows(await call("GET", "/api/compare")); if (all === null) throw new Error(AIS_UNREADABLE); return all; }
export async function compareOne(id: string): Promise<Compared> { return comparedIn(await call("GET", `/api/compare/${id}`)); }
export async function compareStart(task: string, ais: readonly Entrant[]): Promise<Compared> { return comparedIn(await call("POST", "/api/compare", { task, ais })); }
export async function compareStop(id: string): Promise<Compared> { return comparedIn(await call("POST", `/api/compare/${id}/stop`)); }
export async function comparePick(id: string, letter: string): Promise<Compared> { return comparedIn(await call("POST", `/api/compare/${id}/pick`, { letter })); }
export async function compareBest(id: string, ai: string): Promise<Compared> { return comparedIn(await call("POST", `/api/compare/${id}/best`, { ai })); }
export async function compareAway(id: string): Promise<void> { await call("DELETE", `/api/compare/${id}`); }
