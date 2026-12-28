import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { checkChat } from "../src/chat/check.ts";
import { ERROR_WORDS } from "../src/chat/events.ts";
import { ModelError } from "../src/model/client.ts";

type Handler = (req: any, res: any) => void | Promise<void>;

async function listen(handler: Handler) {
  const sockets = new Set<any>();
  const server = createServer(handler);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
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

function answerWith(answer: string): Handler {
  return (req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  };
}

async function answerServer(answer = "ready") {
  return listen(answerWith(answer));
}

async function run(
  env: Record<string, string | undefined>,
  now?: () => number,
): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await checkChat(env, (line) => lines.push(line), now);
  return { code, lines };
}

async function closedPortUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return `http://127.0.0.1:${port}`;
}

test("an empty environment says chat is off with a plain line", async () => {
  const result = await run({});
  assert.equal(result.code, 1);
  assert.deepEqual(result.lines, [`chat: off: ${ERROR_WORDS.off}`]);
});

// Fault: a hostile environment getter that threw a value with no text made the catch's String call throw a TypeError; it now writes a plain off line.
test("missing, null and wrong-shaped environments give chat off and 1 without throwing", async () => {
  const throwingEnv = {};
  Object.defineProperty(throwingEnv, "AGNTI_MODEL", {
    get() {
      throw Object.create(null);
    },
  });
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const cases: unknown[] = [
    undefined,
    null,
    42,
    true,
    "AGNTI_MODEL=fake-model",
    [],
    [["AGNTI_MODEL", "fake-model"]],
    () => "fake-model",
    Object.create(null),
    new Proxy({}, { get() { throw new Error("env read failed"); } }),
    revoked.proxy,
    throwingEnv,
  ];
  for (let i = 0; i < cases.length; i += 1) {
    const result = await run(cases[i] as Record<string, string | undefined>);
    assert.equal(result.code, 1, `case ${i}`);
    assert.equal(result.lines.length, 1, `case ${i}`);
    assert.ok(result.lines[0].startsWith("chat: off:"), result.lines[0]);
  }
});

test("wrong-typed environment fields give chat off with a plain error", async () => {
  const cases: Record<string, unknown>[] = [
    { AGNTI_MODEL: 42 },
    { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: true },
    { AGNTI_MODEL: "fake-model", AGNTI_MODEL_TIMEOUT_MS: 1000 },
    { AGNTI_MODEL: "fake-model", AGNTI_MODEL_MAX_TOKENS: {} },
    { AGNTI_MODEL: "fake-model", AGNTI_CONTEXT_WORDS: [] },
  ];
  for (const env of cases) {
    const result = await run(env as Record<string, string | undefined>);
    assert.equal(result.code, 1);
    assert.equal(result.lines.length, 1);
    assert.ok(result.lines[0].startsWith("chat: off:"), result.lines[0]);
  }
});

test("blank model names and an address without a model keep chat off", async () => {
  for (const env of [
    { AGNTI_MODEL: "" },
    { AGNTI_MODEL: "   \t" },
    { AGNTI_MODEL_URL: "http://localhost:11434" },
  ]) {
    const result = await run(env);
    assert.equal(result.code, 1);
    assert.deepEqual(result.lines, [`chat: off: ${ERROR_WORDS.off}`]);
  }
});

test("the largest allowed settings are accepted and one past each is refused", async () => {
  const fake = await answerServer();
  try {
    const atLimit = await run({
      AGNTI_MODEL: "edge-model",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_TIMEOUT_MS: "300000",
      AGNTI_MODEL_MAX_TOKENS: "4000",
      AGNTI_CONTEXT_WORDS: "3000",
    });
    assert.equal(atLimit.code, 0);
    assert.match(atLimit.lines[0], /^chat: on, model edge-model, answered in \d+ ms$/);
    for (const [key, value] of [
      ["AGNTI_MODEL_TIMEOUT_MS", "300001"],
      ["AGNTI_MODEL_MAX_TOKENS", "4001"],
      ["AGNTI_CONTEXT_WORDS", "3001"],
    ] as const) {
      const result = await run({
        AGNTI_MODEL: "edge-model",
        AGNTI_MODEL_URL: fake.url,
        [key]: value,
      });
      assert.equal(result.code, 1, key);
      assert.equal(result.lines.length, 1, key);
      assert.ok(result.lines[0].startsWith("chat: off:"), result.lines[0]);
      assert.ok(result.lines[0].includes(key), result.lines[0]);
    }
  } finally {
    await fake.close();
  }
});

test("a good answer gives 0, uses the injected clock and never prints the answer or address", async () => {
  const answer = 'Answer "with quotes" 😀 日本語 Привет';
  const fake = await answerServer(answer);
  try {
    let calls = 0;
    const now = () => {
      calls += 1;
      return calls === 1 ? 1000 : 1234;
    };
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      now,
    );
    assert.equal(result.code, 0);
    assert.deepEqual(result.lines, ["chat: on, model fake-model, answered in 234 ms"]);
    assert.equal(calls, 2);
    assert.ok(!result.lines[0].includes(answer));
    assert.ok(!result.lines[0].includes(fake.url));
  } finally {
    await fake.close();
  }
});

test("a model name with quotes, emoji and non-English letters is printed exactly on one line", async () => {
  const model = 'café 😀 "quoted" 日本語';
  const fake = await answerServer();
  try {
    const result = await run(
      { AGNTI_MODEL: model, AGNTI_MODEL_URL: fake.url },
      () => 5000,
    );
    assert.equal(result.code, 0);
    assert.deepEqual(result.lines, [`chat: on, model ${model}, answered in 0 ms`]);
  } finally {
    await fake.close();
  }
});

test("names such as toString, constructor and __proto__ as keys or model names do not confuse the check", async () => {
  const fake = await answerServer();
  try {
    for (const model of ["toString", "constructor", "__proto__"]) {
      const env = Object.create(null) as Record<string, string | undefined>;
      env.AGNTI_MODEL = model;
      env.AGNTI_MODEL_URL = fake.url;
      env.toString = null as unknown as string;
      env.__proto__ = "not a model" as unknown as string;
      const result = await run(env, () => 100);
      assert.equal(result.code, 0, model);
      assert.deepEqual(result.lines, [`chat: on, model ${model}, answered in 0 ms`]);
    }
    assert.equal(({} as Record<string, unknown>).AGNTI_MODEL, undefined);
    assert.equal(({} as Record<string, unknown>).__proto__, Object.prototype);
  } finally {
    await fake.close();
  }
});

test("repeated calls with the same input give the same code and line", async () => {
  const fake = await answerServer();
  try {
    const env = { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url };
    const first = await run(env, () => 2500);
    const second = await run(env, () => 2500);
    assert.deepEqual(first, second);
    assert.equal(first.code, 0);
    assert.deepEqual(first.lines, ["chat: on, model fake-model, answered in 0 ms"]);
  } finally {
    await fake.close();
  }
});

test("an answer with no claims is accepted and not judged", async () => {
  const answer = "A plain answer with no notes and no claims.";
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes(answer));
  } finally {
    await fake.close();
  }
});

test("an answer with no citation is accepted and not judged", async () => {
  const answer = "This sentence cites nothing at all.";
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes(answer));
  } finally {
    await fake.close();
  }
});

test("an answer whose claim cites a note that says the opposite is accepted, not judged", async () => {
  const answer = "The note says cedar, but the wall is stone [1].";
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes("stone"));
  } finally {
    await fake.close();
  }
});

test("an answer in another language is accepted and not printed", async () => {
  const answer = "日本語の答えです。Привет — café 😀";
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes("日本語"));
  } finally {
    await fake.close();
  }
});

test("an answer with two hundred claims is accepted and not printed", async () => {
  const answer = Array.from({ length: 200 }, (_, i) => `Claim ${i + 1} [${i + 1}].`).join(" ");
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes("Claim 1"));
  } finally {
    await fake.close();
  }
});

test("an answer about a note undone while it was being written is accepted, not judged", async () => {
  const answer = "That note was undone after I began, but I still cite it [1].";
  const fake = await answerServer(answer);
  try {
    const result = await run(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => 100,
    );
    assert.equal(result.code, 0);
    assert.equal(result.lines.length, 1);
    assert.ok(!result.lines[0].includes("undone"));
  } finally {
    await fake.close();
  }
});

test("a server that answers 500 gives the plain refused words and hides its body", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("private internal details");
  });
  try {
    const result = await run({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
    assert.equal(result.code, 1);
    assert.deepEqual(result.lines, [`chat: the model did not answer: ${ERROR_WORDS.refused}`]);
    assert.ok(!result.lines[0].includes("private internal details"));
  } finally {
    await fake.close();
  }
});

test("a reply that is not JSON gives the plain bad-reply words", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("not json at all");
  });
  try {
    const result = await run({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
    assert.equal(result.code, 1);
    assert.deepEqual(result.lines, [
      `chat: the model did not answer: ${ERROR_WORDS["bad-reply"]}`,
    ]);
  } finally {
    await fake.close();
  }
});

test("a reply with wrong shapes or missing fields gives the plain bad-reply words", async () => {
  const bodies = [
    "null",
    "[]",
    "{}",
    JSON.stringify({ choices: [] }),
    JSON.stringify({ choices: [{}] }),
    JSON.stringify({ choices: [{ message: {} }] }),
    JSON.stringify({ choices: [{ message: { content: 42 } }] }),
    JSON.stringify({ choices: [{ message: null }] }),
  ];
  let next = 0;
  const fake = await listen((req, res) => {
    req.resume();
    const body = bodies[next] ?? bodies[bodies.length - 1];
    next += 1;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  });
  try {
    for (let i = 0; i < bodies.length; i += 1) {
      const result = await run({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
      assert.equal(result.code, 1, bodies[i]);
      assert.deepEqual(result.lines, [
        `chat: the model did not answer: ${ERROR_WORDS["bad-reply"]}`,
      ]);
    }
  } finally {
    await fake.close();
  }
});

test("a model that does not answer within the allowed time gives the plain timeout words", async () => {
  const fake = await listen((req, _res) => {
    req.resume();
  });
  try {
    const result = await run({
      AGNTI_MODEL: "fake-model",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_TIMEOUT_MS: "1000",
    });
    assert.equal(result.code, 1);
    assert.equal(result.lines.length, 1);
    assert.ok(result.lines[0].includes(ERROR_WORDS.timeout), result.lines[0]);
  } finally {
    await fake.close();
  }
});

test("a model address with nothing listening gives the plain unreachable words", async () => {
  const url = await closedPortUrl();
  const result = await run({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: url });
  assert.equal(result.code, 1);
  assert.deepEqual(result.lines, [
    `chat: the model did not answer: ${ERROR_WORDS.unreachable}`,
  ]);
});

test("a ModelError kind outside the plain words falls back to its own message safely", async () => {
  const realFetch = globalThis.fetch;
  try {
    for (const kind of ["toString", "constructor", "__proto__", "other-kind"]) {
      (globalThis as unknown as { fetch: typeof fetch }).fetch = async () => {
        throw new ModelError(kind as never, `plain reason for ${kind}`);
      };
      const result = await run({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: "http://127.0.0.1:1" });
      assert.equal(result.code, 1, kind);
      assert.deepEqual(result.lines, [
        `chat: the model did not answer: plain reason for ${kind}`,
      ]);
    }
  } finally {
    (globalThis as unknown as { fetch: typeof fetch }).fetch = realFetch;
  }
});

// Fault: a clock that threw or returned a wrong type rejected the check or printed NaN/Infinity ms; it now reads safely and gives 0 ms.
test("a clock that throws or returns a wrong type never breaks the check", async () => {
  const fake = await answerServer();
  try {
    const env = { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url };
    const clocks: (() => number)[] = [
      () => {
        throw new Error("clock failed");
      },
      () => {
        throw Object.create(null);
      },
      () => NaN,
      () => Infinity,
      () => -Infinity,
      () => Symbol("t") as unknown as number,
      () => 1n as unknown as number,
      () => ({ valueOf() { throw new Error("no clock"); } }) as unknown as number,
      () => "1000" as unknown as number,
    ];
    for (const clock of clocks) {
      const result = await run(env, clock);
      assert.equal(result.code, 0);
      assert.deepEqual(result.lines, ["chat: on, model fake-model, answered in 0 ms"]);
    }
  } finally {
    await fake.close();
  }
});

// Fault: a backwards or overflowing clock printed a negative or non-finite elapsed time; it now gives a whole non-negative number of ms.
test("a backwards, fractional or overflowing clock gives a whole non-negative time", async () => {
  const fake = await answerServer();
  try {
    const env = { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url };
    const backwards = (() => {
      let calls = 0;
      return () => (calls++ === 0 ? 5000 : 1000);
    })();
    const fractional = (() => {
      let calls = 0;
      return () => (calls++ === 0 ? 1000.75 : 1005.75);
    })();
    const overflowing = (() => {
      let calls = 0;
      return () => (calls++ === 0 ? -Number.MAX_VALUE : Number.MAX_VALUE);
    })();
    for (const [clock, expected] of [
      [backwards, "0 ms"],
      [fractional, "5 ms"],
      [overflowing, "0 ms"],
    ] as const) {
      const result = await run(env, clock);
      assert.equal(result.code, 0);
      assert.deepEqual(result.lines, [
        `chat: on, model fake-model, answered in ${expected}`,
      ]);
    }
  } finally {
    await fake.close();
  }
});

// Fault: a writer that threw made the check reject instead of returning its plain code; it now returns the code.
test("a write callback that throws still returns the check's plain code instead of rejecting", async () => {
  const fake = await answerServer();
  try {
    const off = await checkChat({}, () => {
      throw new Error("writer failed");
    });
    assert.equal(off, 1);
    const on = await checkChat(
      { AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url },
      () => {
        throw new Error("writer failed");
      },
      () => 100,
    );
    assert.equal(on, 0);
  } finally {
    await fake.close();
  }
});
