// The recordings: what is known of each one in the record, and its sound as a file beside it for as long as it is there.
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readSync, readdirSync, rmSync, statSync, truncateSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { BYTES_A_SECOND, OUTCOME_PARTS } from "../../../../packages/shared/src/recording.ts";
import type { Outcome, Paragraph } from "../../../../packages/shared/src/recording.ts";

export const RECORDING_ID = /^[A-Za-z0-9_-]{22}$/;
/** How long the sound stays after the recording ended, whether or not its words were made: they can be made again until then. */
export const SOUND_DAYS = 7;

export const NO_SOUND = "The sound was deleted before its words were made.";

export interface Recording {
  id: string; title: string; projectId: number | null; confidential: boolean; language: string; writeUp: boolean;
  begunAt: string; /** When there was no more sound to come. */ endedAt: string | null; /** The owner ended it. Without that it only fell silent, and may go on. */ finished: boolean; seconds: number; /** When all of it was words. */ heardAt: string | null;
  paragraphs: Paragraph[]; outcomes: Outcome[]; ai: string | null; aiName: string | null; wroteAt: string | null;
  seenAt: string | null; soundUntil: string | null; problem: string | null;
}
type Row = Record<string, unknown>;
const words = (v: unknown): string | null => (v === null ? null : String(v));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function parsed<T>(v: unknown, one: (x: Record<string, unknown>) => T | null): T[] {
  try { const all: unknown = JSON.parse(String(v)); return Array.isArray(all) ? all.flatMap((x) => { const r = isObj(x) ? one(x) : null; return r === null ? [] : [r]; }) : []; } catch { return []; }
}
const paragraph = (x: Record<string, unknown>): Paragraph | null => (typeof x.text === "string" && typeof x.at === "number" ? { at: x.at, text: x.text } : null);
const outcome = (x: Record<string, unknown>): Outcome | null => (typeof x.text === "string" && OUTCOME_PARTS.includes(x.part as Outcome["part"])
  ? { part: x.part as Outcome["part"], text: x.text, on: Array.isArray(x.on) ? x.on.filter((n): n is number => Number.isSafeInteger(n)) : [], item: Number.isSafeInteger(x.item) ? x.item as number : null } : null);

const toRecording = (r: Row): Recording => ({
  id: String(r.id), title: String(r.title), projectId: r.project_id === null ? null : Number(r.project_id), confidential: Number(r.confidential) === 1, language: String(r.language), writeUp: Number(r.write_up) === 1,
  begunAt: String(r.begun_at), endedAt: words(r.ended_at), finished: Number(r.finished) === 1, seconds: Number(r.seconds), heardAt: words(r.heard_at), paragraphs: parsed(r.paragraphs, paragraph), outcomes: parsed(r.outcomes, outcome),
  ai: words(r.ai), aiName: words(r.ai_name), wroteAt: words(r.wrote_at), seenAt: words(r.seen_at), soundUntil: words(r.sound_until), problem: words(r.problem),
});

export class RecordingStore {
  private readonly db: DatabaseSync;
  private readonly dir: string;
  private readonly now: () => Date;
  constructor(db: DatabaseSync, dataDir: string, now: () => Date) { this.db = db; this.dir = join(dataDir, "recordings"); this.now = now; }

  /** The newest first. The words are left out: only one that is opened needs them. */
  list(): Recording[] {
    return (this.db.prepare(`SELECT id, title, project_id, confidential, language, write_up, begun_at, ended_at, finished, seconds, heard_at, '[]' AS paragraphs, outcomes, ai, ai_name, wrote_at, seen_at, sound_until, problem
      FROM recordings ORDER BY begun_at DESC, id`).all() as Row[]).map(toRecording);
  }
  /** Those whose name or words hold this. */
  find(text: string): Set<string> {
    const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return new Set((this.db.prepare("SELECT id FROM recordings WHERE title LIKE ? ESCAPE '\\' OR paragraphs LIKE ? ESCAPE '\\'").all(like, JSON.stringify(like).slice(1, -1)) as Row[]).map((r) => String(r.id)));
  }
  get(id: string): Recording | null {
    const r = RECORDING_ID.test(id) ? this.db.prepare("SELECT * FROM recordings WHERE id = ?").get(id) as Row | undefined : undefined;
    return r === undefined ? null : toRecording(r);
  }
  /** Those an AI may be told of. */
  open(): string[] { return (this.db.prepare("SELECT id FROM recordings WHERE confidential = 0").all() as Row[]).map((r) => String(r.id)); }
  /** Those whose words are still to be made, the oldest first. */
  unheard(): string[] { return (this.db.prepare("SELECT id FROM recordings WHERE heard_at IS NULL AND problem IS NULL ORDER BY begun_at, id").all() as Row[]).map((r) => String(r.id)); }

  add(o: Pick<Recording, "title" | "projectId" | "confidential" | "language" | "writeUp"> & { begunAt?: Date }): Recording {
    const id = randomBytes(16).toString("base64url");
    this.db.prepare("INSERT INTO recordings (id, title, project_id, confidential, language, write_up, begun_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, o.title, o.projectId, o.confidential ? 1 : 0, o.language, o.writeUp ? 1 : 0, (o.begunAt ?? this.now()).toISOString());
    return this.get(id)!;
  }
  change(id: string, o: Partial<Pick<Recording, "title" | "projectId" | "confidential" | "writeUp">>): void {
    const r = this.get(id);
    if (r === null) return;
    const n = { ...r, ...o };
    this.db.prepare("UPDATE recordings SET title = ?, project_id = ?, confidential = ?, write_up = ? WHERE id = ?").run(n.title, n.projectId, n.confidential ? 1 : 0, n.writeUp ? 1 : 0, id);
  }
  /** There is no more sound to come: the owner ended it, or none came for a while. */
  ended(id: string, finished: boolean): void {
    this.db.prepare("UPDATE recordings SET ended_at = ?, seconds = ?, sound_until = ? WHERE id = ? AND ended_at IS NULL")
      .run(this.now().toISOString(), this.size(id) / BYTES_A_SECOND, new Date(this.now().getTime() + SOUND_DAYS * 24 * 60 * 60_000).toISOString(), id);
    if (finished) this.db.prepare("UPDATE recordings SET finished = 1 WHERE id = ?").run(id);
  }
  /** More sound came for one that had only fallen silent: the line was away for long. Its words are made from the start. */
  goesOn(id: string): void { const r = this.get(id); if (r === null || r.finished) return; this.again(id, r.language); this.db.prepare("UPDATE recordings SET ended_at = NULL, sound_until = NULL WHERE id = ?").run(id); }
  heard(id: string, paragraphs: Paragraph[]): void {
    this.db.prepare("UPDATE recordings SET heard_at = ?, paragraphs = ?, seconds = MAX(seconds, ?), problem = NULL WHERE id = ?").run(this.now().toISOString(), JSON.stringify(paragraphs), this.size(id) / BYTES_A_SECOND, id);
  }
  /** Its words are made again, from the sound that is still there. What an AI wrote of the old ones goes, but for what the owner kept: that is not to be offered a second time. */
  again(id: string, language: string): void {
    const kept = (this.get(id)?.outcomes ?? []).filter((o) => o.item !== null).map((o) => ({ ...o, on: [] }));
    this.db.prepare("UPDATE recordings SET heard_at = NULL, paragraphs = '[]', outcomes = ?, ai = NULL, ai_name = NULL, wrote_at = NULL, seen_at = NULL, problem = NULL, language = ? WHERE id = ?").run(JSON.stringify(kept), language, id);
  }
  wrote(id: string, outcomes: Outcome[], by: { id: string; name: string }): void {
    this.db.prepare("UPDATE recordings SET outcomes = ?, ai = ?, ai_name = ?, wrote_at = ? WHERE id = ?").run(JSON.stringify(outcomes), by.id, by.name, this.now().toISOString(), id);
  }
  outcomes(id: string, outcomes: Outcome[]): void { this.db.prepare("UPDATE recordings SET outcomes = ? WHERE id = ?").run(JSON.stringify(outcomes), id); }
  seen(id: string): void { this.db.prepare("UPDATE recordings SET seen_at = ? WHERE id = ? AND seen_at IS NULL AND heard_at IS NOT NULL").run(this.now().toISOString(), id); }
  wrong(id: string, problem: string | null): void { this.db.prepare("UPDATE recordings SET problem = ? WHERE id = ?").run(problem, id); }
  /** The sound first: a file that nothing names any more would stay for ever. */
  delete(id: string): void { this.deleteSound(id); this.db.prepare("DELETE FROM recordings WHERE id = ?").run(id); }

  // ------------------------------------------------------------ the sound

  private file(id: string): string { if (!RECORDING_ID.test(id)) throw new Error("not a recording"); return join(this.dir, `${id}.pcm`); }
  size(id: string): number { try { return statSync(this.file(id)).size; } catch { return 0; } }
  hasSound(id: string): boolean { return existsSync(this.file(id)); }
  /** Puts sound at the end. What is there already is not put there twice: `at` is where the sender thinks it goes. Gives back how much there is. */
  append(id: string, at: number, sound: Uint8Array): number {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const file = this.file(id);
    let size = this.size(id);
    // Half a number, from a computer that went off while it was written.
    if (size % 2 === 1) { truncateSync(file, size - 1); size -= 1; }
    if (at > size || at % 2 !== 0) return size;
    const fresh = sound.subarray(size - at, sound.length - (sound.length % 2));
    if (fresh.length > 0) { appendFileSync(file, fresh, { mode: 0o600 }); if (size === 0) chmodSync(file, 0o600); }
    return size + Math.max(0, fresh.length);
  }
  read(id: string, from: number, most: number): Uint8Array {
    const f = openSync(this.file(id), "r");
    try { const b = Buffer.alloc(most), n = readSync(f, b, 0, most, from); return b.subarray(0, n - (n % 2)); } finally { closeSync(f); }
  }
  /** One that has no words yet never gets any now, and says so. */
  deleteSound(id: string): void {
    rmSync(this.file(id), { force: true });
    this.db.prepare("UPDATE recordings SET sound_until = NULL, problem = CASE WHEN heard_at IS NULL THEN ? ELSE problem END WHERE id = ?").run(NO_SOUND, id);
  }
  /** Deletes the sound whose days are over, and sound that belongs to nothing. Gives back how many. */
  tidy(): number {
    const now = this.now().toISOString();
    let n = 0;
    for (const { id } of this.db.prepare("SELECT id FROM recordings WHERE sound_until IS NOT NULL AND sound_until <= ?").all(now) as { id: string }[]) { this.deleteSound(id); n++; }
    let files: string[] = [];
    try { files = readdirSync(this.dir); } catch { /* there are none */ }
    for (const f of files) { const id = f.replace(/\.pcm$/, ""); if (f.endsWith(".pcm") && RECORDING_ID.test(id) && this.get(id) === null) { rmSync(join(this.dir, f), { force: true }); n++; } }
    return n;
  }
}
