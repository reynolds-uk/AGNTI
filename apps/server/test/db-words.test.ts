import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/index.ts";
import { dbWords } from "../src/record/db-words.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

test("the database's own words are for the log, and never for the person", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-db-words-"));
  const s = await startServer({ dataDir: join(dir, "data"), port: 0 });
  const error = console.error;
  const logged: string[] = [];
  console.error = (e: unknown) => { logged.push(String(e)); };
  try {
    const signedIn = await fetch(`${s.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8") }) });
    const cookie = signedIn.headers.get("set-cookie")!.split(";")[0]!;
    for (const table of ["records", "projects", "feedback", "schedules", "settings"]) s.store.db.exec(`CREATE TRIGGER no_${table} BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'secret-table-words'); END`);
    for (const [path, body, method] of [
      ["/api/records", { text: "One." }, "POST"],
      ["/api/projects", { name: "One" }, "POST"],
      ["/api/feedback", { kind: "answer", note: "One." }, "POST"],
      ["/api/schedules", { title: "One", lane: "research", ask: "One?", budgetPence: 0, rule: "every 2h" }, "POST"],
      ["/api/system/settings/AGNTI_CONTEXT_WORDS", { value: "900" }, "PUT"],
    ] as const) {
      const r = await fetch(`${s.url}${path}`, { method, headers: { ...H, cookie }, body: JSON.stringify(body) });
      assert.deepEqual([path, r.status, await r.json()], [path, 400, { error: "This could not be saved as it is. It may be too long. Change it and try again." }]);
    }
    assert.equal(logged.filter((l) => /secret-table-words/.test(l)).length, 5, "the log has them");
  } finally {
    console.error = error;
    await s.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a full disk and a record that is busy each have words of their own", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA max_page_count = 3; CREATE TABLE a (x TEXT)");
  let full: unknown;
  try { db.prepare("INSERT INTO a VALUES (?)").run("x".repeat(100_000)); } catch (e) { full = e; }
  assert.deepEqual([dbWords(full)?.status, /no room left/.test(dbWords(full)!.error)], [507, true]);
  db.close();
  assert.equal(dbWords(Object.assign(new Error("database is locked"), { code: "ERR_SQLITE_ERROR", errcode: 5 }))?.status, 503);
  assert.equal(dbWords(new Error("CHECK constraint failed")), null);
  assert.equal(dbWords(null), null);
});
