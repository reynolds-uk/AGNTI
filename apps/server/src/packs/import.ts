// Imports a Project Pack into the record, keeping where each item came from.
import { createHash } from "node:crypto";
import { RecordStore } from "../record/record.ts";
import type { Kind, Life } from "../record/record.ts";

export interface PackFileItem {
  line: number;
  kind: string;
  text: string;
}

export interface PackFile {
  path: string;
  fingerprint: string;
  items: PackFileItem[];
}

export interface Pack {
  name: string;
  project: string | null;
  life: Life;
  confidential: boolean;
  files: PackFile[];
}

const KINDS: readonly Kind[] = ["fact", "decision", "commitment", "note"];

function toKind(kind: string): Kind {
  return (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "note";
}

function fingerprintHash(fingerprint: string): string {
  return createHash("sha256").update(fingerprint).digest("hex");
}

export function importPack(
  store: RecordStore,
  pack: Pack,
): { files: number; items: number; skipped: number } {
  let files = 0;
  let items = 0;
  let skipped = 0;

  store.db.exec("BEGIN");
  try {
    let projectId: number | undefined;
    if (pack.project !== null) {
      const existing = store.listProjects().find((project) => project.name === pack.project);
      projectId = existing ? existing.id : store.addProject(pack.project, pack.life);
    }

    const findSource = store.db.prepare(
      "SELECT id FROM sources WHERE title = ? AND content_hash = ? LIMIT 1",
    );

    for (const file of pack.files) {
      const title = `${pack.name}/${file.path}`;
      const hash = fingerprintHash(file.fingerprint);
      const previous = findSource.get(title, hash) as { id?: unknown } | undefined;
      if (previous) {
        skipped++;
        continue;
      }

      const sourceId = store.addSource({
        kind: "pack",
        title,
        content: file.fingerprint,
      });

      for (const item of file.items) {
        store.save({
          kind: toKind(item.kind),
          text: item.text,
          origin: "said",
          sourceId,
          passage: `${file.path}:${item.line}`,
          ...(projectId === undefined ? {} : { projectId }),
          confidential: pack.confidential,
        });
        items++;
      }
      files++;
    }

    store.db.exec("COMMIT");
  } catch (error) {
    store.db.exec("ROLLBACK");
    throw error;
  }

  return { files, items, skipped };
}
