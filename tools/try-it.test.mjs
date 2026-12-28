// Tests for the one-command trial with an invented record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startTryIt, WEB_DIST } from "./try-it.mjs";
import { demoData } from "./try-it-demo.mjs";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const TOOL = fileURLToPath(new URL("./try-it.mjs", import.meta.url));

async function standInModel() {
  const seen = [];
  const server = createServer(async (req, res) => {
    if (req.method === "GET") {
      res.writeHead(200);
      res.end("ok");
      return;
    }
    for await (const _ of req) {
      // Drain the body; the test records only the headers.
    }
    seen.push(req.headers);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Cedar [1]." } }] })}\n\n`,
    );
    res.end("data: [DONE]\n\n");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    seen,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
}

async function signIn(url, code) {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the trial starts on 127.0.0.1 with the sample pack, a sign-in code and no model", async () => {
  const inherited = process.env.AGNTI_MODEL;
  process.env.AGNTI_MODEL = "inherited-model-should-not-be-used";
  let running = null;
  try {
    running = await startTryIt();
    assert.match(running.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(running.dataDir.startsWith(tmpdir()));
    assert.equal(running.madeCode, true);
    assert.equal(running.code, readFileSync(join(running.dataDir, "sign-in-code.txt"), "utf8").trim());
    assert.ok(running.code.length > 0);

    const health = await fetch(`${running.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    const cookie = await signIn(running.url, running.code);

    const packsResponse = await fetch(`${running.url}/api/packs`, { headers: { cookie } });
    assert.equal(packsResponse.status, 200);
    const { packs } = await packsResponse.json();
    assert.deepEqual(
      packs.map((pack) => ({ name: pack.name, files: pack.files, items: pack.items })),
      [{ name: "Sample garden project with measurements, supplier quotes and joinery notes", files: 4, items: 30 }],
    );

    const searchResponse = await fetch(`${running.url}/api/search?q=cedar`, { headers: { cookie } });
    assert.equal(searchResponse.status, 200);
    const { hits } = await searchResponse.json();
    assert.ok(hits.some((hit) => hit.item.text.includes("cedar cladding")));

    const chatResponse = await fetch(`${running.url}/api/chat`, { headers: { cookie } });
    assert.equal(chatResponse.status, 200);
    assert.deepEqual(await chatResponse.json(), { on: false, reason: "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434." });

    const dir = running.dataDir;
    await running.stop();
    assert.equal(existsSync(dir), false);
    await running.stop();
  } finally {
    if (running) await running.stop();
    if (inherited === undefined) delete process.env.AGNTI_MODEL;
    else process.env.AGNTI_MODEL = inherited;
  }
});

test("by default the demo leaves four distinct projects, five promises, a superseded decision, a changed setting and one schedule", async () => {
  let running = null;
  try {
    running = await startTryIt();
    const cookie = await signIn(running.url, running.code);
    const get = async (path) => {
      const response = await fetch(`${running.url}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200, path);
      return response.json();
    };

    const { projects } = await get("/api/projects");
    assert.equal(projects.length, 4);
    assert.deepEqual(
      projects.map((project) => project.name).sort(),
      ["Building firm's week", "Family's week", "Garden room", "Holiday plans"],
    );
    assert.equal(new Set(projects.map((project) => project.total)).size, 4, "the projects hold different amounts");

    const totals = new Map(projects.map((project) => [project.name, project.total]));
    assert.equal(totals.get("Garden room"), 30);
    assert.equal(totals.get("Building firm's week"), 20);
    assert.equal(totals.get("Family's week"), 14);
    assert.equal(totals.get("Holiday plans"), 5);

    let promises = 0;
    for (const project of projects.filter((entry) => entry.name !== "Garden room" && entry.name !== "Holiday plans")) {
      const { items } = await get(`/api/projects/${project.id}/items`);
      const kinds = new Set(items.map((item) => item.kind));
      assert.deepEqual([...kinds].sort(), ["commitment", "decision", "fact", "note"]);
      promises += items.filter((item) => item.kind === "commitment").length;
    }
    assert.equal(promises, 5);

    const { commitments } = await get("/api/today");
    const dated = commitments
      .filter((commitment) => commitment.due !== null)
      .map((commitment) => commitment.due)
      .sort();
    const demo = demoData();
    assert.deepEqual(dated, demo.promises.map((promise) => promise.due).sort());
    assert.equal(dated.filter((due) => due < demo.today).length, 1, "one promise is overdue");
    assert.equal(dated.filter((due) => due === demo.today).length, 2, "two promises are due today");
    assert.equal(dated.filter((due) => due > demo.today).length, 2, "two promises are later");

    const replaced = await get("/api/search?q=quick-drying");
    assert.deepEqual(replaced.hits, [], "the older decision is superseded");
    const replacement = await get("/api/search?q=flexible%20adhesive");
    assert.equal(replacement.hits.length, 1);
    assert.equal(replacement.hits[0].item.kind, "decision");

    const long = await get("/api/search?q=floor%20joists");
    assert.equal(long.hits.length, 1);
    assert.ok(long.hits[0].item.text.length > 200, "a long item for the reader");
    const short = await get("/api/search?q=spare%20key");
    assert.equal(short.hits.length, 1);
    assert.equal(short.hits[0].item.kind, "note");
    assert.ok(short.hits[0].item.text.length <= 50, "a short note for the reader");

    const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const { events } = await get(`/api/activity?since=${encodeURIComponent(since)}`);
    assert.ok(events.length >= 10 && events.length <= 30, `changes in the last two days: ${events.length}`);
    assert.ok(events.some((event) => event.kind === "added"));
    assert.ok(events.some((event) => event.title.includes("spare key")), "a made-up change is shown");

    const daySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { events: dayEvents } = await get(`/api/activity?since=${encodeURIComponent(daySince)}`);
    assert.ok(dayEvents.length >= 3, `changes in the last day: ${dayEvents.length}`);
    assert.ok(
      commitments
        .filter((commitment) => commitment.due !== null)
        .every((commitment) => /\b\d{1,2}(?:st|nd|rd|th)\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/.test(commitment.text)),
      "demo promise titles use ordinal dates",
    );

    const system = await get("/api/system");
    const changed = system.settings.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS");
    assert.equal(changed.isSet, true);
    assert.equal(changed.value, "900");

    const { schedules } = await get("/api/schedules");
    assert.equal(schedules.length, 1);
  } finally {
    if (running) await running.stop();
  }
});

test("--no-demo leaves only the sample pack's project", async () => {
  let running = null;
  try {
    running = await startTryIt({ demo: false });
    const cookie = await signIn(running.url, running.code);
    const projectsResponse = await fetch(`${running.url}/api/projects`, { headers: { cookie } });
    assert.equal(projectsResponse.status, 200);
    const { projects } = await projectsResponse.json();
    assert.deepEqual(
      projects.map((project) => project.name),
      ["Garden room"],
    );
    const schedulesResponse = await fetch(`${running.url}/api/schedules`, { headers: { cookie } });
    assert.equal(schedulesResponse.status, 200);
    assert.deepEqual((await schedulesResponse.json()).schedules, []);
    const factoryResponse = await fetch(`${running.url}/api/factory`, { headers: { cookie } });
    assert.equal(factoryResponse.status, 200);
    assert.deepEqual(await factoryResponse.json(), { on: false });
    const factoriesResponse = await fetch(`${running.url}/api/factories`, { headers: { cookie } });
    assert.equal(factoriesResponse.status, 200);
    assert.deepEqual(await factoriesResponse.json(), { factories: [], more: 0, problem: null });
  } finally {
    if (running) await running.stop();
  }
});

test("the demo starts with a made-up factory, three changes to review and an empty inbox", async () => {
  let running = null;
  try {
    running = await startTryIt();
    const cookie = await signIn(running.url, running.code);
    const get = async (path) => {
      const response = await fetch(`${running.url}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200, path);
      return response.json();
    };

    const body = await get("/api/factory");
    assert.equal(body.on, true);
    assert.equal(body.problem, undefined);
    assert.equal(body.status.loop, "running");
    assert.equal(body.status.running.length, 1);
    assert.equal(body.status.queue.tasks.length, 4);
    assert.equal(body.status.recent.length, 6);
    assert.equal(body.status.recent.filter((item) => !item.passed).length, 1);
    assert.equal(body.status.needsYou.length, 1);
    assert.equal(body.status.waiting.total, 3);
    assert.equal(body.status.waiting.changes.length, 3);

    for (const change of body.status.waiting.changes) {
      assert.match(change.task, /^TA-/);
      const reviewed = await get(`/api/factory/changes/${change.task}`);
      assert.equal(reviewed.task, change.task);
      assert.ok(reviewed.diff.files.length > 0);
    }

    const { tasks } = await get("/api/factory/tasks");
    assert.deepEqual(tasks, []);
  } finally {
    if (running) await running.stop();
  }
});

test("the demo lists desk-two as a second factory with its own status and two waiting changes", async () => {
  let running = null;
  try {
    running = await startTryIt();
    const cookie = await signIn(running.url, running.code);
    const get = async (path) => {
      const response = await fetch(`${running.url}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200, path);
      return response.json();
    };

    const list = await get("/api/factories");
    assert.equal(list.problem, null);
    assert.equal(list.more, 0);
    assert.deepEqual(list.factories.map((factory) => factory.name), ["factory", "desk-two"]);
    const deskTwo = list.factories.find((factory) => factory.name === "desk-two");
    assert.equal(deskTwo.on, true);
    assert.equal(deskTwo.problem, undefined);
    assert.equal(deskTwo.loop, "running");
    assert.equal(deskTwo.running, 1);
    assert.equal(deskTwo.waiting, 2);
    assert.equal(deskTwo.needsYou, 0);

    const body = await get("/api/factory?factory=desk-two");
    assert.equal(body.on, true);
    assert.equal(body.problem, undefined);
    assert.equal(body.status.waiting.total, 2);
    assert.equal(body.status.waiting.changes.length, 2);
    for (const change of body.status.waiting.changes) {
      assert.ok(change.paths.every((path) => path.startsWith("shed-notes/")));
      const reviewed = await get(`/api/factory/changes/${change.task}?factory=desk-two`);
      assert.equal(reviewed.task, change.task);
      assert.ok(reviewed.diff.files.length > 0);
    }
    const { tasks } = await get("/api/factory/tasks?factory=desk-two");
    assert.deepEqual(tasks, []);
    assert.equal(running.factories, join(running.dataDir, "factories"));
  } finally {
    if (running) await running.stop();
  }
});

test("a model on another machine is refused before any folder is made", async () => {
  await assert.rejects(
    () => startTryIt({ model: "some-model", modelUrl: "http://example.test:11434" }),
    /this machine/,
  );
  await assert.rejects(
    () => startTryIt({ model: "some-model" }),
    /both --model-url and --model/,
  );
});

test("the trial passes the key file and repeated headers through to the model", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-try-it-key-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fakeKey = "agk_" + "t".repeat(32);
  const keyPath = join(root, "model-key");
  writeFileSync(keyPath, `${fakeKey}\n`, { mode: 0o600 });
  chmodSync(keyPath, 0o600);
  const model = await standInModel();
  let running = null;
  try {
    running = await startTryIt({
      model: "example-chat-model",
      modelUrl: model.url,
      modelKeyFile: keyPath,
      modelHeaders: ["X-Try-One: alpha", "X-Try-Two: beta"],
    });
    const cookie = await signIn(running.url, running.code);
    const response = await fetch(`${running.url}/api/chat`, {
      method: "POST",
      headers: { ...H, cookie, Origin: running.url },
      body: JSON.stringify({ question: "What about cedar?", conversationId: "try-key" }),
    });
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.match(text, /"type":"done"/);
    assert.equal(model.seen.length, 1);
    assert.equal(model.seen[0].authorization, `Bearer ${fakeKey}`);
    assert.equal(model.seen[0]["x-try-one"], "alpha");
    assert.equal(model.seen[0]["x-try-two"], "beta");
  } finally {
    if (running) await running.stop();
    await model.close();
  }
});

test("--model-key-file without --model-url is refused before a folder is made", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-try-it-key-"));
  const isolated = mkdtempSync(join(tmpdir(), "agnti-try-it-tmp-"));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(isolated, { recursive: true, force: true });
  });
  const keyPath = join(root, "model-key");
  writeFileSync(keyPath, "agk_" + "q".repeat(32), { mode: 0o600 });
  chmodSync(keyPath, 0o600);

  const result = spawnSync(process.execPath, [TOOL, "--model-key-file", keyPath], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: isolated },
    timeout: 30_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--model-key-file needs --model-url/);
  assert.deepEqual(readdirSync(isolated), []);

  await assert.rejects(
    () => startTryIt({ model: "example-chat-model", modelKeyFile: keyPath }),
    /--model-key-file needs --model-url/,
  );
  await assert.rejects(
    () => startTryIt({ modelKeyFile: keyPath }),
    /--model-key-file needs --model-url/,
  );
});

test("a reserved extra header is refused by the command before a folder is made", (t) => {
  const isolated = mkdtempSync(join(tmpdir(), "agnti-try-it-tmp-"));
  const web = mkdtempSync(join(tmpdir(), "agnti-try-it-web-"));
  t.after(() => {
    rmSync(isolated, { recursive: true, force: true });
    rmSync(web, { recursive: true, force: true });
  });
  const result = spawnSync(
    process.execPath,
    [
      TOOL,
      "--model-url",
      "http://127.0.0.1:11434",
      "--model",
      "example-chat-model",
      "--model-header",
      "Authorization: Bearer example",
    ],
    {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: isolated, TRY_IT_WEB_DIST: web },
      timeout: 30_000,
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /AGNTI_MODEL_HEADERS/);
  assert.match(result.stderr, /must not set Authorization/);
  assert.deepEqual(readdirSync(isolated), []);
});

test("the command asks for the web build when it is missing", { skip: existsSync(WEB_DIST) }, () => {
  const isolated = mkdtempSync(join(tmpdir(), "agnti-try-it-tmp-"));
  try {
    const result = spawnSync(process.execPath, [TOOL], {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: isolated },
      timeout: 30_000,
    });
    if (result.error?.code === "ETIMEDOUT" || result.signal === "SIGTERM") {
      throw new Error("the try-it command timed out after 30000 ms");
    }
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout + result.stderr, /Run npm run build:web first/);
    assert.deepEqual(readdirSync(isolated), []);
  } finally {
    rmSync(isolated, { recursive: true, force: true });
  }
});
