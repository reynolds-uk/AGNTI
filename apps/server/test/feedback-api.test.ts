import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("feedback routes need a signed-in owner", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const post = await fetch(`${s.url}/api/feedback`, {
      method: "POST", headers: H, body: JSON.stringify({ kind: "answer", note: "wrong" }),
    });
    assert.equal(post.status, 401);
    assert.equal((await fetch(`${s.url}/api/feedback`)).status, 401);
  } finally {
    await s.close();
    t.done();
  }
});

test("a signed-in owner can add a note and list open notes", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const added = await fetch(`${s.url}/api/feedback`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "answer", about: "chat-1", note: "wrong total" }),
    });
    assert.equal(added.status, 201);
    const { id } = (await added.json()) as { id: number };
    assert.equal(typeof id, "number");

    const listed = await fetch(`${s.url}/api/feedback`, { headers: { cookie } });
    assert.equal(listed.status, 200);
    const body = (await listed.json()) as {
      open: { id: number; kind: string; about: string | null; note: string | null; closedAt: string | null }[];
    };
    assert.equal(body.open.length, 1);
    assert.equal(body.open[0].id, id);
    assert.equal(body.open[0].kind, "answer");
    assert.equal(body.open[0].about, "chat-1");
    assert.equal(body.open[0].note, "wrong total");
    assert.equal(body.open[0].closedAt, null);
  } finally {
    await s.close();
    t.done();
  }
});

test("feedback that is too long or of an unknown kind is refused with plain words", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const post = (body: unknown) => fetch(`${s.url}/api/feedback`, {
      method: "POST", headers: { ...H, cookie }, body: JSON.stringify(body),
    });

    const longNote = await post({ kind: "answer", note: "x".repeat(501) });
    assert.equal(longNote.status, 400);
    const longNoteBody = (await longNote.json()) as { error: string };
    assert.match(longNoteBody.error, /note/);

    const longAbout = await post({ kind: "job", about: "x".repeat(121) });
    assert.equal(longAbout.status, 400);
    const longAboutBody = (await longAbout.json()) as { error: string };
    assert.match(longAboutBody.error, /about/);

    const unknownKind = await post({ kind: "other" });
    assert.equal(unknownKind.status, 400);
    const unknownBody = (await unknownKind.json()) as { error: string };
    assert.match(unknownBody.error, /kind/);

    const listed = await fetch(`${s.url}/api/feedback`, { headers: { cookie } });
    const body = (await listed.json()) as { open: unknown[] };
    assert.equal(body.open.length, 0);
  } finally {
    await s.close();
    t.done();
  }
});

test("feedback without the app header is refused", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const refused = await fetch(`${s.url}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ kind: "screen", note: "the figure is wrong" }),
    });
    assert.equal(refused.status, 403);
    const listed = await fetch(`${s.url}/api/feedback`, { headers: { cookie } });
    const body = (await listed.json()) as { open: unknown[] };
    assert.equal(body.open.length, 0);
  } finally {
    await s.close();
    t.done();
  }
});

// Fault: the answer was lost on the way, "Try again" sent it once more, and the same words stood twice under Marked wrong.
test("the same words sent again are one note, until that one is settled", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const post = async (path: string, body: unknown) => await (await fetch(`${s.url}${path}`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify(body) })).json() as { id: number };
    const words = { kind: "screen", about: "Item 7", note: "The day is wrong" };
    const first = await post("/api/feedback", words);
    assert.equal((await post("/api/feedback", words)).id, first.id);
    assert.notEqual((await post("/api/feedback", { ...words, note: "The name is wrong" })).id, first.id);
    await post(`/api/feedback/${first.id}/close`, {});
    assert.notEqual((await post("/api/feedback", words)).id, first.id);
  } finally {
    await s.close();
    t.done();
  }
});
