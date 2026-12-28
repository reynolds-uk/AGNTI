// T74-01: two plain facts for the first-day steps on Today and the set-up checklist in System.
// Each is a yes or no, read with one small query; nothing about a note or a passkey is returned.
import type { DatabaseSync } from "node:sqlite";

export interface FirstDayReply {
  /** The person has kept at least one thing themselves (not an import, not a pack), still current. */
  hasAddedNotes: boolean;
  /** At least one passkey is set up and not retired. */
  hasPasskey: boolean;
}

export function firstDayFacts(db: DatabaseSync): FirstDayReply {
  const note = db.prepare(`
    SELECT 1 AS found FROM records r JOIN sources s ON s.id = r.source_id
    WHERE s.kind = 'conversation' AND r.retracted_at IS NULL
    LIMIT 1
  `).get();
  const passkey = db.prepare("SELECT 1 AS found FROM passkeys WHERE retired_at IS NULL LIMIT 1").get();
  return { hasAddedNotes: note !== undefined, hasPasskey: passkey !== undefined };
}
