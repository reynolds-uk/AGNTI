import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { importPack } from "../src/packs/import.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the packs route lists signed-in pack summaries without item text", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-packs-api-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  try {
    assert.equal((await fetch(`${server.url}/api/packs`)).status, 401);

    const cookie = await signIn(server.url, data);
    const empty = await fetch(`${server.url}/api/packs`, { headers: { cookie } });
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { packs: [] });

    const itemText = "The workshop opens at nine.";
    importPack(server.store, {
      name: "Field Handbook",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "facts.md",
          fingerprint: "facts-v1",
          items: [
            { line: 1, kind: "fact", text: itemText },
            { line: 2, kind: "decision", text: "Use the side door." },
          ],
        },
      ],
    });

    const response = await fetch(`${server.url}/api/packs`, { headers: { cookie } });
    assert.equal(response.status, 200);
    const raw = await response.text();
    assert.equal(raw.includes(itemText), false);
    assert.equal(raw.includes("Use the side door."), false);
    const body = JSON.parse(raw) as {
      packs: { name: string; files: number; items: number; lastImported: string }[];
    };
    assert.equal(body.packs.length, 1);
    const { lastImported, ...summary } = body.packs[0];
    assert.deepEqual(summary, { name: "Field Handbook", files: 1, items: 2 });
    assert.equal(typeof lastImported, "string");
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
