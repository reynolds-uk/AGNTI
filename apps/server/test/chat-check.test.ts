import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { checkChat } from "../src/chat/check.ts";

async function listen(handler: (req: any, res: any) => void | Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
}

test("a good answer gives 0 and one line that does not hold the answer", async () => {
  const answer = "UNIQUE-ANSWER-TEXT-9271";
  const fake = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  });
  try {
    const lines: string[] = [];
    const code = await checkChat(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      (line) => lines.push(line),
    );
    assert.equal(code, 0);
    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith("chat: on, model fake-model, answered in"), lines[0]);
    assert.ok(!lines[0].includes(answer));
    assert.ok(!lines[0].includes(fake.url));
  } finally {
    await fake.close();
  }
});

test("no AGNTI_MODEL gives 1 and chat is off", async () => {
  const lines: string[] = [];
  const code = await checkChat({}, (line) => lines.push(line));
  assert.equal(code, 1);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].startsWith("chat: off:"));
});

test("an address that is not this machine gives 1", async () => {
  const lines: string[] = [];
  const code = await checkChat(
    { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: "http://example.com:11434" },
    (line) => lines.push(line),
  );
  assert.equal(code, 1);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].startsWith("chat: off:"));
  assert.ok(lines[0].includes("must point at this machine"));
});

test("a server that answers 500 gives 1", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("private internal details");
  });
  try {
    const lines: string[] = [];
    const code = await checkChat(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      (line) => lines.push(line),
    );
    assert.equal(code, 1);
    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith("chat: the model did not answer:"));
  } finally {
    await fake.close();
  }
});
