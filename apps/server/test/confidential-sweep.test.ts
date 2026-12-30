// T68-11: a confidential item's words show in no reply but its own page, history and project page.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { newMorningBriefState, runMorningBrief } from "../src/http/stage4-routes.ts";
import type { Brief } from "../src/brief/morning.ts";
import type { BriefNotice, BriefPush } from "../src/notify/brief-push.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-26T09:00:00.000Z";
const BRIEF_NOW = "2026-12-26T07:00:00.000Z";
const MARKER = "zqx-marker-7731";
const SOURCE_MARKER = "zqx-source-8842";
const SHARED_WORD = "garden";
const ORDINARY_NOTE = `The ordinary ${SHARED_WORD} gate is green.`;
const CONFIDENTIAL_NOTE = `The confidential ${SHARED_WORD} code is ${MARKER}.`;
const ROUTES_FILE = fileURLToPath(new URL("./api-signin-all.test.ts", import.meta.url));

interface Seeded {
  projectId: number;
  secondProjectId: number;
  ordinaryId: number;
  confidentialId: number;
}

interface Sweep {
  root: string;
  dataDir: string;
  server: Running;
  cookie: string;
  seeded: Seeded;
  prompts: string[];
  close(): Promise<void>;
}

async function listenModel(prompts: string[]) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      prompts.push(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: `The ${SHARED_WORD} notes are in the record [1].` } }],
        })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("model stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function seed(server: Running): Seeded {
  const store = server.store;
  const sourceId = store.addSource({ kind: "conversation", title: "Ordinary planning" });
  const projectId = store.addProject("Ordinary garden", "personal");
  const secondProjectId = store.addProject("Ordinary kitchen", "work");
  const ordinary = store.save({
    kind: "note",
    text: ORDINARY_NOTE,
    origin: "said",
    sourceId,
    projectId,
  });
  const privateSourceId = store.addSource({
    kind: "file",
    title: `Private source ${SOURCE_MARKER}`,
  });
  const confidential = store.save({
    kind: "note",
    text: CONFIDENTIAL_NOTE,
    origin: "said",
    sourceId: privateSourceId,
    projectId,
    confidential: true,
  });
  assert.equal(ordinary.confidential, false);
  assert.equal(confidential.confidential, true);
  return { projectId, secondProjectId, ordinaryId: ordinary.id, confidentialId: confidential.id };
}

async function startSweepServer(): Promise<Sweep> {
  const root = mkdtempSync(join(tmpdir(), "agnti-confidential-sweep-"));
  const dataDir = join(root, "data");
  const prompts: string[] = [];
  const savedEnv = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  let model: Awaited<ReturnType<typeof listenModel>> | null = null;
  let server: Running | null = null;
  const restore = (): void => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    model = await listenModel(prompts);
    process.env.AGNTI_MODEL = "stand-in-model";
    process.env.AGNTI_MODEL_URL = model.url;
    server = await startServer({ dataDir, port: 0, now: () => NOW });
    const seeded = seed(server);
    const code = readFileSync(join(dataDir, "sign-in-code.txt"), "utf8").trim();
    const response = await fetch(`${server.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code }),
    });
    assert.equal(response.status, 200);
    await response.text();
    const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
    const running = server;
    const runningModel = model;
    return {
      root,
      dataDir,
      server: running,
      cookie,
      seeded,
      prompts,
      close: async () => {
        try {
          await running.close();
          await runningModel.close();
        } finally {
          restore();
          rmSync(root, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    if (server) await server.close();
    if (model) await model.close();
    restore();
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

function getPathsFromSignInList(): string[] {
  const text = readFileSync(ROUTES_FILE, "utf8");
  const start = text.indexOf("const ROUTES");
  assert.notEqual(start, -1, "api-signin-all.test.ts has a ROUTES list");
  const end = text.indexOf("];", start);
  assert.notEqual(end, -1, "the ROUTES list ends");
  const block = text.slice(start, end);
  const paths: string[] = [];
  for (const line of block.split("\n")) {
    if (!/method:\s*["']GET["']/.test(line)) continue;
    const match = line.match(/path:\s*["']([^"']+)["']/);
    if (match) paths.push(match[1]);
  }
  assert.equal(paths.length > 0, true, "the sign-in list names GET routes");
  return paths;
}

function fillRoute(path: string, seeded: Seeded): string {
  let filled = path
    .replace(/^\/api\/projects\/1(?=\/|$)/, `/api/projects/${seeded.projectId}`)
    .replace(/^\/api\/records\/1(?=\/|$)/, `/api/records/${seeded.confidentialId}`);
  if (filled === "/api/search?q=x") filled = `/api/search?q=${encodeURIComponent(MARKER)}`;
  if (filled === "/api/context?q=x") filled = `/api/context?q=${encodeURIComponent(MARKER)}`;
  return filled;
}

function assertNoMarkers(text: string, where: string): void {
  assert.equal(text.includes(MARKER), false, `${where} leaked ${MARKER}`);
  assert.equal(text.includes(SOURCE_MARKER), false, `${where} leaked ${SOURCE_MARKER}`);
}

const GET_ROUTES = getPathsFromSignInList();
let ctx: Sweep;

before(async () => {
  ctx = await startSweepServer();
});

after(async () => {
  if (ctx) await ctx.close();
});

// The short list of routes where the signed-in owner is reading that item on purpose.
function allowedRoutes(seeded: Seeded): { path: string; reason: string }[] {
  return [
    { path: `/api/records/${seeded.confidentialId}`, reason: "the item's own page, opened on purpose" },
    { path: `/api/records/${seeded.confidentialId}/history`, reason: "the item's history, opened on purpose" },
    { path: `/api/projects/${seeded.projectId}`, reason: "its project's page, opened on purpose" },
  ];
}

test("the GET route sweep reads the route list from api-signin-all.test.ts", () => {
  assert.equal(GET_ROUTES.includes("/api/records/1"), true);
  assert.equal(GET_ROUTES.includes("/api/search?q=x"), true);
  assert.equal(GET_ROUTES.length >= 20, true);
});

for (const listedPath of GET_ROUTES) {
  test(`GET ${listedPath} shows no confidential item's words`, async () => {
    const path = fillRoute(listedPath, ctx.seeded);
    const allowed = allowedRoutes(ctx.seeded).find((route) => route.path === path);
    const response = await fetch(`${ctx.server.url}${path}`, {
      headers: { cookie: ctx.cookie },
    });
    const text = await response.text();
    assert.notEqual(response.status, 401, `${path} needs a session`);
    if (allowed) {
      assert.equal(response.status, 200, `${path} should answer the signed-in owner`);
      return;
    }
    assertNoMarkers(text, path);
  });
}

test("search asks for the confidential marker and a word shared with the ordinary note", async () => {
  const markerRes = await fetch(
    `${ctx.server.url}/api/search?q=${encodeURIComponent(MARKER)}`,
    { headers: { cookie: ctx.cookie } },
  );
  const markerText = await markerRes.text();
  assert.equal(markerRes.status, 200);
  assertNoMarkers(markerText, "search for the confidential marker");
  assert.deepEqual((JSON.parse(markerText) as { hits: unknown[] }).hits, []);

  const sharedRes = await fetch(
    `${ctx.server.url}/api/search?q=${encodeURIComponent(SHARED_WORD)}`,
    { headers: { cookie: ctx.cookie } },
  );
  const sharedText = await sharedRes.text();
  assert.equal(sharedRes.status, 200);
  assertNoMarkers(sharedText, "search for the shared word");
  assert.equal(sharedText.includes(ORDINARY_NOTE), true, "search lost the ordinary note");
});

test("the chat route sends no confidential marker to the model or its reply", async () => {
  const beforeCount = ctx.prompts.length;
  const response = await fetch(`${ctx.server.url}/api/chat`, {
    method: "POST",
    headers: { ...H, Origin: ctx.server.url, cookie: ctx.cookie },
    body: JSON.stringify({
      question: `What do the ${SHARED_WORD} notes say?`,
      conversationId: "sweep-chat",
    }),
  });
  assert.equal(response.status, 200);
  const reply = await response.text();
  assertNoMarkers(reply, "the chat reply");
  assert.equal(ctx.prompts.length, beforeCount + 1, "the model was not called");
  const promptText = ctx.prompts.slice(beforeCount).join("\n");
  assertNoMarkers(promptText, "the chat model input");
  assert.equal(promptText.includes(ORDINARY_NOTE), true, "the chat prompt lost the ordinary note");
});

test("the offered questions never hold a confidential marker", async () => {
  const all = await fetch(`${ctx.server.url}/api/chat/suggestions`, {
    headers: { cookie: ctx.cookie },
  });
  assert.equal(all.status, 200);
  assertNoMarkers(await all.text(), "the offered questions");

  const inProject = await fetch(
    `${ctx.server.url}/api/chat/suggestions?project=${ctx.seeded.projectId}`,
    { headers: { cookie: ctx.cookie } },
  );
  assert.equal(inProject.status, 200);
  assertNoMarkers(await inProject.text(), "the offered questions in the project");
});

test("the brief route never holds a confidential marker", async () => {
  const response = await fetch(`${ctx.server.url}/api/brief`, {
    headers: { cookie: ctx.cookie },
  });
  assert.equal(response.status, 200);
  assertNoMarkers(await response.text(), "the brief route");
});

test("the morning brief never sends a confidential marker to its model or notice", async () => {
  const seen: Brief[] = [];
  const notices: BriefNotice[] = [];
  const push: BriefPush = async (notice) => {
    notices.push({ ...notice });
  };
  const run = await runMorningBrief({
    db: ctx.server.store.db,
    now: () => new Date(BRIEF_NOW),
    model: (brief) => {
      seen.push(brief);
      return `Your morning: ${brief.headline}`;
    },
    push,
    state: newMorningBriefState(),
  });
  assert.equal(run.due, true);
  assert.equal(run.sent, true);
  assert.ok(run.brief);
  assertNoMarkers(JSON.stringify(run.brief), "the morning brief");
  assertNoMarkers(JSON.stringify(seen), "the brief model input");
  assertNoMarkers(JSON.stringify(notices), "the brief notice");
});
