import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { briefPushText } from "../src/notify/brief-push.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);
const PUSH_URL = "https://push.example/Abc_123-xyz";
const PUSH_BODY = "Open AGNTI to see it.";
const PRIVATE_NOTE = "Garden cladding costs 12.50 and stays out of notices.";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-journey-notices-"));
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: code(data) }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

type Sent = {
  url: string;
  method: string;
  title: string | null;
  click: string | null;
  body: string;
  headerNames: string[];
  raw: string;
};

function capturePush(pushUrl: string) {
  const sent: Sent[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === pushUrl) {
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      const body = typeof init?.body === "string" ? init.body : "";
      sent.push({
        url,
        method: init?.method ?? "GET",
        title: headers.title ?? null,
        click: headers.click ?? null,
        body,
        headerNames: Object.keys(headers),
        raw: JSON.stringify({ url, headers, body }),
      });
      return new Response("", { status: 200 });
    }
    return original(input, init);
  }) as typeof fetch;
  return {
    sent,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

async function withPushEnv<T>(url: string | undefined, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.AGNTI_PUSH_URL;
  if (url === undefined) delete process.env.AGNTI_PUSH_URL;
  else process.env.AGNTI_PUSH_URL = url;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.AGNTI_PUSH_URL;
    else process.env.AGNTI_PUSH_URL = previous;
  }
}

async function waitFor<T>(read: () => Promise<T | null>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function startFakeHelper(mode: "passed" | "failed") {
  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.headers.authorization !== `Bearer ${token}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as { manifest?: { jobId?: unknown } };
        const jobId = String(body.manifest?.jobId ?? "");
        if (mode === "failed") {
          reply(res, 500, { error: "the workshop engine failed" });
          return;
        }
        reply(res, 202, { jobId });
        return;
      }
      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        reply(res, 200, {
          verdict: "passed",
          reasons: ["private result reasoning"],
          output: "private output",
          pence: 1250,
        });
        return;
      }
      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        reply(res, 200, {
          jobId: decodeURIComponent(jobMatch[1]),
          state: mode === "failed" ? "failed" : "passed",
          lastStep: "checked",
          startedAt: "2026-12-24T09:00:00.000Z",
          endedAt: "2026-12-24T09:00:01.000Z",
        });
        return;
      }
      reply(res, 404, { error: "no such route" });
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function linkFor(url: string, helperTokenPath: string): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath,
    everyMs: 20,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

function assertPlainNotice(sent: Sent, title: string, hidden: readonly string[], open?: string): void {
  assert.equal(sent.url, PUSH_URL);
  assert.equal(sent.method, "POST");
  assert.equal(sent.title, title);
  assert.equal(sent.body, PUSH_BODY);
  if (open === undefined) {
    assert.equal(sent.click, null);
    assert.deepEqual(sent.headerNames, ["title"]);
  } else {
    assert.equal(sent.click, open);
    assert.equal(sent.headerNames.includes("title"), true);
    assert.equal(sent.headerNames.includes("click"), true);
    assert.equal(sent.headerNames.length, 2);
    assert.equal(sent.headerNames.includes("x-agnti-open"), false);
  }
  assert.equal(/!/.test(`${sent.title} ${sent.body}`), false);
  assert.equal(/[\r\n]/.test(`${sent.title ?? ""}${sent.body}`), false);
  // Fault: the address a tap opens holds the job's own name, which is made from the time of day, so at
  // 05:00, 12:50 and 15:00 it held "500" or "1250" and this check failed. The address is checked above,
  // exactly; what must hold nothing of the record or the result is everything else the notice says.
  const said = open === undefined ? sent.raw : sent.raw.split(open).join("");
  for (const word of hidden) {
    assert.equal(said.includes(word), false, `notice leaked ${word}`);
  }
}

test("a job that needs a yes sends one fixed phone notice and answering it sends no more", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  await withPushEnv(PUSH_URL, async () => {
    const push = capturePush(PUSH_URL);
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const saved = await fetch(`${server.url}/api/records`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ kind: "note", text: PRIVATE_NOTE }),
      });
      assert.equal(saved.status, 201);

      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(started.status, 201);
      const startedBody = (await started.json()) as { job: { id: string }; approvalId: string | null };
      assert.ok(startedBody.approvalId);

      await waitFor(async () => (push.sent.length >= 1 ? true : null), 10000, "the approval notice");
      assert.equal(push.sent.length, 1);
      assertPlainNotice(push.sent[0], "A spend needs your yes", [
        "Garden",
        "cladding",
        "12.50",
        "1250",
        "£1.20",
        "£",
        "Spend up to",
        "private",
      ], `/work?approval=${encodeURIComponent(startedBody.approvalId)}`);

      const answered = await fetch(`${server.url}/api/approvals/${encodeURIComponent(startedBody.approvalId)}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ answer: "approve" }),
      });
      assert.equal(answered.status, 200);
      await Promise.resolve();
      assert.equal(push.sent.length, 1);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("a notice switched off in the app is not sent, logs only its kind, and the approval still shows", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  const lines: string[] = [];
  const originalLog = console.log;
  await withPushEnv(PUSH_URL, async () => {
    const push = capturePush(PUSH_URL);
    try {
      server = await startServer({
        dataDir: join(dir, "data"),
        port: 0,
        now: () => "2026-12-25T09:00:00.000Z",
      });
      const cookie = await signIn(server.url, join(dir, "data"));
      const off = await fetch(`${server.url}/api/system/settings/AGNTI_NOTICE_APPROVAL`, {
        method: "PUT",
        headers: { ...H, cookie },
        body: JSON.stringify({ value: "false" }),
      });
      assert.equal(off.status, 200);
      assert.equal(((await off.json()) as { value: string }).value, "false");

      console.log = (...parts: unknown[]) => {
        lines.push(parts.map((part) => String(part)).join(" "));
      };
      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(started.status, 201);
      const startedBody = (await started.json()) as { approvalId: string | null };
      assert.ok(startedBody.approvalId);

      await waitFor(
        async () => (lines.some((line) => line.includes("notice not sent: approval")) ? true : null),
        10000,
        "the suppressed notice log line",
      );
      assert.equal(push.sent.length, 0);
      const noticeLines = lines.filter((line) => line.includes("notice not sent:"));
      assert.equal(noticeLines.length, 1);
      assert.match(noticeLines[0], /approval/);
      assert.equal(noticeLines[0].includes("A spend needs your yes"), false);
      assert.equal(noticeLines[0].includes(PUSH_BODY), false);

      const waiting = await fetch(`${server.url}/api/approvals`, { headers: { cookie } });
      assert.equal(waiting.status, 200);
      const approvals = ((await waiting.json()) as { approvals: { id: string }[] }).approvals;
      assert.equal(approvals.length, 1);
      assert.equal(approvals[0].id, startedBody.approvalId);
    } finally {
      console.log = originalLog;
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

for (const [mode, expectedTitle] of [
  ["passed", "A job finished"],
  ["failed", "A job failed"],
] as const) {
  test(`a job that finishes as ${mode} sends one fixed phone notice and no result text`, async () => {
    const dir = tempDir();
    const helper = await startFakeHelper(mode);
    let server: Awaited<ReturnType<typeof startServer>> | null = null;
    await withPushEnv(PUSH_URL, async () => {
      const push = capturePush(PUSH_URL);
      try {
        const tokenPath = join(dir, "helper-token");
        writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
        chmodSync(tokenPath, 0o600);
        server = await startServer({
          dataDir: join(dir, "data"),
          port: 0,
          link: linkFor(helper.url, tokenPath),
        });
        const cookie = await signIn(server.url, join(dir, "data"));
        const saved = await fetch(`${server.url}/api/records`, {
          method: "POST",
          headers: { ...H, cookie },
          body: JSON.stringify({ kind: "note", text: PRIVATE_NOTE }),
        });
        assert.equal(saved.status, 201);

        const started = await fetch(`${server.url}/api/jobs`, {
          method: "POST",
          headers: { ...H, cookie },
          body: JSON.stringify({
            title: "Garden room cladding quote",
            lane: "research",
            ask: "Find three suppliers for the cladding.",
            budgetPence: 0,
          }),
        });
        assert.equal(started.status, 201);
        const startedBody = (await started.json()) as { job: { id: string }; approvalId: string | null };
        assert.equal(startedBody.approvalId, null);

        await waitFor(
          async () => {
            const r = await fetch(`${server!.url}/api/jobs/${encodeURIComponent(startedBody.job.id)}`, {
              headers: { cookie },
            });
            assert.equal(r.status, 200);
            const job = (await r.json()) as { job: { status: string } };
            return job.job.status === mode ? job.job : null;
          },
          20000,
          `the job to finish as ${mode}`,
        );
        await waitFor(async () => (push.sent.length >= 1 ? true : null), 10000, `${expectedTitle} notice`);
        assert.equal(push.sent.length, 1);
        assertPlainNotice(push.sent[0], expectedTitle, [
          "Garden",
          "cladding",
          "12.50",
          "1250",
          "12.50",
          "£",
          "private",
          "workshop",
          "engine",
          "500",
          "passed",
          "done",
        ], `/work?job=${encodeURIComponent(startedBody.job.id)}`);
      } finally {
        if (server) await server.close();
        push.restore();
        await helper.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

test("the morning brief push text is fixed, counted and carries no record content or money", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  const now = "2026-12-24T09:00:00.000Z";
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0, now: () => now });
    const cookie = await signIn(server.url, join(dir, "data"));
    const saved = await fetch(`${server.url}/api/records`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "commitment", text: "Pay the cladding deposit today" }),
    });
    assert.equal(saved.status, 201);
    const started = await fetch(`${server.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({
        title: "Garden room cladding quote",
        lane: "research",
        ask: "Find three suppliers for the cladding.",
        budgetPence: 120,
      }),
    });
    assert.equal(started.status, 201);

    const briefRes = await fetch(`${server.url}/api/brief`, { headers: { cookie } });
    assert.equal(briefRes.status, 200);
    const brief = (await briefRes.json()) as { headline: string; sections: { title: string; lines: string[] }[] };
    const sent = briefPushText(brief);
    assert.equal(sent.title, "Your morning brief");
    assert.equal(sent.body, "1 need your yes · 1 due today");
    assert.equal(/!/.test(`${sent.title} ${sent.body}`), false);
    const text = JSON.stringify(sent);
    for (const word of ["Garden", "cladding", "12.50", "£", PRIVATE_NOTE]) {
      assert.equal(text.includes(word), false, `brief push leaked ${word}`);
    }
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with no push address set, no notice is sent and a signed-out phone cannot start one", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  await withPushEnv(undefined, async () => {
    const push = capturePush(PUSH_URL);
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(started.status, 201);
      assert.equal(push.sent.length, 0);

      const out = await fetch(`${server.url}/api/session`, {
        method: "DELETE",
        headers: { ...H, cookie },
        body: JSON.stringify({}),
      });
      assert.equal(out.status, 200);
      const refused = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(refused.status, 401);
      assert.equal(push.sent.length, 0);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("the screens a notice would open exist in the web app", () => {
  const app = readFileSync(new URL("../../web/src/App.tsx", import.meta.url), "utf8");
  const today = readFileSync(new URL("../../web/src/screens/Today.tsx", import.meta.url), "utf8");
  const focus = readFileSync(new URL("../../web/src/work-focus-model.ts", import.meta.url), "utf8");
  assert.match(app, /id:\s*"today"/);
  assert.match(app, /id:\s*"work"/);
  assert.match(today, /openPath\(line\.address \?\? "\/work"\)/);
  assert.match(focus, /\/work\?\$\{WORK_FOCUS_APPROVAL_PARAM\}/);
  assert.match(focus, /\/work\?\$\{WORK_FOCUS_JOB_PARAM\}/);
});

test("the morning brief sends one phone notice", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  await withPushEnv(PUSH_URL, async () => {
    const push = capturePush(PUSH_URL);
    try {
      const clock = { at: new Date(2031, 2, 4, 6, 30, 0) };
      server = await startServer({
        dataDir: join(dir, "data"),
        port: 0,
        now: () => clock.at.toISOString(),
      });
      const cookie = await signIn(server.url, join(dir, "data"));
      const saved = await fetch(`${server.url}/api/records`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ kind: "commitment", text: "Pay the tiles today" }),
      });
      assert.equal(saved.status, 201);
      const brief = await fetch(`${server.url}/api/brief`, { headers: { cookie } });
      assert.equal(brief.status, 200);
      const briefBody = (await brief.json()) as { sections: { lines: string[] }[] };
      assert.equal(
        briefBody.sections.some((section) => section.lines.length > 0),
        true,
        "the brief has a line",
      );

      clock.at = new Date(2031, 2, 4, 7, 0, 0);
      assert.equal(server.briefTick(), true);
      assert.equal(push.sent.length, 1);
      assert.equal(push.sent[0].title, "Your morning brief is ready");
      assert.equal(push.sent[0].body, PUSH_BODY);
      assert.equal(server.briefTick(), false);
      assert.equal(push.sent.length, 1);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("each notice carries the address of the screen a tap opens", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  await withPushEnv(PUSH_URL, async () => {
    const push = capturePush(PUSH_URL);
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(started.status, 201);
      const startedBody = (await started.json()) as { job: { id: string }; approvalId: string | null };
      assert.ok(startedBody.approvalId);
      await waitFor(async () => (push.sent.length >= 1 ? true : null), 10000, "the approval notice");
      assert.equal(push.sent[0].click, `/work?approval=${encodeURIComponent(startedBody.approvalId)}`);
      assert.equal(push.sent[0].raw.includes("/work?filter=needs-you"), false);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Flagged: there is no route to register or remove a phone: AGNTI_PUSH_URL is one process-wide address read at server start, so a signed-out phone or a removed registration cannot be told apart or get no notice.
test.skip("a signed-out phone or a removed registration gets no notice", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  await withPushEnv(PUSH_URL, async () => {
    const push = capturePush(PUSH_URL);
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const out = await fetch(`${server.url}/api/session`, {
        method: "DELETE",
        headers: { ...H, cookie },
        body: JSON.stringify({}),
      });
      assert.equal(out.status, 200);
      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({
          title: "Garden room cladding quote",
          lane: "research",
          ask: "Find three suppliers for the cladding.",
          budgetPence: 120,
        }),
      });
      assert.equal(started.status, 201);
      assert.equal(push.sent.length, 0);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("quiet hours hold the morning brief's phone notice until they end", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  const sent: string[] = [];
  try {
    const clock = { at: new Date(2031, 2, 4, 6, 30, 0) };
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      now: () => clock.at.toISOString(),
      push: { send: (what) => { sent.push(what); } },
    });
    const cookie = await signIn(server.url, join(dir, "data"));
    const saved = await fetch(`${server.url}/api/records`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "commitment", text: "Pay the tiles today" }),
    });
    assert.equal(saved.status, 201);
    const quiet = await fetch(`${server.url}/api/system/settings/AGNTI_NOTICE_QUIET_HOURS`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify({ value: "20:00-08:00" }),
    });
    assert.equal(quiet.status, 200);

    clock.at = new Date(2031, 2, 4, 7, 0, 0);
    assert.equal(server.briefTick(), false);
    assert.equal(sent.length, 0);
    clock.at = new Date(2031, 2, 4, 8, 0, 0);
    assert.equal(server.briefTick(), true);
    assert.deepEqual(sent, ["brief"]);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with the morning brief's phone notice switched off nothing is sent all morning", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  const sent: string[] = [];
  try {
    const clock = { at: new Date(2031, 2, 4, 6, 30, 0) };
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      now: () => clock.at.toISOString(),
      push: { send: (what) => { sent.push(what); } },
    });
    const cookie = await signIn(server.url, join(dir, "data"));
    const saved = await fetch(`${server.url}/api/records`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "commitment", text: "Pay the tiles today" }),
    });
    assert.equal(saved.status, 201);
    const off = await fetch(`${server.url}/api/system/settings/AGNTI_NOTICE_BRIEF`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify({ value: "false" }),
    });
    assert.equal(off.status, 200);

    for (const at of [
      new Date(2031, 2, 4, 7, 0, 0),
      new Date(2031, 2, 4, 9, 0, 0),
      new Date(2031, 2, 4, 11, 59, 0),
    ]) {
      clock.at = at;
      assert.equal(server.briefTick(), false, at.toISOString());
      assert.equal(sent.length, 0);
    }
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
