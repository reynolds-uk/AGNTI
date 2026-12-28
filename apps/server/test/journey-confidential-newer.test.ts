import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running, ServerOptions } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { LinkSettings } from "../src/jobs/link.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-26T09:00:00.000Z";
const SINCE = "2026-12-25T09:00:00.000Z";
const PUSH_URL = "https://push.example/Abc_123-xyz";
const PUSH_BODY = "Open AGNTI to see it.";
const HELPER_KEY = "agk_" + "x".repeat(32);

const ORDINARY_COMMITMENT = "Send the ordinary garden invoice today.";
const ORDINARY_NOTE = "The ordinary garden gate is green.";
const ORDINARY_DECISION = "Keep the ordinary garden path open.";
const ORDINARY_FACT = "The ordinary garden tap is brass.";
const OTHER_NOTE = "The ordinary kitchen tap is brass.";

interface CapturedPush {
  url: string;
  method: string;
  title: string | null;
  body: string;
  raw: string;
}

interface Seeded {
  projectId: number;
  secondProjectId: number;
  confidentialId: number;
}

interface Journey {
  root: string;
  dataDir: string;
  server: Running;
  cookie: string;
  seeded: Seeded;
  logs: string[];
  pushSent: CapturedPush[];
  waitForPush(count: number): Promise<void>;
}

interface JourneyOptions {
  push?: boolean;
  beforeStart?: (root: string, dataDir: string) => Promise<{
    serverOptions?: Partial<ServerOptions>;
    cleanup?: () => Promise<void>;
  }>;
}

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-journey-confidential-newer-"));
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

function seedJourney(server: Running, phrase: string): Seeded {
  const store = server.store;
  const sourceId = store.addSource({ kind: "conversation", title: "Ordinary planning" });
  const projectId = store.addProject("Ordinary garden", "personal");
  const secondProjectId = store.addProject("Ordinary kitchen", "work");

  store.save({
    kind: "commitment",
    text: ORDINARY_COMMITMENT,
    origin: "said",
    sourceId,
    projectId,
  });
  store.save({
    kind: "note",
    text: ORDINARY_NOTE,
    origin: "said",
    sourceId,
    projectId,
  });
  store.save({
    kind: "decision",
    text: ORDINARY_DECISION,
    origin: "said",
    sourceId,
    projectId,
  });
  store.save({
    kind: "fact",
    text: ORDINARY_FACT,
    origin: "said",
    sourceId,
    projectId,
  });
  store.save({
    kind: "note",
    text: OTHER_NOTE,
    origin: "said",
    sourceId,
    projectId: secondProjectId,
  });

  const confidential = store.save({
    kind: "commitment",
    text: `Pay the confidential garden invoice for ${phrase} today.`,
    origin: "said",
    sourceId,
    projectId,
    confidential: true,
  });
  assert.equal(confidential.confidential, true);
  return { projectId, secondProjectId, confidentialId: confidential.id };
}

async function withJourney(
  phrase: string,
  fn: (ctx: Journey) => Promise<void>,
  options: JourneyOptions = {},
): Promise<void> {
  const root = tempRoot();
  const dataDir = join(root, "data");
  const logs: string[] = [];
  const pushSent: CapturedPush[] = [];
  const pushWaiters: { count: number; resolve: () => void }[] = [];
  const savedEnv = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  }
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
  let cleanup: (() => Promise<void>) | undefined;
  try {
    let serverOptions: Partial<ServerOptions> = {};
    if (options.beforeStart) {
      const prepared = await options.beforeStart(root, dataDir);
      serverOptions = prepared.serverOptions ?? {};
      cleanup = prepared.cleanup;
    }
    server = await startServer({ dataDir, port: 0, now: () => NOW, ...serverOptions });
    const seeded = seedJourney(server, phrase);
    const cookie = await signIn(server.url, dataDir);
    const waitForPush = (count: number): Promise<void> => {
      if (pushSent.length >= count) return Promise.resolve();
      return new Promise<void>((resolve) => pushWaiters.push({ count, resolve }));
    };
    await fn({ root, dataDir, server, cookie, seeded, logs, pushSent, waitForPush });
  } finally {
    if (server) await server.close();
    if (cleanup) await cleanup();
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
    rmSync(root, { recursive: true, force: true });
  }
}

async function getJson<T>(ctx: Journey, path: string): Promise<{ status: number; body: T; text: string }> {
  const res = await fetch(`${ctx.server.url}${path}`, { headers: { cookie: ctx.cookie } });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, body: body as T, text };
}

async function startFakeHelper() {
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
      if (req.headers.authorization !== `Bearer ${HELPER_KEY}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as { manifest?: { jobId?: unknown } };
        reply(res, 202, { jobId: String(body.manifest?.jobId ?? "") });
        return;
      }
      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        reply(res, 200, {
          verdict: "passed",
          reasons: ["private result reasoning"],
          output: "private output",
          pence: 100,
        });
        return;
      }
      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        reply(res, 200, {
          jobId: decodeURIComponent(jobMatch[1]),
          state: "passed",
          lastStep: "checked",
          startedAt: "2026-12-26T09:00:00.000Z",
          endedAt: "2026-12-26T09:00:01.000Z",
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
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

test("activity hides the confidential phrase and still lists ordinary items", async () => {
  const phrase = "VAULT ALABASTER COMET";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<{ events: { title: string }[] }>(
      ctx,
      `/api/activity?since=${encodeURIComponent(SINCE)}`,
    );
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "activity leaked the confidential phrase");
    assert.equal(r.body.events.some((e) => e.title === ORDINARY_COMMITMENT), true);
    assert.equal(r.body.events.some((e) => e.title === ORDINARY_NOTE), true);
    assert.equal(r.body.events.some((e) => e.title === "A confidential item"), true);
  });
});

test("spend hides the confidential phrase and still shows the ordinary job", async () => {
  const phrase = "COPPER MARIGOLD SPINDLE";
  await withJourney(phrase, async (ctx) => {
    const jobs = new JobStore(ctx.server.store.db, () => NOW);
    jobs.create({ id: "job-ordinary", title: "Ordinary garden survey", lane: "research", budgetPence: 600 });
    jobs.start("job-ordinary");
    jobs.spend("job-ordinary", 250);

    const r = await getJson<{ monthPence: number; top: { title: string }[] }>(ctx, "/api/spend");
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "spend leaked the confidential phrase");
    assert.equal(r.body.monthPence, 250);
    assert.equal(r.body.top.some((job) => job.title === "Ordinary garden survey"), true);
    assert.equal(ctx.server.store.search(ORDINARY_NOTE, { includeConfidential: true }).length >= 1, true);
  });
});

test("diagnostics hides the confidential phrase and leaves ordinary material in the record", async () => {
  const phrase = "HOLLOW SAFFRON LANTERN";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<unknown>(ctx, "/api/system/diagnostics");
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "diagnostics leaked the confidential phrase");
    assert.equal(r.text.startsWith("AGNTI diagnostics"), true);
    assert.equal(ctx.server.store.search(ORDINARY_NOTE).length >= 1, true);
    assert.equal(ctx.server.store.search(phrase).length, 0);
  });
});

test("request counts hide the confidential phrase after a search for it", async () => {
  const phrase = "AMBER THISTLE HARBOR";
  await withJourney(phrase, async (ctx) => {
    await getJson(ctx, `/api/search?q=${encodeURIComponent(phrase)}`);
    await getJson(ctx, "/api/activity");
    const r = await getJson<{ lastHour: number; errorsLastHour: number }>(ctx, "/api/system/requests");
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "request counts leaked the confidential phrase");
    assert.equal(r.body.lastHour >= 2, true);
    assert.equal(r.body.errorsLastHour, 0);
    assert.equal(ctx.server.store.search(ORDINARY_NOTE).length >= 1, true);
  });
});

test("chat suggestions hide the confidential phrase and still suggest the ordinary promise", async () => {
  const phrase = "BRISK VIOLET PENDULUM";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<{ suggestions: { text: string; about: string }[] }>(
      ctx,
      "/api/chat/suggestions",
    );
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "suggestions leaked the confidential phrase");
    assert.equal(r.body.suggestions.some((s) => s.about === ORDINARY_COMMITMENT), true);
    assert.equal(r.body.suggestions.some((s) => s.about === ORDINARY_DECISION), true);
  });
});

test("search for the confidential phrase finds nothing while an ordinary search still works", async () => {
  const phrase = "GARNET WILLOW ECHO";
  await withJourney(phrase, async (ctx) => {
    const hidden = await getJson<{ hits: unknown[] }>(
      ctx,
      `/api/search?q=${encodeURIComponent(phrase)}`,
    );
    assert.equal(hidden.status, 200);
    assert.equal(hidden.text.includes(phrase), false, "search leaked the confidential phrase");
    assert.deepEqual(hidden.body.hits, []);

    const ordinary = await getJson<{ hits: { item: { text: string } }[] }>(
      ctx,
      `/api/search?q=${encodeURIComponent("ordinary garden gate")}`,
    );
    assert.equal(ordinary.status, 200);
    assert.equal(ordinary.body.hits.some((hit) => hit.item.text === ORDINARY_NOTE), true);
  });
});

test("search hides the confidential phrase under every project filter", async () => {
  const phrase = "INDIGO BARLEY COMPASS";
  await withJourney(phrase, async (ctx) => {
    const paths = [
      `/api/search?q=${encodeURIComponent(phrase)}`,
      `/api/search?q=${encodeURIComponent(phrase)}&project=${ctx.seeded.projectId}`,
      `/api/search?q=${encodeURIComponent(phrase)}&project=${ctx.seeded.secondProjectId}`,
    ];
    for (const path of paths) {
      const r = await getJson<{ hits: unknown[] }>(ctx, path);
      assert.equal(r.status, 200, path);
      assert.equal(r.text.includes(phrase), false, `search filter leaked the phrase: ${path}`);
      assert.deepEqual(r.body.hits, [], path);
    }

    const inFirst = await getJson<{ hits: { item: { text: string } }[] }>(
      ctx,
      `/api/search?q=${encodeURIComponent("ordinary garden")}&project=${ctx.seeded.projectId}`,
    );
    assert.equal(inFirst.status, 200);
    assert.equal(inFirst.body.hits.some((hit) => hit.item.text === ORDINARY_NOTE), true);
    const inSecond = await getJson<{ hits: { item: { text: string } }[] }>(
      ctx,
      `/api/search?q=${encodeURIComponent("ordinary kitchen")}&project=${ctx.seeded.secondProjectId}`,
    );
    assert.equal(inSecond.status, 200);
    assert.equal(inSecond.body.hits.some((hit) => hit.item.text === OTHER_NOTE), true);
  });
});

test("the project list hides the confidential phrase and counts only ordinary items", async () => {
  const phrase = "SABLE ORCHID FATHOM";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<{
      projects: { id: number; name: string; counts: Record<string, number>; total: number }[];
    }>(ctx, "/api/projects");
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "project list leaked the confidential phrase");
    const garden = r.body.projects.find((p) => p.id === ctx.seeded.projectId);
    assert.ok(garden);
    assert.equal(garden.name, "Ordinary garden");
    assert.equal(garden.total, 4);
    assert.equal(garden.counts.commitment, 1);
    assert.equal(garden.counts.note, 1);
    assert.equal(garden.counts.decision, 1);
    assert.equal(garden.counts.fact, 1);
  });
});

test("one project's page hides the confidential phrase and still shows ordinary items", async () => {
  const phrase = "RUSSET CEDAR WHISPER";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<{
      project: { total: number };
      recent: { text: string }[];
      due: { text: string }[];
    }>(ctx, `/api/projects/${ctx.seeded.projectId}`);
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "project page leaked the confidential phrase");
    assert.equal(r.body.project.total, 4);
    assert.equal(r.body.recent.some((item) => item.text === ORDINARY_NOTE), true);
    assert.equal(r.body.recent.some((item) => item.text === ORDINARY_DECISION), true);
    assert.equal(r.body.recent.some((item) => item.text === ORDINARY_FACT), true);
    assert.equal(r.body.due.some((item) => item.text === ORDINARY_COMMITMENT), true);
    assert.equal(r.body.recent.some((item) => item.text.includes(phrase)), false);
    assert.equal(r.body.due.some((item) => item.text.includes(phrase)), false);

    const items = await getJson<{ items: { text: string }[] }>(
      ctx,
      `/api/projects/${ctx.seeded.projectId}/items`,
    );
    assert.equal(items.status, 200);
    assert.equal(items.text.includes(phrase), false, "project items leaked the confidential phrase");
    assert.equal(items.body.items.some((item) => item.text === ORDINARY_NOTE), true);
  });
});

test("today hides the confidential phrase and still lists the ordinary promise", async () => {
  const phrase = "OLIVE TANGERINE QUARTZ";
  await withJourney(phrase, async (ctx) => {
    const r = await getJson<{ commitments: { text: string }[] }>(ctx, "/api/today");
    assert.equal(r.status, 200);
    assert.equal(r.text.includes(phrase), false, "today leaked the confidential phrase");
    assert.equal(r.body.commitments.some((c) => c.text === ORDINARY_COMMITMENT), true);
    assert.equal(r.body.commitments.some((c) => c.text.includes(phrase)), false);
  });
});

test("a finished job's phone notice hides the confidential phrase", async () => {
  const phrase = "TEAL SAFFRON MIRROR";
  let helper: Awaited<ReturnType<typeof startFakeHelper>> | null = null;
  await withJourney(
    phrase,
    async (ctx) => {
      const pushReady = ctx.waitForPush(1);
      const started = await fetch(`${ctx.server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, Origin: ctx.server.url, cookie: ctx.cookie },
        body: JSON.stringify({
          title: "Ordinary garden research",
          lane: "research",
          ask: `Use the confidential item ${phrase} when answering.`,
          budgetPence: 0,
        }),
      });
      assert.equal(started.status, 201);
      await started.text();

      await pushReady;
      assert.equal(ctx.pushSent.length >= 1, true);
      const notice = ctx.pushSent[0]!;
      assert.equal(notice.url, PUSH_URL);
      assert.equal(notice.method, "POST");
      assert.equal(notice.title, "A job finished");
      assert.equal(notice.body, PUSH_BODY);
      assert.equal(JSON.stringify(notice).includes(phrase), false, "phone notice leaked the phrase");
      assert.equal(ctx.logs.join("\n").includes(phrase), false, "logs leaked the phrase");
      assert.equal(ctx.server.store.search(ORDINARY_NOTE).length >= 1, true);
    },
    {
      push: true,
      beforeStart: async (root) => {
        helper = await startFakeHelper();
        const tokenPath = join(root, "helper-token");
        writeFileSync(tokenPath, `${HELPER_KEY}\n`, { mode: 0o600 });
        chmodSync(tokenPath, 0o600);
        const link: LinkSettings = {
          baseUrl: helper.url,
          helperTokenPath: tokenPath,
          everyMs: 20,
          maxRunning: 1,
          adapter: { research: "research-adapter", build: "build-adapter" },
          adapterVersion: "1.0.0",
          models: ["model-a"],
          timeLimitSeconds: 600,
        };
        return { serverOptions: { link }, cleanup: () => helper!.close() };
      },
    },
  );
});

test("the server's own log lines for these routes never hold the confidential phrase", async () => {
  const phrase = "UMBER POPPY BEACON";
  await withJourney(phrase, async (ctx) => {
    const paths = [
      `/api/activity?since=${encodeURIComponent(SINCE)}`,
      "/api/spend",
      "/api/system/diagnostics",
      "/api/system/requests",
      "/api/chat/suggestions",
      `/api/search?q=${encodeURIComponent(phrase)}`,
      `/api/search?q=${encodeURIComponent(phrase)}&project=${ctx.seeded.projectId}`,
      "/api/projects",
      `/api/projects/${ctx.seeded.projectId}`,
      "/api/today",
    ];
    for (const path of paths) {
      const r = await getJson(ctx, path);
      assert.equal(r.status, 200, path);
      assert.equal(r.text.includes(phrase), false, `route leaked the phrase: ${path}`);
    }
    assert.equal(ctx.logs.join("\n").includes(phrase), false, "server logs leaked the phrase");
    assert.equal(ctx.server.store.search("ordinary").length >= 1, true);
  });
});
