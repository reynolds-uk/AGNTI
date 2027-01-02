// T88-03: the record, read-only, for other AI apps (the Model Context Protocol) at POST /mcp, over HTTP.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { runTool } from "../src/mcp/tools.ts";
import { RecordStore } from "../src/record/record.ts";

const KEY = "k".repeat(40) + "-only-for-this-test";
/** Marks that `withServer` should write the key file and name it. */
const ON: Record<string, string | undefined> = { AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: "<made by the test>" };
const V = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": V,
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

type Reply = { status: number; body: any; headers: Headers; text: string };

async function post(url: string, body: unknown, headers: Record<string, string> = {}, key: string | null = KEY): Promise<Reply> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...headers };
  if (key !== null) h.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/mcp`, { method: "POST", headers: h, body: typeof body === "string" ? body : JSON.stringify(body) });
  const text = await res.text();
  let parsed: any = null;
  try { parsed = text === "" ? null : JSON.parse(text); } catch { parsed = null; }
  return { status: res.status, body: parsed, headers: res.headers, text };
}

/** A request of the 2026-07-28 revision, with its headers. */
function modern(url: string, method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const headers: Record<string, string> = { "MCP-Protocol-Version": V, "Mcp-Method": method };
  if (method === "tools/call") headers["Mcp-Name"] = String(params.name);
  return post(url, { jsonrpc: "2.0", id, method, params: { ...params, _meta: META } }, headers);
}

const call = (url: string, name: string, args: Record<string, unknown> = {}) =>
  modern(url, "tools/call", { name, arguments: args });

async function withServer(
  env: Record<string, string | undefined>,
  run: (ctx: { server: Running; url: string; root: string; at: (iso: string) => void }) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-mcp-"));
  let clock = "2026-12-24T09:00:00.000Z";
  let server: Running | null = null;
  try {
    const mcpEnv = { ...env };
    if (mcpEnv.AGNTI_MCP_KEY_PATH === "<made by the test>") {
      const keyFile = join(root, "mcp.key");
      writeFileSync(keyFile, `${KEY}\n`, { mode: 0o600 });
      mcpEnv.AGNTI_MCP_KEY_PATH = keyFile;
    }
    server = await startServer({ dataDir: join(root, "data"), port: 0, now: () => clock, mcpEnv });
    await run({ server, url: server.url, root, at: (iso) => { clock = iso; } });
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

/** A Work project and a Personal one, with a confidential item, a taken-back one and a corrected one. */
function fill(server: Running): { work: number; home: number; ids: Record<string, number> } {
  const s = server.store;
  const work = s.addProject("Building firm", "work");
  const home = s.addProject("Family", "personal");
  const notes = s.addSource({ kind: "conversation", title: "Site visit notes" });
  const secretSource = s.addSource({ kind: "file", title: "zqx-private-ledger" });
  const ids: Record<string, number> = {};
  ids.roof = s.save({ kind: "decision", text: "Accept the roof quote from the joinery firm.", origin: "said", sourceId: notes, projectId: work }).id;
  ids.promise = s.save({ kind: "commitment", text: "Send the roof plan to the customer by Friday.", origin: "said", sourceId: notes, projectId: work }).id;
  ids.secret = s.save({ kind: "note", text: "The roof margin is zqx-marker-7731 per cent.", origin: "said", sourceId: secretSource, projectId: work, confidential: true }).id;
  ids.gone = s.save({ kind: "note", text: "The roof tiles are red zqx-taken-back.", origin: "said", sourceId: notes, projectId: work }).id;
  s.retract(ids.gone, 300);
  ids.old = s.save({ kind: "fact", text: "The roof is 40 square metres zqx-old-version.", origin: "said", sourceId: notes, projectId: work }).id;
  ids.fresh = s.supersede(ids.old, { kind: "fact", text: "The roof is 48 square metres.", origin: "said", sourceId: notes }).id;
  ids.home = s.save({ kind: "note", text: "The roof of the shed at home leaks zqx-personal.", origin: "said", sourceId: notes, projectId: home }).id;
  ids.loose = s.save({ kind: "note", text: "A roof thought with no project zqx-loose.", origin: "said", sourceId: notes }).id;
  return { work, home, ids };
}

test("off by default: the address answers 404 and gives nothing away", async () => {
  await withServer({}, async ({ url, server }) => {
    fill(server);
    const reply = await modern(url, "tools/list");
    assert.equal(reply.status, 404);
    assert.doesNotMatch(reply.text, /roof|tools/);
  });
});

test("switched on without a good key file it stays off, and the owner is told why", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-mcp-keys-"));
  try {
    const file = (name: string, text: string, mode = 0o600): string => {
      const path = join(dir, name);
      writeFileSync(path, text, { mode });
      chmodSync(path, mode);
      return path;
    };
    const good = file("good.key", `${KEY}\n`);
    symlinkSync(good, join(dir, "link.key"));
    const cases: [Record<string, string | undefined>, string][] = [
      [{ AGNTI_MCP: "on" }, "no key file is set"],
      [{ AGNTI_MCP: "yes", AGNTI_MCP_KEY_PATH: good }, "switched off"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: "relative.key" }, "the key file's path must be absolute"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: join(dir, "none.key") }, "the key file is missing"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: join(dir, "link.key") }, "the key file must be a plain file, not a link"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: dir }, "the key file must be a plain file"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: file("open.key", KEY, 0o644) }, "the key file must be readable only by its owner, with mode 600 or stricter"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: file("short.key", "short-key") }, "the key must be at least 32 characters with no spaces"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: file("spaced.key", `${"a".repeat(20)} ${"b".repeat(20)}`) }, "the key must be at least 32 characters with no spaces"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: file("empty.key", "") }, "the key must be at least 32 characters with no spaces"],
      [{ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: file("huge.key", "k".repeat(5000)) }, "the key file is too large to be a key"],
    ];
    for (const [env, why] of cases) {
      await withServer(env, async ({ url, root }) => {
        assert.equal((await modern(url, "server/discover")).status, 404, why);
        const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
        const signIn = await fetch(`${url}/api/session`, {
          method: "POST", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify({ code }),
        });
        const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];
        const status = await (await fetch(`${url}/api/mcp/status`, { headers: { cookie } })).text();
        assert.deepEqual(JSON.parse(status), { on: false, reason: why, offers: "work", byFile: true, path: "/mcp", readsToday: 0, lastReadAt: null });
        assert.doesNotMatch(status, /kkkk|short-key|aaaa/);
      });
    }
    await withServer({ AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: good }, async ({ url }) => {
      assert.equal((await modern(url, "server/discover")).status, 200);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a key is needed, and the owner's own sign-in is no use here", async () => {
  await withServer(ON, async ({ url, root, server }) => {
    fill(server);
    const body = { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } };
    const headers = { "MCP-Protocol-Version": V, "Mcp-Method": "tools/list" };
    for (const key of [null, "wrong", KEY.slice(0, -1), `${KEY}x`, KEY.toUpperCase()]) {
      const reply = await post(url, body, headers, key);
      assert.equal(reply.status, 401, String(key));
      assert.equal(reply.headers.get("www-authenticate"), "Bearer");
      assert.doesNotMatch(reply.text, /search_record/);
    }
    const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
    const signIn = await fetch(`${url}/api/session`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify({ code }),
    });
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];
    const withCookie = await fetch(`${url}/mcp`, {
      method: "POST", headers: { "Content-Type": "application/json", cookie, "X-AGNTI": "1", ...headers }, body: JSON.stringify(body),
    });
    assert.equal(withCookie.status, 401);
    assert.equal((await post(url, body, headers)).status, 200);
  });
});

test("no web page may call it: any Origin but the server's own is refused", async () => {
  await withServer(ON, async ({ url }) => {
    for (const origin of ["https://elsewhere.example", "null", "http://127.0.0.1:1", "file://"]) {
      const reply = await post(url, { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } },
        { "MCP-Protocol-Version": V, "Mcp-Method": "tools/list", Origin: origin });
      assert.equal(reply.status, 403, origin);
    }
  });
});

test("only POST with JSON: GET and DELETE are 405, another type is 415, a list of messages is 400", async () => {
  await withServer(ON, async ({ url }) => {
    for (const method of ["GET", "DELETE", "PUT"]) {
      const res = await fetch(`${url}/mcp`, { method, headers: { Authorization: `Bearer ${KEY}` } });
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get("allow"), "POST");
    }
    assert.equal((await post(url, "hello", { "Content-Type": "text/plain" })).status, 415);
    const batch = await post(url, [{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
    assert.equal(batch.status, 400);
    assert.equal(batch.body.error.code, -32600);
    const notJson = await post(url, "{not json");
    assert.equal(notJson.status, 400);
    assert.equal(notJson.body.error.code, -32600);
    const big = await post(url, { jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(70_000) } });
    assert.equal(big.status, 413);
  });
});

test("every reply carries the header that forbids framing", async () => {
  await withServer(ON, async ({ url }) => {
    const ok = await modern(url, "tools/list");
    const refused = await post(url, {}, {}, null);
    for (const reply of [ok, refused]) {
      assert.match(reply.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
      assert.equal(reply.headers.get("cache-control"), "no-store");
    }
  });
});

test("2026-07-28: server/discover says what is spoken and what is offered", async () => {
  await withServer(ON, async ({ url }) => {
    const reply = await modern(url, "server/discover", {}, "discover-1");
    assert.equal(reply.status, 200);
    assert.equal(reply.body.id, "discover-1");
    const r = reply.body.result;
    assert.equal(r.resultType, "complete");
    assert.deepEqual(r.supportedVersions, ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"]);
    assert.deepEqual(r.capabilities, { tools: {} });
    assert.deepEqual(r._meta, { "io.modelcontextprotocol/serverInfo": { name: "AGNTI", version: "dev" } });
    assert.equal(typeof r.instructions, "string");
    assert.equal(r.cacheScope, "private");
    assert.ok(Number.isInteger(r.ttlMs) && r.ttlMs > 0);
  });
});

test("2026-07-28: tools/list gives four read-only tools in the same order every time", async () => {
  await withServer(ON, async ({ url }) => {
    const first = await modern(url, "tools/list");
    const second = await modern(url, "tools/list", {}, 2);
    assert.equal(first.status, 200);
    const r = first.body.result;
    assert.equal(r.resultType, "complete");
    assert.equal(r.cacheScope, "private");
    assert.deepEqual(r.tools.map((t: any) => t.name), ["search_record", "read_item", "list_projects", "recent_items"]);
    for (const tool of r.tools) {
      assert.match(tool.name, /^[A-Za-z0-9_.-]{1,128}$/);
      assert.equal(tool.inputSchema.type, "object");
      assert.deepEqual(tool.annotations, { readOnlyHint: true, openWorldHint: false });
      assert.equal(typeof tool.description, "string");
    }
    assert.deepEqual(second.body.result.tools, r.tools);
  });
});

test("2026-07-28: the headers must be there and must match the body", async () => {
  await withServer(ON, async ({ url }) => {
    const body = { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "list_projects", arguments: {}, _meta: META } };
    const good = { "MCP-Protocol-Version": V, "Mcp-Method": "tools/call", "Mcp-Name": "list_projects" };
    assert.equal((await post(url, body, good)).status, 200);
    const encoded = { ...good, "Mcp-Name": `=?base64?${Buffer.from("list_projects").toString("base64")}?=` };
    assert.equal((await post(url, body, encoded)).status, 200);
    for (const [name, headers] of [
      ["no version header", { "Mcp-Method": "tools/call", "Mcp-Name": "list_projects" }],
      ["no method header", { "MCP-Protocol-Version": V, "Mcp-Name": "list_projects" }],
      ["no name header", { "MCP-Protocol-Version": V, "Mcp-Method": "tools/call" }],
      ["another method", { ...good, "Mcp-Method": "tools/list" }],
      ["another name", { ...good, "Mcp-Name": "read_item" }],
    ] as const) {
      const reply = await post(url, body, headers);
      assert.equal(reply.status, 400, name);
      assert.equal(reply.body.error.code, -32020, name);
      assert.equal(reply.body.id, 7);
    }
    const noMeta = await post(url, { jsonrpc: "2.0", id: 8, method: "tools/list", params: {} },
      { "MCP-Protocol-Version": V, "Mcp-Method": "tools/list" });
    assert.equal(noMeta.status, 400);
    assert.equal(noMeta.body.error.code, -32020);
  });
});

test("2026-07-28: a version it does not speak is refused with the ones it does", async () => {
  await withServer(ON, async ({ url }) => {
    const meta = { ...META, "io.modelcontextprotocol/protocolVersion": "2031-01-01" };
    const reply = await post(url, { jsonrpc: "2.0", id: 3, method: "tools/list", params: { _meta: meta } },
      { "MCP-Protocol-Version": "2031-01-01", "Mcp-Method": "tools/list" });
    assert.equal(reply.status, 400);
    assert.deepEqual(reply.body.error, {
      code: -32022,
      message: "Unsupported protocol version",
      data: { supported: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"], requested: "2031-01-01" },
    });
  });
});

test("2026-07-28: a method it does not have is 404 with -32601; an unknown tool is -32602", async () => {
  await withServer(ON, async ({ url }) => {
    for (const method of ["resources/list", "prompts/list", "ping", "initialize2", "tools/write"]) {
      const reply = await modern(url, method);
      assert.equal(reply.status, 404, method);
      assert.equal(reply.body.error.code, -32601, method);
    }
    const unknown = await call(url, "delete_everything");
    assert.equal(unknown.body.error.code, -32602);
    assert.equal(unknown.body.error.message, "Unknown tool: delete_everything");
    assert.equal(unknown.body.id, 1);
  });
});

test("the four tools give what is on offer, and by default that is Work only", async () => {
  await withServer(ON, async ({ url, server }) => {
    const { work, ids } = fill(server);
    const projects = await call(url, "list_projects");
    assert.equal(projects.status, 200);
    assert.equal(projects.body.result.isError, false);
    assert.deepEqual(projects.body.result.structuredContent, {
      projects: [{ id: work, name: "Building firm", kind: "Work", items: 3 }],
    });
    assert.equal(projects.body.result.content[0].type, "text");

    const found = await call(url, "search_record", { query: "roof" });
    const texts = found.body.result.structuredContent.items.map((i: any) => i.text).sort();
    assert.deepEqual(texts, [
      "Accept the roof quote from the joinery firm.",
      "Send the roof plan to the customer by Friday.",
      "The roof is 48 square metres.",
    ]);
    const promises = await call(url, "search_record", { query: "roof", kind: "promise", project: work, limit: 5 });
    assert.deepEqual(promises.body.result.structuredContent.items.map((i: any) => [i.id, i.kind, i.project]),
      [[ids.promise, "promise", "Building firm"]]);

    const one = await call(url, "read_item", { id: ids.roof });
    assert.deepEqual(one.body.result.structuredContent.item, {
      id: ids.roof, kind: "decision", text: "Accept the roof quote from the joinery firm.",
      project: "Building firm", projectId: work, savedOn: "2026-12-24", writtenBy: "Said by the owner", source: "Said by the owner", aboutDay: null,
    });
    assert.match(one.body.result.content[0].text, /Accept the roof quote/);

    const recent = await call(url, "recent_items", { limit: 2 });
    assert.equal(recent.body.result.structuredContent.items.length, 2);
  });
});

test("never offered, by any tool: a confidential item, one taken back, an older version", async () => {
  await withServer({ ...ON, AGNTI_MCP_OFFERS: "all" }, async ({ url, server }) => {
    const { work, ids } = fill(server);
    const everything: string[] = [];
    for (const [name, args] of [
      ["list_projects", {}],
      ["recent_items", { limit: 20 }],
      ["recent_items", { project: work, limit: 20 }],
      ["search_record", { query: "roof", limit: 20 }],
      ["search_record", { query: "zqx-marker-7731" }],
      ["search_record", { query: "margin" }],
      ["search_record", { query: "zqx-private-ledger" }],
      ["search_record", { query: "zqx-taken-back" }],
      ["search_record", { query: "zqx-old-version" }],
      ["read_item", { id: ids.secret }],
      ["read_item", { id: ids.gone }],
      ["read_item", { id: ids.old }],
      ["read_item", { id: 999999 }],
    ] as const) {
      const reply = await call(url, name, args);
      assert.equal(reply.status, 200, name);
      everything.push(reply.text);
    }
    const all = everything.join("\n");
    assert.doesNotMatch(all, /zqx-marker-7731|margin|zqx-private-ledger|zqx-taken-back|zqx-old-version/);
    for (const id of [ids.secret, ids.gone, ids.old, 999999]) {
      const reply = await call(url, "read_item", { id });
      assert.equal(reply.body.result.isError, true);
      assert.equal(reply.body.result.content[0].text, "no such item");
    }
    assert.equal((await call(url, "read_item", { id: ids.fresh })).body.result.isError, false);
  });
});

test("what is offered follows the owner's choice: work, personal or all", async () => {
  for (const [offers, seen, hidden] of [
    [undefined, [], ["zqx-personal", "zqx-loose"]],
    ["work", [], ["zqx-personal", "zqx-loose"]],
    ["personal", ["zqx-personal"], ["Accept the roof quote", "zqx-loose"]],
    ["all", ["zqx-personal", "zqx-loose", "Accept the roof quote"], []],
    ["everything", [], ["zqx-personal", "zqx-loose"]],
  ] as const) {
    await withServer({ ...ON, AGNTI_MCP_OFFERS: offers }, async ({ url, server }) => {
      const { ids, home } = fill(server);
      const found = (await call(url, "search_record", { query: "roof", limit: 20 })).text;
      const recent = (await call(url, "recent_items", { limit: 20 })).text;
      const projects = (await call(url, "list_projects")).text;
      for (const word of seen) assert.match(found, new RegExp(word), `${offers}: ${word}`);
      for (const word of hidden) assert.doesNotMatch(found + recent, new RegExp(word), `${offers}: ${word}`);
      const personalOffered = offers === "personal" || offers === "all";
      assert.equal(/Family/.test(projects), personalOffered, String(offers));
      assert.equal((await call(url, "read_item", { id: ids.home })).body.result.isError, !personalOffered);
      assert.equal((await call(url, "read_item", { id: ids.loose })).body.result.isError, offers !== "all");
      const inHome = await call(url, "recent_items", { project: home });
      assert.equal(inHome.body.result.isError, !personalOffered);
      if (!personalOffered) assert.equal(inHome.body.result.content[0].text, "no such project");
    });
  }
});

test("a project that holds only confidential items is not offered at all", async () => {
  await withServer({ ...ON, AGNTI_MCP_OFFERS: "all" }, async ({ url, server }) => {
    const s = server.store;
    const closed = s.addProject("zqx-quiet-project", "work");
    const src = s.addSource({ kind: "file", title: "Papers" });
    s.save({ kind: "note", text: "Only this.", origin: "said", sourceId: src, projectId: closed, confidential: true });
    assert.doesNotMatch((await call(url, "list_projects")).text, /zqx-quiet-project/);
    assert.equal((await call(url, "recent_items", { project: closed })).body.result.content[0].text, "no such project");
  });
});

test("what a tool is sent is checked, and a wrong value is an answer the model can mend", async () => {
  await withServer(ON, async ({ url, server }) => {
    fill(server);
    for (const [name, args, words] of [
      ["search_record", {}, "query must be some words to look for"],
      ["search_record", { query: "   " }, "query must be some words to look for"],
      ["search_record", { query: "x".repeat(201) }, "query must be at most 200 characters"],
      ["search_record", { query: "roof", limit: 0 }, "limit must be a whole number from 1 to 20"],
      ["search_record", { query: "roof", limit: 21 }, "limit must be a whole number from 1 to 20"],
      ["search_record", { query: "roof", limit: "5" }, "limit must be a whole number from 1 to 20"],
      ["search_record", { query: "roof", kind: "secret" }, "kind must be one of note, fact, decision, promise"],
      ["search_record", { query: "roof", project: "1" }, "project must be a project's number"],
      ["search_record", { query: "roof", project: 999 }, "no such project"],
      ["search_record", { query: "roof", includeConfidential: true }, 'search_record takes "query", "project", "kind" and "limit"; remove "includeConfidential"'],
      ["read_item", {}, "id must be an item's number"],
      ["read_item", { id: 1.5 }, "id must be an item's number"],
      ["read_item", { id: "1" }, "id must be an item's number"],
      ["read_item", { id: 1, confidential: true }, 'read_item takes only "id"; remove "confidential"'],
      ["list_projects", { all: true }, 'list_projects takes nothing; remove "all"'],
      ["recent_items", { limit: -1 }, "limit must be a whole number from 1 to 20"],
    ] as const) {
      const reply = await call(url, name, args);
      assert.equal(reply.status, 200, `${name} ${JSON.stringify(args).slice(0, 40)}`);
      assert.equal(reply.body.result.isError, true);
      assert.equal(reply.body.result.content[0].text, words);
    }
    const notObject = await modern(url, "tools/call", { name: "list_projects", arguments: [1] });
    assert.equal(notObject.body.result.content[0].text, "arguments must be an object");
  });
});

test("answers are bounded: long words are cut and control characters are taken out", async () => {
  await withServer(ON, async ({ url, server }) => {
    const s = server.store;
    const work = s.addProject("Works", "work");
    const src = s.addSource({ kind: "file", title: "Long\u0007 paper" });
    const long = s.save({ kind: "note", text: `bell\u0007 escape\u001b[31m ${"word ".repeat(1000)}`, origin: "said", sourceId: src, projectId: work });
    for (let i = 0; i < 30; i += 1) s.save({ kind: "note", text: `filler ${i}`, origin: "said", sourceId: src, projectId: work });
    const one = await call(url, "read_item", { id: long.id });
    const text = one.body.result.structuredContent.item.text;
    assert.equal(text.length, 2000);
    assert.ok(text.endsWith("…"));
    assert.doesNotMatch(one.text, /\u0007|\u001b/);
    assert.equal(one.body.result.structuredContent.item.source, "Long paper");
    const recent = await call(url, "recent_items", { limit: 20 });
    assert.equal(recent.body.result.structuredContent.items.length, 20);
  });
});

test("nothing can be written through it", async () => {
  await withServer({ ...ON, AGNTI_MCP_OFFERS: "all" }, async ({ url, server }) => {
    const { ids } = fill(server);
    const before = JSON.stringify(server.store.db.prepare("SELECT * FROM records ORDER BY id").all());
    for (const name of ["save", "delete_item", "write_record", "search_record", "read_item", "list_projects", "recent_items"]) {
      await call(url, name, { id: ids.roof, query: "roof", text: "changed", confidential: false });
    }
    assert.equal(JSON.stringify(server.store.db.prepare("SELECT * FROM records ORDER BY id").all()), before);
  });
});

test("older apps: initialize, the initialized notice, ping, tools/list and tools/call, with no session", async () => {
  await withServer(ON, async ({ url, server }) => {
    const { ids } = fill(server);
    for (const asked of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
      const init = await post(url, {
        jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: asked, capabilities: {}, clientInfo: { name: "old", version: "1" } },
      });
      assert.equal(init.status, 200);
      assert.equal(init.body.result.protocolVersion, asked);
      assert.deepEqual(init.body.result.capabilities, { tools: {} });
      assert.deepEqual(init.body.result.serverInfo, { name: "AGNTI", version: "dev" });
      assert.equal(init.headers.get("mcp-session-id"), null);
      const version = { "MCP-Protocol-Version": asked };
      const ready = await post(url, { jsonrpc: "2.0", method: "notifications/initialized" }, version);
      assert.equal(ready.status, 202);
      assert.equal(ready.text, "");
      assert.deepEqual((await post(url, { jsonrpc: "2.0", id: 2, method: "ping" }, version)).body.result, {});
      const list = await post(url, { jsonrpc: "2.0", id: 3, method: "tools/list" }, version);
      assert.equal(list.body.result.tools.length, 4);
      assert.equal("resultType" in list.body.result, false);
      const read = await post(url, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "read_item", arguments: { id: ids.roof } } }, version);
      assert.match(read.body.result.content[0].text, /Accept the roof quote/);
      const secret = await post(url, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "read_item", arguments: { id: ids.secret } } }, version);
      assert.equal(secret.body.result.isError, true);
    }
    const newer = await post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2019-01-01" } });
    assert.equal(newer.body.result.protocolVersion, "2025-11-25");
    const unknown = await post(url, { jsonrpc: "2.0", id: 9, method: "resources/list" }, { "MCP-Protocol-Version": "2025-11-25" });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.error.code, -32601);
    const badVersion = await post(url, { jsonrpc: "2.0", id: 9, method: "tools/list" }, { "MCP-Protocol-Version": "1999-01-01" });
    assert.equal(badVersion.status, 400);
    assert.equal(badVersion.body.error.code, -32022);
  });
});

test("not a flood: after 60 calls in a minute the address answers 429 until the next minute", async () => {
  await withServer(ON, async ({ url, at }) => {
    at("2026-12-24T09:00:05.000Z");
    for (let i = 0; i < 60; i += 1) assert.equal((await modern(url, "tools/list", {}, i)).status, 200);
    const over = await modern(url, "tools/list", {}, 61);
    assert.equal(over.status, 429);
    assert.equal(over.headers.get("retry-after"), "60");
    at("2026-12-24T09:01:00.000Z");
    assert.equal((await modern(url, "tools/list", {}, 62)).status, 200);
  });
});

test("the owner sees that it is on, what is offered and how much was read; never the key or what was asked", async () => {
  await withServer({ ...ON, AGNTI_MCP_OFFERS: "all" }, async ({ url, root, server, at }) => {
    fill(server);
    assert.equal((await fetch(`${url}/api/mcp/status`)).status, 401);
    const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
    const signIn = await fetch(`${url}/api/session`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify({ code }),
    });
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];
    const status = async () => (await fetch(`${url}/api/mcp/status`, { headers: { cookie } })).text();
    assert.deepEqual(JSON.parse(await status()), { on: true, reason: null, offers: "all", byFile: true, path: "/mcp", readsToday: 0, lastReadAt: null });
    at("2026-12-24T10:15:00.000Z");
    await call(url, "search_record", { query: "roof zqx-asked-words" });
    await call(url, "list_projects");
    await modern(url, "tools/list");
    const after = await status();
    assert.deepEqual(JSON.parse(after), { on: true, reason: null, offers: "all", byFile: true, path: "/mcp", readsToday: 2, lastReadAt: "2026-12-24T10:15:00.000Z" });
    assert.doesNotMatch(after, new RegExp(`${KEY}|zqx-asked-words`));
    const system = await (await fetch(`${url}/api/system`, { headers: { cookie } })).text();
    assert.doesNotMatch(system, new RegExp(KEY));
  });
});

test("a note that is not on offer does not show in what is found for others, not even by what is missing", async () => {
  await withServer(ON, async ({ url, server }) => {
    const { ids } = fill(server);
    // "leaks" is only in the Personal note. With or without that note, the answer is the same.
    const found = async (query: string) => (await call(url, "search_record", { query })).body.result.structuredContent.items.map((i: { id: number }) => i.id).sort();
    assert.deepEqual(await found("roof leaks"), await found("roof nowhere"));
    assert.deepEqual(await found("roof leaks"), [ids.roof, ids.promise, ids.fresh].sort());
  });
});

test("no hidden note, of whatever kind and however many, changes what others find or its order", () => {
  type Hidden = { text: string; how: "personal" | "confidential" | "in no project" | "taken back" | "replaced"; many?: number };
  const found = (query: string, hidden: Hidden | null) => {
    const s = new RecordStore({ path: ":memory:", now: () => "2026-12-29T10:00:00.000Z" });
    const [work, home] = [s.addProject("Work", "work"), s.addProject("Home", "personal")];
    const src = s.addSource({ kind: "conversation", title: "t" });
    const save = (text: string, projectId?: number, confidential = false) => s.save({ kind: "note", text, origin: "said", sourceId: src, projectId, confidential }).id;
    save("The lunch with the hospital supplier went well", work);
    save("The lunch with the parking supplier went well, in the end", work);
    save("Hospital and parking are both on the list for the summer", work);
    s.db.exec("BEGIN");
    for (let i = 0; hidden !== null && i < (hidden.many ?? 1); i++) {
      const id = save(hidden.text, hidden.how === "personal" ? home : hidden.how === "in no project" ? undefined : work, hidden.how === "confidential");
      if (hidden.how === "taken back") s.retract(id, 60);
      if (hidden.how === "replaced") s.retract(s.supersede(id, { kind: "note", text: "Something else", origin: "said", sourceId: src }).id, 60);
    }
    s.db.exec("COMMIT");
    const outcome = runTool(s, "work", "search_record", { query });
    s.close();
    assert.ok(outcome.kind === "result" && !outcome.isError);
    return (outcome.structured as { items: { text: string }[] }).items.map((i) => i.text);
  };
  for (const query of ["hospital parking", "hospital parking nowhere", "supplier hospital garden", "lunch"]) {
    const without = found(query, null);
    assert.ok(without.length > 0, query);
    for (const how of ["personal", "confidential", "in no project", "taken back", "replaced"] as const) {
      for (const text of ["Hospital on Monday", "Parking on Monday", "Lunch at the hospital, parking is free, says the supplier"]) assert.deepEqual(found(query, { text, how }), without, `${query}, beside one that is ${how}: ${text}`);
    }
    assert.deepEqual(found(query, { text: "Hospital parking lunch", how: "personal", many: 5_001 }), without, `${query}, beside very many`);
  }
});
