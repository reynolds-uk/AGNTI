import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { MIGRATIONS } from "../src/record/schema.ts";
import { recordHealth } from "../src/record/health.ts";
import { checkRecord } from "../src/record/integrity.ts";
import { backupTo } from "../src/record/backup.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";

const OLD_ITEMS: readonly [query: string, text: string][] = [
  ["cedar", "Use cedar cladding for the garden room."],
  ["eclairs", 'The café "Haus" serves eclairs.'],
  ["花园", "Keep the 花园 bench by the south window."],
];
const NEW_TEXT = "A new note kept after the upgrade.";

interface HealthReply {
  ok: boolean;
  schema: number;
  record: string;
}

interface ItemReply {
  item: { id: number; text: string };
}

interface SearchReply {
  hits: { item: { id: number; text: string }; match: string }[];
}

type Call = <T>(path: string, init?: RequestInit) => Promise<{ status: number; body: T }>;

function tempRoot(t: { after: (fn: () => void) => void }, label: string): string {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-upgrade-${label}-`));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function checksum(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function run(db: DatabaseSync, sql: string, ...args: (string | number | null)[]): void {
  db.prepare(sql).run(...args);
}

function buildAtVersion(path: string, version: number): void {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA foreign_keys = ON");
    for (let v = 0; v < version; v += 1) db.exec(MIGRATIONS[v]);
    db.exec(`PRAGMA user_version = ${version}`);

    run(
      db,
      "INSERT INTO projects (name, life, created_at) VALUES ('Garden Room', 'personal', ?)",
      NOW,
    );
    run(
      db,
      "INSERT INTO sources (kind, title, locator, imported_at) VALUES ('conversation', 'Chat about the garden room', 'thread/42#m7', ?)",
      NOW,
    );
    const kinds = ["decision", "fact", "note"];
    for (let i = 0; i < OLD_ITEMS.length; i += 1) {
      run(
        db,
        "INSERT INTO records (project_id, kind, text, origin, source_id, passage, event_date, valid_from, imported_at, confidential) VALUES (1, ?, ?, 'said', 1, 'quoted passage', '2026-12-01', ?, ?, 0)",
        kinds[i],
        OLD_ITEMS[i][1],
        NOW,
        NOW,
      );
    }

    if (version >= 3) {
      if (version >= 5) {
        run(
          db,
          "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, ask) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?, 'Check quotes for cedar cladding')",
          NOW,
        );
      } else {
        run(
          db,
          "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?)",
          NOW,
        );
      }
    }
    if (version >= 4) {
      run(
        db,
        "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('appr-1', 'job-1', 'spend', 50, 'Cedar quote', 'waiting', ?, '2026-12-31T09:00:00.000Z')",
        NOW,
      );
    }
    if (version >= 6) {
      run(
        db,
        "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES ('pk-1', '{}', 0, 'Desk key', ?)",
        NOW,
      );
    }
    if (version >= 7) {
      run(
        db,
        "INSERT INTO feedback (kind, about, note, created_at) VALUES ('answer', 'search', 'Wrong quote', ?)",
        NOW,
      );
    }
    if (version >= 8) {
      run(
        db,
        "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Daily quotes', 'research', 'Check quotes', 100, 'daily 06:30', '2026-12-25T06:30:00.000Z', ?)",
        NOW,
      );
    }
    if (version >= 9) {
      run(
        db,
        "INSERT INTO job_steps (job_id, at, line) VALUES ('job-1', ?, 'Started')",
        NOW,
      );
    }
  } finally {
    db.close();
  }
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

function caller(url: string, cookie: string): Call {
  return async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${url}${path}`, {
      ...init,
      headers: { ...H, Origin: url, cookie, ...(init.headers as Record<string, string> | undefined) },
    });
    return { status: response.status, body: (await response.json()) as T };
  };
}

function expectedRows(version: number): Record<string, number> {
  return {
    projects: 1,
    sources: 1,
    records: OLD_ITEMS.length,
    records_fts: OLD_ITEMS.length,
    jobs: version >= 3 ? 1 : 0,
    approvals: version >= 4 ? 1 : 0,
    passkeys: version >= 6 ? 1 : 0,
    feedback: version >= 7 ? 1 : 0,
    schedules: version >= 8 ? 1 : 0,
    job_steps: version >= 9 ? 1 : 0,
    chats: 0,
    chat_turns: 0,
    chat_files: 0,
    project_briefs: 0, standing_jobs: 0, recordings: 0,
    settings: 0,
  };
}

for (let version = 1; version <= MIGRATIONS.length; version += 1) {
  test(`a record made at schema ${version} opens, upgrades and keeps its items`, async (t) => {
    const root = tempRoot(t, `schema-${version}`);
    const data = join(root, "data");
    const backupFolder = join(root, "backups");
    const restoredData = join(root, "restored");
    mkdirSync(data);
    mkdirSync(backupFolder);
    mkdirSync(restoredData);
    const path = join(data, "record.sqlite");
    buildAtVersion(path, version);

    let server: Running | null = null;
    try {
      server = await startServer({ dataDir: data, port: 0, now: () => NOW });
      const cookie = await signIn(server.url, data);
      const call = caller(server.url, cookie);

      const health = await call<HealthReply>("/api/health");
      assert.equal(health.status, 200);
      assert.deepEqual(health.body, {
        ok: true,
        schema: MIGRATIONS.length,
        record: "ok",
      });

      const checked = recordHealth(server.store.db);
      assert.equal(checked.ok, true);
      assert.equal(checked.schema, MIGRATIONS.length);
      assert.deepEqual(checked.problems, []);
      assert.deepEqual(checked.rows, expectedRows(version));

      for (const [query, text] of OLD_ITEMS) {
        const found = await call<SearchReply>(`/api/search?q=${encodeURIComponent(query)}`);
        assert.equal(found.status, 200, query);
        assert.equal(found.body.hits.length, 1, query);
        assert.equal(found.body.hits[0].item.text, text, query);
      }

      const added = await call<ItemReply>("/api/records", {
        method: "POST",
        body: JSON.stringify({ kind: "note", text: NEW_TEXT }),
      });
      assert.equal(added.status, 201);
      const kept = await call<ItemReply>(`/api/records/${added.body.item.id}`);
      assert.equal(kept.status, 200);
      assert.equal(kept.body.item.text, NEW_TEXT);

      const backupFile = join(backupFolder, "record.sqlite");
      const backup = backupTo(server.store.db, backupFile);
      assert.ok(backup.bytes > 0);
      await server.close();
      server = null;

      const restored = restoreRecord(backupFile, restoredData, new Date(NOW));
      assert.deepEqual(restored, { ok: true, kept: null, problems: [] });

      const reopened = new RecordStore({ path: join(restoredData, "record.sqlite"), now: () => NOW });
      try {
        assert.equal(reopened.schemaVersion(), MIGRATIONS.length);
        assert.deepEqual(checkRecord(reopened.db), { ok: true, problems: [] });
        for (const [query, text] of OLD_ITEMS) {
          const hits = reopened.search(query);
          assert.equal(hits.length, 1, query);
          assert.equal(hits[0].item.text, text, query);
        }
        assert.equal(reopened.search("upgrade")[0]?.item.text, NEW_TEXT);
      } finally {
        reopened.close();
      }
    } finally {
      if (server) await server.close();
    }
  });
}

// Fault: after an update, a backup made before it was refused, just when it was needed.
test("a backup from an earlier version is put back, and is brought up to date at the start", (t) => {
  const root = tempRoot(t, "older-backup");
  const backup = join(root, "backup.sqlite");
  const data = join(root, "data");
  mkdirSync(data);
  buildAtVersion(backup, MIGRATIONS.length - 1);
  const before = checksum(backup);

  assert.deepEqual(restoreRecord(backup, data, new Date(NOW)), { ok: true, kept: null, problems: [] });
  assert.equal(checksum(backup), before);
  assert.deepEqual(readdirSync(data), ["record.sqlite"]);

  const reopened = new RecordStore({ path: join(data, "record.sqlite"), now: () => NOW });
  try {
    assert.equal(reopened.schemaVersion(), MIGRATIONS.length);
    for (const [query, text] of OLD_ITEMS) assert.equal(reopened.search(query)[0]?.item.text, text, query);
  } finally {
    reopened.close();
  }
});

test("a record from a newer schema is refused at start and its file is unchanged", async (t) => {
  const root = tempRoot(t, "newer");
  const data = join(root, "data");
  mkdirSync(data);
  const path = join(data, "record.sqlite");

  const first = new RecordStore({ path, now: () => NOW });
  try {
    const project = first.addProject("Garden Room", "personal");
    const source = first.addSource({
      kind: "conversation",
      title: "Chat about cedar",
      content: "Use cedar cladding.",
    });
    first.save({
      kind: "decision",
      text: "Use cedar cladding for the garden room.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
  } finally {
    first.close();
  }

  const bump = new DatabaseSync(path);
  try {
    bump.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
  } finally {
    bump.close();
  }

  const before = checksum(path);
  const expected = `This record was made by a newer AGNTI (schema ${MIGRATIONS.length + 1}; this one knows ${MIGRATIONS.length}). Use that version or a newer one.`;

  await assert.rejects(
    async () => {
      const running = await startServer({ dataDir: data, port: 0, now: () => NOW });
      await running.close();
    },
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, expected);
      return true;
    },
  );

  assert.equal(checksum(path), before);
  assert.equal(existsSync(join(data, "sign-in-code.txt")), false);
});
