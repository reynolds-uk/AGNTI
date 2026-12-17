import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Dispatch, DispatchError } from "../src/jobs/dispatch.ts";

const tkn = "agk_" + "x".repeat(32);
const jobId = "job-123";
const instruction = "please look at the failing test";

interface SeenRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function startHelper(
  respond: (seen: SeenRequest, res: http.ServerResponse) => void,
): Promise<{ baseUrl: string; requests: SeenRequest[]; close: () => Promise<void> }> {
  const requests: SeenRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const seen: SeenRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      requests.push(seen);
      respond(seen, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        requests,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

test("redirect sends POST with path and body, and 202 resolves", async (t) => {
  const helper = await startHelper((_seen, res) => {
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end();
  });
  t.after(() => helper.close());

  const dispatch = new Dispatch({ baseUrl: helper.baseUrl, token: tkn });
  await dispatch.redirect(jobId, instruction);

  assert.equal(helper.requests.length, 1);
  const seen = helper.requests[0];
  assert.equal(seen.method, "POST");
  assert.equal(seen.url, `/v1/jobs/${jobId}/redirect`);
  assert.equal(seen.headers.authorization, `Bearer ${tkn}`);
  assert.deepEqual(JSON.parse(seen.body), { text: instruction });
});

test("redirect rejects 409 and 501 as rejected with the server's words", async (t) => {
  const replies: Array<{ status: number; error: string }> = [
    { status: 409, error: "job is not running" },
    { status: 501, error: "redirect is not supported" },
  ];
  let index = 0;
  const helper = await startHelper((_seen, res) => {
    const reply = replies[index++];
    res.writeHead(reply.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: reply.error }));
  });
  t.after(() => helper.close());

  const dispatch = new Dispatch({ baseUrl: helper.baseUrl, token: tkn });
  for (const reply of replies) {
    await assert.rejects(
      dispatch.redirect(jobId, instruction),
      (err: unknown) => {
        assert.ok(err instanceof DispatchError);
        assert.equal(err.kind, "rejected");
        assert.ok(err.message.includes(reply.error));
        assert.ok(!err.message.includes(instruction));
        return true;
      },
    );
  }
});

test("redirect text is never in an error message", async (t) => {
  const helper = await startHelper((_seen, res) => {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "no such job" }));
  });
  t.after(() => helper.close());

  const dispatch = new Dispatch({ baseUrl: helper.baseUrl, token: tkn });
  await assert.rejects(
    dispatch.redirect(jobId, instruction),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(!err.message.includes(instruction));
      return true;
    },
  );
});
