// What the companies say of their plans, and which models end when. The facts are those of Routes (routes.sh), an open registry
// under CC BY 4.0 that gives for each one the company's page and the day it was read. A copy comes with AGNTI, and once a day
// it looks for a newer one. Nothing is sent but the asking.
// From outside come numbers, days and what is allowed, and never words or addresses.
// Such a fact can hold AGNTI back, and it is shown to the owner. It never lets AGNTI do more: what may be done with a plan
// stands in companies.ts and tools.ts, and whether an AI is good enough is for AGNTI's own test to say.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readPrice, readPrivate, writePrivate } from "../store.ts";
import type { Price } from "../store.ts";

export const FACTS_FROM = "https://routes.sh/v2/registry.json";
const MOST_BYTES = 4 * 1024 * 1024;
const DAY_MS = 86_400_000;
const WAIT_MS = 20_000;

/** What each model costs by use, for the companies whose own lists don't say so. */
const PRICES = JSON.parse(readFileSync(new URL("./model-prices.json", import.meta.url), "utf8")) as { read: string; sellers: Record<string, { models: Record<string, [name: string, sent: number, written: number]> }> };

/** What a plan's own rules say: yes, no, only in some cases, or nothing. */
export interface Rule { is: "yes" | "no" | "limited" | "not-said"; words: string; page: string | null }
export interface PlanFact {
  name: string; company: string; costs: string | null; gives: string | null; resets: string | null; atLimit: string | null; data: string | null;
  alone: Rule; business: Rule; page: string | null; read: string;
  /** The company says something else by now, in words that this AGNTI does not have yet. */
  changed: boolean;
}
export interface Ending { on: string; instead: string[]; page: string | null }

/** By the last part of a model's name: how far the plan goes with it, beside the one it goes furthest with, which is 1. */
type Goes = Map<string, number>;
interface Plan { goes: Goes; fact: Omit<PlanFact, "alone" | "business" | "atLimit">; rules: Obj; routes: Map<string, { rules: Obj; atLimit: string | null }> }
interface Book { built: string; plans: Map<string, Plan>; endings: Map<string, Ending> }
type Obj = Record<string, unknown>;

/** Which plan, and which way of using it, an AI here stands for. */
const WAYS: Record<string, [plan: string, way: string]> = {
  "tool:chatgpt": ["openai-chatgpt", "codex"], "tool:claude": ["anthropic-claude", "claude-code"], "tool:google": ["google-ai", "antigravity"], "tool:opencode": ["opencode-go", "opencode"],
  "alibaba-token-plan": ["alibaba-token-plan", "key"], kilo: ["kilo-pass", "key"], "nano-gpt": ["nanogpt", "subscription-key"], "ollama-cloud": ["ollama-cloud", "key"],
  synthetic: ["synthetic", "key"], "vercel-token-pass": ["vercel-token-pass", "restricted-key"], "zai-coding": ["zai-glm-coding-plan", "listed-tools"],
};

const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Obj : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const words = (v: unknown, most = 600): string | null => (typeof v === "string" && v.trim() !== "" ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").trim().slice(0, most) : null);
const page = (v: unknown): string | null => { const w = words(v, 500); if (w === null) return null; try { const u = new URL(w); return u.protocol === "https:" && u.username === "" ? u.href : null; } catch { return null; } };
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

const SIGNS: Record<string, string> = { USD: "$", GBP: "£", EUR: "€" };
/** "$9, $30, $90 or $300 a month", from the sizes that have a price. */
function costs(tiers: Obj[]): string | null {
  const by = new Map<string, number[]>();
  for (const t of tiers) {
    const p = obj(t.price);
    if (typeof p.amount !== "number" || !(p.amount > 0) || typeof p.currency !== "string" || SIGNS[p.currency] === undefined || (p.per !== "month" && p.per !== "year")) continue;
    const key = `${SIGNS[p.currency]}|${p.per}`;
    by.set(key, [...new Set([...by.get(key) ?? [], p.amount])]);
  }
  const all = [...by].map(([key, amounts]) => {
    const [sign, per] = key.split("|"), each = amounts.sort((a, b) => a - b).map((n) => `${sign}${Number.isInteger(n) ? n : n.toFixed(2)}`);
    return `${each.length > 1 ? `${each.slice(0, -1).join(", ")} or ${each.at(-1)}` : each[0]} a ${per}`;
  });
  return all.length === 0 ? null : all.join(", or ");
}

const stated = (v: unknown): string | null => { const f = obj(v); return f.is === "stated" || f.is === "secondhand" ? words(f.text) : null; };
function rule(v: unknown): Rule {
  const r = obj(v);
  return { is: r.is === "yes" || r.is === "no" || r.is === "limited" ? r.is : "not-said", words: words(r.text) ?? "", page: page(r.source) };
}

const MODEL_NAME = /^[a-z0-9-]{1,40}\/[a-z0-9][a-z0-9.:_-]{0,80}$/i;
/** A model's name, and not something that could be taken for an address. */
const isModel = (v: unknown): v is string => typeof v === "string" && MODEL_NAME.test(v) && !/\.[a-z]{2,}$/i.test(v);
/** A plan has three or four prices. */
const MOST_TIERS = 12;
const DAY_OF = (v: unknown): string | null => day(obj(v).read);

/**
 * The list that came with AGNTI, brought up to date by one from outside. Prices, days and what is allowed are taken from there.
 * Words and addresses never are: they would stand on the screen as if a company had said them. Where the words have changed, the
 * old ones stay with the day they were read, and it is said that there is something newer.
 */
export function upToDate(own: unknown, next: unknown): unknown {
  const mine = obj(own), theirs = obj(next);
  if (theirs.version !== 2 || day(theirs.built) === null || !Array.isArray(theirs.plans)) return null;
  const known = new Map(list(theirs.plans).map((p) => [p.id, p]));
  const plans = list(mine.plans).flatMap((p) => {
    const n = known.get(p.id);
    if (n === undefined) return [];
    let changed = false;
    const fact = (a: unknown, b: unknown): Obj => {
      const was = obj(a), is = obj(b);
      if (Object.keys(is).length > 0 && (is.text !== was.text || is.is !== was.is)) { changed = true; return was; }
      return { ...was, read: DAY_OF(is) ?? was.read };
    };
    const rules = (a: unknown, b: unknown): Obj => Object.fromEntries([...new Set([...Object.keys(obj(a)), "unattended", "business"])].flatMap((k) => {
      const was = obj(obj(a)[k]), is = obj(obj(b)[k]);
      if (Object.keys(is).length === 0) return Object.keys(was).length === 0 ? [] : [[k, was]];
      const same = is.is === was.is && is.text === was.text;
      if (!same) changed = true;
      // What a company forbids is allowed again only by a new version of AGNTI, which a person has read.
      if (was.is === "no") return [[k, was]];
      return [[k, { is: is.is, source: was.source, ...(same ? { text: was.text } : {}) }]];
    }));
    const routes = new Map(list(n.routes).map((r) => [r.id, r]));
    const out = {
      ...p, price: { ...obj(p.price), read: DAY_OF(n.price) ?? DAY_OF(p.price) }, allowance: fact(p.allowance, n.allowance), resets: fact(p.resets, n.resets), data: fact(p.data, n.data), tiers: list(n.tiers).slice(0, MOST_TIERS), rules: rules(p.rules, n.rules),
      routes: list(p.routes).map((r) => { const o = routes.get(r.id); return o === undefined ? r : { ...r, rules: rules(r.rules, o.rules), spending: { fact: fact(obj(r.spending).fact, obj(o.spending).fact) } }; }),
    };
    return [{ ...out, changed }];
  });
  const pages = new Map(list(mine.endings).map((e) => [e.model, e.source]));
  // A name is a place where words fit. Only the ones that came with this version are said.
  const names = new Set(list(mine.endings).flatMap((e) => [e.model, ...(Array.isArray(e.instead) ? e.instead : [])]));
  return { version: 2, built: theirs.built, plans, endings: list(theirs.endings).filter((e) => isModel(e.model)).map((e) => ({ model: e.model, at: e.at, is: e.is, on: e.on, source: pages.get(e.model), instead: (Array.isArray(e.instead) ? e.instead : []).filter((m) => isModel(m) && names.has(m)) })) };
}

/** A plan that is one pot of money for many models gives more of some than of others. The sizes differ in how much, and hardly in this. */
function goesOf(tiers: Obj[]): Goes {
  const by = tiers.map((t) => Object.entries(obj(t.by_model)).flatMap(([m, a]) => { const n = obj(a).amount; return isModel(m) && typeof n === "number" && n > 0 && Number.isFinite(n) ? [[lastPart(m), n] as const] : []; })).find((all) => all.length > 1) ?? [];
  const most = Math.max(...by.map(([, n]) => n));
  return new Map(by.map(([m, n]) => [m, n / most]));
}
/** A model's own name, however the one that offers it writes it: "z-ai/glm-5.3" and "opencode-go/glm-5.3" are one model. */
const lastPart = (model: string): string => model.toLowerCase().split("/").at(-1)!.replace(/(?<=\d)-(?=\d)/g, ".");

/** The facts in what was fetched, or null when it is not such a list. One plan that can't be read is left out, and not the rest. */
export function readFacts(v: unknown): Book | null {
  const all = obj(v), built = day(all.built);
  if (all.version !== 2 || built === null || !Array.isArray(all.plans)) return null;
  const plans = new Map<string, Plan>(), endings = new Map<string, Ending>();
  for (const p of list(all.plans)) {
    const id = words(p.id, 80), name = words(p.name, 80);
    const read = [p.price, p.allowance].map((f) => day(obj(f).read)).filter((d) => d !== null).sort()[0];
    if (id === null || name === null || read === undefined) continue;
    plans.set(id, {
      goes: goesOf(list(p.tiers)),
      fact: { name, company: words(p.company, 80) ?? name, costs: costs(list(p.tiers)), gives: stated(p.allowance), resets: stated(p.resets), data: stated(p.data), page: page(obj(p.price).source) ?? page(obj(p.allowance).source), read, changed: p.changed === true },
      rules: obj(p.rules),
      routes: new Map(list(p.routes).flatMap((r) => (typeof r.id === "string" ? [[r.id.split("/").at(-1)!, { rules: obj(r.rules), atLimit: stated(obj(r.spending).fact) }] as const] : []))),
    });
  }
  for (const e of list(all.endings)) {
    const model = words(e.model, 120), on = day(e.on);
    // Another company may go on carrying a model that its maker ends, and the other way round.
    if (model === null || on === null || e.at !== "maker" || e.is !== "set") continue;
    endings.set(model.toLowerCase(), { on, instead: (Array.isArray(e.instead) ? e.instead : []).flatMap((m) => words(m, 120) ?? []).slice(0, 3), page: page(e.source) });
  }
  return plans.size === 0 ? null : { built, plans, endings };
}

export class PlanFactBook {
  private book: Book;
  private readonly own: unknown;
  private readonly file: string;
  private readonly now: () => Date;
  private lookedAt = 0;

  constructor(dataDir: string, now: () => Date) {
    this.file = join(dataDir, "ais", "plan-facts.json");
    this.now = now;
    this.own = JSON.parse(readFileSync(new URL("./plan-facts.json", import.meta.url), "utf8"));
    this.book = readFacts(this.own)!;
    // A newer AGNTI may bring newer facts than those that were fetched before it.
    try { this.take(JSON.parse(readPrivate(this.file, MOST_BYTES))); } catch { /* None were fetched yet, or they can't be read: then the ones that came with AGNTI are used. */ }
  }

  get built(): string { return this.book.built; }

  private take(v: unknown): boolean {
    const next = readFacts(upToDate(this.own, v));
    // Not older ones, not ones from a day that has not come, and not a list that has lost half of what it held.
    if (next === null || next.built <= this.book.built || Date.parse(next.built) > this.now().getTime() + DAY_MS || next.plans.size * 2 < this.book.plans.size) return false;
    this.book = next;
    return true;
  }

  /** Looks for newer facts, once a day at the most. Whatever goes wrong, what is known stays. */
  async refresh(fetchFn: typeof fetch = fetch, from = FACTS_FROM): Promise<boolean> {
    const at = this.now().getTime();
    if (at - this.lookedAt < DAY_MS) return false;
    this.lookedAt = at;
    try {
      const res = await fetchFn(from, { redirect: "error", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(WAIT_MS) });
      if (!res.ok || res.body === null) { await res.body?.cancel(); return false; }
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > MOST_BYTES) return false; parts.push(part); }
      const text = Buffer.concat(parts).toString("utf8");
      if (!this.take(JSON.parse(text))) return false;
      writePrivate(this.file, text);
      return true;
    } catch { return false; }
  }

  /** The facts about the plan behind this AI: a tool's id, or the id of a company in companies.ts. */
  of(id: string | null): PlanFact | null {
    const way = id === null || !Object.hasOwn(WAYS, id) ? undefined : WAYS[id], plan = way === undefined ? undefined : this.book.plans.get(way[0]);
    if (way === undefined || plan === undefined) return null;
    const route = plan.routes.get(way[1]);
    // What is said of this way of using it comes before what is said of the plan.
    const its = (name: string): Rule => rule(route !== undefined && Object.hasOwn(route.rules, name) ? route.rules[name] : plan.rules[name]);
    return { ...plan.fact, alone: its("unattended"), business: its("business"), atLimit: route?.atLimit ?? null };
  }

  /** How far the plan behind this AI goes with each of these models, or null where its company gives no such numbers. */
  goes(id: string, models: readonly string[]): Record<string, number> | null {
    const way = Object.hasOwn(WAYS, id) ? WAYS[id] : undefined, goes = way === undefined ? undefined : this.book.plans.get(way[0])?.goes;
    if (goes === undefined || goes.size === 0) return null;
    return Object.fromEntries(models.flatMap((m) => { const n = goes.get(lastPart(m)); return n === undefined ? [] : [[m, n]]; }));
  }

  /** What a model costs by use at the company itself, as it was read on `pricesRead`. Second-hand, so the owner is told where it is from and can change it. */
  price(company: string | null, model: string): Price | null {
    const sold = company === null || !Object.hasOwn(PRICES.sellers, company) ? undefined : PRICES.sellers[company]!.models;
    if (sold === undefined) return null;
    const row = Object.values(sold).find(([name]) => name.toLowerCase() === model.toLowerCase());
    return row === undefined ? null : readPrice({ in: row[1], out: row[2] });
  }
  get pricesRead(): string { return PRICES.read; }

  /** When its maker ends this model, however the AI that offers it writes its name. */
  ends(model: string | null): Ending | null {
    if (model === null) return null;
    const last = model.toLowerCase().split("/").at(-1)!;
    for (const [name, e] of this.book.endings) if (name.split("/").at(-1) === last) return e;
    return null;
  }

  /** Why the plan's own rules forbid work that nobody watches, or null when they don't. */
  forbids(id: string): string | null {
    const f = this.of(id);
    return f?.alone.is === "no" ? `${f.name}'s own rules say it may not work with nobody there.${f.alone.words === "" ? "" : ` ${f.alone.words}`} Choose another AI for this.` : null;
  }
}
