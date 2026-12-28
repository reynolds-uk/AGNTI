import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import type { Item } from "../src/record/record.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-read-item-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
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

async function withServer(label: string, run: (ctx: {
  server: Running;
  cookie: string;
}) => Promise<void>): Promise<void> {
  const t = tmp(label);
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    await run({ server, cookie });
  } finally {
    if (server) await server.close();
    t.done();
  }
}

async function get(url: string, path: string, cookie?: string): Promise<{ status: number; body: any }> {
  const res = await fetch(`${url}${path}`, {
    headers: cookie ? { cookie } : undefined,
  });
  const body = await res.json();
  return { status: res.status, body };
}

test("reading an item needs a sign-in and an unknown id is a plain 404", async () => {
  await withServer("not-found", async ({ server, cookie }) => {
    const signedOut = await get(server.url, "/api/records/1");
    assert.equal(signedOut.status, 401);

    const missing = await get(server.url, "/api/records/999999", cookie);
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
    assert.match(missing.body.error, /record/i);
    assert.doesNotMatch(missing.body.error, /!/);
  });
});

test("an item read whole carries its kind, title, text, project, dates and source", async () => {
  await withServer("whole", async ({ server, cookie }) => {
    const projectId = server.store.addProject("Garden room", "personal");
    const sourceId = server.store.addSource({
      kind: "file",
      title: "Joinery quote",
      locator: "page 2",
      content: "The quote holds for thirty days.",
      sourceDate: "2026-12-20",
    });
    const item = server.store.save({
      kind: "fact",
      text: "The oak bench costs two thousand pounds.\nThe price holds for thirty days.",
      origin: "checked",
      sourceId,
      passage: "The bench is two thousand pounds and the price holds for thirty days.",
      projectId,
      eventDate: "2026-12-19",
    });

    const read = await get(server.url, `/api/records/${item.id}`, cookie);
    assert.equal(read.status, 200);
    assert.equal(read.body.item.id, item.id);
    assert.equal(read.body.item.kind, "fact");
    assert.equal(read.body.title, "The oak bench costs two thousand pounds.");
    assert.equal(read.body.item.title, "The oak bench costs two thousand pounds.");
    assert.equal(read.body.item.text, item.text);
    assert.deepEqual(read.body.project, {
      id: projectId,
      name: "Garden room",
      life: "personal",
    });
    assert.deepEqual(read.body.item.project, read.body.project);
    assert.equal(read.body.item.eventDate, "2026-12-19");
    assert.equal(read.body.item.importedAt, item.importedAt);
    assert.equal(read.body.source.title, "Joinery quote");
    assert.equal(read.body.item.source.kind, "file");
    assert.equal(read.body.item.source.locator, "page 2");
    assert.equal(read.body.item.source.sourceDate, "2026-12-20");
    assert.equal(read.body.item.passage, "The bench is two thousand pounds and the price holds for thirty days.");
    assert.equal(read.body.supersedes, null);
    assert.equal(read.body.supersededBy, null);
  });
});

test("a replaced item names its replacement and the replacement names what it supersedes", async () => {
  await withServer("replaced", async ({ server, cookie }) => {
    const projectId = server.store.addProject("Garden room");
    const sourceId = server.store.addSource({ kind: "conversation", title: "Garden room chat" });
    const oldItem = server.store.save({
      kind: "decision",
      text: "Use cedar cladding on the garden room.",
      origin: "said",
      sourceId,
      projectId,
    });
    const replacement = server.store.supersede(oldItem.id, {
      kind: "decision",
      text: "Use birch cladding on the garden room.",
      origin: "said",
      sourceId,
    });

    const oldRead = await get(server.url, `/api/records/${oldItem.id}`, cookie);
    assert.equal(oldRead.status, 200);
    assert.equal(oldRead.body.item.supersededBy, replacement.id);
    assert.deepEqual(oldRead.body.supersededBy, {
      id: replacement.id,
      kind: "decision",
      text: "Use birch cladding on the garden room.",
      importedAt: replacement.importedAt,
    });
    assert.deepEqual(oldRead.body.item.replacedBy, oldRead.body.supersededBy);
    assert.equal(oldRead.body.supersedes, null);
    assert.equal(oldRead.body.item.validUntil, replacement.validFrom);

    const newRead = await get(server.url, `/api/records/${replacement.id}`, cookie);
    assert.equal(newRead.status, 200);
    assert.equal(newRead.body.supersededBy, null);
    assert.deepEqual(newRead.body.supersedes, {
      id: oldItem.id,
      kind: "decision",
      text: "Use cedar cladding on the garden room.",
      importedAt: oldItem.importedAt,
    });
    assert.deepEqual(newRead.body.item.supersedes, newRead.body.supersedes);
    assert.equal(newRead.body.item.project.id, projectId);
  });
});

test("a confidential item is returned to its signed-in owner like any other", async () => {
  await withServer("confidential", async ({ server, cookie }) => {
    const sourceId = server.store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    const privateItem: Item = server.store.save({
      kind: "note",
      text: "The solicitor's letter asks for a copy of the deed.",
      origin: "said",
      sourceId,
      confidential: true,
    });

    const read = await get(server.url, `/api/records/${privateItem.id}`, cookie);
    assert.equal(read.status, 200);
    assert.equal(read.body.item.id, privateItem.id);
    assert.equal(read.body.item.confidential, true);
    assert.equal(read.body.item.text, privateItem.text);

    const signedOut = await get(server.url, `/api/records/${privateItem.id}`);
    assert.equal(signedOut.status, 401);
  });
});
