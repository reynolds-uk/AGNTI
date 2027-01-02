// The words of the AIs screen: which AI answers, what each one costs, and what each may see. No React here.
import type { Ai, AiCompany, AiFacts, AiPrice, AiProof, AiRule, Ais, AiTried } from "./ais-api.ts";
import { clock, dayMonth, theDay } from "./dates.ts";
import { guide } from "./guide.ts";

export const AIS_TITLE = "Your AIs";
export const AIS_DOOR_LINE = "Who answers, and what each one may see.";
export const AIS_DOCS_HREF = guide("connect");
export const AIS_DOCS_LABEL = "How this works";
export const AIS_LOADING = "Loading your AIs";
export const AIS_ERROR_TITLE = "Couldn't load your AIs";
export const AIS_WHO = "What they do";
export const AIS_MINE = "Yours";
export const AIS_MORE = "Add another";
export const AIS_ADD = "Another plan, or a key";
export const AIS_ADD_LINE = "Every plan Routes knows that works here, and any company's key";
export const AIS_BUILDS = "You choose one for each change, on Work";
/** At the top of an AI's page, once it can be used. Nothing more has to be pressed. */
export const ADDED_WORDS = "Added, and ready to use.";
export const CHAT_ROLE = "Everyday chat", CHAT_ROLE_ON = "It answers your questions", CHAT_ROLE_OFF = "Another AI answers";
export const BUILD_ROLE = "Building software", BUILD_ROLE_LINE = "Choose it for a change, on Work";
export const AIS_DAMAGED = "The list of your AIs can't be read, so nothing here can be changed. The guide says how to mend it.";
export const AIS_DOOR: Record<"closed" | "not-set-up", string> = {
  closed: "The part of AGNTI that runs these isn't answering. It starts again by itself; look back in a minute.",
  "not-set-up": "These need one more part of AGNTI. On a Mac, ./setup in AGNTI's folder puts it there. It is not ready for Linux yet.",
};

/** What to do when the company's own program is not on the computer. */
export function toolMissing(ai: Pick<Ai, "by" | "name" | "installer" | "only">): string {
  if (ai.only !== undefined) return `It is not on the computer AGNTI runs on. ${ai.installer ? `AGNTI can put it there with its makers' own installer, from ${siteWords(ai.installer)}. It goes in your home folder there.` : "Install it there as its own page says, then look again."}`;
  const why = `AGNTI asks ${ai.name} through ${ai.by}'s own program, and it is not on the computer AGNTI runs on.`;
  return ai.installer ? `${why} AGNTI can put it there with ${ai.by}'s own installer, from ${siteWords(ai.installer)}. It goes in your home folder there.` : `${why} Install it there as ${ai.by}'s page says, then look again.`;
}
export const BUILDS_WITH = "It builds with one of the models your Local AI has. Fetch one there first, then choose it here.";
export const BUILDS_WHERE = "Choose it for a change on Work. It does not answer in Chat.";
export const signOutBody = (ai: Pick<Ai, "by" | "name" | "signIn">): string => (ai.signIn?.how === "key"
  ? `Its key is taken off your computer. The key still works at ${ai.by} until you cancel it there.`
  : `${ai.by}'s program is signed out for everything that uses it on the computer AGNTI runs on. You can sign in again at any time.`);

export type AiTone = "good" | "attention" | "off";
/** "19:45", or its day when that is not today. */
const untilWords = (at: string, now: Date): string => { const d = new Date(at); return d.toDateString() === now.toDateString() ? clock(d) : dayMonth(d); };
export function aiState(ai: Ai, now = new Date()): { words: string; tone: AiTone } {
  if (ai.resting !== undefined && Date.parse(ai.resting.until) > now.getTime()) return { words: `At its limit. Next try ${untilWords(ai.resting.until, now)}`, tone: "attention" };
  // Nobody has asked it since, so nobody knows that it is ready.
  if (ai.resting !== undefined && (ai.state === "ready" || ai.state === "untried")) return { words: "Was at its limit", tone: "attention" };
  switch (ai.state) {
    case "ready": return { words: "Ready", tone: "good" };
    case "untried": return { words: "Not tried yet", tone: "off" };
    case "failing": return { words: "Needs a look", tone: "attention" };
    case "sign-in": return { words: "Not signed in", tone: "off" };
    case "needs-price": return { words: "Say what it costs", tone: "attention" };
    case "needs-model": return { words: "Choose a model", tone: "attention" };
    case "not-installed":
    case "off": return { words: "Not set up", tone: "off" };
  }
}

/** Whether it can be chosen to answer now. */
export function aiUsable(ai: Ai): boolean { return ai.only === undefined && (ai.state === "ready" || ai.state === "untried" || ai.state === "failing"); }

/** Whether it is one of the owner's: it can be used, or it only wants a last answer before it can. */
export function isMine(ai: Ai): boolean { return ai.state !== "sign-in" && ai.state !== "not-installed" && ai.state !== "off"; }

/** Under an AI's name in a list. The list's own heading already says whose computer or whose plan it is. */
export function aiLine(ai: Ai): string {
  if (ai.only !== undefined) return ai.model === null ? "Builds software. Free" : `Builds software. Free, ${ai.model}`;
  if (ai.kind === "local") return ai.model === null ? "Free" : `Free, ${ai.model}`;
  if (ai.kind === "key" && ai.billed === "plan") return ai.model === null ? "On your plan" : `On your plan, ${ai.model}`;
  if (ai.kind === "tool" && ai.billed === "use") return `${ai.by}, billed for each use`;
  return ai.by;
}

export function notesWords(ai: Pick<Ai, "kind" | "notes">): string {
  if (ai.kind === "local") return "reads your notes";
  return ai.notes ? "may read your notes" : "can't see your notes";
}

/** Under "Everyday chat". */
export function chatLine(ais: Ais): string {
  const ai = ais.ais.find((a) => a.id === ais.chat);
  if (!ai || (ai.kind === "local" && ai.state === "off")) return "Nobody yet. Choose one.";
  return aiUsable(ai) ? `${ai.name}, ${notesWords(ai)}` : `${ai.name}, ${aiState(ai).words.toLowerCase()}`;
}

/** Beside an answer another AI wrote. */
export const notesHow = (notes: boolean): string => (notes ? "with your notes" : "without your notes");
/** Beside who wrote an answer, when it was not the one that was asked. */
export const overLine = (from: string): string => `${from} is at its limit`;
export const writtenBy = (by: { name: string; notes: boolean }): string => `${by.name}, ${notesHow(by.notes)}`;
/** On an empty Chat, when the AI that answers cannot see the notes. */
export const blindLine = (name: string): string => `Ask ${name} anything. It can't see your notes; what you keep here is still kept in your notes.`;
export const LOCAL_AI_NAME = "Local AI";

export function costSentence(ai: Ai): string {
  if (ai.only !== undefined) return "A free, open program that builds software with a model on your own computer. The code goes to no company.";
  if (ai.billed === "free") return "Free, unless you set it up to pass questions on. AGNTI asks it on your own computer and nowhere else.";
  if (ai.billed === "plan" && ai.kind === "key") return "Uses the plan you pay for by the month.";
  if (ai.billed === "use") return ai.kind === "tool"
    ? `Signed in with a key, so ${ai.by} bills you for each use.`
    : `Billed for each use by ${ai.by}. AGNTI stops asking it when your monthly limit is reached.`;
  if (ai.kind === "tool") return `Uses the plan you already pay ${ai.by} for, through the company's own tool.`;
  return "AGNTI asks it on your own computer. Whether it passes your words on is up to what runs there.";
}

export const PLANS_WITH_KEY = "In the order of the alphabet: AGNTI favours none of them, and trusts each only as far as it has shown.";
/** The plans and the ones paid by use, apart. */
export function companiesBy(all: readonly AiCompany[]): { title: string; all: AiCompany[]; other: boolean }[] {
  const plans = all.filter((c) => c.plan !== undefined), use = all.filter((c) => c.plan === undefined);
  return [...(plans.length > 0 ? [{ title: "Plans, paid by the month", all: plans, other: false }] : []), { title: "Paid by use", all: use, other: true }];
}
const sentence = (said: string, more: string): string => (more === "" ? said : `${said} ${more}`);
/** Whether the plan's own rules let it work with nobody there. */
export function aloneWords(name: string, r: AiRule): string {
  switch (r.is) {
    case "yes": return sentence("Allowed.", r.words);
    case "no": return sentence("Not allowed, so AGNTI gives it nothing to do by itself.", r.words);
    case "limited": return sentence("Allowed within limits.", r.words);
    case "not-said": return sentence(`${name} does not say.`, r.words !== "" ? r.words : "That is for you to judge before you give it a standing job.");
  }
}
export function businessWords(name: string, r: AiRule): string {
  switch (r.is) {
    case "yes": return sentence("Allowed.", r.words);
    case "no": return sentence("Not allowed.", r.words);
    case "limited": return sentence("Allowed within limits.", r.words);
    case "not-said": return sentence(`${name} does not say.`, r.words);
  }
}
/** The facts of a plan, each under its name. What nobody said is left out. */
export function factLines(name: string, f: AiFacts): [string, string][] {
  return ([["Price", f.costs], ["What it gives", f.gives], ["When it starts again", f.resets ?? ""], ["When it is used up", f.atLimit ?? ""], ["Work with nobody there", aloneWords(name, f.alone)], ["Work for a business", businessWords(name, f.business)], ["What happens to your words", f.data ?? ""]] as [string, string][]).filter(([, w]) => w !== "");
}
/** A model that ends, or has ended. */
export function endsWords(model: string, ends: NonNullable<Ai["ends"]>, today = new Date()): string {
  const d = new Date(`${ends.on}T12:00:00`), over = d.getTime() < today.getTime();
  return `${model} ${over ? "ended" : "ends"} on ${theDay(d)}.${ends.instead.length === 0 ? " Choose another model." : ` Its maker names ${ends.instead.map((m) => m.split("/").at(-1)).join(" or ")} instead.`}`;
}
export function planRead(plan: Pick<AiFacts, "read">): string {
  const d = new Date(`${plan.read}T12:00:00`);
  return `${Number.isNaN(d.getTime()) ? "Read" : `Read on ${theDay(d)}`} on the company's own pages, which may have changed.`;
}

export const PROOF_TITLE = "Working by itself";
export const PROOF_WHAT = "Every AI takes the same short test on made-up notes before it does a standing job or writes a summary with nobody watching. What you ask it yourself is never held back.";
export function proofWords(ai: Pick<Ai, "name" | "model">, p: AiProof): string {
  const right = p.tests.filter((t) => t.ok).length, all = p.tests.length, of = ai.model === null ? "" : ` with ${ai.model}`;
  switch (p.state) {
    case "none": return `Not proven yet${of}.`;
    case "testing": return `Being tested: ${p.did} of ${p.of} answered.`;
    case "proven": return `Proven${of}: ${right} of ${all} right.`;
    case "failed": return `Did not pass${of}: ${right} of ${all} right, so it does nothing by itself.`;
    case "allowed": return `Did not pass${of}: ${right} of ${all} right. You let it work by itself anyway.`;
  }
}
/** What the owner's own choices said, when the names were hidden. */
export const blindWords = (p: AiProof): string | null => (p.picks === null || p.picks.of === 0 ? null : `When you compared AIs without seeing the names, you chose its answer ${p.picks.won} of ${p.picks.of} ${p.picks.of === 1 ? "time" : "times"}.`);

export function triedWords(tried: AiTried): string {
  if (!tried.ok) return tried.words;
  if (tried.ms === null) return "It answered.";
  const s = tried.ms / 1000;
  return `It answered in ${s < 10 ? s.toFixed(1) : String(Math.round(s))} seconds.`;
}

/** "$2.50 sent, $10 written", or what is missing. */
export function priceWords(price: AiPrice | null | undefined): string {
  if (!price) return "Not said yet";
  if (price.in === 0 && price.out === 0) return "It costs nothing";
  const d = (n: number): string => `$${Number.isInteger(n) ? n : n === Number(n.toFixed(2)) ? n.toFixed(2) : n}`;
  return `${d(price.in)} for what is sent, ${d(price.out)} for what it writes`;
}
export const PRICE_LINE = "The company's price page gives two prices in dollars for a million tokens: input is what is sent, output is what it writes. AGNTI needs both to stop at your monthly limit.";
/** A price as typed. A dollar sign and a comma for a point are taken as they are meant. */
export function readTypedPrice(sent: string, written: string): AiPrice | null {
  const n = (v: string): number => { const t = v.replace(/[$\s]/g, "").replace(",", "."); return /^\d+(\.\d+)?$|^\.\d+$/.test(t) ? Number(t) : Number.NaN; };
  const price = { in: n(sent), out: n(written) };
  return price.in <= 10_000 && price.out <= 10_000 ? price : null;
}

export const NOTES_PRIVATE = "Keep private";
export const NOTES_SHARED = "It may read them";
export function notesSentence(ai: Ai): string {
  if (ai.kind === "local") return "It is told where your projects stand, and reads the notes that match your question. AGNTI sends them nowhere but there.";
  return ai.notes
    ? `When you ask something, where your projects stand and the notes that bear on it are sent to ${ai.name} with your question. Notes marked confidential never are.`
    : `It sees only what you type in Chat. It is never sent a note, or an answer another AI wrote from one.`;
}
export const notesQuestion = (ai: Ai): string => `Let ${ai.name} read your notes?`;
export const notesQuestionBody = (ai: Ai): string =>
  `It is then told where your projects stand, what you did lately and the notes that bear on your question: up to 6,000 words go to ${ai.outside ? ai.by : ai.name} each time, and up to 20,000 words of a project when it writes where that project stands. Notes marked confidential are never sent. You can turn this off, but not take back what was sent.`;

export const modelWords = (ai: Ai): string => ai.model ?? (ai.kind === "tool" && ai.needsModel !== true ? "Its own choice" : "None yet");

/** What is known of one model, for whoever has only its name to go by. */
export function modelLine(ai: Pick<Ai, "suggests" | "goes">, model: string): string | undefined {
  const best = ai.suggests?.model === model;
  if (best && ai.suggests!.why === "largest") return "The largest on this computer, so it gets the most right. AGNTI begins with it.";
  const far = ai.goes?.[model];
  if (far === undefined) return undefined;
  if (far > 0.99) return `Your plan goes furthest with it.${best ? " AGNTI begins with it." : ""}`;
  return far >= 0.67 ? "Goes nearly as far" : `Uses your plan up about ${Math.round(1 / far)} times as fast`;
}
export const MODELS_WHAT: Record<"furthest" | "largest" | "price", string> = {
  furthest: "All of these are in your plan. They differ in how fast they use it up, by what Routes read at the company. Change it at any time.",
  largest: "These are the models your Local AI has. A larger one gets more right, and takes longer.",
  price: "What each costs is for a million tokens, about 750,000 words.",
};

const MOST_SHOWN = 60;
/** The models that match what was typed, with the one in use on top, and how many more there are. */
export function matchModels(models: readonly string[], typed: string, inUse: string | null = null): { shown: string[]; more: number } {
  const words = typed.trim().toLowerCase().split(/\s+/).filter((w) => w !== "");
  const found = models.filter((m) => words.every((w) => m.toLowerCase().includes(w)));
  if (inUse !== null && found.includes(inUse)) found.unshift(...found.splice(found.indexOf(inUse), 1));
  return { shown: found.slice(0, MOST_SHOWN), more: Math.max(0, found.length - MOST_SHOWN) };
}

export function siteWords(address: string): string { try { return new URL(address).host; } catch { return address; } }

/**
 * Whether its page has the step to sign in. A tool that cannot say whether it is signed in has it until it has answered:
 * otherwise "Sign in under Your AIs" would lead to a page without a way to do so.
 */
export function offersSignIn(ai: Pick<Ai, "state" | "signIn" | "signsOut">): boolean {
  return ai.signIn !== null && (ai.state === "sign-in" || (ai.signIn.how !== "code" && ai.signsOut !== true && (ai.state === "untried" || ai.state === "failing")));
}

/** Two letters for an AI in a list: its first two capitals, or the first two letters, so that two names that begin alike are told apart. */
export function markLetters(name: string): string {
  const capitals = name.match(/\p{Lu}/gu) ?? [];
  return capitals.length > 1 ? capitals.slice(0, 2).join("") : [...name.trim()].slice(0, 2).join("").replace(/^./u, (c) => c.toUpperCase());
}
