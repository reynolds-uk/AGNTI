import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import type { Item, Kind, Origin } from "../src/record/record.ts";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { runPackCli } from "../src/packs/cli.ts";
import { splitCitations } from "../../web/src/cite-split.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SAMPLE_PACK = join(ROOT, "packs/sample");
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ENV_KEYS = [
  "AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS",
] as const;
const BUDGET_WORDS = 100;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-ask-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withEnv(vars: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key] = value;
  }
  return () => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function signInCode(data: string): string {
  return readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
}

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse, body: unknown) => void | Promise<void>) {
  const sockets = new Set<any>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: unknown = null;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = null;
    }
    await handler(req, res, body);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      for (const socket of sockets) socket.destroy();
      if (!server.listening) return resolve();
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeAllConnections();
    }),
  };
}

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

interface PackLine {
  n: number;
  what: string;
  text: string;
}

interface ModelRequest {
  body: {
    model: string;
    messages: { role: string; content: string }[];
    stream: boolean;
    max_tokens: number;
  };
  user: string;
  packText: string;
  lines: PackLine[];
}

const PACK_LINE = /^\[(\d+)\] (?:\(((?:decision|fact|promise|checked|inferred)[^)]*)\) )?(.*)$/;

function readPack(user: string): { packText: string; lines: PackLine[] } {
  const marker = "\n\nQuestion: ";
  const at = user.lastIndexOf(marker);
  if (at < 0) return { packText: "", lines: [] };
  const packText = user.slice(0, at);
  const lines: PackLine[] = [];
  for (const line of packText.split("\n")) {
    const match = PACK_LINE.exec(line);
    if (match) lines.push({
      n: Number(match[1]),
      what: match[2] ?? "",
      text: match[3],
    });
  }
  return { packText, lines };
}

function countWords(text: string): number {
  return (text.match(/\S+/g) ?? []).length;
}

async function askChat(
  url: string,
  cookie: string,
  question: string,
  conversationId = "ask-journey",
): Promise<{ status: number; events: any[]; answer: string }> {
  const res = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { ...H, Origin: url, cookie },
    body: JSON.stringify({ question, conversationId }),
  });
  const text = await res.text();
  const events = text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)).filter((e) => e.type !== "turn");
  const answer = events.filter((event) => event.type === "delta").map((event) => event.text).join("");
  return { status: res.status, events, answer };
}

async function recordCounts(server: Running): Promise<{ records: number; sources: number }> {
  const records = Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n);
  const sources = Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM sources").get() as { n: number }).n);
  return { records, sources };
}

function citedIn(answer: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  const re = /\[(\d+(?:\s*,\s*\d+)*)\s*\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(answer)) !== null) {
    for (const piece of match[1].split(",")) {
      const n = Number(piece.trim());
      if (!seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
  }
  return out;
}

async function fetchRecord(url: string, cookie: string, id: number): Promise<Item> {
  const res = await fetch(`${url}/api/records/${id}`, { headers: { cookie } });
  assert.equal(res.status, 200, `record ${id}`);
  return ((await res.json()) as { item: Item }).item;
}

/**
 * Every source offered to the model is a real record item with its title and source,
 * and the answer's citations are exactly the offered numbers it used, in range.
 */
async function assertAnswerAndSources(
  serverUrl: string,
  cookie: string,
  result: { events: any[]; answer: string },
  expectedAnswer: string,
): Promise<void> {
  const events = result.events;
  assert.equal(result.answer, expectedAnswer);
  assert.equal(events[0]?.type, "sources");
  const sources = events[0].sources as any[];
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(events.some((event) => event.type === "error"), false);

  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    assert.equal(source.n, i + 1);
    assert.ok(source.source?.title, "each source has a title");
    assert.ok(source.source?.kind, "each source has a kind");
    const item = await fetchRecord(serverUrl, cookie, source.id);
    assert.equal(item.id, source.id);
    assert.equal(item.kind, source.kind);
    assert.equal(item.text, source.text);
    assert.equal(item.origin, source.origin);
    assert.equal(item.passage, source.passage);
    assert.equal(item.source.title, source.source.title);
    assert.equal(item.source.locator, source.source.locator);
    assert.equal(item.source.kind, source.source.kind);
    assert.equal(source.at, item.importedAt);
  }

  const used = events.at(-1).used as number[];
  const expectedUsed = citedIn(result.answer).filter((n) => n >= 1 && n <= sources.length);
  assert.deepEqual(used, expectedUsed);
  for (const n of used) {
    const source = sources.find((entry) => entry.n === n);
    assert.ok(source, `citation [${n}] maps to an offered real source`);
  }
}

interface SeedResult {
  greenhouseIds: number[];
  boilerIds: number[];
  longLighthouseId: number;
  shortLighthouseId: number;
  orchardIds: number[];
  lighthouseLongText: string;
}

function seedThirtyItems(dataDir: string): SeedResult {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const allotment = store.addSource({
      kind: "file",
      title: "Allotment log",
      locator: "notes/allotment.md",
      content: "Notes kept at the allotment.",
    });
    const kitchen = store.addSource({
      kind: "conversation",
      title: "Kitchen table talk",
      locator: "thread/14#m3",
      content: "Things said at the kitchen table.",
    });
    const workshop = store.addSource({
      kind: "web",
      title: "Workshop supplier page",
      locator: "https://example.invalid/workshop",
      content: "A supplier page for the workshop.",
    });
    const journal = store.addSource({
      kind: "conversation",
      title: "Evening voice notes",
      locator: "voice/notes/2026",
      content: "Voice notes recorded in the evening.",
    });

    const make = (
      kind: Kind,
      text: string,
      sourceId: number,
      origin: Origin = "said",
    ): number => store.save({
      kind,
      text,
      origin,
      sourceId,
      ...(origin === "checked" ? { passage: `passage for: ${text}` } : {}),
    }).id;

    const greenhouseIds = [
      make("fact", "The greenhouse stands on the south side of the allotment.", allotment),
      make("decision", "Plant the tomato seedlings in the greenhouse in April.", kitchen),
      make("commitment", "Water the greenhouse tomatoes every morning in July.", journal),
      make("note", "The greenhouse glass was replaced after the winter storm.", workshop),
    ];

    const boilerIds = [
      make("fact", "The boiler service happens every autumn.", workshop, "checked"),
      make("decision", "Book the boiler service before the cold months arrive.", kitchen),
      make("commitment", "Replace the boiler filter every spring.", journal),
      make("note", "The boiler made a rattling noise in January.", journal, "inferred"),
    ];

    const lighthouseLongText =
      "The lighthouse log records that " +
      "storm weather pressed against the glass while the keeper trimmed the wick and checked the lens ".repeat(12) +
      "before dawn.";
    const longLighthouseId = make("note", lighthouseLongText, journal, "inferred");
    const shortLighthouseId = make("fact", "The lighthouse lamp uses a brass reflector.", workshop, "checked");

    const orchardIds = [
      make("note", "We decided to prune the orchard in February.", allotment),
      make("fact", "The orchard has twelve apple trees.", allotment),
      make("decision", "Move the orchard gate to the lane.", kitchen),
      make("commitment", "Order orchard stakes before the planting season.", journal),
    ];

    make("fact", "The workshop bench is four metres long.", workshop);
    make("decision", "Paint the workshop door dark green.", kitchen);
    make("commitment", "Sharpen the workshop chisels on Friday.", journal);
    make("note", "The workshop window latch sticks in damp weather.", allotment);

    make("fact", "The kitchen tap drips at night.", kitchen);
    make("decision", "Replace the kitchen cupboard handles with brass ones.", kitchen);
    make("commitment", "Clean the kitchen oven before the guests arrive.", journal);
    make("note", "The kitchen clock runs five minutes fast.", workshop);

    make("fact", "The studio has a north-facing skylight.", workshop);
    make("decision", "Add a shelf above the studio desk.", kitchen);
    make("commitment", "Sand the studio floor next weekend.", journal);
    make("note", "The studio radiator needs a new valve.", allotment);

    make("fact", "The cellar stays cool through August.", allotment);
    make("decision", "Seal the cellar window before winter.", kitchen);
    make("commitment", "Stack the cellar shelves with paint tins.", journal);
    make("note", "The cellar door swells when it rains.", workshop);

    const total = Number((store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n);
    assert.equal(total, 30, "the seeded record holds 30 items");
    const kinds = new Set(
      (store.db.prepare("SELECT DISTINCT kind FROM records").all() as { kind: string }[]).map((r) => r.kind),
    );
    assert.deepEqual([...kinds].sort(), ["commitment", "decision", "fact", "note"]);

    return {
      greenhouseIds,
      boilerIds,
      longLighthouseId,
      shortLighthouseId,
      orchardIds,
      lighthouseLongText,
    };
  } finally {
    store.close();
  }
}

function copySamplePack(root: string): string {
  const folder = join(root, "sample-pack");
  cpSync(SAMPLE_PACK, folder, { recursive: true });
  return folder;
}

function packItemId(dataDir: string, text: string): { id: number; title: string; kind: string } {
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const row = store.db.prepare(
      "SELECT r.id AS id, s.title AS title, s.kind AS kind FROM records r JOIN sources s ON s.id = r.source_id WHERE r.text = ?",
    ).get(text) as { id: number; title: string; kind: string } | undefined;
    assert.ok(row, "the loaded pack item is in the record");
    return { id: Number(row.id), title: String(row.title), kind: String(row.kind) };
  } finally {
    store.close();
  }
}

test("the Ask journey: relevant notes within budget, sources cited, invented numbers kept out, and no item saved", async () => {
  const dir = tmp("main");
  let fake: Awaited<ReturnType<typeof listen>> | undefined;
  let server: Running | undefined;
  let restoreEnv: (() => void) | undefined;
  try {
    const seeded = seedThirtyItems(dir.data);
    const loaded = runPackCli(copySamplePack(dir.root), dir.data);
    assert.match(loaded, /^pack Sample garden project with measurements, supplier quotes and joinery notes: 4 files, 30 items, 0 unchanged$/m);
    const cedarText = "Use cedar cladding for the garden room walls.";
    const cedar = packItemId(dir.data, cedarText);
    assert.equal(cedar.kind, "pack");
    assert.equal(cedar.title, "Sample garden project with measurements, supplier quotes and joinery notes/decisions.md");

    const requests: ModelRequest[] = [];
    const modes = ["cite", "cite", "invent", "cite", "cite"] as const;
    let modeIndex = 0;

    fake = await listen(async (_req, res, raw) => {
      const body = raw as ModelRequest["body"];
      const user = body.messages.filter((message) => message.role === "user").at(-1)?.content ?? "";
      const pack = readPack(user);
      const mode = modes[modeIndex++] ?? "cite";
      requests.push({ body, user, packText: pack.packText, lines: pack.lines });

      let answer: string;
      if (mode === "invent") {
        const first = pack.lines[0]?.n ?? 1;
        answer = `The service is booked [${first}] and the loft is dry [99].`;
      } else if (pack.lines.length === 0) {
        answer = "The record does not hold an answer to that question.";
      } else {
        const numbers = pack.lines.map((line) => line.n).join(", ");
        answer = `The record holds this answer [${numbers}].`;
      }

      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const cut = Math.max(1, Math.floor(answer.length / 2));
      res.write(modelLine(answer.slice(0, cut)));
      res.write(modelLine(answer.slice(cut)));
      res.write("data: [DONE]\n\n");
      res.end();
    });

    restoreEnv = withEnv({
      AGNTI_MODEL: "stand-in-model",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_CONTEXT_WORDS: String(BUDGET_WORDS),
    });
    server = await startServer({ dataDir: dir.data, port: 0 });
    const cookie = await signIn(server.url, dir.data);
    const before = await recordCounts(server);

    const questions = [
      "Where are the greenhouse tomatoes?",
      "What did we decide about cedar cladding?",
      "When is the boiler service due?",
      "Tell me about the lighthouse.",
      "Where is the quantum zeppelin?",
    ];

    const results = [];
    for (let i = 0; i < questions.length; i++) {
      const result = await askChat(server.url, cookie, questions[i], `ask-${i + 1}`);
      assert.equal(result.status, 200, questions[i]);
      results.push(result);
    }
    assert.equal(requests.length, 5);
    assert.equal(requests.every((request) => request.body.stream === true), true);
    assert.equal(requests.every((request) => request.body.model === "stand-in-model"), true);

    // The model was sent only notes relevant to each question and never past the word budget.
    for (let i = 0; i < requests.length; i++) {
      const request = requests[i];
      assert.deepEqual(request.body.messages.map((message) => message.role), ["system", "user"]);
      assert.ok(countWords(request.packText) <= BUDGET_WORDS, `question ${i + 1} stays within the word budget`);
      const eventSources = results[i].events[0].sources as any[];
      assert.equal(request.lines.length, eventSources.length, `question ${i + 1} sends exactly the offered notes`);
      for (let j = 0; j < eventSources.length; j++) {
        assert.equal(request.lines[j].n, eventSources[j].n);
        const { kind, origin } = eventSources[j];
        assert.equal(request.lines[j].what, [kind === "note" ? "" : kind === "commitment" ? "promise" : kind, origin === "said" ? "" : origin].filter(Boolean).join(", "));
        assert.equal(request.lines[j].text, eventSources[j].text);
      }
    }

    const greenhouse = requests[0];
    assert.deepEqual(
      (results[0].events[0].sources as any[]).map((source) => source.id).sort((a, b) => a - b),
      [...seeded.greenhouseIds].sort((a, b) => a - b),
    );
    assert.ok(greenhouse.lines.every((line) => /greenhouse|tomatoes/.test(line.text)));
    for (const other of ["boiler", "orchard", "lighthouse", "kitchen", "studio", "cellar", "cedar"]) {
      assert.equal(greenhouse.packText.split("\nLATELY")[0]!.includes(other), false, `greenhouse question does not send ${other}`);
    }
    await assertAnswerAndSources(server.url, cookie, results[0], "The record holds this answer [1, 2, 3, 4].");

    const cladding = requests[1];
    assert.deepEqual(results[1].events[0].sources.map((source: any) => source.id), [cedar.id]);
    assert.ok(cladding.packText.includes("cedar cladding"));
    assert.equal(cladding.packText.includes("orchard"), false, "a framing-word-only match is not sent");
    assert.ok(!seeded.orchardIds.some((id) => results[1].events[0].sources.some((source: any) => source.id === id)));
    const claddingSource = results[1].events[0].sources[0];
    assert.equal(claddingSource.source.title, cedar.title);
    assert.equal(claddingSource.source.kind, "pack");
    await assertAnswerAndSources(server.url, cookie, results[1], "The record holds this answer [1].");

    const boiler = requests[2];
    assert.deepEqual(
      (results[2].events[0].sources as any[]).map((source) => source.id).sort((a, b) => a - b),
      [...seeded.boilerIds].sort((a, b) => a - b),
    );
    assert.ok(boiler.lines.every((line) => line.text.includes("boiler")));
    for (const other of ["greenhouse", "orchard", "lighthouse", "kitchen", "studio", "cellar", "cedar"]) {
      assert.equal(boiler.packText.split("\nLATELY")[0]!.includes(other), false, `boiler question does not send ${other}`);
    }

    // An invented citation [99] is never used or offered as a source, and the screen drops it.
    const invented = results[2];
    assert.ok(invented.answer.includes("[99]"));
    const inventedUsed = invented.events.at(-1).used as number[];
    assert.deepEqual(inventedUsed, [1]);
    assert.equal((invented.events[0].sources as any[]).some((source) => source.n === 99), false);
    assert.equal(invented.events.some((event) => event.type === "error"), false);
    const shown = splitCitations(invented.answer, invented.events[0].sources.length);
    assert.equal(shown.some((part) => "cite" in part && part.cite === 99), false);
    await assertAnswerAndSources(server.url, cookie, invented, "The service is booked [1] and the loft is dry [99].");

    const lighthouse = requests[3];
    assert.deepEqual(
      results[3].events[0].sources.map((source: any) => source.id),
      [seeded.shortLighthouseId],
    );
    assert.ok(lighthouse.packText.includes("brass reflector"));
    assert.equal(lighthouse.packText.includes("storm weather pressed"), false, "the long note is left out by the budget");
    assert.equal(lighthouse.packText.includes("trimmed the wick"), false, "the long note is left out by the budget");
    assert.equal(lighthouse.packText.includes(seeded.lighthouseLongText), false);
    assert.ok(countWords(lighthouse.packText) <= BUDGET_WORDS);
    assert.ok(!results[3].events[0].sources.some((source: any) => source.id === seeded.longLighthouseId));
    await assertAnswerAndSources(server.url, cookie, results[3], "The record holds this answer [1].");

    const none = requests[4];
    assert.equal(none.packText, "");
    assert.equal(none.user, questions[4], "a question with no matching notes sends only the question");
    assert.deepEqual(results[4].events[0].sources, []);
    const noMatchAnswer = "The record does not hold an answer to that question.";
    assert.equal(results[4].answer, noMatchAnswer);
    assert.deepEqual(results[4].events.at(-1).used, []);
    await assertAnswerAndSources(server.url, cookie, results[4], noMatchAnswer);

    // The code (apps/server/src/chat/route.ts) never calls store.save: a question is not a note.
    const after = await recordCounts(server);
    assert.deepEqual(after, before, "asking questions saved nothing to the record");
    assert.equal(
      Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM sources WHERE title = ?").get("Said in AGNTI") as { n: number }).n),
      0,
      "asking did not create the conversation source used by saved notes",
    );
    for (const question of questions) {
      assert.equal(
        Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE text = ?").get(question) as { n: number }).n),
        0,
        "the question itself is not saved as a note",
      );
    }
  } finally {
    if (server) await server.close();
    if (fake) await fake.close();
    if (restoreEnv) restoreEnv();
    dir.done();
  }
});

test("the Ask journey shows the plain error and saves no item when the model is unreachable, too slow or nonsense", async () => {
  const dir = tmp("faults");
  let restoreEnv: (() => void) | undefined;
  try {
    mkdirSync(dir.data, { recursive: true, mode: 0o700 });
    const store = new RecordStore({ path: join(dir.data, "record.sqlite") });
    try {
      const source = store.addSource({ kind: "file", title: "Workshop notes", locator: "notes/workshop.md" });
      store.save({ kind: "fact", text: "The boiler service happens every autumn.", origin: "said", sourceId: source });
    } finally {
      store.close();
    }

    const cases: {
      label: string;
      env: string;
      setup: () => Promise<{ url: string; close: () => Promise<void> }>;
      kind: "unreachable" | "timeout" | "bad-reply";
      message: string;
    }[] = [
      {
        label: "model not reachable",
        env: "unreachable",
        setup: async () => {
          const dead = await listen((_req, res) => { res.end(); });
          const url = dead.url;
          await dead.close();
          return { url, close: async () => {} };
        },
        kind: "unreachable",
        message: "The model is not running.",
      },
      {
        label: "model answering slowly past the time limit",
        env: "timeout",
        setup: async () => {
          const slow = await listen((_req, res) => {
            res.on("error", () => {});
            res.writeHead(200, { "Content-Type": "text/event-stream" });
            res.write(modelLine("Still thinking"));
          });
          return { url: slow.url, close: () => slow.close() };
        },
        kind: "timeout",
        message: "The model took too long to answer.",
      },
      {
        label: "model answering nonsense",
        env: "bad-reply",
        setup: async () => {
          const nonsense = await listen((_req, res) => {
            res.writeHead(200, { "Content-Type": "text/event-stream" });
            res.end("data: this is not a chat reply\n\n");
          });
          return { url: nonsense.url, close: () => nonsense.close() };
        },
        kind: "bad-reply",
        message: "The model's answer could not be read.",
      },
    ];

    for (const entry of cases) {
      const endpoint = await entry.setup();
      let server: Running | undefined;
      restoreEnv = withEnv({
        AGNTI_MODEL: "stand-in-model",
        AGNTI_MODEL_URL: endpoint.url,
        AGNTI_MODEL_TIMEOUT_MS: "1000",
      });
      try {
        server = await startServer({ dataDir: dir.data, port: 0 });
        const cookie = await signIn(server.url, dir.data);
        const before = await recordCounts(server);
        const question = "When is the boiler service due?";
        const result = await askChat(server.url, cookie, question, "ask-fault");
        assert.equal(result.status, 200, entry.label);
        assert.equal(result.events[0].type, "sources", entry.label);
        const last = result.events.at(-1);
        assert.equal(last.type, "error", entry.label);
        assert.equal(last.kind, entry.kind, entry.label);
        assert.equal(last.message, entry.message, entry.label);
        assert.equal(result.events.some((event) => event.type === "done"), false, entry.label);
        assert.deepEqual(await recordCounts(server), before, `${entry.label}: nothing was saved`);
        assert.equal(
          Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE text = ?").get(question) as { n: number }).n),
          0,
          `${entry.label}: the question was not saved`,
        );
      } finally {
        if (server) await server.close();
        if (restoreEnv) restoreEnv();
        restoreEnv = undefined;
        await endpoint.close();
      }
    }
  } finally {
    if (restoreEnv) restoreEnv();
    dir.done();
  }
});
