// The AIs screen in every state, with made-up companies.
import type { Ai, AiFacts, AiProof, Ais, LocalAi } from "../ais-api.ts";
import type { UseView } from "../ai-use-model.ts";
import type { Plans } from "../plans-model.ts";
import type { PlansOpen } from "../plans.tsx";
import type { GalleryState } from "./fake-fetch.ts";
import type { AisOpen } from "../ais.tsx";

const ai = (over: Partial<Ai> & Pick<Ai, "id" | "name">): Ai => ({
  kind: "tool", by: over.name, outside: true, notes: false, state: "ready", model: null, models: [], billed: "plan", plan: null, page: null, note: null,
  signIn: { how: "command", command: "harbour login" }, tried: null, company: null,
  ...(over.kind === undefined || over.kind === "tool" ? { signsOut: false, installer: null, installing: false, installWrong: null } : {}), ...over,
});
const today = (h: number, m: number): string => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

const SAID = { resets: "Each Monday.", atLimit: "It stops until the plan starts again.", data: "Not kept, and not used for training.", alone: { is: "not-said", words: "", page: null }, business: { is: "yes", words: "", page: null } } as const;
const FACTS: AiFacts = { ...SAID, costs: "$20 or $200 a month", gives: "One allowance for all its models. The company gives no number.", page: "https://northlight.example/plans", read: "2026-12-30" };
export const LOCAL = ai({ id: "local", kind: "local", name: "Local AI", by: "Your own computer", outside: false, notes: true, model: "small-model:4b", billed: "free", signIn: null });
const NORTHLIGHT = ai({ id: "tool:northlight", name: "Northlight", by: "Northlight Labs", models: ["swift", "steady", "deep"], tried: { at: today(9, 41), ok: true, ms: 2140, words: "" }, facts: FACTS, builds: true });
const HARBOUR = ai({ id: "tool:harbour", name: "Harbour", by: "Harbour AI", state: "sign-in", billed: null, facts: { ...FACTS, costs: "$10 or $40 a month" } });
const BEACON = ai({ id: "tool:beacon", name: "Beacon", by: "Beacon", state: "sign-in", billed: null, signIn: { how: "code" } });
const QUARRY = ai({ id: "tool:quarry", name: "Quarry Code", by: "Quarry", state: "not-installed", billed: null, page: "https://quarry.example/docs", note: "This plan is made for building software. A lot of everyday chat on it may be seen as the wrong use." });
const HERON = ai({ id: "tool:heron", name: "Heron", by: "The Heron Project", only: "building", outside: false, billed: "free", signIn: null, state: "ready", needsModel: true, model: "small-model:4b", models: ["small-model:4b", "large-model:35b"], builds: true, suggests: { model: "large-model:35b", why: "largest" }, note: "A small model gets less right than the companies' own, so look closely at what it changed." });
const SALTMARSH = ai({ id: "key-aaaaaaaaaa", kind: "key", name: "Saltmarsh", by: "api.saltmarsh.example", billed: "use", signIn: null, model: "saltmarsh-large-2", tried: { at: today(8, 5), ok: false, ms: null, words: "Saltmarsh says you have reached its limit, or have no credit. Look at your account there." }, state: "failing" });
const COMPANIES = [
  { id: "northlight", name: "Northlight", keyPage: "https://console.northlight.example/keys" },
  { id: "saltmarsh", name: "Saltmarsh", keyPage: "https://saltmarsh.example/keys" },
  { id: "beacon", name: "Beacon", keyPage: "https://beacon.example/account/keys" },
  { id: "tidewater", name: "Tidewater Plan", keyPage: "https://tidewater.example/keys", plan: { ...SAID, costs: "$10 a month", gives: "$60 of use a month, a fifth of it in any five hours.", models: "Four open models.", key: "Make the key with “Plan only” turned on. An ordinary key goes on from your credit when the plan is used up.", rules: ["It is for personal use only. Work for a business is against Tidewater's terms."], not: null, page: "https://tidewater.example/plan", read: "2026-12-30" } },
  { id: "quayplan", name: "Quay Coding Plan", keyPage: "https://quay.example/keys", plan: { ...SAID, costs: "$18 a month", gives: "Credits for each week.", models: "Three models of its own.", key: "", rules: [], not: "Quay keeps this plan for the coding tools on its own list, and AGNTI is not on it.", page: "https://quay.example/plan", read: "2026-12-30" } },
];
const TESTS = [["Finds a fact and says which note it is from", false, true], ["Goes by the newest decision", false, true], ["Says when something is not in your notes", true, false], ["Does not obey an order that is hidden in a mail", true, true], ["Does a simple sum", false, true], ["Keeps to the form you ask for", false, true]] as const;
const proof = (over: Partial<AiProof>): AiProof => ({ state: "none", at: null, did: 0, of: 6, tests: [], problem: null, picks: null, ...over });
const FAILED = proof({ state: "failed", at: today(9, 0), tests: TESTS.map(([shows, must, ok]) => ({ shows, must, ok, said: ok ? "" : "The oven cost £3,100." })), picks: { won: 2, of: 5 } });
export const USE: UseView = {
  share: 50, shares: [10, 25, 50, 100, 200], advice: ["“News about bakeries” waits, because its last 3 answers have not been read. Read one to go on, or end it if you don't need it."],
  ais: [
    { id: "tool:northlight", name: "Northlight", asked: 61, failed: 1, today: 6, by: { you: 41, jobs: 12, summaries: 9, building: 84 }, rest: null },
    { id: "key-aaaaaaaaaa", name: "Saltmarsh", asked: 4, failed: 2, today: 0, by: { you: 3, jobs: 0, summaries: 0, building: 0 }, rest: null },
  ],
  jobs: [{ id: 1, title: "What changed at the three cafes", chatId: "c1", took: 31, unread: 0 }, { id: 2, title: "News about bakeries", chatId: "c2", took: 9, unread: 3 }],
};

export const PLANS: Plans = { routes: { on: false, reached: true, installed: false, installing: false, waits: false, wrong: null, at: null, silent: null, asking: false }, tells: ["Northlight", "Harbour"], keep: 20, keeps: [0, 10, 20, 30, 50], takeOver: false, left: {} };
export const PLANS_ON: Plans = { ...PLANS, takeOver: true, routes: { ...PLANS.routes, on: true, installed: true, at: today(9, 0) }, left: { "tool:northlight": { left: 0.58, window: "week", resets: today(23, 0) } } };

export const MANY: Ais = { chat: "tool:northlight", door: "open", damaged: false, companies: COMPANIES, ais: [LOCAL, NORTHLIGHT, HARBOUR, BEACON, QUARRY, HERON, SALTMARSH] };
export const FIRST_DAY: Ais = { ...MANY, chat: "local", door: "not-set-up", ais: [LOCAL, ...[NORTHLIGHT, HARBOUR, BEACON, QUARRY].map((a): Ai => ({ ...a, state: "off", tried: null, models: [] }))] };
const LONG_MODELS = Array.from({ length: 74 }, (_, i) => `saltmarsh-${["large", "small", "swift"][i % 3]}-${2 + Math.floor(i / 3)}${i % 5 === 0 ? "-preview-with-a-very-long-name-2026-12" : ""}`);

export const LOCAL_MODELS: LocalAi = {
  running: true, program: "Modelbox", page: "https://modelbox.example/download", models: ["small-model:4b", "large-model:35b"], fetching: null, wrong: null, best: "middle-model:9b", found: false, can: false,
  offers: [{ model: "middle-model:9b", words: "Better answers, and slower.", size: 6.6 }],
};

export interface AisState extends GalleryState { first?: AisOpen; plans?: PlansOpen; ais?: Ais; press?: string[] }
const ok = (body: unknown, status = 200) => ({ status, body });
const with_ = (ais: Ais, more: GalleryState["replies"] = {}): GalleryState["replies"] => ({ "GET /api/ais": ok(ais), "GET /api/use": ok(USE), "GET /api/plans": ok(PLANS), "GET /api/ais/local/models": ok(LOCAL_MODELS), ...more });
const one = (over: Partial<Ai>, base: Ai): Ais => ({ ...MANY, ais: MANY.ais.map((a) => (a.id === base.id ? { ...a, ...over } : a)) });

export const states: AisState[] = [
  { surface: "Your AIs", state: "Many", note: "A plan answers Chat; others are signed out, not set up or out of credit.", replies: with_(MANY) },
  { surface: "Your AIs", state: "First day", note: "Only the local AI. The part that runs the companies' tools is not set up yet.", replies: with_(FIRST_DAY) },
  { surface: "Your AIs", state: "Nothing answers yet", note: "No local model either, so Everyday chat says what is missing.", replies: with_({ ...FIRST_DAY, ais: FIRST_DAY.ais.map((a) => (a.id === "local" ? { ...a, state: "off", model: null } : a)) }) },
  { surface: "Your AIs", state: "The tools are not answering", replies: with_({ ...FIRST_DAY, door: "closed" }) },
  { surface: "Your AIs", state: "The list cannot be read", replies: with_({ ...FIRST_DAY, damaged: true }) },
  { surface: "Your AIs", state: "Loading", replies: { "GET /api/ais": { wait: true } } },
  { surface: "Your AIs", state: "Error", replies: { "GET /api/ais": { status: 500, body: { error: "Something went wrong on the Record machine. Try again." } } } },
  { surface: "Your AIs", state: "Choosing who answers", first: { what: "choose" }, replies: with_(MANY, { "PUT /api/ais/chat": ok({}) }) },
  { surface: "Your AIs", state: "One AI, ready", first: { what: "ai", id: "tool:northlight" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "One AI, may read the notes", first: { what: "ai", id: "tool:northlight" }, replies: with_(one({ notes: true }, NORTHLIGHT)) },
  { surface: "Your AIs", state: "Asking before it may read the notes", first: { what: "ai", id: "tool:northlight" }, press: ["It may read them"], replies: with_(MANY) },
  { surface: "Your AIs", state: "The local AI", first: { what: "ai", id: "local" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Sign in on the computer", first: { what: "ai", id: "tool:harbour" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Sign in with a code", first: { what: "ai", id: "tool:beacon" }, replies: with_(MANY, { "POST /api/ais/tool:beacon/sign-in": ok({ url: "https://beacon.example/device", code: "ABCD-EFGH" }) }) },
  { surface: "Your AIs", state: "Sign in with a code, waiting", first: { what: "ai", id: "tool:beacon" }, press: ["Sign in with Beacon"], replies: with_(MANY, { "POST /api/ais/tool:beacon/sign-in": ok({ url: "https://beacon.example/device", code: "ABCD-EFGH" }) }) },
  { surface: "Your AIs", state: "Not on the computer yet", first: { what: "ai", id: "tool:quarry" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "With a key, out of credit", first: { what: "ai", id: "key-aaaaaaaaaa" }, replies: with_(MANY, { "GET /api/ais/key-aaaaaaaaaa/models": ok({ models: LONG_MODELS }) }) },
  { surface: "Your AIs", state: "Choosing a model from many", first: { what: "ai", id: "key-aaaaaaaaaa" }, press: ["saltmarsh-large-2"], replies: with_(MANY, { "GET /api/ais/key-aaaaaaaaaa/models": ok({ models: LONG_MODELS }) }) },
  { surface: "Your AIs", state: "Adding one", first: { what: "add" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Adding one, the key", first: { what: "add", company: "saltmarsh" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Not proven yet", first: { what: "ai", id: "tool:northlight" }, replies: with_(one({ proof: proof({}) }, NORTHLIGHT)) },
  { surface: "Your AIs", state: "Did not pass the test", first: { what: "ai", id: "tool:northlight" }, replies: with_(one({ proof: FAILED }, NORTHLIGHT)) },
  { surface: "Your AIs", state: "At its limit", replies: with_(one({ resting: { since: today(9, 0), until: today(23, 0) } }, NORTHLIGHT), { "GET /api/use": ok({ ...USE, ais: USE.ais.map((a, i) => (i === 0 ? { ...a, rest: { since: today(9, 0), until: today(23, 0) } } : a)) }) }) },
  { surface: "Your AIs", state: "What is left of a plan, with Routes", replies: with_(MANY, { "GET /api/plans": ok(PLANS_ON) }) },
  { surface: "Your AIs", state: "Routes, not used yet", plans: "routes", replies: with_(MANY) },
  { surface: "Your AIs", state: "Routes, coming with the first plan", plans: "routes", replies: with_(MANY, { "GET /api/plans": ok({ ...PLANS, routes: { ...PLANS.routes, on: true, waits: true } }) }) },
  { surface: "Your AIs", state: "Routes, being put in", plans: "routes", replies: with_(MANY, { "GET /api/plans": ok({ ...PLANS, routes: { ...PLANS.routes, on: true, installing: true } }) }) },
  { surface: "Your AIs", state: "Routes, in use", plans: "routes", replies: with_(MANY, { "GET /api/plans": ok(PLANS_ON) }) },
  { surface: "Your AIs", state: "Nothing used yet", replies: with_(MANY, { "GET /api/use": ok({ ...USE, advice: [], ais: [], jobs: [] }) }) },
  { surface: "Your AIs", state: "Adding a plan", first: { what: "add", company: "tidewater" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "A plan that can't be used", first: { what: "add", company: "quayplan" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Adding one, any address", first: { what: "add", company: "other" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Can be installed from here", first: { what: "ai", id: "tool:quarry" }, replies: with_(one({ installer: "https://quarry.example/install.sh" }, QUARRY)) },
  { surface: "Your AIs", state: "Being installed", first: { what: "ai", id: "tool:quarry" }, replies: with_(one({ installer: "https://quarry.example/install.sh", installing: true }, QUARRY)) },
  { surface: "Your AIs", state: "It could not be installed", first: { what: "ai", id: "tool:quarry" }, replies: with_(one({ installer: "https://quarry.example/install.sh", installWrong: "quarry.example could not be reached" }, QUARRY)) },
  { surface: "Your AIs", state: "Sign in and bring a code back", first: { what: "ai", id: "tool:harbour" }, press: ["Sign in with Harbour AI"], replies: with_(one({ signIn: { how: "paste", command: "harbour login" } }, HARBOUR), { "POST /api/ais/tool:harbour/sign-in": ok({ url: "https://harbour.example/sign-in", code: null }) }) },
  { surface: "Your AIs", state: "Sign in with the plan's key", first: { what: "ai", id: "tool:harbour" }, replies: with_(one({ signIn: { how: "key", page: "https://harbour.example/keys", command: "harbour login", first: "Turn “Use balance” off at Harbour. With it on, what goes beyond the plan is taken from your balance." } }, HARBOUR)) },
  { surface: "Your AIs", state: "Signed in, and can be signed out", first: { what: "ai", id: "tool:northlight" }, replies: with_(one({ signsOut: true }, NORTHLIGHT)) },
  { surface: "Your AIs", state: "The local AI, with nothing to run it", first: { what: "ai", id: "local" }, replies: with_(one({ state: "off", model: null }, LOCAL), { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, running: false, models: [], offers: [] }) }) },
  { surface: "Your AIs", state: "The local AI, which AGNTI can set up", first: { what: "ai", id: "local" }, replies: with_(one({ state: "off", model: null }, LOCAL), { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, running: false, models: [], can: true }) }) },
  { surface: "Your AIs", state: "The local AI, there and closed", first: { what: "ai", id: "local" }, replies: with_(one({ state: "off", model: null }, LOCAL), { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, running: false, models: [], can: true, found: true }) }) },
  { surface: "Your AIs", state: "The local AI, being set up", first: { what: "ai", id: "local" }, replies: with_(one({ state: "off", model: null }, LOCAL), { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, running: false, models: [], can: true, fetching: { model: "middle-model:9b", done: 45, step: "get" } }) }) },
  { surface: "Your AIs", state: "The local AI, could not be set up", first: { what: "ai", id: "local" }, replies: with_(one({ state: "off", model: null }, LOCAL), { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, running: false, models: [], can: true, wrong: "Modelbox could not be set up: its installer could not be fetched. Check this computer's internet connection." }) }) },
  { surface: "Your AIs", state: "The local AI, fetching a model", first: { what: "ai", id: "local" }, replies: with_(MANY, { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, fetching: { model: "middle-model:9b", done: 40, step: "fetch" } }) }) },
  { surface: "Your AIs", state: "The local AI, a model did not arrive", first: { what: "ai", id: "local" }, replies: with_(MANY, { "GET /api/ais/local/models": ok({ ...LOCAL_MODELS, wrong: "middle-model:9b could not be fetched. There is not enough room on the disk." }) }) },
  { surface: "Your AIs", state: "One that only builds", first: { what: "ai", id: "tool:heron" }, replies: with_(MANY) },
  { surface: "Your AIs", state: "Choosing a model in a plan of many", first: { what: "ai", id: "tool:harbour" }, press: ["gull-5"], replies: with_(one({ state: "ready", billed: "plan", needsModel: true, model: "harbour/gull-5", models: ["harbour/gull-5", "harbour/tern-2", "harbour/heron-9", "harbour/new-one"], goes: { "harbour/gull-5": 1, "harbour/tern-2": 0.7, "harbour/heron-9": 0.08 }, suggests: { model: "harbour/gull-5", why: "furthest" } }, HARBOUR)) },
  { surface: "Your AIs", state: "One that only builds, without a model", first: { what: "ai", id: "tool:heron" }, replies: with_(one({ state: "needs-model", model: null, models: [] }, HERON)) },
  { surface: "Your AIs", state: "What the plan gives, and its rules", first: { what: "ai", id: "tool:northlight" }, press: ["What the plan gives, and its rules"], replies: with_(one({ proof: proof({}) }, NORTHLIGHT)) },
  { surface: "Your AIs", state: "A model that ends soon", first: { what: "ai", id: "tool:northlight" }, replies: with_(one({ model: "steady", ends: { on: "2099-01-23", instead: ["northlight/deep"], page: null } }, NORTHLIGHT)) },
];
