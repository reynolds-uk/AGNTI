// T84-01: the questions an empty Chat offers, narrowed to one project, and an item's own words
// set apart in quotation marks.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { chatSuggestions, quotedWords } from "../src/chat/suggestions.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function ask(url: string, query: string, cookie?: string): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${url}/api/chat/suggestions${query}`, { headers });
  return { status: res.status, body: await res.json() };
}

async function withServer(
  run: (ctx: { server: Running; cookie: string; at: (iso: string) => void }) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-suggest-project-"));
  let clock = "2026-12-24T08:00:00.000Z";
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: join(root, "data"), port: 0, now: () => clock });
    const cookie = await signIn(server.url, join(root, "data"));
    await run({ server, cookie, at: (iso) => { clock = iso; } });
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

/** Two projects, each with a promise, a decision and a source of its own; the garden is newer. */
function twoProjects(server: Running, at: (iso: string) => void): { kitchen: number; garden: number } {
  const store = server.store;
  at("2026-12-24T08:00:00.000Z");
  const kitchen = store.addProject("Kitchen refit", "personal");
  const kitchenNotes = store.addSource({ kind: "file", title: "Kitchen plan" });
  store.save({ kind: "commitment", text: "Ring the plumber on Friday.", origin: "said", sourceId: kitchenNotes, projectId: kitchen });
  store.save({ kind: "decision", text: "Use a quartz worktop.", origin: "said", sourceId: kitchenNotes, projectId: kitchen });
  at("2026-12-24T09:00:00.000Z");
  const garden = store.addProject("Garden room", "personal");
  const gardenNotes = store.addSource({ kind: "file", title: "Garden room quotes" });
  store.save({ kind: "commitment", text: "Pay the deposit today", origin: "said", sourceId: gardenNotes, projectId: garden });
  store.save({ kind: "decision", text: "Build it in oak", origin: "said", sourceId: gardenNotes, projectId: garden });
  return { kitchen, garden };
}

test("inside a project every question is about that project", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const { kitchen, garden } = twoProjects(server, at);
    const inKitchen = await ask(server.url, `?project=${kitchen}`, cookie);
    assert.equal(inKitchen.status, 200);
    assert.deepEqual(inKitchen.body, {
      suggestions: [
        { text: 'What is still to do on "Ring the plumber on Friday"?', about: "Ring the plumber on Friday." },
        { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
        { text: 'Why did we decide "Use a quartz worktop"?', about: "Use a quartz worktop." },
        { text: "Summarise Kitchen plan", about: "Kitchen plan" },
      ],
    });
    const inGarden = await ask(server.url, `?project=${garden}`, cookie);
    assert.deepEqual(inGarden.body.suggestions.map((s: { about: string }) => s.about), [
      "Pay the deposit today", "Garden room", "Build it in oak", "Garden room quotes",
    ]);
  });
});

test("with no project named the questions come from the whole record, as before", async () => {
  await withServer(async ({ server, cookie, at }) => {
    twoProjects(server, at);
    const all = await ask(server.url, "", cookie);
    assert.equal(all.status, 200);
    assert.deepEqual(all.body.suggestions.map((s: { about: string }) => s.about), [
      "Pay the deposit today", "Garden room", "Build it in oak", "Garden room quotes",
    ]);
    const empty = await ask(server.url, "?project=", cookie);
    assert.deepEqual(empty.body, all.body);
  });
});

test("a confidential item in the named project is never offered, and a project of only such items offers nothing", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    const { kitchen } = twoProjects(server, at);
    at("2026-12-24T10:00:00.000Z");
    const secret = store.addSource({ kind: "file", title: "Private costs" });
    store.save({ kind: "decision", text: "Borrow against the house", origin: "said", sourceId: secret, projectId: kitchen, confidential: true });
    store.save({ kind: "commitment", text: "Tell nobody today", origin: "said", sourceId: secret, projectId: kitchen, confidential: true });
    const inKitchen = await ask(server.url, `?project=${kitchen}`, cookie);
    const said = JSON.stringify(inKitchen.body);
    assert.doesNotMatch(said, /Borrow|Tell nobody|Private costs/);
    assert.deepEqual(inKitchen.body.suggestions.map((s: { about: string }) => s.about), [
      "Ring the plumber on Friday.", "Kitchen refit", "Use a quartz worktop.", "Kitchen plan",
    ]);

    const closed = store.addProject("Loan", "personal");
    store.save({ kind: "note", text: "The lender rang", origin: "said", sourceId: secret, projectId: closed, confidential: true });
    const inClosed = await ask(server.url, `?project=${closed}`, cookie);
    assert.equal(inClosed.status, 200);
    assert.deepEqual(inClosed.body, { suggestions: [] });
  });
});

test("a taken-back item and a replaced one in the named project are not offered", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at("2026-12-24T08:00:00.000Z");
    const shed = store.addProject("Shed", "personal");
    const notes = store.addSource({ kind: "conversation", title: "Shed notes" });
    const gone = store.save({ kind: "decision", text: "Paint it red", origin: "said", sourceId: notes, projectId: shed });
    store.retract(gone.id);
    const old = store.save({ kind: "decision", text: "Paint it blue", origin: "said", sourceId: notes, projectId: shed });
    at("2026-12-24T08:30:00.000Z");
    store.supersede(old.id, { kind: "decision", text: "Paint it green", origin: "said", sourceId: notes });
    const inShed = await ask(server.url, `?project=${shed}`, cookie);
    const said = JSON.stringify(inShed.body);
    assert.doesNotMatch(said, /red|blue/);
    assert.match(said, /Why did we decide \\"Paint it green\\"\?/);
  });
});

test("a project with nothing in it offers only its own name", async () => {
  await withServer(async ({ server, cookie, at }) => {
    twoProjects(server, at);
    const bare = server.store.addProject("Loft", "personal");
    const inBare = await ask(server.url, `?project=${bare}`, cookie);
    assert.deepEqual(inBare.body, { suggestions: [{ text: "Where did we get to on Loft?", about: "Loft" }] });
  });
});

test("a project that is not a number is refused, and one that does not exist is not found", async () => {
  await withServer(async ({ server, cookie, at }) => {
    twoProjects(server, at);
    for (const bad of ["abc", "-1", "0", "1.5", "1e3", " 1", "1;2"]) {
      const reply = await ask(server.url, `?project=${encodeURIComponent(bad)}`, cookie);
      assert.equal(reply.status, 400, bad);
      assert.deepEqual(reply.body, { error: "project must be a project number" });
    }
    const none = await ask(server.url, "?project=999", cookie);
    assert.equal(none.status, 404);
    assert.deepEqual(none.body, { error: "no such project" });
  });
});

test("the questions need sign-in with a project named too", async () => {
  await withServer(async ({ server, at }) => {
    const { kitchen } = twoProjects(server, at);
    const reply = await ask(server.url, `?project=${kitchen}`);
    assert.equal(reply.status, 401);
    assert.doesNotMatch(JSON.stringify(reply.body), /Kitchen|plumber|quartz/);
  });
});

test("an item's words are set apart in quotation marks, without their last full stop", () => {
  assert.equal(quotedWords("Use a quartz worktop."), '"Use a quartz worktop"');
  assert.equal(quotedWords("Use a quartz worktop"), '"Use a quartz worktop"');
  assert.equal(quotedWords("Is the roof sound?"), '"Is the roof sound"');
  assert.equal(quotedWords("Ring the builder about the garden room…"), '"Ring the builder about the garden room…"');
  assert.equal(quotedWords('Call it "the snug" from now on.'), "\"Call it 'the snug' from now on\"");
  assert.equal(quotedWords("Call it “the snug”"), "\"Call it 'the snug'\"");
  assert.equal(quotedWords("  two   spaces  "), '"two spaces"');
  assert.equal(quotedWords("..."), "");
  assert.equal(quotedWords(""), "");
});

test("the rule builder takes the project as a number and treats anything else as the whole record", async () => {
  await withServer(async ({ server, at }) => {
    const { kitchen } = twoProjects(server, at);
    const now = new Date("2026-12-24T12:00:00.000Z");
    const whole = chatSuggestions(server.store, now);
    assert.deepEqual(chatSuggestions(server.store, now, undefined), whole);
    for (const odd of [0, -1, 1.5, Number.NaN, "2" as unknown as number, null as unknown as number]) {
      assert.deepEqual(chatSuggestions(server.store, now, odd), whole);
    }
    assert.equal(chatSuggestions(server.store, now, kitchen)[1]?.about, "Kitchen refit");
    assert.deepEqual(chatSuggestions(server.store, now, 999), []);
  });
});
