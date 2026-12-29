// The AIs screen in every state, with made-up companies.
import type { Ai, Ais } from "../ais-api.ts";
import type { GalleryState } from "./fake-fetch.ts";
import type { AisOpen } from "../ais.tsx";

const ai = (over: Partial<Ai> & Pick<Ai, "id" | "name">): Ai => ({
  kind: "tool", by: over.name, outside: true, notes: false, state: "ready", model: null, models: [], billed: "plan", plan: null, page: null, note: null,
  signIn: { how: "command", command: "harbour login" }, tried: null, company: null, ...over,
});
const today = (h: number, m: number): string => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

export const LOCAL = ai({ id: "local", kind: "local", name: "Local AI", by: "Your own computer", outside: false, notes: true, model: "small-model:4b", billed: "free", signIn: null });
const NORTHLIGHT = ai({ id: "tool:northlight", name: "Northlight", by: "Northlight Labs", models: ["swift", "steady", "deep"], tried: { at: today(9, 41), ok: true, ms: 2140, words: "" } });
const HARBOUR = ai({ id: "tool:harbour", name: "Harbour", by: "Harbour AI", state: "sign-in", billed: null });
const BEACON = ai({ id: "tool:beacon", name: "Beacon", by: "Beacon", state: "sign-in", billed: null, signIn: { how: "code" } });
const QUARRY = ai({ id: "tool:quarry", name: "Quarry Code", by: "Quarry", state: "not-installed", billed: null, page: "https://quarry.example/docs", note: "This plan is made for building software. A lot of everyday chat on it may be seen as the wrong use." });
const SALTMARSH = ai({ id: "key-aaaaaaaaaa", kind: "key", name: "Saltmarsh", by: "api.saltmarsh.example", billed: "use", signIn: null, model: "saltmarsh-large-2", tried: { at: today(8, 5), ok: false, ms: null, words: "Saltmarsh says you have reached its limit, or have no credit. Look at your account there." }, state: "failing" });
const COMPANIES = [
  { id: "northlight", name: "Northlight", keyPage: "https://console.northlight.example/keys" },
  { id: "saltmarsh", name: "Saltmarsh", keyPage: "https://saltmarsh.example/keys" },
  { id: "beacon", name: "Beacon", keyPage: "https://beacon.example/account/keys" },
];

export const MANY: Ais = { chat: "tool:northlight", door: "open", damaged: false, companies: COMPANIES, ais: [LOCAL, NORTHLIGHT, HARBOUR, BEACON, QUARRY, SALTMARSH] };
export const FIRST_DAY: Ais = { ...MANY, chat: "local", door: "not-set-up", ais: [LOCAL, ...[NORTHLIGHT, HARBOUR, BEACON, QUARRY].map((a): Ai => ({ ...a, state: "off", tried: null, models: [] }))] };
const LONG_MODELS = Array.from({ length: 74 }, (_, i) => `saltmarsh-${["large", "small", "swift"][i % 3]}-${2 + Math.floor(i / 3)}${i % 5 === 0 ? "-preview-with-a-very-long-name-2026-12" : ""}`);

export interface AisState extends GalleryState { first?: AisOpen; ais?: Ais; press?: string[] }
const ok = (body: unknown, status = 200) => ({ status, body });
const with_ = (ais: Ais, more: GalleryState["replies"] = {}): GalleryState["replies"] => ({ "GET /api/ais": ok(ais), ...more });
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
  { surface: "Your AIs", state: "Adding one, any address", first: { what: "add", company: "other" }, replies: with_(MANY) },
];
