// What the owner says in Chat and does not ask: "The landlord said yes to the sign." An AI answers it and forgets it, so AGNTI
// offers to keep it. Plain rules, and careful ones: an offer that does not come costs less than one under every question.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import type { Kind } from "./api.ts";

export const KEEP_SAID_LABEL = "Keep what you said";

const MOST_CHARACTERS = 600;
const FEWEST_WORDS = 4;
/** How a question, a request or a word of politeness begins. */
const ASKS = /^(?:(?:ok|okay|right|so|and|but|well|now|then|also|great|good|thanks|thank you|please|hi|hello|hey|no|yes)[,.!]?\s+)*(?:what|who|whom|whose|where|when|why|how|which|is|are|am|was|were|can|could|should|would|will|shall|may|might|do|does|did|has|have|had|isn't|aren't|don't|doesn't|didn't|write|draft|tell|give|show|list|summari[sz]e|compare|find|make|help|explain|translate|look|check|create|suggest|think|rewrite|shorten|turn|prepare|remind|read|describe|review|research|search|work out|go|carry on|continue|stop|try|use|add|remove|change|put|send|call|book|plan|propose|imagine|suppose|say|name|let's|let us|let me|i want you|i need you|i'd like|i would like|i wonder|i'm wondering|can't you|assume|answer|ask|build|calculate|count|convert|fix|get|open|pick|rank|recommend|repeat|set|sort|start|teach|thanks|thank|please|ok|okay|more|less|same)\b/i;
/** The words by which a sentence says that something is so. */
const SAYS = /\b(?:is|are|was|were|has|have|had|will|won't|isn't|aren't|wasn't|can't|cannot|couldn't|didn't|doesn't|don't|must|needs?|wants?|wanted|costs?|opens?|opened|closes?|closed|starts?|started|ends?|ended|signed|sent|paid|pays|owes?|moved|moves|said|says|told|agreed|agrees|decided|chose|chosen|promised|bought|sold|hired|left|arrives?|arrived|finished|cancelled|accepted|refused|launched|raised|lost|won|knows?|works?|prefers?|likes?|'ll|'ve|'re)\b|(?:'ll|'ve|'re|he's|she's|it's|there's|that's)\b/i;
const DECIDED = /\b(?:(?:i|we)(?:'ve| have)? (?:decided|chosen|chose|agreed)|(?:i'm|we're|i am|we are) going with|it was decided)\b/i;
const PROMISED = /\b(?:i|we)(?:'ll| will| must| have to| need to| (?:have )?promised(?: to)?| owe)\b/i;

/** What kind of note this would be, or null when it asks for something or says too little. */
export function toldKind(text: string): Kind | null {
  const words = text.trim().replace(/[\u2018\u2019]/g, "'");
  if (words.length > MOST_CHARACTERS || words.includes("?") || words.split(/\s+/).length < FEWEST_WORDS) return null;
  // Every sentence counts: "The sign is agreed. Write to the glazier." asks for something.
  const sentences = words.split(/(?<=[.!;:])\s+|\n+/).filter((s) => /\p{L}/u.test(s));
  if (sentences.length === 0 || sentences.some((s) => ASKS.test(s.trim())) || !sentences.some((s) => SAYS.test(s))) return null;
  return DECIDED.test(words) ? "decision" : PROMISED.test(words) ? "commitment" : "note";
}

/** "Remind me to call the bank by Friday": no AI can do that by itself, and a promise with its day does. */
const REMINDS = /^(?:(?:ok|okay|please|hey|hi|and|also)[,.!]?\s+)*(?:(?:can|could|will|would) you\s+(?:please\s+)?)?(?:please\s+)?(?:remind me|don't let me forget|make sure (?:that )?i(?: don't forget)?|i mustn't forget|i must not forget)\s+(?:to\s+|that\s+i\s+(?:must|have to|need to)\s+)?(?=\S+\s+\S)/i;
/** What to keep of what was said: its words, without "remind me to", and what kind of note it is. */
export function toldToKeep(text: string): { text: string; kind: Kind } | null {
  const words = text.trim().replace(/[\u2018\u2019]/g, "'"), asked = REMINDS.exec(words);
  if (asked !== null && words.length <= MOST_CHARACTERS && !/\n/.test(words)) {
    const rest = words.slice(asked[0].length).replace(/\s*\?$/, "").trim();
    return /^(?:about|of|what|who|when|where|why|how)\b/i.test(rest) ? null : { text: rest.charAt(0).toUpperCase() + rest.slice(1), kind: "commitment" };
  }
  const kind = toldKind(text);
  return kind === null ? null : { text: text.trim(), kind };
}

const plain = (text: string): string => ` ${text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** The one project whose name stands in the words. Two, and it is not known which. */
export function projectSaid<P extends { name: string }>(projects: readonly P[], text: string): P | null {
  const said = plain(text), named = projects.filter((p) => plain(p.name).trim().length > 2 && said.includes(plain(p.name)));
  // "Harbour Cafe" also stands in "Harbour Cafe garden": the longest name is the one that is meant.
  const longest = named.filter((p) => !named.some((o) => o !== p && plain(o.name).includes(plain(p.name))));
  return longest.length === 1 ? longest[0]! : null;
}

const KEPT = "agnti.kept-said.v1", MOST_KEPT = 100;
const keptIds = (store?: DeviceStore | null): number[] => { try { const v: unknown = JSON.parse(readDeviceItem(KEPT, store) ?? "[]"); return Array.isArray(v) ? v.filter((n): n is number => Number.isSafeInteger(n)) : []; } catch { return []; } };
/** Which turns were kept from this device, so that nothing is offered twice. */
export const isKeptSaid = (turnId: number, store?: DeviceStore | null): boolean => keptIds(store).includes(turnId);
export function rememberKeptSaid(turnId: number, kept: boolean, store?: DeviceStore | null): void {
  const rest = keptIds(store).filter((n) => n !== turnId);
  writeDeviceItem(KEPT, JSON.stringify(kept ? [...rest, turnId].slice(-MOST_KEPT) : rest), store);
}

const SETTLED = /^(?:(?:we|i)\s+)?(?:decided|agreed|chose|going with|went with|settled on|decision)\b/i;
const HAS_TO = /^(?:(?:i|we)\s+)?(?:need to|must|have to|got to|remember to|don't forget to|to do:?)\s/i;
const DOES = /^(?:apply|arrange|ask|book|bring|buy|call|cancel|chase|check|clean|collect|complete|confirm|contact|deliver|draft|drop|email|file|finish|fix|follow up|get|give|install|invite|invoice|mail|make|meet|message|order|organi[sz]e|pay|phone|pick up|post|prepare|print|publish|put|register|renew|reply|return|review|ring|schedule|send|set up|sign|speak|submit|take|talk|tell|text|test|update|upload|visit|write)\s/i;
/**
 * The same of what is typed under Add a note, where nothing is asked of an AI: there "Call Sam on Monday" is something the owner
 * will do, and "Went with oak" is settled. `hasDay` is whether a day was understood in it.
 */
export function kindToAdd(text: string, hasDay: boolean): "decision" | "commitment" | null {
  const words = text.trim().replace(/[\u2018\u2019]/g, "'");
  const told = toldToKeep(words)?.kind;
  if (told === "decision" || SETTLED.test(words)) return "decision";
  if (!hasDay) return null;
  return told === "commitment" || HAS_TO.test(words) || (DOES.test(words) && !SAYS.test(words)) ? "commitment" : null;
}
