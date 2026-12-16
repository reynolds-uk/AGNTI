import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { Connection, RpcError } from "../src/acp/jsonrpc.ts";

function lineReader(stream: PassThrough): () => Promise<string> {
  let buffer = "";
  const lines: string[] = [];
  const waiters: Array<(line: string) => void> = [];
  stream.on("data", (chunk: Buffer | string) => {
    buffer += chunk.toString();
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      const waiter = waiters.shift();
      if (waiter) waiter(line);
      else lines.push(line);
      index = buffer.indexOf("\n");
    }
  });
  return () => {
    const line = lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    return new Promise<string>((resolve) => waiters.push(resolve));
  };
}

function setup(opts?: { timeoutMs?: number; maxLineBytes?: number }) {
  const toConnection = new PassThrough();
  const fromConnection = new PassThrough();
  const nextLine = lineReader(fromConnection);
  const connection = new Connection(toConnection, fromConnection, opts);
  return { toConnection, fromConnection, nextLine, connection };
}

function message(value: Record<string, unknown>): string {
  return JSON.stringify({ jsonrpc: "2.0", ...value }) + "\n";
}

test("sends a request and resolves with its response", async () => {
  const { toConnection, nextLine, connection } = setup();
  const pending = connection.request("initialize", { client: "test" });
  const sent = JSON.parse(await nextLine());
  assert.equal(sent.jsonrpc, "2.0");
  assert.equal(sent.id, 1);
  assert.equal(sent.method, "initialize");
  assert.deepEqual(sent.params, { client: "test" });

  toConnection.write(message({ id: 1, result: { ready: true } }));
  assert.deepEqual(await pending, { ready: true });
  connection.close();
});

test("rejects with RpcError on an error response", async () => {
  const { toConnection, nextLine, connection } = setup();
  const pending = connection.request("fail");
  const sent = JSON.parse(await nextLine());
  assert.equal(sent.id, 1);

  toConnection.write(
    message({ id: 1, error: { code: -32602, message: "bad params", data: { field: "x" } } }),
  );
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof RpcError);
    assert.equal(error.code, -32602);
    assert.equal(error.message, "bad params");
    assert.deepEqual(error.data, { field: "x" });
    return true;
  });
  connection.close();
});

test("answers a request from the other side with the handler result", async () => {
  const { toConnection, nextLine, connection } = setup();
  connection.onRequest("add", (params) => {
    const p = params as { a: number; b: number };
    return p.a + p.b;
  });

  toConnection.write(message({ id: 7, method: "add", params: { a: 2, b: 3 } }));
  const reply = JSON.parse(await nextLine());
  assert.equal(reply.jsonrpc, "2.0");
  assert.equal(reply.id, 7);
  assert.equal(reply.result, 5);
  connection.close();
});

test("an unknown method from the other side gets -32601", async () => {
  const { toConnection, nextLine, connection } = setup();
  toConnection.write(message({ id: 9, method: "missing" }));
  const reply = JSON.parse(await nextLine());
  assert.equal(reply.id, 9);
  assert.equal(reply.error.code, -32601);
  connection.close();
});

test("receives a notification and sends one", async () => {
  const { toConnection, nextLine, connection } = setup();
  const seen: Array<{ method: string; params: unknown }> = [];
  connection.onNotification((method, params) => {
    seen.push({ method, params });
  });

  toConnection.write(message({ method: "session/update", params: { text: "hi" } }));
  assert.deepEqual(seen, [{ method: "session/update", params: { text: "hi" } }]);

  connection.notify("cancel", { id: 3 });
  const sent = JSON.parse(await nextLine());
  assert.equal(sent.jsonrpc, "2.0");
  assert.equal(sent.method, "cancel");
  assert.deepEqual(sent.params, { id: 3 });
  assert.equal("id" in sent, false);
  connection.close();
});

test("a line split across two writes is handled", async () => {
  const { toConnection, nextLine, connection } = setup();
  const pending = connection.request("ping");
  const sent = JSON.parse(await nextLine());
  assert.equal(sent.id, 1);

  const line = message({ id: 1, result: "pong" });
  toConnection.write(line.slice(0, 10));
  toConnection.write(line.slice(10));
  assert.equal(await pending, "pong");
  connection.close();
});

test("a garbage line is ignored", async () => {
  const { toConnection, nextLine, connection } = setup();
  const pending = connection.request("ping");
  const sent = JSON.parse(await nextLine());
  assert.equal(sent.id, 1);

  toConnection.write("not json\n");
  toConnection.write("[1,2,3]\n");
  toConnection.write(JSON.stringify({ id: 1, result: "wrong" }) + "\n");
  toConnection.write(message({ id: 1, result: "pong" }));
  assert.equal(await pending, "pong");
  connection.close();
});

test("a request times out with -32000", async () => {
  const { connection } = setup({ timeoutMs: 20 });
  await assert.rejects(connection.request("slow"), (error: unknown) => {
    assert.ok(error instanceof RpcError);
    assert.equal(error.code, -32000);
    assert.equal(error.message, "timed out");
    return true;
  });
  connection.close();
});

test("input ending rejects pending requests with -32001", async () => {
  const { toConnection, nextLine, connection } = setup();
  const pending = connection.request("wait");
  await nextLine();
  toConnection.end();
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof RpcError);
    assert.equal(error.code, -32001);
    assert.equal(error.message, "connection closed");
    return true;
  });
  connection.close();
});

test("a line longer than maxLineBytes closes the connection", async () => {
  const { toConnection, connection } = setup({ maxLineBytes: 16 });
  const pending = connection.request("wait");
  toConnection.write("x".repeat(32));
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof RpcError);
    assert.equal(error.code, -32001);
    return true;
  });
  connection.close();
});
