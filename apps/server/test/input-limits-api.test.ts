import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-input-limits-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the API refuses inputs past their limits and accepts inputs within them", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const call = (path: string, init: RequestInit = {}) =>
      fetch(`${s.url}${path}`, {
        ...init,
        headers: { ...H, ...((init.headers as Record<string, string>) ?? {}), Origin: s.url, cookie },
      });
    const refuse = async (path: string, init: RequestInit, error: string) => {
      const r = await call(path, init);
      assert.equal(r.status, 400);
      assert.deepEqual(await r.json(), { error });
    };

    await refuse(
      "/api/projects",
      { method: "POST", body: JSON.stringify({ name: "a".repeat(81) }) },
      "Name must be 1 to 80 characters",
    );
    const project = await call("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "a".repeat(80) }),
    });
    assert.equal(project.status, 201);
    const projectId = ((await project.json()) as { id: number }).id;

    await refuse(
      "/api/records",
      { method: "POST", body: JSON.stringify({ kind: "note", text: "a".repeat(20001) }) },
      "Text must be 1 to 20,000 characters",
    );
    await refuse(
      "/api/records",
      { method: "POST", body: JSON.stringify({ kind: "note", text: "a note", projectId: "abc" }) },
      "project must be a project number",
    );
    const record = await call("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind: "note", text: "a".repeat(20000) }),
    });
    assert.equal(record.status, 201);
    const withProject = await call("/api/records", {
      method: "POST",
      body: JSON.stringify({ kind: "note", text: "a note", projectId: String(projectId) }),
    });
    assert.equal(withProject.status, 201);

    await refuse(
      `/api/search?q=${"a".repeat(201)}`,
      { method: "GET" },
      "Search must be 200 characters or fewer",
    );
    await refuse("/api/search?project=abc", { method: "GET" }, "project must be a project number");
    assert.equal((await call(`/api/search?q=${"a".repeat(200)}`, { method: "GET" })).status, 200);
    assert.equal((await call(`/api/search?project=${projectId}`, { method: "GET" })).status, 200);

    await refuse(
      "/api/context?words=2001",
      { method: "GET" },
      "words must be a whole number from 50 to 2000",
    );
    assert.equal((await call("/api/context?words=50", { method: "GET" })).status, 200);
    assert.equal((await call("/api/context?words=2000", { method: "GET" })).status, 200);
  } finally {
    await s.close();
    t.done();
  }
});
