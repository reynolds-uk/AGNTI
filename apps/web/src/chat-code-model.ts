// A question in Chat about a project's code: whose code, who can look, and what is said before and after. No React here.
import type { BuildingView } from "./building-model.ts";
import type { ChatProject } from "./chat-store.ts";
import type { ChatStatus } from "./chat-status.ts";

export interface CodeAi { id: string; name: string; notes: boolean; /** The longest question it takes. */ limit?: number }

export const CODE_LABEL = "Code";
export const CODE_OFF_LABEL = "Turn Code off";
export const CODE_EMPTY_TITLE = "Ask about your code";
export const READING_CODE_LINE = "Reading the code. This can take a few minutes.";
export const STILL_READING_CODE_LINE = "Still reading the code";
export const ADD_CODE_LABEL = "Add its code";
export const LOOK_IN_CODE_LABEL = "Look in the code";
export const CODE_NOT_WITH_FILES = "Code is off for this question: files don't go with it.";

type Code = Pick<BuildingView, "code" | "ais">;

/** The AIs that answer questions and can be kept to a project's code here. */
export function codeAis(status: ChatStatus | null, code: Code | null): CodeAi[] {
  if (status === null || status.on !== true || code === null) return [];
  const kept = new Set(code.ais.filter((a) => a.why === null).map((a) => a.id));
  return (status.ais ?? []).filter((a) => a.code && kept.has(a.id)).map((a) => ({ id: a.id, name: a.name, notes: a.notes, ...(a.limit > 0 ? { limit: a.limit } : {}) }));
}

export type CodeLook =
  | { kind: "checking" }
  | { kind: "nobody" }
  /** No project, or this one, has its code here. `others` are the ones that do. */
  | { kind: "which"; project: ChatProject | null; others: ChatProject[] }
  | { kind: "offer"; chosen: string; others: CodeAi[] }
  | { kind: "ready"; by: CodeAi; project: ChatProject; repo: string };

export function codeLook(status: ChatStatus | null, code: Code | null, project: ChatProject | null, named: string | null): CodeLook {
  if (status === null || status.on !== true || code === null) return { kind: "checking" };
  const can = codeAis(status, code);
  if (can.length === 0) return { kind: "nobody" };
  const its = project === null ? undefined : code.code.find((c) => c.project.id === project.id);
  if (project === null || its === undefined) return { kind: "which", project, others: code.code.map((c) => c.project) };
  const by = can.find((a) => a.id === named) ?? can.find((a) => a.id === status.id);
  return by === undefined ? { kind: "offer", chosen: status.ai?.name ?? "The local AI", others: can } : { kind: "ready", by, project: its.project, repo: its.repo };
}

/** The project a question is about when Code is turned on: the one it is asked in, or the only one there is. */
export const projectOfCode = (code: Code | null, project: ChatProject | null): ChatProject | null => project ?? (code?.code.length === 1 ? code.code[0]!.project : null);

/** Said over the box before anything is sent. */
export function codeLine(look: CodeLook): string {
  switch (look.kind) {
    case "checking": return "Checking who can read the code";
    case "nobody": return "None of your AIs can read code here now. Work, New change says why.";
    case "which": return look.project !== null ? `${look.project.name} has no code here yet.` : look.others.length === 0 ? "None of your projects has its code here yet." : "Whose code is it about?";
    case "offer": return `${look.chosen} can't read code from here.`;
    case "ready": return `${look.by.name} is shown the code of ${look.repo}${look.by.notes ? " and your notes on this project" : ", and none of your notes"}. It changes nothing.`;
  }
}
/** Why the question cannot be sent yet, or null. */
export function codeWhy(look: CodeLook): string | null {
  switch (look.kind) {
    case "ready": return null;
    case "which": return "Choose whose code it is about, or turn Code off";
    case "offer": return "Choose who reads the code, or turn Code off";
    default: return codeLine(look);
  }
}

/** Under the question, from the moment it is sent. */
export const codeHow = (notes: boolean): string => `from the project's code${notes ? " and your notes" : ", without your notes"}`;
export const codeBy = (name: string, notes: boolean): string => `${name}, ${codeHow(notes)}`;

/** Who a question about code goes to when it is tried again: the one it went to before, as long as it can. Null when it cannot. */
export function codeAgain(status: ChatStatus | null, code: Code | null, before: Pick<CodeAi, "id" | "name">): Pick<CodeAi, "id" | "name"> | null {
  // Until it is known who can, AGNTI is asked for the same one, and says so if it cannot.
  if (status === null || status.on !== true || code === null) return before;
  return codeAis(status, code).some((a) => a.id === before.id) ? before : null;
}
export const codeGone = (name: string): string => `${name} can't read code from here now. Put the question back in the box to ask another AI.`;
