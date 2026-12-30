// T68-10: an item saved as confidential through POST /api/records stays shut everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { newMorningBriefState, runMorningBrief } from "../src/http/stage4-routes.ts";
import type { Brief } from "../src/brief/morning.ts";
import type { BriefNotice, BriefPush } from "../src/notify/brief-push.ts";
import { exportAll } from "../src/record/export-all.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";
const BRIEF_NOW = "2026-12-24T09:00:00.000Z";
const PUSH_URL = "https://push.example/Abc_123-xyz";
const PRIVATE = "QUILLZEBRA";
const ORDINARY = "MARIGOLDVEX";
const PRIVATE_TEXT = `Pay the confidential garden invoice ${PRIVATE} today.`;
const ORDINARY_TEXT = `Send the ordinary garden invoice ${ORDINARY} today.`;
const JOB_TITLE = "Ordinary garden research";
const JOB_ASK = "Find ordinary garden suppliers.";
const helperKey = "agk_" + "x".repeat(32);

interface CapturedPush {
  url: string;
  method: string;
  title: string | null;
  body: string;
  raw: string;
}

interface Seeded {
  projectId: number;
  privateId: number;
  ordinaryId: number;
}

interface Journey {
  root: string;
  server: Running;
  cookie: string;
  seeded: Seeded;
  prompts: unknown[];
  pushSent: CapturedPush[];
  helperRequests: string[];
  logs: string[];
  waitForPush(count: number): Promise<void>;
}

interface JourneyOptions {
  push?: boolean;
  helper?: boolean;
}

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-journey-confidential-saved-"));
}

function readTree(dir: string, prefix = ""): string {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(rel, readTree(full, rel));
    } else if (entry.isFile()) {
      out.push(rel, readFileSync(full, "utf8"));
    }
  }
  return out.join("\n");
}

async function listenModel(prompts: unknown[]) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      let body: unknown = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        body = null;
      }
      prompts.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: "The garden notes are in the record [1]." } }],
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

async function startFakeHelper() {
  const requests: string[] = [];
  const reply = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", () => resolve(""));
    });

  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.headers.authorization !== `Bearer ${helperKey}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      if (method === "POST" && pathname === "/v1/jobs") {
        const raw = await readBody(req);
        requests.push(raw);
        let jobId = "";
        try {
          const body = JSON.parse(raw) as { manifest?: { jobId?: unknown } };
          jobId = String(body.manifest?.jobId ?? "");
        } catch {
          jobId = "";
        }
        reply(res, 202, { jobId });
        return;
      }
      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        reply(res, 200, {
          verdict: "passed",
          reasons: ["ordinary result"],
          output: "ordinary output",
          pence: 0,
        });
        return;
      }
      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        reply(res, 200, {
          jobId: decodeURIComponent(jobMatch[1]),
          state: "passed",
          lastStep: "checked",
          startedAt: NOW,
          endedAt: NOW,
        });
        return;
      }
      reply(res, 404, { error: "no such route" });
    })().catch(() => {
      if (!res.headersSent) reply(res, 500, { error: "failed" });
      else if (!res.writableEnded) res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("helper stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

async function signIn(url: string, dataDir: string): Promise<string> {
  const code = readFileSync(join(dataDir, "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  await res.text();
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function saveThroughRoute(url: string, cookie: string, body: object): Promise<{
  id: number;
  confidential: boolean;
  projectId: number | null;
}> {
  const res = await fetch(`${url}/api/records`, {
    method: "POST",
    headers: { ...H, Origin: url, cookie },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.equal(res.status, 201, text);
  const parsed = JSON.parse(text) as {
    item: { id: number; confidential: boolean; projectId: number | null };
  };
  return parsed.item;
}

async function seedSaved(server: Running, cookie: string): Promise<Seeded> {
  const projectRes = await fetch(`${server.url}/api/projects`, {
    method: "POST",
    headers: { ...H, Origin: server.url, cookie },
    body: JSON.stringify({ name: "Garden", life: "personal" }),
  });
  assert.equal(projectRes.status, 201);
  const project = (await projectRes.json()) as { id: number };

  const privateItem = await saveThroughRoute(server.url, cookie, {
    kind: "commitment",
    text: PRIVATE_TEXT,
    projectId: project.id,
    confidential: true,
  });
  assert.equal(privateItem.confidential, true);
  assert.equal(privateItem.projectId, project.id);

  const ordinaryItem = await saveThroughRoute(server.url, cookie, {
    kind: "commitment",
    text: ORDINARY_TEXT,
    projectId: project.id,
  });
  assert.equal(ordinaryItem.confidential, false);
  assert.equal(ordinaryItem.projectId, project.id);

  return { projectId: project.id, privateId: privateItem.id, ordinaryId: ordinaryItem.id };
}

async function withJourney(
  fn: (ctx: Journey) => Promise<void>,
  options: JourneyOptions = {},
): Promise<void> {
  const root = tempRoot();
  const dataDir = join(root, "data");
  const prompts: unknown[] = [];
  const pushSent: CapturedPush[] = [];
  const logs: string[] = [];
  const pushWaiters: { count: number; resolve: () => void }[] = [];
  const savedEnv = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  }

  const model = await listenModel(prompts);
  const helper = options.helper ? await startFakeHelper() : null;
  let link: LinkSettings | null = null;
  if (helper) {
    const tokenPath = join(root, "helper-token");
    writeFileSync(tokenPath, `${helperKey}\n`, { mode: 0o600 });
    chmodSync(tokenPath, 0o600);
    link = {
      baseUrl: helper.url,
      helperTokenPath: tokenPath,
      everyMs: 20,
      maxRunning: 1,
      adapter: { research: "research-adapter", build: "build-adapter" },
      adapterVersion: "1.0.0",
      models: ["model-a"],
      timeLimitSeconds: 600,
    };
  }

  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = model.url;
  if (options.push) process.env.AGNTI_PUSH_URL = PUSH_URL;

  const originalFetch = globalThis.fetch;
  if (options.push) {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === PUSH_URL) {
        const headers = Object.fromEntries(new Headers(init?.headers).entries());
        const body = typeof init?.body === "string" ? init.body : "";
        pushSent.push({
          url,
          method: init?.method ?? "GET",
          title: headers.title ?? null,
          body,
          raw: JSON.stringify({ url, headers, body }),
        });
        for (const waiter of [...pushWaiters]) {
          if (pushSent.length >= waiter.count) {
            pushWaiters.splice(pushWaiters.indexOf(waiter), 1);
            waiter.resolve();
          }
        }
        return new Response("", { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  }

  const originalConsole = {
    log: console.log,
    error: console.error,
    warn: console.warn,
    info: console.info,
  };
  const capture = (...args: unknown[]) => {
    logs.push(args.map((arg) =>
      typeof arg === "string" ? arg : arg instanceof Error ? arg.message : String(arg)
    ).join(" "));
  };
  console.log = capture;
  console.error = capture;
  console.warn = capture;
  console.info = capture;

  let server: Running | null = null;
  try {
    server = await startServer({
      dataDir,
      port: 0,
      now: () => NOW,
      ...(link ? { link } : {}),
    });
    const cookie = await signIn(server.url, dataDir);
    const seeded = await seedSaved(server, cookie);
    const waitForPush = (count: number): Promise<void> => {
      if (pushSent.length >= count) return Promise.resolve();
      return new Promise<void>((resolve) => pushWaiters.push({ count, resolve }));
    };
    await fn({
      root,
      server,
      cookie,
      seeded,
      prompts,
      pushSent,
      helperRequests: helper?.requests ?? [],
      logs,
      waitForPush,
    });
  } finally {
    if (server) await server.close();
    if (helper) await helper.close();
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    console.log = originalConsole.log;
    console.error = originalConsole.error;
    console.warn = originalConsole.warn;
    console.info = originalConsole.info;
    await model.close();
    rmSync(root, { recursive: true, force: true });
  }
}

async function getText(ctx: Journey, path: string): Promise<{ status: number; text: string }> {
  const res = await fetch(`${ctx.server.url}${path}`, { headers: { cookie: ctx.cookie } });
  return { status: res.status, text: await res.text() };
}

test("a saved confidential item stays out of chat, brief, Today, project views, search, context and logs", async () => {
  await withJourney(async (ctx) => {
    const own = await getText(ctx, `/api/records/${ctx.seeded.privateId}`);
    assert.equal(own.status, 200);
    assert.equal(own.text.includes(PRIVATE), true);
    assert.equal((JSON.parse(own.text) as { item: { confidential: boolean } }).item.confidential, true);

    const chat = await fetch(`${ctx.server.url}/api/chat`, {
      method: "POST",
      headers: { ...H, Origin: ctx.server.url, cookie: ctx.cookie },
      body: JSON.stringify({
        question: "What is the garden invoice?",
        conversationId: "confidential-saved-chat",
      }),
    });
    assert.equal(chat.status, 200);
    const chatText = await chat.text();
    assert.equal(chatText.includes(PRIVATE), false, "the chat reply leaked");
    assert.equal(ctx.prompts.length >= 1, true);
    const promptText = JSON.stringify(ctx.prompts);
    assert.equal(promptText.includes(PRIVATE), false, "the chat prompt leaked");
    assert.equal(promptText.includes(ORDINARY), true, "the chat prompt lost the ordinary item");

    const briefRes = await getText(ctx, "/api/brief");
    assert.equal(briefRes.status, 200);
    assert.equal(briefRes.text.includes(PRIVATE), false, "the brief route leaked");
    assert.equal(briefRes.text.includes(ORDINARY), true, "the brief route lost the ordinary item");

    const seenBriefs: Brief[] = [];
    const notices: BriefNotice[] = [];
    const push: BriefPush = async (notice) => {
      notices.push({ ...notice });
    };
    const run = await runMorningBrief({
      db: ctx.server.store.db,
      now: () => new Date(BRIEF_NOW),
      model: (brief) => {
        seenBriefs.push(brief);
        return `Your morning: ${brief.headline}`;
      },
      push,
      state: newMorningBriefState(),
    });
    assert.equal(run.due, true);
    assert.equal(run.sent, true);
    assert.ok(run.brief);
    assert.equal(JSON.stringify(run.brief).includes(PRIVATE), false, "the morning brief leaked");
    assert.equal(JSON.stringify(seenBriefs).includes(PRIVATE), false, "the brief model input leaked");
    assert.equal(JSON.stringify(notices).includes(PRIVATE), false, "the brief notice leaked");
    assert.equal(JSON.stringify(run.brief).includes(ORDINARY), true, "the morning brief lost the ordinary item");

    const today = await getText(ctx, "/api/today");
    assert.equal(today.status, 200);
    assert.equal(today.text.includes(PRIVATE), false, "Today leaked");
    assert.equal(today.text.includes(ORDINARY), true, "Today lost the ordinary item");

    const page = await getText(ctx, `/api/projects/${ctx.seeded.projectId}`);
    assert.equal(page.status, 200);
    assert.equal(page.text.includes(PRIVATE), false, "the project page leaked");
    assert.equal(page.text.includes(ORDINARY), true, "the project page lost the ordinary item");

    const items = await getText(ctx, `/api/projects/${ctx.seeded.projectId}/items`);
    assert.equal(items.status, 200);
    assert.equal(items.text.includes(PRIVATE), false, "the project items leaked");
    assert.equal(items.text.includes(ORDINARY), true, "the project items lost the ordinary item");

    for (const path of [
      `/api/search?q=${encodeURIComponent(PRIVATE)}`,
      `/api/search?q=${encodeURIComponent(PRIVATE)}&project=${ctx.seeded.projectId}`,
    ]) {
      const hidden = await getText(ctx, path);
      assert.equal(hidden.status, 200, path);
      assert.equal(hidden.text.includes(PRIVATE), false, `search leaked: ${path}`);
      const hits = (JSON.parse(hidden.text) as { hits: unknown[] }).hits;
      assert.deepEqual(hits, [], path);
    }
    for (const path of [
      `/api/search?q=${encodeURIComponent(ORDINARY)}`,
      `/api/search?q=${encodeURIComponent(ORDINARY)}&project=${ctx.seeded.projectId}`,
    ]) {
      const found = await getText(ctx, path);
      assert.equal(found.status, 200, path);
      assert.equal(found.text.includes(PRIVATE), false, `search leaked: ${path}`);
      assert.equal(found.text.includes(ORDINARY), true, `search lost the ordinary item: ${path}`);
    }

    const privateContext = await getText(
      ctx,
      `/api/context?q=${encodeURIComponent(`confidential garden invoice ${PRIVATE}`)}`,
    );
    assert.equal(privateContext.status, 200);
    assert.equal(privateContext.text.includes(PRIVATE), false, "the context route leaked");

    const ordinaryContext = await getText(
      ctx,
      `/api/context?q=${encodeURIComponent(`ordinary garden invoice ${ORDINARY}`)}`,
    );
    assert.equal(ordinaryContext.status, 200);
    assert.equal(ordinaryContext.text.includes(PRIVATE), false, "the context route leaked");
    assert.equal(ordinaryContext.text.includes(ORDINARY), true, "the context route lost the ordinary item");

    assert.equal(ctx.logs.join("\n").includes(PRIVATE), false, "the server logs leaked");
  });
});

test("a job's helper request, phone notice and server logs never hold a confidential marker", async () => {
  await withJourney(
    async (ctx) => {
      const pushReady = ctx.waitForPush(1);
      const started = await fetch(`${ctx.server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, Origin: ctx.server.url, cookie: ctx.cookie },
        body: JSON.stringify({
          title: JOB_TITLE,
          lane: "research",
          ask: JOB_ASK,
          budgetPence: 0,
        }),
      });
      assert.equal(started.status, 201);
      await started.text();
      await pushReady;

      assert.equal(ctx.helperRequests.length >= 1, true);
      const helperText = ctx.helperRequests.join("\n");
      assert.equal(helperText.includes(PRIVATE), false, "the helper request leaked");
      assert.equal(helperText.includes(JOB_ASK), true, "the helper request lost the ordinary ask");
      assert.equal(ctx.pushSent.length >= 1, true);
      assert.equal(JSON.stringify(ctx.pushSent).includes(PRIVATE), false, "the phone notice leaked");
      assert.equal(ctx.logs.join("\n").includes(PRIVATE), false, "the server logs leaked");
    },
    { push: true, helper: true },
  );
});

test("the whole-record export leaves a saved confidential marker out until asked", async () => {
  await withJourney(async (ctx) => {
    const plainDir = join(ctx.root, "export-plain");
    const plain = exportAll(ctx.server.store, plainDir);
    assert.equal(plain.confidentialLeftOut >= 1, true);
    const plainText = readTree(plainDir);
    assert.equal(plainText.includes(PRIVATE), false, "the plain export leaked");
    assert.equal(plainText.includes(ORDINARY), true, "the plain export lost the ordinary item");

    const fullDir = join(ctx.root, "export-full");
    const full = exportAll(ctx.server.store, fullDir, { includeConfidential: true });
    assert.equal(full.confidentialLeftOut, 0);
    const fullText = readTree(fullDir);
    assert.equal(fullText.includes(PRIVATE), true, "the full export lacks the confidential item");
    assert.equal(fullText.includes(ORDINARY), true, "the full export lacks the ordinary item");
  });
});
