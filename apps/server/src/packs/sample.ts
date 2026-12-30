// The sample project, loaded and taken out from the screen. It is always the one pack that ships
// with AGNTI, in the folder named here: no request names a folder, a file or a pack.
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../record/record.ts";
import { importPack } from "./import.ts";
import { listPacks } from "./list.ts";
import type { PackSummary } from "./list.ts";
import { readPack } from "./read-pack.ts";
import type { ReadPack } from "./read-pack.ts";

export const SAMPLE_DIR = fileURLToPath(new URL("../../../../packs/sample", import.meta.url));
/** The name in the sample's pack.json. Its files are known in the record by it. */
export const SAMPLE_NAME = "Sample garden project with measurements, supplier quotes and joinery notes";

export const SAMPLE_MISSING =
  "The sample project did not come with this copy of AGNTI, so there is nothing to load. Everything else works without it.";
export const SAMPLE_NOT_SAVED = "The sample project could not be saved, so nothing was added.";
export const SAMPLE_NOT_TAKEN_OUT = "The sample could not be taken out, so nothing was changed.";

type Row = Record<string, unknown>;
type Reply = { status: number; body: object };

/** "none": never loaded. "in": some of it is in use. "out": it was loaded and has been taken back. */
export type SampleState = "none" | "in" | "out";

const FROM_SAMPLE = "s.kind = 'pack' AND substr(s.title, 1, length(?1)) = ?1";
const PREFIX = `${SAMPLE_NAME}/`;
/** Taking the sample out has no time limit, unlike Undo. */
const ANY_AGE = Number.MAX_SAFE_INTEGER;

function currentItems(db: DatabaseSync): { id: number; projectId: number | null }[] {
  return (db.prepare(`
    SELECT r.id AS id, r.project_id AS project_id
    FROM records r JOIN sources s ON s.id = r.source_id
    WHERE ${FROM_SAMPLE} AND r.retracted_at IS NULL AND r.superseded_by IS NULL
    ORDER BY r.id
  `).all(PREFIX) as Row[]).map((row) => ({
    id: Number(row.id),
    projectId: row.project_id == null ? null : Number(row.project_id),
  }));
}

export function sampleState(db: DatabaseSync): SampleState {
  if (currentItems(db).length > 0) return "in";
  return db.prepare(`SELECT 1 AS found FROM sources s WHERE ${FROM_SAMPLE} LIMIT 1`).get(PREFIX) === undefined
    ? "none"
    : "out";
}

/** Whether a project holds any of the sample's items that are still in use. */
export function holdsSample(db: DatabaseSync, projectId: number): boolean {
  return currentItems(db).some((item) => item.projectId === projectId);
}

/** The projects that held the sample and have held nothing since it was taken out: no item, no job. */
export function emptiedBySample(db: DatabaseSync): Set<number> {
  return new Set((db.prepare(`
    SELECT DISTINCT r.project_id AS id
    FROM records r JOIN sources s ON s.id = r.source_id
    WHERE ${FROM_SAMPLE} AND r.project_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM records x
                      WHERE x.project_id = r.project_id AND x.retracted_at IS NULL AND x.superseded_by IS NULL)
      AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.project_id = r.project_id)
  `).all(PREFIX) as Row[]).map((row) => Number(row.id)));
}

/** The packs in the record, without the sample: it is a project, and the list of projects says all of it. */
export function packsInUse(store: RecordStore): PackSummary[] {
  return listPacks(store).filter((pack) => pack.name !== SAMPLE_NAME);
}

/** Loads the sample. When it is already in, nothing is added and the same project is named. */
export function loadSample(store: RecordStore, dir: string = SAMPLE_DIR): Reply {
  const present = currentItems(store.db);
  if (present.length > 0) {
    return { status: 200, body: { items: 0, projectId: present[0].projectId } };
  }
  let pack: ReadPack;
  try {
    pack = readPack(dir);
    if (pack.name !== SAMPLE_NAME) throw new Error("the folder holds another pack");
  } catch {
    return { status: 404, body: { error: SAMPLE_MISSING } };
  }
  try {
    // Files the record knows are read again here: nothing from them is in use, or the reply above was sent.
    const counts = importPack(store, pack, { again: true });
    return { status: 201, body: { items: counts.items, projectId: currentItems(store.db)[0]?.projectId ?? null } };
  } catch {
    return { status: 500, body: { error: SAMPLE_NOT_SAVED } };
  }
}

/**
 * Takes back every item of the sample that is still in use, and the "done" and "moved" marks made on
 * its promises. The items are kept and marked, as with Undo. What the person added stays.
 */
export function takeOutSample(store: RecordStore): Reply {
  const { db } = store;
  let open = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    open = true;
    const items = currentItems(db);
    const ids = new Set(items.map((item) => item.id));
    const marks = (items.length === 0 ? [] : db.prepare(`
      SELECT r.id AS id, s.locator AS locator FROM records r JOIN sources s ON s.id = r.source_id
      WHERE s.kind = 'conversation' AND s.locator LIKE 'promise:%'
        AND r.retracted_at IS NULL AND r.superseded_by IS NULL
    `).all() as Row[])
      .filter((row) => ids.has(Number(String(row.locator).split(":")[1])))
      .map((row) => Number(row.id));
    for (const id of [...ids, ...marks]) {
      if (!store.retract(id, ANY_AGE)) throw new Error("not taken back");
    }
    db.exec("COMMIT");
    return { status: 200, body: { items: items.length } };
  } catch {
    if (open) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // The plain reply below still stands.
      }
    }
    return { status: 500, body: { error: SAMPLE_NOT_TAKEN_OUT } };
  }
}
