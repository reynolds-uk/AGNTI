import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Dispatch, DispatchError } from "../src/jobs/dispatch.ts";

// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);

type Seen = {
  method: string;
  url: string;
  headers: Record<string, unknown>;
  body: string;
};

async function listen(
  handler: (req: any, res: any, seen: Seen) => void | Promise<void>,
) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const seen: Seen = {
      method: req.method ?? "",
      url: req.url ?? "",
      headers: req.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    };
    await handler(req, res, seen);
  });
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

function dispatchError(kind: DispatchError["kind"]) {
  return (err: unknown) => {
    assert.ok(err instanceof DispatchError, `expected DispatchError, got ${String(err)}`);
    assert.equal(err.kind, kind);
    return true;
  };
}

test("each call sends the bearer token and speaks to the helper's door", async () => {
  const seen: Seen[] = [];
  const statusReply = {
    jobId: "job-1",
    state: "passed",
    lastStep: "checks passed",
    startedAt: "2026-12-16T10:00:00.000Z",
    endedAt: "2026-12-16T10:01:00.000Z",
  };
  const resultReply = {
    verdict: "passed",
    reasons: [],
    output: "All done.",
    pence: 42,
  };
  const fake = await listen((_req, res, request) => {
    seen.push(request);
    if (request.method === "POST" && request.url === "/v1/jobs") {
      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jobId: "job-1" }));
      return;
    }
    if (request.method === "GET" && request.url === "/v1/jobs/job-1") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(statusReply));
      return;
    }
    if (request.method === "POST" && request.url === "/v1/jobs/job-1/stop") {
      res.writeHead(202);
      res.end();
      return;
    }
    if (request.method === "GET" && request.url === "/v1/jobs/job-1/result") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(resultReply));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
    const manifest = { manifestVersion: 1, jobId: "job-1" };
    await dispatch.start(manifest, "Do the thing.");
    assert.deepEqual(await dispatch.status("job-1"), statusReply);
    assert.deepEqual(await dispatch.result("job-1"), resultReply);
    await dispatch.stop("job-1");

    assert.equal(seen.length, 4);
    for (const request of seen) {
      assert.equal(request.headers.authorization, `Bearer ${token}`);
    }
    assert.equal(seen[0].body, JSON.stringify({ manifest, prompt: "Do the thing." }));
    assert.equal(seen[0].headers["content-type"], "application/json");
    assert.deepEqual(
      seen.map((r) => `${r.method} ${r.url}`),
      [
        "POST /v1/jobs",
        "GET /v1/jobs/job-1",
        "GET /v1/jobs/job-1/result",
        "POST /v1/jobs/job-1/stop",
      ],
    );
  } finally {
    await fake.close();
  }
});

test("result returns null while the job is still running (409)", async () => {
  const fake = await listen((_req, res) => {
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "job is still running" }));
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
    assert.equal(await dispatch.result("job-1"), null);
  } finally {
    await fake.close();
  }
});

test("401 and 403 are refused", async () => {
  for (const code of [401, 403]) {
    const fake = await listen((_req, res) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "no" }));
    });
    try {
      const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
      await assert.rejects(
        dispatch.status("job-1"),
        (err: unknown) => {
          assert.ok(err instanceof DispatchError);
          assert.equal(err.kind, "refused");
          assert.match(err.message, new RegExp(String(code)));
          return true;
        },
      );
    } finally {
      await fake.close();
    }
  }
});

test("400 is rejected with the server's words", async () => {
  const fake = await listen((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: "the manifest is not valid",
        problems: ["jobId is missing", "budget is too small"],
      }),
    );
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
    await assert.rejects(
      dispatch.start({ manifestVersion: 1 }, "Do the thing."),
      (err: unknown) => {
        assert.ok(err instanceof DispatchError);
        assert.equal(err.kind, "rejected");
        assert.match(err.message, /the manifest is not valid/);
        assert.match(err.message, /jobId is missing/);
        assert.match(err.message, /budget is too small/);
        return true;
      },
    );
  } finally {
    await fake.close();
  }
});

test("a 409 on a call other than result is rejected", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "job has already stopped" }));
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
    await assert.rejects(
      dispatch.stop("job-1"),
      (err: unknown) => {
        assert.ok(err instanceof DispatchError);
        assert.equal(err.kind, "rejected");
        assert.match(err.message, /job has already stopped/);
        return true;
      },
    );
  } finally {
    await fake.close();
  }
});

test("a slow helper times out", async () => {
  const fake = await listen(() => {
    // Leave the reply open until the client gives up.
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 60 });
    await assert.rejects(dispatch.status("job-1"), dispatchError("timeout"));
  } finally {
    await fake.close();
  }
});

test("a closed port is unreachable", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.end();
  });
  const url = fake.url;
  await fake.close();
  const dispatch = new Dispatch({ baseUrl: url, token, timeoutMs: 2000 });
  await assert.rejects(dispatch.start({ manifestVersion: 1 }, "Do the thing."), dispatchError("unreachable"));
});

test("a bad reply is reported as bad-reply", async () => {
  const fake = await listen((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ state: "running" }));
  });
  try {
    const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 2000 });
    await assert.rejects(dispatch.status("job-1"), dispatchError("bad-reply"));
  } finally {
    await fake.close();
  }
});

test("a non-local http address is refused when constructed", () => {
  assert.throws(() => new Dispatch({ baseUrl: "http://example.test:8080", token }));
  assert.throws(() => new Dispatch({ baseUrl: "http://localhost.example.test:8080", token }));
  assert.throws(() => new Dispatch({ baseUrl: "ftp://example.test", token }));
  assert.doesNotThrow(() => new Dispatch({ baseUrl: "http://localhost:8080", token }));
  assert.doesNotThrow(() => new Dispatch({ baseUrl: "http://127.0.0.1:8080", token }));
  assert.doesNotThrow(() => new Dispatch({ baseUrl: "https://helper.example.test", token }));
});

test("the token never appears in an error message", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    if (req.url === "/v1/jobs/job-echo") {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `bad token ${token}`, problems: [`saw ${token}`] }));
      return;
    }
    if (req.url === "/v1/jobs/job-bad") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(`not json ${token}`);
      return;
    }
    if (req.url === "/v1/jobs/job-slow") {
      return;
    }
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `who are you ${token}` }));
  });
  const closed = await listen((req, res) => {
    req.resume();
    res.end();
  });
  const closedUrl = closed.url;
  await closed.close();
  const dispatch = new Dispatch({ baseUrl: fake.url, token, timeoutMs: 60 });
  const unreachable = new Dispatch({ baseUrl: closedUrl, token, timeoutMs: 2000 });
  const errors: DispatchError[] = [];
  const capture = async (run: () => Promise<unknown>) => {
    try {
      await run();
      assert.fail("expected a DispatchError");
    } catch (err) {
      assert.ok(err instanceof DispatchError, `expected DispatchError, got ${String(err)}`);
      errors.push(err);
    }
  };
  try {
    await capture(() => dispatch.status("job-1"));
    await capture(() => dispatch.status("job-echo"));
    await capture(() => dispatch.status("job-bad"));
    await capture(() => dispatch.status("job-slow"));
    await capture(() => unreachable.status("job-1"));
  } finally {
    await fake.close();
  }
  assert.ok(errors.length === 5);
  for (const err of errors) {
    assert.ok(!err.message.includes(token), `token left in: ${err.message}`);
    assert.ok(!String(err).includes(token), `token left in: ${String(err)}`);
  }
});
