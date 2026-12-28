// T88-01: the parts behind POST /mcp, each on its own: the messages and the tools.
import test from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { handleMcp, decodeHeaderValue, MCP_SUPPORTED } from "../src/mcp/protocol.ts";
import { MCP_TOOLS, cleanWords, runTool } from "../src/mcp/tools.ts";

const V = "2026-07-28";
const META = { "io.modelcontextprotocol/protocolVersion": V };

function record(): { store: RecordStore; work: number; kept: number; secret: number } {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-12-24T09:00:00.000Z" });
  const work = store.addProject("Building firm", "work");
  const source = store.addSource({ kind: "conversation", title: "Site visit notes" });
  const kept = store.save({ kind: "decision", text: "Accept the roof quote.", origin: "said", sourceId: source, projectId: work }).id;
  const secret = store.save({ kind: "note", text: "The margin is zqx-hidden.", origin: "said", sourceId: source, projectId: work, confidential: true }).id;
  return { store, work, kept, secret };
}

function ask(store: RecordStore, method: string, params: Record<string, unknown> = {}, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { "mcp-protocol-version": V, "mcp-method": method, ...extra };
  if (method === "tools/call" && !("mcp-name" in extra)) headers["mcp-name"] = String(params.name);
  let reads = 0;
  const reply = handleMcp(
    { headers, body: { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } } },
    { store, offers: "work", version: "test", onRead: () => { reads += 1; } },
  );
  return { reply, reads: () => reads };
}

test("the messages: discover, list and call answer in the 2026-07-28 shape", () => {
  const { store, kept } = record();
  try {
    const discover = ask(store, "server/discover").reply;
    assert.equal(discover.status, 200);
    assert.deepEqual((discover.body as any).result.supportedVersions, MCP_SUPPORTED);
    const list = ask(store, "tools/list").reply;
    assert.deepEqual((list.body as any).result.tools.map((t: any) => t.name), MCP_TOOLS.map((t) => t.name));
    const called = ask(store, "tools/call", { name: "read_item", arguments: { id: kept } });
    const result = (called.reply.body as any).result;
    assert.equal(result.resultType, "complete");
    assert.equal(result.isError, false);
    assert.match(result.content[0].text, /Accept the roof quote/);
    assert.equal(called.reads(), 1);
  } finally {
    store.close();
  }
});

test("the messages: a wrong shape, a wrong header and a wrong version are each refused by their own code", () => {
  const { store } = record();
  try {
    const ctx = { store, offers: "work" as const, version: "test" };
    assert.equal((handleMcp({ headers: {}, body: undefined }, ctx).body as any).error.code, -32600);
    assert.equal((handleMcp({ headers: {}, body: [] }, ctx).body as any).error.code, -32600);
    assert.equal((handleMcp({ headers: {}, body: { jsonrpc: "1.0", id: 1, method: "tools/list" } }, ctx).body as any).error.code, -32600);
    assert.equal((handleMcp({ headers: {}, body: { jsonrpc: "2.0", id: {}, method: "tools/list" } }, ctx).body as any).error.code, -32600);
    const mismatch = ask(store, "tools/list", {}, { "mcp-method": "tools/call" }).reply;
    assert.equal(mismatch.status, 400);
    assert.equal((mismatch.body as any).error.code, -32020);
    const version = handleMcp(
      { headers: { "mcp-protocol-version": "2030-01-01", "mcp-method": "tools/list" },
        body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } } },
      ctx,
    );
    assert.equal((version.body as any).error.code, -32022);
    assert.deepEqual((version.body as any).error.data.supported, MCP_SUPPORTED);
    const none = ask(store, "resources/read").reply;
    assert.equal(none.status, 404);
    assert.equal((none.body as any).error.code, -32601);
    const note = handleMcp(
      { headers: { "mcp-protocol-version": V, "mcp-method": "notifications/anything" },
        body: { jsonrpc: "2.0", method: "notifications/anything", params: { _meta: META } } },
      ctx,
    );
    assert.deepEqual(note, { status: 202, body: null });
  } finally {
    store.close();
  }
});

test("the messages: an older app that opens with initialize is served without a session", () => {
  const { store } = record();
  try {
    const ctx = { store, offers: "work" as const, version: "test" };
    const init = handleMcp({ headers: {}, body: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } } }, ctx);
    assert.equal((init.body as any).result.protocolVersion, "2025-06-18");
    const list = handleMcp({ headers: { "mcp-protocol-version": "2025-06-18" }, body: { jsonrpc: "2.0", id: 2, method: "tools/list" } }, ctx);
    assert.equal((list.body as any).result.tools.length, MCP_TOOLS.length);
    assert.equal("resultType" in (list.body as any).result, false);
  } finally {
    store.close();
  }
});

test("the tools: a confidential item is not offered, and asking for it says what a missing one says", () => {
  const { store, secret, work } = record();
  try {
    for (const offers of ["work", "personal", "all"] as const) {
      const read = runTool(store, offers, "read_item", { id: secret });
      const missing = runTool(store, offers, "read_item", { id: 987654 });
      assert.deepEqual(read, missing);
      assert.deepEqual(read, { kind: "result", text: "no such item", structured: { error: "no such item" }, isError: true });
      const found = runTool(store, offers, "search_record", { query: "margin" });
      assert.doesNotMatch(JSON.stringify(found), /zqx-hidden/);
    }
    assert.deepEqual(runTool(store, "work", "write_item", {}), { kind: "unknown" });
    assert.deepEqual(runTool(store, "work", 7, {}), { kind: "unknown" });
    const listed = runTool(store, "work", "list_projects", undefined);
    assert.deepEqual((listed as any).structured, { projects: [{ id: work, name: "Building firm", kind: "Work", items: 1 }] });
  } finally {
    store.close();
  }
});

test("the tools: words handed to another program are bounded and plain", () => {
  assert.equal(cleanWords("a\u0000b\u0007c\u001bd\u007fe"), "abcde");
  assert.equal(cleanWords("line one\nline two\ttabbed"), "line one\nline two\ttabbed");
  assert.equal(cleanWords("x".repeat(3000)).length, 2000);
  assert.equal(cleanWords(42), "");
  assert.equal(decodeHeaderValue("read_item"), "read_item");
  assert.equal(decodeHeaderValue(`=?base64?${Buffer.from("read_item").toString("base64")}?=`), "read_item");
});
