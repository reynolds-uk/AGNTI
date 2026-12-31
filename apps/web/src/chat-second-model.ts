// A second opinion in Chat: which AIs can be asked the same question, and what is said beside the answers. No React here.
import type { Said } from "./chat-store.ts";
import { whenWords } from "./dates.ts";

/** An AI that could be asked now. */
export interface OtherAi { id: string; name: string; notes: boolean; limit: number; words: number; pictures: boolean; web: boolean; /** It can be asked about a project's code. */ code?: boolean; /** It is at its limit until then. */ opens?: string }
/** What an AI can be told of the owner beside the question. */
export type Told = "notes" | "calendar" | "mail";

const LOCAL_ID = "local";
const TOLD = new Set<unknown>(["notes", "calendar", "mail"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const most = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

export const readTold = (v: unknown): Told[] => (Array.isArray(v) ? v.filter((k): k is Told => TOLD.has(k)) : []);

export function readOthers(v: unknown): OtherAi[] {
  return (Array.isArray(v) ? v : []).filter((a): a is Record<string, unknown> => isObj(a) && typeof a.id === "string" && a.id !== "" && typeof a.name === "string" && a.name !== "")
    // Only a plain no means the notes are kept from it.
    .map((a) => ({ id: String(a.id), name: String(a.name), notes: a.notes !== false, limit: most(a.limit), words: most(a.words), pictures: a.pictures === true, web: a.web === true, ...(a.code === true ? { code: true } : {}), ...(typeof a.opens === "string" && Number.isFinite(Date.parse(a.opens)) ? { opens: a.opens } : {}) }));
}

export const isLocal = (id: string): boolean => id === LOCAL_ID;
/** Its name in the middle of a sentence. */
export const calledIn = (ai: { id: string; name: string }): string => (isLocal(ai.id) ? "the local AI" : ai.name);

/** The answers to one question: the first, and every other AI's after it. */
export const answersTo = (said: readonly Said[], first: Said): Said[] => [first, ...said.filter((s) => s.also !== undefined && s.also.first === first.turnId)];

/** Who wrote an answer: its id, or the name alone in a conversation an older version of the app left on this device. */
const writer = (s: Said): string => s.also?.to ?? s.web?.id ?? s.answer?.by?.id ?? (s.answer?.by === undefined ? LOCAL_ID : s.answer.by.name);

/** Whether it is at its limit just now. */
export const shut = (ai: Pick<OtherAi, "opens">, now = new Date()): boolean => ai.opens !== undefined && Date.parse(ai.opens) > now.getTime();
/** Under its name while it is: "At its limit. AGNTI tries it again at 19:11". */
export const shutWords = (ai: Pick<OtherAi, "opens">, now = new Date()): string => `At its limit. AGNTI tries it again ${whenWords(ai.opens!, now)}`;
/** The one AI that can answer now, or null where there is none or a choice. */
export const onlyOne = (others: readonly OtherAi[], now = new Date()): OtherAi | null => { const free = others.filter((a) => !shut(a, now)); return free.length === 1 ? free[0]! : null; };
/** Whether an answer did not come because its AI is at its limit. Then another one is what helps, and trying again is not. */
export const limitSaid = (error: string | null): boolean => error !== null && /limit (?:is|has been) reached/.test(error);

/** The AIs that have not been asked this question and can take it with all that went with it. */
export function othersFor(ais: readonly OtherAi[], answers: readonly Said[], now = new Date()): OtherAi[] {
  const first = answers[0];
  if (first?.turnId === undefined) return [];
  const asked = new Set(answers.map(writer));
  const files = first.files ?? [];
  return ais.filter((a) => !asked.has(a.id) && !asked.has(a.name) && first.text.length <= a.limit
    && (first.web === undefined || a.web) && (first.code === undefined || a.code === true) && (a.pictures || !files.some((f) => f.picture)))
    // Those that can answer now stand first.
    .sort((a, b) => Number(shut(a, now)) - Number(shut(b, now)));
}

export const ANOTHER_TITLE = "Ask another AI too";
/** One is named on the button. What went with the question goes to the other AI as well, so then who gets it is said first. */
export function anotherLabel(others: readonly OtherAi[], withFiles: boolean): string {
  return others.length === 1 && !withFiles ? `Ask ${calledIn(others[0]!)} too` : ANOTHER_TITLE;
}

/** After an answer that did not come. */
export const insteadLabel = (others: readonly OtherAi[]): string => (onlyOne(others) !== null ? `Ask ${calledIn(onlyOne(others)!)} instead` : "Ask another AI instead");

/** In the sheet, under the AIs. */
export function anotherLine(first: Pick<Said, "files" | "web" | "code" | "picked">): string {
  const files = first.files ?? [];
  const what = files.length === 0 ? "the same question" : `the same question, with ${files.length === 1 ? files[0]!.name : `its ${files.length} files`}`;
  const from = first.picked === undefined ? "" : `, with the words of the ${first.picked.kind}`;
  return `It gets ${what}${from}, and not the answer you have.${first.web === undefined ? "" : " It looks on the web too, without your notes."}${first.code === undefined ? "" : " It is shown the project's code too."}`;
}

/** "your calendar and mail" */
export function toldWords(told: readonly Told[]): string {
  return `your ${(["notes", "calendar", "mail"] as const).filter((k) => told.includes(k)).join(" and ")}`;
}

/** Beside a second opinion, when the first AI was told more. */
export function lessLine(first: string, less: readonly Told[]): string | null {
  if (less.length === 0) return null;
  return less.includes("notes") ? `${first} could read them, so the two are not alike.` : `${first} was also told of ${toldWords(less)}, so the two are not alike.`;
}
