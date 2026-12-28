import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/http/server.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

type Kind = "fact" | "decision" | "commitment" | "note";

interface Item {
  id: number;
  projectId: number | null;
  kind: Kind;
  text: string;
  origin: string;
  importedAt: string;
  supersededBy: number | null;
  retractedAt: string | null;
  source: { id: number; kind: string; title: string; locator: string | null };
}

interface Hit {
  item: Item;
  match: "exact" | "words";
}

type Call = <T>(path: string, init?: RequestInit) => Promise<{ status: number; body: T }>;

// Thirty-two items, eight of each kind, across three projects.
const FIXTURES: readonly [Kind, number, string][] = [
  ["fact", 0, "The garden room roof is larch."],
  ["fact", 0, "The café on the corner serves eclairs."],
  ["fact", 1, "The brass hinges cost forty pounds."],
  ["fact", 1, "The website uses a cedar roof palette."],
  ["fact", 2, "The kitchen tap needs a new washer."],
  ["fact", 2, "The roof gutter is copper."],
  ["fact", 0, "The old cedar bench sits by the window."],
  ["fact", 1, "A not uncommon delay is two days."],

  ["decision", 0, "Use cedar cladding on the garden room."],
  ["decision", 0, "Choose the CAFÉ supplier for the bench."],
  ["decision", 1, "Pick brass hinges for the front door."],
  ["decision", 1, "Keep the website on a static design."],
  ["decision", 2, "Paint the kitchen walls warm white."],
  ["decision", 2, "Replace the roof gutter in spring."],
  ["decision", 0, "Plant larch along the garden fence."],
  ["decision", 1, "Order the cedar slats next week."],

  ["commitment", 0, "Send the brass hinges quote by Friday."],
  ["commitment", 0, "Call the larch supplier on Monday."],
  ["commitment", 1, "Publish the website update by Thursday."],
  ["commitment", 1, "Reply to the cedar cladding enquiry."],
  ["commitment", 2, "Book the garden fitter for June."],
  ["commitment", 2, "Clean the roof gutter before winter."],
  ["commitment", 0, "Meet at Cafe Luna after the roof visit."],
  ["commitment", 1, "Share the not yet final design."],

  ["note", 0, "Roof larch sample is in the shed."],
  ["note", 0, "Check the café opening hours."],
  ["note", 1, "Brass hinges arrived with the cedar slats."],
  ["note", 1, "Website roof header needs a lighter cedar tone."],
  ["note", 2, "Kitchen shelf is made of larch."],
  ["note", 2, "Ask about a copper roof gutter."],
  ["note", 0, "Garden room needs a cedar bench."],
  ["note", 2, "The not so quiet fan is in the kitchen."],
];

interface Seeded {
  s: Running;
  call: Call;
  projects: number[];
  items: Item[];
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

async function startSeed(t: TestContext, clock?: () => string): Promise<Seeded> {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-search-"));
  const data = join(root, "data");
  let s: Running | null = null;
  t.after(async () => {
    if (s) await s.close();
    rmSync(root, { recursive: true, force: true });
  });

  let at = Date.parse("2026-12-24T09:00:00.000Z");
  const tick = () => new Date((at += 60_000)).toISOString();
  s = await startServer({ dataDir: data, port: 0, undoSeconds: 300, now: clock ?? tick });
  const cookie = await signIn(s.url, data);
  const call: Call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${s!.url}${path}`, {
      ...init,
      headers: { ...H, Origin: s!.url, cookie, ...(init.headers as Record<string, string> | undefined) },
    });
    return { status: res.status, body: (await res.json()) as T };
  };

  const projects: number[] = [];
  for (const [name, life] of [["Garden Room", "personal"], ["Website", "work"], ["Kitchen", "personal"]] as const) {
    const r = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name, life }),
    });
    assert.equal(r.status, 201, name);
    projects.push(r.body.id);
  }

  const items: Item[] = [];
  for (const [kind, projectIndex, text] of FIXTURES) {
    const r = await call<{ item: Item; undoUntil: string }>("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind, text, projectId: projects[projectIndex] }),
    });
    assert.equal(r.status, 201, text);
    items.push(r.body.item);
  }

  return { s, call, projects, items };
}

const search = (call: Call, q: string) =>
  call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent(q)}`);

test("search journey: a word finds its item with its kind, date, project and source", async (t) => {
  const { call, projects, items } = await startSeed(t);
  const r = await search(call, "eclairs");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.hits.map((h) => h.item.id), [items[1].id]);
  const found = r.body.hits[0];
  assert.equal(found.match, "exact");
  assert.equal(found.item.kind, "fact");
  assert.equal(found.item.text, "The café on the corner serves eclairs.");
  assert.equal(found.item.importedAt, items[1].importedAt);
  assert.match(found.item.importedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(found.item.projectId, projects[0]);
  assert.equal(found.item.source.title, "Said in AGNTI");
  assert.equal(found.item.source.kind, "conversation");

  const inProject = await call<{ hits: Hit[] }>(
    `/api/search?q=${encodeURIComponent("eclairs")}&project=${projects[0]}`,
  );
  assert.equal(inProject.status, 200);
  assert.deepEqual(inProject.body.hits.map((h) => h.item.id), [items[1].id]);
  const otherProject = await call<{ hits: Hit[] }>(
    `/api/search?q=${encodeURIComponent("eclairs")}&project=${projects[1]}`,
  );
  assert.equal(otherProject.status, 200);
  assert.deepEqual(otherProject.body.hits, []);
});

test("search covers every kind across all three projects", async (t) => {
  const { call, projects } = await startSeed(t);
  const r = await search(call, "garden");
  assert.equal(r.status, 200);
  assert.deepEqual(
    new Set(r.body.hits.map((h) => h.item.kind)),
    new Set<Kind>(["fact", "decision", "commitment", "note"]),
  );
  assert.ok(r.body.hits.every((h) => projects.includes(h.item.projectId as number)));

  const roof = await search(call, "roof");
  assert.equal(roof.status, 200);
  assert.deepEqual(
    new Set(roof.body.hits.map((h) => h.item.projectId)),
    new Set(projects),
  );
  for (const hit of roof.body.hits) {
    assert.ok(["fact", "decision", "commitment", "note"].includes(hit.item.kind));
    assert.equal(typeof hit.item.importedAt, "string");
    assert.ok(hit.item.projectId !== null);
    assert.equal(hit.item.source.kind, "conversation");
  }
});

// Fault: the full-text OR pass ran even when the AND pass had matches, so a second word could widen the results instead of narrowing them; OR is now a fallback only when all the words together find nothing.
test("two words narrow the results, both as a phrase and across the whole text", async (t) => {
  const { call, items } = await startSeed(t);
  const oneWord = await search(call, "hinges");
  const phrase = await search(call, "hinges quote");
  assert.equal(oneWord.body.hits.length, 4);
  assert.deepEqual(phrase.body.hits.map((h) => h.item.id), [items[16].id]);
  assert.equal(phrase.body.hits[0].match, "exact");

  const acrossWords = await search(call, "brass quote");
  assert.deepEqual(acrossWords.body.hits.map((h) => h.item.id), [items[16].id]);
  assert.equal(acrossWords.body.hits[0].match, "words");

  const roof = await search(call, "roof");
  const narrowed = await search(call, "roof larch");
  assert.ok(roof.body.hits.length > narrowed.body.hits.length);
  assert.deepEqual(narrowed.body.hits.map((h) => [h.item.id, h.match]), [
    [items[24].id, "exact"],
    [items[0].id, "words"],
  ]);
});

test("a word in a different case still finds the same items", async (t) => {
  const { call, items } = await startSeed(t);
  const lower = await search(call, "larch");
  const upper = await search(call, "LARCH");
  const mixed = await search(call, "LaRcH");
  assert.equal(lower.status, 200);
  assert.equal(upper.status, 200);
  assert.equal(mixed.status, 200);
  const expected = [items[28].id, items[24].id, items[17].id, items[14].id, items[0].id];
  assert.deepEqual(lower.body.hits.map((h) => h.item.id), expected);
  assert.deepEqual(upper.body.hits.map((h) => h.item.id), expected);
  assert.deepEqual(mixed.body.hits.map((h) => h.item.id), expected);
});

test("an accent finds the unaccented spelling and the other way round", async (t) => {
  const { call, items } = await startSeed(t);
  const expected = new Set([items[1].id, items[9].id, items[22].id, items[25].id]);
  const plain = await search(call, "cafe");
  const accented = await search(call, "café");
  const upperAccented = await search(call, "CAFÉ");
  for (const r of [plain, accented, upperAccented]) {
    assert.equal(r.status, 200);
    assert.deepEqual(new Set(r.body.hits.map((h) => h.item.id)), expected);
  }
  // Diacritic folding happens in the full-text pass; the exact pass keeps the spelling you typed.
  assert.equal(plain.body.hits[0].item.id, items[22].id);
  assert.equal(plain.body.hits[0].match, "exact");
  assert.equal(accented.body.hits[0].item.id, items[25].id);
  assert.equal(accented.body.hits[0].match, "exact");
  assert.ok(accented.body.hits.some((h) => h.item.id === items[22].id && h.match === "words"));
  assert.ok(plain.body.hits.some((h) => h.item.id === items[1].id && h.match === "words"));
});

test("an undone item is kept but is not found as current", async (t) => {
  const { call, projects } = await startSeed(t);
  const saved = await call<{ item: Item }>("/api/records", {
    method: "POST",
    body: JSON.stringify({ kind: "note", text: "Order marzipan for the cake.", projectId: projects[2] }),
  });
  assert.equal(saved.status, 201);
  const undone = await call<{ undone: boolean }>(`/api/records/${saved.body.item.id}/undo`, { method: "POST" });
  assert.equal(undone.status, 200);
  assert.equal(undone.body.undone, true);

  const found = await search(call, "marzipan");
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.hits, []);
  const kept = await call<{ item: Item }>(`/api/records/${saved.body.item.id}`);
  assert.equal(kept.status, 200);
  assert.ok(kept.body.item.retractedAt);
  assert.equal(kept.body.item.text, "Order marzipan for the cake.");
});

test("a superseded item is kept but is not found as current", async (t) => {
  const { s, call, projects } = await startSeed(t);
  const saved = await call<{ item: Item }>("/api/records", {
    method: "POST",
    body: JSON.stringify({ kind: "decision", text: "Build the bench from willow.", projectId: projects[0] }),
  });
  assert.equal(saved.status, 201);
  const replacement = s.store.supersede(saved.body.item.id, {
    kind: "decision",
    text: "Build the bench from birch.",
    origin: "said",
    sourceId: saved.body.item.source.id,
    projectId: projects[0],
  });

  const oldSearch = await search(call, "willow");
  assert.equal(oldSearch.status, 200);
  assert.deepEqual(oldSearch.body.hits, []);
  const newSearch = await search(call, "birch");
  assert.equal(newSearch.status, 200);
  assert.deepEqual(newSearch.body.hits.map((h) => h.item.id), [replacement.id]);
  const history = await call<{ history: Item[] }>(`/api/records/${saved.body.item.id}/history`);
  assert.deepEqual(history.body.history.map((i) => i.id), [saved.body.item.id, replacement.id]);
});

test("exact matches are newest first, then full-text matches best first", async (t) => {
  const { call, items } = await startSeed(t);
  const r = await search(call, "larch");
  assert.equal(r.status, 200);
  assert.ok(r.body.hits.every((h) => h.match === "exact"));
  assert.deepEqual(
    r.body.hits.map((h) => h.item.id),
    [items[28].id, items[24].id, items[17].id, items[14].id, items[0].id],
  );
  for (let i = 1; i < r.body.hits.length; i++) {
    assert.ok(Date.parse(r.body.hits[i - 1].item.importedAt) > Date.parse(r.body.hits[i].item.importedAt));
  }

  const twoPass = await search(call, "cedar roof");
  assert.equal(twoPass.status, 200);
  assert.deepEqual(twoPass.body.hits.map((h) => [h.item.id, h.match]), [
    [items[3].id, "exact"],
    [items[27].id, "words"],
  ]);
});

// Fault: exact-match search ordered only by imported_at, so items saved within the same millisecond came back oldest first; it now breaks ties by id descending.
test("exact matches saved at the same moment are still newest first", async (t) => {
  const { call, items } = await startSeed(t, () => "2026-12-24T09:00:00.000Z");
  const r = await search(call, "larch");
  assert.equal(r.status, 200);
  assert.ok(r.body.hits.every((h) => h.match === "exact"));
  assert.deepEqual(
    r.body.hits.map((h) => h.item.id),
    [items[28].id, items[24].id, items[17].id, items[14].id, items[0].id],
  );
});

test("a search that finds nothing answers an empty list, not an error", async (t) => {
  const { call } = await startSeed(t);
  const r = await search(call, "zzzznonexistent");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { hits: [] });
});

test("an empty search answers an empty list", async (t) => {
  const { call } = await startSeed(t);
  const withEmptyQ = await search(call, "");
  assert.equal(withEmptyQ.status, 200);
  assert.deepEqual(withEmptyQ.body, { hits: [] });
  const withoutQ = await call<{ hits: Hit[] }>("/api/search");
  assert.equal(withoutQ.status, 200);
  assert.deepEqual(withoutQ.body, { hits: [] });
});

test("a search of only spaces answers an empty list", async (t) => {
  const { call } = await startSeed(t);
  for (const q of [" ", "   ", "\t\n \r"]) {
    const r = await search(call, q);
    assert.equal(r.status, 200, JSON.stringify(q));
    assert.deepEqual(r.body, { hits: [] }, JSON.stringify(q));
  }
});

test("a search past the input limit is refused plainly", async (t) => {
  const { call } = await startSeed(t);
  const tooLong = await search(call, "a".repeat(201));
  assert.equal(tooLong.status, 400);
  assert.deepEqual(tooLong.body, { error: "Search must be 200 characters or fewer" });
  const atLimit = await search(call, "a".repeat(200));
  assert.equal(atLimit.status, 200);
  assert.deepEqual(atLimit.body, { hits: [] });
});

test("search engine operators are treated as plain words", async (t) => {
  const { call, items } = await startSeed(t);
  const operators = [
    "AND", "OR", "NOT", "NEAR", "NEAR(larch cedar)", "NEAR / 5 (roof larch)",
    "larch AND cedar", "roof OR gutter", "NOT larch", "roof:larch",
    "NEAR(larch cedar) OR \"AND\" NOT * : ^ + - % _", "\"", "(", ")", "*", "%", "_",
  ];
  for (const q of operators) {
    const r = await search(call, q);
    assert.equal(r.status, 200, q);
    assert.ok(Array.isArray(r.body.hits), q);
    assert.equal(r.body.error, undefined, q);
  }
  // NOT is a word here, not an operator: only the three items containing "not" come back.
  const not = await search(call, "NOT");
  assert.deepEqual(not.body.hits.map((h) => h.item.id), [items[31].id, items[23].id, items[7].id]);
  const and = await search(call, "AND");
  assert.deepEqual(and.body.hits, []);
});
