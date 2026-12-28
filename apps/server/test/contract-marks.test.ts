// T63-09: the web app's two mark calls against a real server on a temporary folder:
// keep a mark, read it back with the change and clear it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { getFactoryChange, putFactoryMark } from "../../web/src/factory-api.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2031-03-04T05:06:07.000Z";
const LATER = "2031-03-04T05:07:00.000Z";
const SMALL = [
  "diff --git a/a.md b/a.md",
  "--- a/a.md",
  "+++ b/a.md",
  "@@ -1 +1 @@",
  "-one",
  "+two",
  "",
].join("\n");

function tempRoot(label: string): string {
  return mkdtempSync(join(tmpdir(), `agnti-contract-marks-${label}-`));
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

function installWebFetch(base: string, initialCookie: string | null) {
  const real = globalThis.fetch;
  let cookie = initialCookie;
  const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(raw.startsWith("/"), `the web app must call a relative address, got ${raw}`);
    const headers = new Headers(init?.headers ?? undefined);
    if (cookie !== null && cookie.length > 0) headers.set("cookie", cookie);
    const res = await real(new URL(raw, base), { ...init, headers });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const pair = set.split(";")[0];
      cookie = pair.endsWith("=") ? "" : pair;
    }
    return res;
  };
  globalThis.fetch = wrapped as typeof fetch;
  return { restore: () => { globalThis.fetch = real; } };
}

test("marks: putFactoryMark keeps and clears a mark, and getFactoryChange reads it back", async (t) => {
  const root = tempRoot("roundtrip");
  const changes = join(root, "changes");
  const inbox = join(root, "inbox");
  const data = join(root, "data");
  mkdirSync(changes);
  mkdirSync(inbox);
  writeFileSync(join(changes, "T63-09-a.diff"), SMALL);
  let now = NOW;
  const server = await startServer({
    dataDir: data,
    port: 0,
    factoryChanges: changes,
    factoryInbox: inbox,
    now: () => now,
  });
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const cookie = await signIn(server.url, data);
  const web = installWebFetch(server.url, cookie);
  t.after(() => web.restore());

  const before = await getFactoryChange("T63-09-a");
  assert.equal(before.kind, "ok");
  if (before.kind !== "ok") throw new Error("expected the change to be readable");
  assert.deepEqual([before.mark, before.note, before.markedAt], [null, "", null]);

  const kept = await putFactoryMark("T63-09-a", "looks-right", "  ready to apply  ");
  assert.deepEqual(kept, {
    kind: "kept",
    task: "T63-09-a",
    mark: "looks-right",
    note: "ready to apply",
    markedAt: NOW,
  });

  const shown = await getFactoryChange("T63-09-a");
  assert.equal(shown.kind, "ok");
  if (shown.kind !== "ok") throw new Error("expected the marked change to be readable");
  assert.deepEqual([shown.mark, shown.note, shown.markedAt], ["looks-right", "ready to apply", NOW]);

  now = LATER;
  const changed = await putFactoryMark("T63-09-a", null, "only a note");
  assert.deepEqual(changed, {
    kind: "kept",
    task: "T63-09-a",
    mark: null,
    note: "only a note",
    markedAt: LATER,
  });

  const noteOnly = await getFactoryChange("T63-09-a");
  assert.equal(noteOnly.kind, "ok");
  if (noteOnly.kind !== "ok") throw new Error("expected the noted change to be readable");
  assert.deepEqual([noteOnly.mark, noteOnly.note, noteOnly.markedAt], [null, "only a note", LATER]);

  const cleared = await putFactoryMark("T63-09-a", null, "");
  assert.deepEqual(cleared, {
    kind: "kept",
    task: "T63-09-a",
    mark: null,
    note: "",
    markedAt: null,
  });

  const after = await getFactoryChange("T63-09-a");
  assert.equal(after.kind, "ok");
  if (after.kind !== "ok") throw new Error("expected the cleared change to be readable");
  assert.deepEqual([after.mark, after.note, after.markedAt], [null, "", null]);
});

test("marks: without the inbox the save is not set up and the change still reads", async (t) => {
  const root = tempRoot("unset");
  const changes = join(root, "changes");
  const data = join(root, "data");
  mkdirSync(changes);
  writeFileSync(join(changes, "T63-09-a.diff"), SMALL);
  const server = await startServer({
    dataDir: data,
    port: 0,
    factoryChanges: changes,
    factoryInbox: null,
    now: () => NOW,
  });
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const cookie = await signIn(server.url, data);
  const web = installWebFetch(server.url, cookie);
  t.after(() => web.restore());

  const saved = await putFactoryMark("T63-09-a", "needs-a-reader", "check the tax line");
  assert.deepEqual(saved, { kind: "not-set-up" });
  const shown = await getFactoryChange("T63-09-a");
  assert.equal(shown.kind, "ok");
  if (shown.kind === "ok") {
    assert.deepEqual([shown.mark, shown.note, shown.markedAt], [null, "", null]);
  }
});
