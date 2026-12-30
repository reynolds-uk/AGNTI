// Looking something up on the web from Chat: who can, what is said before and after, and the pages an answer gave. No React here.
import { answerShape, lineRuns } from "./answer-shape.ts";
import type { Block } from "./answer-shape.ts";
import type { ChatStatus } from "./chat-status.ts";
import { addressShown, siteOf } from "./link-words.ts";

export interface WebAi { id: string; name: string; /** The longest question it takes. */ limit?: number }

export const WEB_LABEL = "Web";
export const WEB_EMPTY_TITLE = "Ask the web";
export const WEB_OFF_LABEL = "Turn Web off";
export const LOOKING_LINE = "Looking on the web. This can take a few minutes.";
export const STILL_LOOKING_LINE = "Still looking on the web";
export const NO_PAGES_LINE = "It gave no pages, so there is nothing to check this against.";
export const WEB_NOT_WITH_FILES = "Web is off for this question: a search could hold what is in a file.";

export function isWebAi(v: unknown): v is WebAi {
  const a = v as { id?: unknown; name?: unknown } | null;
  return typeof a === "object" && a !== null && typeof a.id === "string" && a.id !== "" && typeof a.name === "string" && a.name !== "";
}
export const readWebAis = (v: unknown): WebAi[] => (Array.isArray(v) ? v.filter(isWebAi).map((a) => ({ id: a.id, name: a.name, ...(Number.isSafeInteger(a.limit) && a.limit! > 0 ? { limit: a.limit } : {}) })) : []);

/** Who looks on the web for the next question. It is the AI that answers in Chat, or else one the owner named for this question. */
export type WebLook =
  | { kind: "checking" }
  | { kind: "nobody" }
  | { kind: "ready"; by: WebAi }
  | { kind: "offer"; chosen: string; others: WebAi[] };

export function webLook(status: ChatStatus | null, named: string | null): WebLook {
  if (status === null || status.on !== true) return { kind: "checking" };
  const can = status.web ?? [];
  if (can.length === 0) return { kind: "nobody" };
  const by = can.find((a) => a.id === status.id) ?? can.find((a) => a.id === named);
  return by === undefined ? { kind: "offer", chosen: status.ai?.name ?? "The local AI", others: can } : { kind: "ready", by };
}

/** Said over the box before anything is sent. */
export function webLine(look: WebLook, inProject: boolean): string {
  switch (look.kind) {
    case "checking": return "Checking who can look on the web";
    case "nobody": return "None of your AIs can look on the web now.";
    case "offer": return `${look.chosen} can't look on the web from here.`;
    case "ready": return `${look.by.name} looks on the web, without your notes${inProject ? " or this project's name" : ""}.`;
  }
}
/** Why the question cannot be sent yet, or null. */
export function webWhy(look: WebLook): string | null {
  return look.kind === "ready" ? null : look.kind === "offer" ? "Choose who looks on the web, or turn Web off" : webLine(look, false);
}
export const forThisLabel = (name: string): string => `Use ${name} this time`;

/** Under the question, from the moment it is sent. */
export const webHow = (inProject: boolean): string => `on the web, without your notes${inProject ? " or this project's name" : ""}`;
export const webBy = (name: string, inProject: boolean): string => `${name}, ${webHow(inProject)}`;

/** Who a question for the web goes to when it is tried again: who answers in Chat now, or who it went to before. Null when neither can. */
export function webAgain(status: ChatStatus | null, before: Pick<WebAi, "id" | "name">): Pick<WebAi, "id" | "name"> | null {
  // Until it is known who answers, AGNTI is asked for the same one, and says so if it cannot.
  if (status === null || status.on !== true) return before;
  const look = webLook(status, before.id);
  return look.kind === "ready" ? { id: look.by.id, name: look.by.name } : null;
}
export const webGone = (name: string): string => `${name} can't look on the web from here now. Put the question back in the box to ask another AI, or to ask it without the web.`;

export interface WebPage { href: string; /** What the answer calls it. */ name: string; site: string; /** The address after the site's name. */ rest: string }

function textsOf(blocks: Block[]): string[] {
  return blocks.flatMap((b) => {
    switch (b.kind) {
      case "paragraph": case "heading": return [b.text];
      case "list": return b.items.flatMap(textsOf);
      case "quote": return textsOf(b.blocks);
      case "table": return [...b.head, ...b.rows.flat()];
      default: return [];
    }
  });
}

/** The pages an answer links to, each once, in the order it gave them. */
export function pagesIn(answer: string): WebPage[] {
  const pages = new Map<string, WebPage>();
  for (const run of textsOf(answerShape(answer)).flatMap((t) => lineRuns(t, false))) {
    const site = run.href === undefined ? null : siteOf(run.href);
    if (site === null) continue;
    const href = run.href!;
    const key = href.replace(/#.*$/, "").replace(/\/$/, "");
    // Words such as "1" or the address itself are no name.
    const name = addressShown(run.text, href) === "" || !/\p{L}{2}/u.test(run.text) ? "" : run.text;
    const had = pages.get(key);
    if (had === undefined) pages.set(key, { href, name, site, rest: href.slice(href.indexOf("/", 8)).replace(/^\/$/, "") });
    else if (had.name === "") had.name = name;
  }
  return [...pages.values()].map((p) => ({ ...p, name: p.name === "" ? p.site : p.name }));
}
