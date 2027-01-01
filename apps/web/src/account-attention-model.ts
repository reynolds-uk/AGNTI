// The dot on the account button: what it stands for, by the same rule as System's overview.
import { systemHub } from "./system-hub-model.ts";
import type { SystemDoorKey } from "./system-hub-model.ts";
import { systemView } from "./system-model.ts";
import type { SystemReply } from "./system-model.ts";

export interface AccountAttention {
  /** What needs a look, in the overview's own words. */
  words: string;
  /** The System page that holds it, or null for the overview, which lists several. */
  section: SystemDoorKey | null;
}

/**
 * What System's overview would list under "Needs a look", or null when it would list nothing.
 * A set-up step never done is not a fault there, so it is not one here. No reading gives null.
 */
export function accountAttention(reply: SystemReply | null, now: Date): AccountAttention | null {
  if (reply === null) return null;
  const hub = systemHub(systemView(reply, now), null, now);
  const [first] = hub.needs;
  if (first === undefined) return null;
  return hub.needs.length + hub.moreNeeds === 1
    ? { words: `${first.title} ${first.title === "Your notes" ? "need" : "needs"} a look`, section: first.door }
    : { words: hub.sentence, section: null };
}
