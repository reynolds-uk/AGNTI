import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { clearModelListCache, listModels } from "../src/model/list.ts";
import type { ModelSettings } from "../src/model/client.ts";

function settings(baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings {
  return { baseUrl, model: "local-test", timeoutMs: 500, maxTokens: 32, ...extra };
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const sockets = new Set<any>();
  const server = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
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
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
}

const listReply = (ids: string[]) =>
  JSON.stringify({ data: ids.map((id) => ({ id, object: "model" })) });

test("a good list returns the model names from the models route", async () => {
  clearModelListCache();
  const seen: Array<{ method: string | undefined; url: string | undefined }> = [];
  const fake = await listen((req, res) => {
    seen.push({ method: req.method, url: req.url });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(listReply(["model-a", "model-b"]));
  });
  try {
    const models = await listModels(settings(fake.url));
    assert.deepEqual(models, ["model-a", "model-b"]);
    assert.deepEqual(seen, [{ method: "GET", url: "/v1/models" }]);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("the same key and extra headers as a chat call are sent and the key is never logged", async () => {
  clearModelListCache();
  const fakeKey = "agk_" + "k".repeat(32);
  const seen: Array<Record<string, unknown>> = [];
  const fake = await listen((req, res) => {
    seen.push(req.headers);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(listReply(["model-a"]));
  });
  const logs: string[] = [];
  const realError = console.error;
  const realLog = console.log;
  console.error = (...parts: unknown[]) => logs.push(parts.map(String).join(" "));
  console.log = (...parts: unknown[]) => logs.push(parts.map(String).join(" "));
  try {
    const models = await listModels(settings(fake.url, {
      apiKey: fakeKey,
      headers: { "X-Project": "demo", "X-Region": "eu" },
    }));
    assert.deepEqual(models, ["model-a"]);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].authorization, `Bearer ${fakeKey}`);
    assert.equal(seen[0]["x-project"], "demo");
    assert.equal(seen[0]["x-region"], "eu");
    assert.equal(logs.join("\n").includes(fakeKey), false);
    assert.equal(models.join("\n").includes(fakeKey), false);
  } finally {
    console.error = realError;
    console.log = realLog;
    await fake.close();
    clearModelListCache();
  }
});

test("an empty list returns no model names", async () => {
  clearModelListCache();
  const fake = await listen((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(listReply([]));
  });
  try {
    assert.deepEqual(await listModels(settings(fake.url)), []);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("a refused 401 answer gives an empty list", async () => {
  clearModelListCache();
  const fakeKey = "agk_" + "r".repeat(32);
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: `denied for ${fakeKey}` }));
  });
  try {
    const models = await listModels(settings(fake.url, { apiKey: fakeKey }));
    assert.deepEqual(models, []);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("a wrong shape gives an empty list every time", async () => {
  clearModelListCache();
  let reply = "";
  const fake = await listen((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(reply);
  });
  const wrong = [
    "not json",
    "[]",
    "{}",
    JSON.stringify({ data: "nope" }),
    JSON.stringify({ data: null }),
    JSON.stringify({ data: [42] }),
    JSON.stringify({ data: [{}] }),
    JSON.stringify({ data: [{ id: 42 }] }),
    JSON.stringify({ data: [{ id: "  " }] }),
  ];
  try {
    for (const text of wrong) {
      reply = text;
      clearModelListCache();
      assert.deepEqual(await listModels(settings(fake.url)), [], text);
    }
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("a slow answer is cut off at two seconds and gives an empty list", async () => {
  clearModelListCache();
  const fake = await listen((_req, _res) => {
    // Never answers.
  });
  try {
    const started = Date.now();
    const models = await listModels(settings(fake.url));
    const took = Date.now() - started;
    assert.deepEqual(models, []);
    assert.ok(took >= 1500, `gave up too soon: ${took} ms`);
    assert.ok(took < 3000, `waited too long: ${took} ms`);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("the answer is kept for 30 seconds on the given clock, then asked again", async () => {
  clearModelListCache();
  let hits = 0;
  const fake = await listen((_req, res) => {
    hits += 1;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(listReply(["model-a"]));
  });
  let now = 1_000_000;
  const clock = () => now;
  try {
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), ["model-a"]);
    assert.equal(hits, 1);

    now += 29_999;
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), ["model-a"]);
    assert.equal(hits, 1);

    now += 1;
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), ["model-a"]);
    assert.equal(hits, 2);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});

test("an empty answer is kept for one second only, then the model server is asked again", async () => {
  clearModelListCache();
  let hits = 0;
  let ids: string[] = [];
  const fake = await listen((_req, res) => {
    hits += 1;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(listReply(ids));
  });
  let now = 1_000_000;
  const clock = () => now;
  try {
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), []);
    ids = ["model-a"];
    now += 999;
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), []);
    assert.equal(hits, 1);

    now += 1;
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), ["model-a"]);
    assert.equal(hits, 2);

    now += 29_999;
    assert.deepEqual(await listModels(settings(fake.url), fetch, clock), ["model-a"]);
    assert.equal(hits, 2);
  } finally {
    await fake.close();
    clearModelListCache();
  }
});
