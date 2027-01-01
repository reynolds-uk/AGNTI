import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { chatSuggestions, suggestionTitle } from "../src/chat/suggestions.ts";
import { RecordStore } from "../src/record/record.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const BASE = "2026-12-24T08:00:00.000Z";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-chat-suggestions-${label}-`));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function getSuggestions(
  url: string,
  cookie?: string,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${url}/api/chat/suggestions`, { headers });
  return { status: res.status, body: await res.json() };
}

async function withServer(
  label: string,
  run: (ctx: {
    server: Running;
    cookie: string;
    at: (iso: string) => void;
  }) => Promise<void>,
): Promise<void> {
  const dir = tmp(label);
  let clock = BASE;
  let server: Running | null = null;
  try {
    server = await startServer({
      dataDir: dir.data,
      port: 0,
      now: () => clock,
    });
    const cookie = await signIn(server.url, dir.data);
    await run({ server, cookie, at: (iso) => { clock = iso; } });
  } finally {
    if (server) await server.close();
    dir.done();
  }
}

test("suggestions need sign-in", async () => {
  await withServer("signed-out", async ({ server }) => {
    const reply = await getSuggestions(server.url);
    assert.equal(reply.status, 401);
    assert.deepEqual(reply.body, { error: "sign in first" });
  });
});

test("an empty record gives an empty list of suggestions", async () => {
  await withServer("empty", async ({ server, cookie }) => {
    const reply = await getSuggestions(server.url, cookie);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { suggestions: [] });
  });
});

test("suggestions follow the four rules in order from one record", async () => {
  await withServer("order", async ({ server, cookie, at }) => {
    const store = server.store;

    at("2026-12-24T08:00:00.000Z");
    const oldSource = store.addSource({ kind: "conversation", title: "Old notes" });
    const oldProject = store.addProject("Garden room", "work");
    store.save({
      kind: "commitment",
      text: "Pay the deposit tomorrow",
      origin: "said",
      sourceId: oldSource,
      projectId: oldProject,
    });
    store.save({
      kind: "decision",
      text: "Use the grey tile",
      origin: "said",
      sourceId: oldSource,
      projectId: oldProject,
    });

    at("2026-12-24T08:10:00.000Z");
    store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId: oldSource,
      projectId: oldProject,
    });

    at("2026-12-24T08:20:00.000Z");
    store.save({
      kind: "decision",
      text: "Accept the roof quote",
      origin: "said",
      sourceId: oldSource,
      projectId: oldProject,
    });

    at("2026-12-24T08:30:00.000Z");
    const kitchen = store.addProject("Kitchen refit", "work");
    store.save({
      kind: "note",
      text: "The worktop is quartz",
      origin: "said",
      sourceId: oldSource,
      projectId: kitchen,
    });

    at("2026-12-24T08:40:00.000Z");
    const newestSource = store.addSource({ kind: "file", title: "Roof repair notes" });
    store.save({
      kind: "fact",
      text: "The roof quote includes scaffold hire",
      origin: "checked",
      passage: "Scaffold hire is included.",
      sourceId: newestSource,
    });

    const reply = await getSuggestions(server.url, cookie);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, {
      suggestions: [
        { text: 'What is still to do on "Send the invoice today"?', about: "Send the invoice today" },
        { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
        { text: 'Why did we decide "Accept the roof quote"?', about: "Accept the roof quote" },
        { text: "Summarise Roof repair notes", about: "Roof repair notes" },
      ],
    });
  });
});

test("confidential items, projects and sources are left out of suggestions", async () => {
  await withServer("confidential", async ({ server, cookie, at }) => {
    const store = server.store;

    at("2026-12-24T08:00:00.000Z");
    const publicSource = store.addSource({ kind: "conversation", title: "Public planning" });
    const publicProject = store.addProject("Kitchen refit", "work");
    store.save({
      kind: "commitment",
      text: "Ring the plumber tomorrow",
      origin: "said",
      sourceId: publicSource,
      projectId: publicProject,
    });
    store.save({
      kind: "decision",
      text: "Keep the sink under the window",
      origin: "said",
      sourceId: publicSource,
      projectId: publicProject,
    });

    at("2026-12-24T08:30:00.000Z");
    const hiddenSource = store.addSource({ kind: "conversation", title: "Hidden notes" });
    const hiddenProject = store.addProject("Hidden room", "personal");
    store.save({
      kind: "commitment",
      text: "Pay the hidden invoice today",
      origin: "said",
      sourceId: hiddenSource,
      projectId: hiddenProject,
      confidential: true,
    });
    store.save({
      kind: "decision",
      text: "Sell the hidden cabinet",
      origin: "said",
      sourceId: hiddenSource,
      projectId: hiddenProject,
      confidential: true,
    });

    at("2026-12-24T08:40:00.000Z");
    const hiddenOnlySource = store.addSource({ kind: "file", title: "Hidden file" });
    store.save({
      kind: "fact",
      text: "The hidden box is in the loft",
      origin: "checked",
      passage: "The box is in the loft.",
      sourceId: hiddenOnlySource,
      confidential: true,
    });

    const reply = await getSuggestions(server.url, cookie);
    assert.equal(reply.status, 200);
    const text = JSON.stringify(reply.body);
    for (const hidden of ["hidden", "Hidden", "loft"]) {
      assert.equal(text.includes(hidden), false, `suggestion leaked ${hidden}`);
    }
    assert.deepEqual(reply.body, {
      suggestions: [
        { text: 'What is still to do on "Ring the plumber tomorrow"?', about: "Ring the plumber tomorrow" },
        { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
        { text: 'Why did we decide "Keep the sink under the window"?', about: "Keep the sink under the window" },
        { text: "Summarise Public planning", about: "Public planning" },
      ],
    });
  });
});

test("a record holding only confidential items gives an empty list", async () => {
  await withServer("only-confidential", async ({ server, cookie, at }) => {
    const store = server.store;
    at("2026-12-24T08:00:00.000Z");
    const source = store.addSource({ kind: "conversation", title: "Hidden notes" });
    const project = store.addProject("Hidden room", "personal");
    for (const kind of ["commitment", "decision", "note"] as const) {
      store.save({
        kind,
        text: `A hidden ${kind}`,
        origin: "said",
        sourceId: source,
        projectId: project,
        confidential: true,
      });
    }
    const reply = await getSuggestions(server.url, cookie);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { suggestions: [] });
  });
});

test("titles are cut cleanly at 60 characters without breaking a character", async () => {
  await withServer("long", async ({ server, cookie, at }) => {
    const store = server.store;
    at("2026-12-24T08:00:00.000Z");
    const source = store.addSource({ kind: "conversation", title: "A very long source title ".repeat(4).trim() });
    store.save({
      kind: "decision",
      text: `${"word ".repeat(20)}😀 keep going`,
      origin: "said",
      sourceId: source,
    });
    const reply = await getSuggestions(server.url, cookie);
    assert.equal(reply.status, 200);
    const suggestions = (reply.body as {
      suggestions: { text: string; about: string }[];
    }).suggestions;
    assert.equal(suggestions.length, 2);
    for (const suggestion of suggestions) {
      assert.ok([...suggestion.about].length <= 60, suggestion.about);
      assert.ok(suggestion.about.endsWith("…"), suggestion.about);
      assert.ok(suggestion.text.includes(suggestion.about), suggestion.text);
      assert.doesNotMatch(suggestion.text, /\uFFFD/);
    }
    assert.equal(suggestions[0]?.about, "word word word word word word word word word word word…");
    assert.equal([...suggestionTitle("😀".repeat(70))].length, 60);
  });
});

// Fault: an empty Chat offered "Summarise Said in AGNTI" and "Summarise wall.md".
test("a source is asked about by a name a person would use, or not at all", () => {
  const day = { now: Date.parse("2026-12-24T08:00:00.000Z") };
  const store = new RecordStore({ path: ":memory:", now: () => new Date(day.now += 1_000).toISOString() });
  try {
    const last = (title: string): string | undefined => {
      store.save({ text: `Something from ${title}.`, kind: "note", origin: "said", sourceId: store.addSource({ kind: "file", title }) });
      return chatSuggestions(store).map((q) => q.text).find((t) => t.startsWith("Summarise"));
    };
    assert.equal(last("Garden wall.md"), "Summarise Garden wall");
    assert.equal(last("Harbour Cafe, from another AI.md"), undefined);
    assert.equal(last("Said in AGNTI"), undefined);
    assert.equal(last("Job: What does a domain name cost? I have a few"), undefined);
  } finally { store.close(); }
});
