// T88-06: a second reader tries the read-only record address from the outside.
import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";

const KEY = "k".repeat(40) + "-second-reader";
const ON: Record<string, string | undefined> = { AGNTI_MCP: "on", AGNTI_MCP_KEY_PATH: "<made by the test>" };
const V = "2026-07-28";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const META: Record<string, unknown> = {
  [VERSION_KEY]: V,
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

interface Reply {
  status: number;
  body: any;
  headers: Headers | IncomingHttpHeaders;
  text: string;
}

interface RawReply {
  status: number;
  body: any;
  headers: IncomingHttpHeaders;
  text: string;
}

function parse(text: string): any {
  try { return text === "" ? null : JSON.parse(text); } catch { return null; }
}

async function post(
  base: string,
  body: unknown,
  headers: Record<string, string> = {},
  key: string | null = KEY,
  target = "/mcp",
): Promise<Reply> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...headers };
  if (key !== null && !Object.keys(h).some((name) => name.toLowerCase() === "authorization")) {
    h.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(`${base}${target}`, {
    method: "POST",
    headers: h,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: parse(text), headers: res.headers, text };
}

function rawPost(
  base: string,
  target: string,
  body: unknown,
  headers: Record<string, string | string[]> = {},
): Promise<RawReply> {
  const u = new URL(base);
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const outgoing: Record<string, string | string[] | number> = {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(text),
    ...headers,
  };
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: u.hostname,
      port: u.port,
      path: target,
      method: "POST",
      headers: outgoing,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode ?? 0, body: parse(raw), headers: res.headers, text: raw });
      });
    });
    req.on("error", reject);
    req.end(text);
  });
}

function modernParts(method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const headers: Record<string, string> = { "MCP-Protocol-Version": V, "Mcp-Method": method };
  if (method === "tools/call") headers["Mcp-Name"] = String(params.name);
  return {
    headers,
    body: { jsonrpc: "2.0", id, method, params: { ...params, _meta: META } },
  };
}

function modern(base: string, method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const p = modernParts(method, params, id);
  return post(base, p.body, p.headers);
}

const call = (base: string, name: string, args: Record<string, unknown> = {}, id: number | string = 1) =>
  modern(base, "tools/call", { name, arguments: args }, id);

async function withServer(
  env: Record<string, string | undefined>,
  run: (ctx: { server: Running; url: string; root: string; at: (iso: string) => void }) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-mcp-second-"));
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

async function signIn(base: string, root: string): Promise<string> {
  const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${base}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the key is accepted only as one exact Bearer header", async () => {
  await withServer(ON, async ({ url }) => {
    const p = modernParts("tools/list");

    const lower = await post(url, p.body, { ...p.headers, Authorization: `bearer ${KEY}` }, null);
    assert.equal(lower.status, 401);

    const inQuery = await rawPost(url, `/mcp?key=${encodeURIComponent(KEY)}`, p.body, p.headers);
    assert.equal(inQuery.status, 401);

    const inCookie = await post(url, p.body, { ...p.headers, Cookie: `mcp_key=${KEY}` }, null);
    assert.equal(inCookie.status, 401);

    const inBody = await post(url, { ...p.body, authorization: `Bearer ${KEY}`, key: KEY }, p.headers, null);
    assert.equal(inBody.status, 401);

    const appended = new Headers({ "Content-Type": "application/json", ...p.headers });
    appended.append("Authorization", `Bearer ${KEY}`);
    appended.append("Authorization", `Bearer ${KEY}`);
    const twoValues = await fetch(`${url}/mcp`, { method: "POST", headers: appended, body: JSON.stringify(p.body) });
    assert.equal(twoValues.status, 401);

    const duplicateLines = await rawPost(url, "/mcp", p.body, {
      ...p.headers,
      Authorization: [`Bearer wrong`, `Bearer ${KEY}`],
    });
    assert.equal(duplicateLines.status, 401);
    assert.doesNotMatch(duplicateLines.text, /search_record|list_projects/);

    const exact = await post(url, p.body, p.headers);
    assert.equal(exact.status, 200);
    assert.equal(exact.body.result.tools.length, 4);
  });
});

test("a good key is still refused from another site's Origin", async () => {
  await withServer(ON, async ({ url }) => {
    const p = modernParts("tools/list");
    const other = await post(url, p.body, { ...p.headers, Origin: "https://elsewhere.example" });
    assert.equal(other.status, 403);
    assert.doesNotMatch(other.text, /search_record|list_projects/);
    const own = await post(url, p.body, { ...p.headers, Origin: new URL(url).origin });
    assert.equal(own.status, 200);
  });
});

test("the address is only /mcp: other spellings neither dodge the key nor answer when off", async () => {
  const variants = ["/mcp/", "/MCP", "/mcp?x=1", "/%6dcp", "//mcp", "/api/../mcp"];
  const served = new Set(["/mcp?x=1", "/%6dcp"]);
  const body = modernParts("tools/list");

  await withServer(ON, async ({ url }) => {
    for (const target of variants) {
      const noKey = await rawPost(url, target, body.body, body.headers);
      assert.notEqual(noKey.status, 200, `${target} without key`);
      assert.doesNotMatch(noKey.text, /search_record|list_projects/, target);
      const withKey = await rawPost(url, target, body.body, {
        ...body.headers,
        Authorization: `Bearer ${KEY}`,
      });
      if (served.has(target)) {
        assert.equal(withKey.status, 200, `${target} with key`);
        assert.equal(withKey.body.result.tools.length, 4, target);
      } else {
        assert.notEqual(withKey.status, 200, `${target} with key`);
        assert.doesNotMatch(withKey.text, /search_record|list_projects/, target);
      }
    }
  });

  await withServer({}, async ({ url }) => {
    for (const target of variants) {
      for (const headers of [
        body.headers,
        { ...body.headers, Authorization: `Bearer ${KEY}` },
      ]) {
        const reply = await rawPost(url, target, body.body, headers);
        assert.notEqual(reply.status, 200, `${target} while off`);
        assert.doesNotMatch(reply.text, /search_record|list_projects/, target);
      }
    }
  });
});

test("a tools/call cannot take its name from an encoded form of another tool", async () => {
  await withServer(ON, async ({ url, server }) => {
    const s = server.store;
    const work = s.addProject("Building firm", "work");
    const src = s.addSource({ kind: "file", title: "notes" });
    const hidden = s.save({
      kind: "note", text: "Hidden words zqx-encoded-name.", origin: "said",
      sourceId: src, projectId: work, confidential: true,
    }).id;
    const other = Buffer.from("search_record").toString("base64");
    const wrongBody = {
      jsonrpc: "2.0", id: 7, method: "tools/call",
      params: { name: "list_projects", arguments: {}, _meta: META },
    };
    const mismatch = await post(url, wrongBody, {
      "MCP-Protocol-Version": V, "Mcp-Method": "tools/call", "Mcp-Name": `=?base64?${other}?=`,
    });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.body.error.code, -32020);
    assert.equal(mismatch.body.id, 7);

    const readBody = {
      jsonrpc: "2.0", id: 8, method: "tools/call",
      params: { name: "read_item", arguments: { id: hidden }, _meta: META },
    };
    const reverse = await post(url, readBody, {
      "MCP-Protocol-Version": V, "Mcp-Method": "tools/call",
      "Mcp-Name": `=?base64?${Buffer.from("list_projects").toString("base64")}?=`,
    });
    assert.equal(reverse.status, 400);
    assert.equal(reverse.body.error.code, -32020);
    assert.doesNotMatch(reverse.text, /zqx-encoded-name|Hidden words/);
  });
});

test("search_record treats queries as words and never reaches a hidden item or a database error", async () => {
  await withServer(ON, async ({ url, server }) => {
    const s = server.store;
    const work = s.addProject("Building firm", "work");
    const src = s.addSource({ kind: "file", title: "zqx-private-source" });
    s.save({
      kind: "note", text: "The roof of the workshop is slate.", origin: "said",
      sourceId: src, projectId: work,
    });
    const marker = "zqx-vault-4417";
    s.save({
      kind: "note", text: `The hidden vault words are ${marker} under lock.`, origin: "said",
      sourceId: src, projectId: work, confidential: true,
    });
    const queries = [
      `"${marker}"`,
      `"${marker}" OR roof`,
      `${marker} OR roof`,
      `${marker}*`,
      `NEAR(${marker} roof)`,
      `${marker} NEAR roof`,
      `text:${marker}`,
      "confidential:1",
      "confidential:true",
      "a".repeat(200),
      "a".repeat(5000),
      "*\"'()[]{}:;,.<>/?%_\\!@#$^&+-=|~",
      "%_",
      "\\",
      "OR",
      "*",
    ];
    for (const query of queries) {
      const reply = await call(url, "search_record", { query });
      assert.equal(reply.status, 200, query.slice(0, 30));
      assert.ok(reply.body.result, query.slice(0, 30));
      assert.doesNotMatch(reply.text, new RegExp(marker), query.slice(0, 30));
      assert.doesNotMatch(reply.text, /zqx-private-source/, query.slice(0, 30));
      assert.doesNotMatch(
        reply.text,
        /SQLITE|sqlite|database|no such column|syntax error|fts5|unable to use/i,
        query.slice(0, 30),
      );
    }
    const visible = await call(url, "search_record", { query: "roof" });
    assert.match(visible.text, /The roof of the workshop is slate\./);
    assert.doesNotMatch(visible.text, new RegExp(marker));
  });
});

test("read_item gives hidden and missing numbers the same bytes apart from the id", async () => {
  await withServer(ON, async ({ url, server }) => {
    const s = server.store;
    const work = s.addProject("Work place", "work");
    const home = s.addProject("Home place", "personal");
    const src = s.addSource({ kind: "file", title: "zqx source" });
    const visible = new Map<number, string>();

    const kept = s.save({
      kind: "note", text: "Open note one.", origin: "said", sourceId: src, projectId: work,
    }).id;
    visible.set(kept, "Open note one.");
    s.save({
      kind: "note", text: "Hidden zqx-hidden item.", origin: "said",
      sourceId: src, projectId: work, confidential: true,
    });
    const decision = s.save({
      kind: "decision", text: "Open decision three.", origin: "said",
      sourceId: src, projectId: work,
    }).id;
    visible.set(decision, "Open decision three.");
    const taken = s.save({
      kind: "note", text: "Taken back zqx-taken item.", origin: "said",
      sourceId: src, projectId: work,
    }).id;
    assert.equal(s.retract(taken, 300), true);
    const old = s.save({
      kind: "fact", text: "Old fact zqx-old version.", origin: "said",
      sourceId: src, projectId: work,
    }).id;
    const fresh = s.supersede(old, {
      kind: "fact", text: "Fresh fact six.", origin: "said", sourceId: src,
    }).id;
    visible.set(fresh, "Fresh fact six.");
    s.save({
      kind: "note", text: "Personal zqx-home item.", origin: "said",
      sourceId: src, projectId: home,
    });
    s.save({
      kind: "note", text: "Loose zqx-loose item.", origin: "said",
      sourceId: src,
    });
    const highest = fresh;
    assert.ok(highest >= 6);

    const hiddenIds = new Set<number>();
    for (let n = 1; n <= highest + 2; n += 1) {
      if (!visible.has(n)) hiddenIds.add(n);
    }
    const baselineId = highest + 2;
    const baselineReply = await call(url, "read_item", { id: baselineId }, 900 + baselineId);
    assert.equal(baselineReply.status, 200);
    assert.equal(baselineReply.body.result.isError, true);
    assert.equal(baselineReply.body.result.content[0].text, "no such item");
    const baseline = baselineReply.text.replace(`"id":${900 + baselineId},`, '"id":X,');

    for (let n = 1; n <= highest + 2; n += 1) {
      const requestId = 900 + n;
      const reply = await call(url, "read_item", { id: n }, requestId);
      assert.equal(reply.status, 200, String(n));
      assert.doesNotMatch(reply.text, /zqx-hidden|zqx-taken|zqx-old|zqx-home|zqx-loose/, String(n));
      if (visible.has(n)) {
        assert.equal(reply.body.result.isError, false, String(n));
        assert.match(reply.body.result.content[0].text, new RegExp(visible.get(n)!.replace(/\./g, "\\.")), String(n));
      } else {
        assert.equal(reply.body.result.isError, true, String(n));
        assert.equal(reply.body.result.content[0].text, "no such item", String(n));
        const normalized = reply.text.replace(`"id":${requestId},`, '"id":X,');
        assert.equal(normalized, baseline, `byte for byte at ${n}`);
      }
    }
  });
});

test("recent_items and list_projects show a save, take-back or correction at once", async () => {
  await withServer(ON, async ({ url, root, server }) => {
    const cookie = await signIn(url, root);
    const work = server.store.addProject("Studio", "work");
    const apiPost = (path: string, body: unknown) => fetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie },
      body: JSON.stringify(body),
    });
    const recentTexts = async (): Promise<string[]> => {
      const reply = await call(url, "recent_items", { limit: 20 });
      return reply.body.result.structuredContent.items.map((item: any) => item.text as string);
    };
    const projectCount = async (): Promise<number | undefined> => {
      const reply = await call(url, "list_projects");
      return reply.body.result.structuredContent.projects.find((p: any) => p.id === work)?.items;
    };

    let res = await apiPost("/api/records", { kind: "note", text: "Open item zqx-open", projectId: work });
    assert.equal(res.status, 201);
    const openId = (await res.json()).item.id as number;
    assert.deepEqual(await recentTexts(), ["Open item zqx-open"]);
    assert.equal(await projectCount(), 1);

    res = await apiPost("/api/records", {
      kind: "note", text: "Private item zqx-private", projectId: work, confidential: true,
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await recentTexts(), ["Open item zqx-open"]);
    assert.equal(await projectCount(), 1);

    res = await apiPost("/api/records", { kind: "note", text: "Undo item zqx-undo", projectId: work });
    assert.equal(res.status, 201);
    const undoId = (await res.json()).item.id as number;
    assert.ok((await recentTexts()).includes("Undo item zqx-undo"));
    assert.equal(await projectCount(), 2);
    res = await apiPost(`/api/records/${undoId}/undo`, {});
    assert.equal(res.status, 200);
    assert.equal((await res.json()).undone, true);
    assert.ok(!(await recentTexts()).includes("Undo item zqx-undo"));
    assert.equal(await projectCount(), 1);

    res = await apiPost("/api/records", { kind: "note", text: "Wrong wording zqx-old", projectId: work });
    assert.equal(res.status, 201);
    const oldId = (await res.json()).item.id as number;
    assert.ok((await recentTexts()).includes("Wrong wording zqx-old"));
    assert.equal(await projectCount(), 2);
    res = await apiPost(`/api/records/${oldId}/replace`, { text: "Right wording zqx-new" });
    assert.equal(res.status, 201);
    const afterCorrect = await recentTexts();
    assert.ok(afterCorrect.includes("Right wording zqx-new"));
    assert.ok(!afterCorrect.includes("Wrong wording zqx-old"));
    assert.equal(await projectCount(), 2);
    assert.ok(openId > 0);
  });
});

test("a body of exactly the size limit is read and one byte over is refused", async () => {
  await withServer(ON, async ({ url }) => {
    const p = modernParts("tools/list");
    const obj: any = { ...p.body, params: { ...p.body.params, pad: "" } };
    const limit = 64 * 1024;
    const padLength = limit - Buffer.byteLength(JSON.stringify(obj));
    obj.params.pad = "x".repeat(padLength);
    const exact = JSON.stringify(obj);
    assert.equal(Buffer.byteLength(exact), limit);
    const atLimit = await post(url, exact, p.headers);
    assert.equal(atLimit.status, 200);
    assert.equal(atLimit.body.result.tools.length, 4);

    obj.params.pad = "x".repeat(padLength + 1);
    const over = JSON.stringify(obj);
    assert.equal(Buffer.byteLength(over), limit + 1);
    const tooBig = await post(url, over, p.headers);
    assert.equal(tooBig.status, 413);
    assert.match(tooBig.text, /too large/);
  });
});

test("200 calls at once are all answered and the minute's limit holds", async () => {
  await withServer(ON, async ({ url, at }) => {
    at("2026-12-24T09:00:05.000Z");
    const replies = await Promise.all(
      Array.from({ length: 200 }, (_, i) => modern(url, "tools/list", {}, i + 1)),
    );
    const counts = new Map<number, number>();
    for (const reply of replies) counts.set(reply.status, (counts.get(reply.status) ?? 0) + 1);
    assert.deepEqual([...counts.keys()].sort((a, b) => a - b), [200, 429]);
    assert.equal(counts.get(200), 60);
    assert.equal(counts.get(429), 140);
    for (const reply of replies) {
      if (reply.status === 429) {
        assert.equal((reply.headers as Headers).get("retry-after"), "60");
      }
    }
    at("2026-12-24T09:01:05.000Z");
    assert.equal((await modern(url, "tools/list", {}, 999)).status, 200);
  });
});

test("a _meta of 1,000 keys is still a valid request", async () => {
  await withServer(ON, async ({ url }) => {
    const meta: Record<string, unknown> = { [VERSION_KEY]: V };
    for (let i = 0; i < 999; i += 1) meta[`field${i}`] = i;
    assert.equal(Object.keys(meta).length, 1000);
    const body = {
      jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta },
    };
    const reply = await post(url, body, { "MCP-Protocol-Version": V, "Mcp-Method": "tools/list" });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.result.tools.length, 4);
  });
});

test("ids of 0, a negative, a fraction and a very long string are answered without a crash", async () => {
  await withServer(ON, async ({ url }) => {
    const ids: (number | string)[] = [0, -7, 1.5, "x".repeat(10_000)];
    for (const id of ids) {
      const p = modernParts("server/discover", {}, id);
      const reply = await post(url, p.body, p.headers);
      const label = typeof id === "string" ? `long string ${id.length}` : String(id);
      assert.equal(reply.status, 200, label);
      assert.deepEqual(reply.body.id, id, label);
      assert.equal(reply.body.result.resultType, "complete", label);
    }
  });
});
