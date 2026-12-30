// The AIs of companies that may read the owner's notes. These are the ones a calendar or a mailbox can be shown to.
import { isLoose } from "../../../../packages/engines/src/ai-door/tools.ts";
import { isHere } from "./address.ts";
import type { AiStore } from "./store.ts";

/** `loose` is one whose program could use tools of its own, and that is not told of mail. */
export function allowedAis(ais: AiStore): { name: string; loose: boolean }[] {
  if (ais.damaged) return [];
  const { keyed, tools } = ais.get();
  return [...Object.entries(tools).filter(([, t]) => t.notes).map(([id, t]) => ({ name: t.name, loose: isLoose(id) })), ...keyed.filter((k) => k.notes && !isHere(k.root)).map((k) => ({ name: k.name, loose: false }))];
}
export const allowedNames = (ais: AiStore): string[] => allowedAis(ais).map((a) => a.name);
