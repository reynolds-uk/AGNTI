import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

type Item = {
  id: number;
  kind: string;
  text: string;
  origin: string;
  passage: string | null;
  importedAt: string;
  validFrom: string;
  validUntil: string | null;
  supersededBy: number | null;
  retractedAt: string | null;
  source: { id: number; kind: string; title: string; locator: string | null };
};

type Hit = { item: Item; match: string };
type ContextSource = {
  n: number;
  id: number;
  kind: string;
  text: string;
  origin: string;
  source: { title: string; locator: string | null; kind: string };
};

test("remember journey: what is said is kept, found with its source, undone and superseded", async () => {
  const dir = tmp("remember");
  let now = "2026-12-23T09:00:00.000Z";
  const s = await startServer({ dataDir: dir.data, port: 0, undoSeconds: 300, now: () => now });
  try {
    const cookie = await signIn(s.url, dir.data);
    const call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
      const res = await fetch(`${s.url}${path}`, {
        ...init,
        headers: { ...H, Origin: s.url, cookie },
      });
      return { status: res.status, body: (await res.json()) as T };
    };
    const save = (kind: string, text: string) => call<{ item: Item; undoUntil: string }>("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind, text }),
    });

    const fixtures = [
      { kind: "fact", text: "The workshop roof is larch.", query: "roof larch" },
      { kind: "decision", text: "Use cedar cladding on the garden room.", query: "cedar cladding" },
      { kind: "commitment", text: "Send the brass hinges quote by Friday.", query: "brass hinges" },
      { kind: "note", text: "Plant tomatoes beside the greenhouse.", query: "tomatoes greenhouse" },
    ] as const;
    const saved = new Map<string, Item>();

    for (const fixture of fixtures) {
      const savedRes = await save(fixture.kind, fixture.text);
      assert.equal(savedRes.status, 201, fixture.kind);
      assert.equal(savedRes.body.item.kind, fixture.kind);
      assert.equal(savedRes.body.item.text, fixture.text);
      assert.equal(savedRes.body.item.origin, "said");
      assert.equal(savedRes.body.item.passage, null);
      assert.equal(savedRes.body.item.source.title, "Said in AGNTI");
      assert.equal(savedRes.body.item.source.kind, "conversation");
      assert.equal(savedRes.body.undoUntil, new Date(Date.parse(now) + 300_000).toISOString());
      saved.set(fixture.kind, savedRes.body.item);
    }

    for (const fixture of fixtures) {
      const item = saved.get(fixture.kind)!;
      const search = await call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent(fixture.query)}`);
      assert.equal(search.status, 200, `search ${fixture.kind}`);
      const hit = search.body.hits.find((h) => h.item.id === item.id);
      assert.ok(hit, `search finds the ${fixture.kind}`);
      assert.equal(hit.item.kind, fixture.kind);
      assert.equal(hit.item.source.title, "Said in AGNTI");
      assert.equal(hit.item.source.kind, "conversation");

      const context = await call<{ sources: ContextSource[] }>(
        `/api/context?q=${encodeURIComponent(fixture.query)}`,
      );
      assert.equal(context.status, 200, `context ${fixture.kind}`);
      const source = context.body.sources.find((entry) => entry.id === item.id);
      assert.ok(source, `context finds the ${fixture.kind}`);
      assert.equal(source.kind, fixture.kind);
      assert.equal(source.text, fixture.text);
      assert.equal(source.source.title, "Said in AGNTI");
      assert.equal(source.source.kind, "conversation");
    }

    // Undo inside the window keeps the note and keeps it out of both ways of finding it.
    now = new Date(Date.parse(now) + 60_000).toISOString();
    const note = saved.get("note")!;
    const undone = await call<{ undone: boolean }>(`/api/records/${note.id}/undo`, { method: "POST" });
    assert.equal(undone.status, 200);
    assert.deepEqual(undone.body, { undone: true });

    const kept = await call<{ item: Item }>(`/api/records/${note.id}`);
    assert.equal(kept.status, 200);
    assert.ok(kept.body.item.retractedAt);
    assert.equal(kept.body.item.text, note.text);

    const noteSearch = await call<{ hits: Hit[] }>("/api/search?q=tomatoes");
    assert.equal(noteSearch.status, 200);
    assert.deepEqual(noteSearch.body.hits, []);
    const noteContext = await call<{ sources: ContextSource[] }>("/api/context?q=tomatoes");
    assert.equal(noteContext.status, 200);
    assert.deepEqual(noteContext.body.sources, []);

    // Undo after the window is refused, and the commitment stays current.
    now = new Date(Date.parse(saved.get("commitment")!.importedAt) + 301_000).toISOString();
    const commitment = saved.get("commitment")!;
    const late = await call<{ undone: boolean; error: string }>(
      `/api/records/${commitment.id}/undo`,
      { method: "POST" },
    );
    assert.equal(late.status, 409);
    assert.equal(late.body.undone, false);
    assert.match(late.body.error, /too late to undo/);
    const commitmentSearch = await call<{ hits: Hit[] }>("/api/search?q=" + encodeURIComponent("brass hinges"));
    assert.equal(commitmentSearch.status, 200);
    assert.ok(commitmentSearch.body.hits.some((h) => h.item.id === commitment.id));
    const commitmentNow = await call<{ item: Item }>(`/api/records/${commitment.id}`);
    assert.equal(commitmentNow.body.item.retractedAt, null);

    // Supersede the decision: the old item is marked and kept, the new one is found.
    const decision = saved.get("decision")!;
    const replacement = s.store.supersede(decision.id, {
      kind: "decision",
      text: "Use spruce cladding on the garden room.",
      origin: "said",
      sourceId: decision.source.id,
    });
    assert.equal(replacement.kind, "decision");
    assert.notEqual(replacement.id, decision.id);

    const newSearch = await call<{ hits: Hit[] }>("/api/search?q=spruce");
    assert.equal(newSearch.status, 200);
    assert.deepEqual(newSearch.body.hits.map((h) => h.item.id), [replacement.id]);
    assert.equal(newSearch.body.hits[0].item.kind, "decision");
    assert.equal(newSearch.body.hits[0].item.source.title, "Said in AGNTI");

    const oldSearch = await call<{ hits: Hit[] }>("/api/search?q=cedar");
    assert.equal(oldSearch.status, 200);
    assert.deepEqual(oldSearch.body.hits, []);

    const oldItem = await call<{ item: Item }>(`/api/records/${decision.id}`);
    assert.equal(oldItem.status, 200);
    assert.equal(oldItem.body.item.text, decision.text);
    assert.equal(oldItem.body.item.supersededBy, replacement.id);
    assert.equal(oldItem.body.item.validUntil, replacement.validFrom);

    const history = await call<{ history: Item[] }>(`/api/records/${decision.id}/history`);
    assert.equal(history.status, 200);
    assert.deepEqual(history.body.history.map((item) => item.id), [decision.id, replacement.id]);
  } finally {
    await s.close();
    dir.done();
  }
});

test("remember journey limits: bad input and a signed-out caller are refused and save nothing", async () => {
  const dir = tmp("limits");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const cookie = await signIn(s.url, dir.data);
    const count = (table: string) =>
      Number((s.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
    const before = { records: count("records"), sources: count("sources") };

    const post = async (body: unknown, signedIn = true) => {
      const res = await fetch(`${s.url}/api/records`, {
        method: "POST",
        headers: { ...H, Origin: s.url, ...(signedIn ? { cookie } : {}) },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as { error?: string } };
    };

    const cases: { label: string; body: unknown; status: number; error: string; signedIn?: boolean }[] = [
      {
        label: "empty text",
        body: { kind: "note", text: "" },
        status: 400,
        error: "Text must be 1 to 20,000 characters",
      },
      {
        label: "text over the limit",
        body: { kind: "note", text: "a".repeat(20_001) },
        status: 400,
        error: "Text must be 1 to 20,000 characters",
      },
      {
        label: "unknown kind",
        body: { kind: "wish", text: "This must not be saved." },
        status: 400,
        error: "kind must be fact, decision, commitment or note",
      },
      {
        label: "signed-out caller",
        body: { kind: "note", text: "This must not be saved." },
        status: 401,
        error: "sign in first",
        signedIn: false,
      },
    ];

    for (const entry of cases) {
      const result = await post(entry.body, entry.signedIn ?? true);
      assert.equal(result.status, entry.status, entry.label);
      assert.equal(result.body.error, entry.error, entry.label);
      assert.deepEqual(
        { records: count("records"), sources: count("sources") },
        before,
        `${entry.label} saved something`,
      );
    }
  } finally {
    await s.close();
    dir.done();
  }
});

// Fault: supersede dropped the old item's project when the replacement carried projectId: undefined; it now keeps the old project unless a project is given.
test("supersede keeps the old item's project when the replacement does not give one", () => {
  const dir = tmp("supersede-project");
  const store = new RecordStore({ path: join(dir.root, "record.sqlite") });
  try {
    const project = store.addProject("Garden Room", "personal");
    const source = store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    const old = store.save({
      kind: "decision",
      text: "Use cedar cladding on the garden room.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const newer = store.supersede(old.id, {
      kind: "decision",
      text: "Use spruce cladding on the garden room.",
      origin: "said",
      sourceId: source,
      projectId: undefined,
    });
    assert.equal(newer.projectId, project);
    assert.equal(store.get(old.id)?.supersededBy, newer.id);
  } finally {
    store.close();
    dir.done();
  }
});
