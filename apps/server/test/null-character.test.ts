import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import { hasWords, projectName, recordText } from "../src/http/input-limits.ts";

const NUL = String.fromCharCode(0);
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function open(): RecordStore {
  return new RecordStore({
    path: ":memory:",
    now: () => "2026-12-24T09:00:00.000Z",
  });
}

function tempRoot(t: { after: (fn: () => void | Promise<void>) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-null-character-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("item text drops a null character at the start, the middle and the end and keeps the rest", () => {
  const rec = open();
  try {
    const source = rec.addSource({ kind: "conversation", title: "A talk" });
    const samples = [
      { input: `${NUL}start alpha`, expected: "start alpha", query: "alpha" },
      { input: `before ${NUL}middle after`, expected: "before middle after", query: "middle" },
      { input: `tail omega ${NUL}end`, expected: "tail omega end", query: "end" },
    ];
    for (const sample of samples) {
      const saved = rec.save({
        kind: "note",
        text: sample.input,
        origin: "said",
        sourceId: source,
      });
      assert.equal(saved.text, sample.expected);
      assert.equal(rec.get(saved.id)!.text, sample.expected);
      assert.equal(saved.text.includes(NUL), false);
      assert.ok(rec.search(sample.query).some((hit) => hit.item.id === saved.id));
      const raw = rec.db.prepare("SELECT text FROM records WHERE id = ?").get(saved.id) as { text: string };
      assert.equal(raw.text, sample.expected);
      assert.equal(raw.text.includes(NUL), false);
    }
  } finally {
    rec.close();
  }
});

test("project names and source titles and addresses drop every null character", () => {
  const rec = open();
  try {
    const project = rec.addProject(`${NUL}Garden${NUL} Room${NUL}`);
    assert.equal(rec.getProject(project)!.name, "Garden Room");
    const source = rec.addSource({
      kind: "file",
      title: `${NUL}Notes${NUL} file${NUL}`,
      locator: `${NUL}folder${NUL}/page.md${NUL}`,
      sourceDate: `${NUL}2026-12-24${NUL}`,
      content: `alpha${NUL}beta`,
    });
    const item = rec.save({
      kind: "note",
      text: "A note with a source.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    assert.equal(item.source.title, "Notes file");
    assert.equal(item.source.locator, "folder/page.md");
    assert.equal(item.source.sourceDate, "2026-12-24");
    assert.equal(item.source.contentHash?.length, 64);
  } finally {
    rec.close();
  }
});

test("a passage and optional item fields drop null characters", () => {
  const rec = open();
  try {
    const source = rec.addSource({ kind: "file", title: "A file" });
    const saved = rec.save({
      kind: "fact",
      text: `roof ${NUL}is copper`,
      origin: "checked",
      sourceId: source,
      passage: `${NUL}roof is copper${NUL}`,
      eventDate: `2026-12-24${NUL}`,
      validFrom: `${NUL}2026-12-24T09:00:00.000Z`,
    });
    assert.equal(saved.text, "roof is copper");
    assert.equal(saved.passage, "roof is copper");
    assert.equal(saved.eventDate, "2026-12-24");
    assert.equal(saved.validFrom, "2026-12-24T09:00:00.000Z");
    assert.equal(rec.search("copper")[0].item.id, saved.id);
  } finally {
    rec.close();
  }
});

test("input limits drop null characters before trimming and counting", () => {
  for (const value of [`${NUL}a`, `a${NUL}b`, `a${NUL}`]) {
    assert.deepEqual(projectName(value), { ok: true, value: value.replaceAll(NUL, "") });
    assert.deepEqual(recordText(value), { ok: true, value: value.replaceAll(NUL, "") });
    assert.equal(hasWords(value), true);
  }
  assert.deepEqual(projectName(NUL), { ok: false, error: "Name must be 1 to 80 characters" });
  assert.deepEqual(projectName(`${NUL}   ${NUL}`), { ok: false, error: "Name must be 1 to 80 characters" });
  assert.deepEqual(recordText(NUL), { ok: false, error: "Text must be 1 to 20,000 characters" });
  assert.deepEqual(recordText(`${NUL}   ${NUL}`), { ok: false, error: "Text must be 1 to 20,000 characters" });
  assert.equal(hasWords(NUL), false);

  const eighty = `${"a".repeat(40)}${NUL}${"b".repeat(40)}`;
  assert.deepEqual(projectName(eighty), { ok: true, value: "a".repeat(40) + "b".repeat(40) });
  const text = `${"x".repeat(20000)}${NUL}`;
  assert.deepEqual(recordText(text), { ok: true, value: "x".repeat(20000) });
  assert.deepEqual(projectName(`${"a".repeat(81)}${NUL}`), {
    ok: false,
    error: "Name must be 1 to 80 characters",
  });
  assert.deepEqual(recordText(`${"x".repeat(20001)}${NUL}`), {
    ok: false,
    error: "Text must be 1 to 20,000 characters",
  });
});

test("other control characters keep their behaviour when a null character is removed", () => {
  const rec = open();
  try {
    const source = rec.addSource({ kind: "conversation", title: "A talk" });
    const text = `tab${String.fromCharCode(9)}line${String.fromCharCode(10)}bell${String.fromCharCode(7)}${NUL}end`;
    const saved = rec.save({
      kind: "note",
      text,
      origin: "said",
      sourceId: source,
    });
    assert.equal(saved.text, `tab${String.fromCharCode(9)}line${String.fromCharCode(10)}bell${String.fromCharCode(7)}end`);
    const lone = `lone${String.fromCharCode(0xd800)}surrogate`;
    const savedLone = rec.save({
      kind: "note",
      text: `${NUL}${lone}${NUL}`,
      origin: "said",
      sourceId: source,
    });
    assert.equal(savedLone.text.includes(NUL), false);
    assert.notEqual(savedLone.text.length, 0);
    assert.ok(savedLone.text.startsWith("lone"));
    assert.ok(savedLone.text.endsWith("surrogate"));
  } finally {
    rec.close();
  }
});

test("the API strips null characters from project names and saved text and searches after them", async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  try {
    const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
    const signIn = await fetch(`${server.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code }),
    });
    assert.equal(signIn.status, 200);
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];
    const call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
      const res = await fetch(`${server.url}${path}`, {
        ...init,
        headers: { ...H, ...((init.headers as Record<string, string>) ?? {}), Origin: server.url, cookie },
      });
      return { status: res.status, body: (await res.json()) as T };
    };

    const project = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: `${NUL}Garden${NUL} Room${NUL}` }),
    });
    assert.equal(project.status, 201);
    const listed = await call<{ projects: { id: number; name: string }[] }>("/api/projects");
    assert.equal(listed.body.projects.find((p) => p.id === project.body.id)!.name, "Garden Room");

    const saved = await call<{ item: { id: number; text: string } }>("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind: "note", text: `${NUL}first ${NUL}second third${NUL}` }),
    });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.item.text, "first second third");
    const found = await call<{ hits: { item: { id: number } }[] }>("/api/search?q=third");
    assert.ok(found.body.hits.some((hit) => hit.item.id === saved.body.item.id));

    const blankProject = await call<{ error: string }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: `${NUL}${NUL}` }),
    });
    assert.equal(blankProject.status, 400);
    assert.equal(blankProject.body.error, "Name must be 1 to 80 characters");
    const blankText = await call<{ error: string }>("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind: "note", text: `${NUL}${NUL}` }),
    });
    assert.equal(blankText.status, 400);
    assert.equal(blankText.body.error, "Text must be 1 to 20,000 characters");
  } finally {
    await server.close();
  }
});
