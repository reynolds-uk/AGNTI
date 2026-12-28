// T74-01: plain facts for the start on Today and the set-up checklist in System.
// Each is a yes or no, read with one small query; nothing about a note or a passkey is returned.
import type { DatabaseSync } from "node:sqlite";
import { sampleState } from "../packs/sample.ts";

export interface FirstDayReply {
  /** The person has kept at least one thing themselves (not an import, not a pack), still current. */
  hasAddedNotes: boolean;
  /** Notes were brought in from files, and some are still current. */
  hasBroughtNotes: boolean;
  /** The sample was loaded at some time, whether or not it has been taken out since. */
  hasSample: boolean;
  /** At least one passkey is set up and not retired. */
  hasPasskey: boolean;
}

function hasItemsFrom(db: DatabaseSync, kind: "conversation" | "file"): boolean {
  try {
    return db.prepare(`
      SELECT 1 AS found FROM records r JOIN sources s ON s.id = r.source_id
      WHERE s.kind = ? AND r.retracted_at IS NULL AND r.superseded_by IS NULL
      LIMIT 1
    `).get(kind) !== undefined;
  } catch {
    return false;
  }
}

export function firstDayFacts(db: DatabaseSync): FirstDayReply {
  let hasSample = false;
  try {
    hasSample = sampleState(db) !== "none";
  } catch {
    hasSample = false;
  }
  let hasPasskey = false;
  try {
    const passkey = db.prepare("SELECT 1 AS found FROM passkeys WHERE retired_at IS NULL LIMIT 1").get();
    hasPasskey = passkey !== undefined;
  } catch {
    hasPasskey = false;
  }
  return {
    hasAddedNotes: hasItemsFrom(db, "conversation"),
    hasBroughtNotes: hasItemsFrom(db, "file"),
    hasSample,
    hasPasskey,
  };
}
