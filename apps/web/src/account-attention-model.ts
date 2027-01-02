// The dot on the account button: what it stands for, by the same rule as System's overview.
import { systemHub } from "./system-hub-model.ts";
import type { SystemDoorKey } from "./system-hub-model.ts";
import { systemView } from "./system-model.ts";
import type { SystemReply } from "./system-model.ts";

export interface AccountAttention {
  /** What needs a look, in the overview's own words. */
  words: string;
  /** The System page that holds it, or null for the overview. */
  section: SystemDoorKey | null;
}

/** What System says needs a look, or null when nothing does. What was never set up is no fault. No reading gives null. */
export function accountAttention(reply: SystemReply | null, now: Date): AccountAttention | null {
  if (reply === null) return null;
  const { needs, sentence } = systemHub(systemView(reply, now)), [first] = needs;
  if (first === undefined) return null;
  return needs.length === 1 ? { words: `${first.title} ${/^(?:Your notes|Backups|AI programs|Mail and calendars|Meetings into words|Notices)$/.test(first.title) ? "need" : "needs"} a look`, section: first.door } : { words: sentence, section: null };
}
