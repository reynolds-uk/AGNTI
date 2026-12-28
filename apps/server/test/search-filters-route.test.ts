import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import {
  NO_FILTERS,
  applySearchFilters,
  kindChips,
  projectChips,
} from "../../web/src/search-filters-model.ts";
import type { Hit } from "../../web/src/api.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

interface Saved {
  item: { id: number; kind: string; projectId: number | null; text: string };
  undoUntil: string;
}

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

test("the search route narrows to a project and the kind chips count the words found", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-search-filters-route-"));
  const data = join(root, "data");
  let at = Date.parse("2026-12-25T09:00:00.000Z");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  t.after(async () => {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  });

  server = await startServer({
    dataDir: data,
    port: 0,
    now: () => new Date((at += 60_000)).toISOString(),
  });
  const cookie = await signIn(server.url, data);
  const call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${server!.url}${path}`, {
      ...init,
      headers: { ...H, Origin: server!.url, cookie, ...(init.headers as Record<string, string> | undefined) },
    });
    return { status: response.status, body: (await response.json()) as T };
  };

  const first = await call<{ id: number }>("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "Roof repair", life: "personal" }),
  });
  const second = await call<{ id: number }>("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "Kitchen refit", life: "work" }),
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const projects = [
    { id: first.body.id, name: "Roof repair" },
    { id: second.body.id, name: "Kitchen refit" },
  ];

  const saved = [
    { kind: "decision", text: "Use cedar cladding on the roof.", projectId: first.body.id },
    { kind: "note", text: "The roof gutter is copper.", projectId: first.body.id },
    { kind: "decision", text: "Paint the kitchen roof.", projectId: second.body.id },
    { kind: "commitment", text: "Clean the roof gutter before winter.", projectId: second.body.id },
  ];
  for (const entry of saved) {
    const response = await call<Saved>("/api/records", {
      method: "POST",
      body: JSON.stringify(entry),
    });
    assert.equal(response.status, 201, entry.text);
  }

  const all = await call<{ hits: Hit[] }>("/api/search?q=roof");
  assert.equal(all.status, 200);
  assert.equal(all.body.hits.length, 4);
  assert.deepEqual(
    kindChips(all.body.hits, NO_FILTERS).map((chip) => [chip.label, chip.count]),
    [["Notes", 1], ["Decisions", 2], ["Promises", 1], ["Sources", 0]],
  );

  const projectList = projectChips(all.body.hits, projects, NO_FILTERS);
  assert.deepEqual(projectList.map((project) => [project.name, project.count]), [
    ["Kitchen refit", 2],
    ["Roof repair", 2],
  ]);
  const decisions = applySearchFilters(all.body.hits, { kinds: ["decision"], projects: [] });
  assert.equal(decisions.length, 2);
  assert.ok(decisions.every((hit) => hit.item.kind === "decision"));

  const inRoof = await call<{ hits: Hit[] }>(
    `/api/search?q=roof&project=${first.body.id}`,
  );
  assert.equal(inRoof.status, 200);
  assert.equal(inRoof.body.hits.length, 2);
  assert.ok(inRoof.body.hits.every((hit) => hit.item.projectId === first.body.id));
  const roofDecisions = applySearchFilters(inRoof.body.hits, { kinds: ["decision"], projects: [] });
  assert.equal(roofDecisions.length, 1);
  assert.equal(roofDecisions[0].item.text, "Use cedar cladding on the roof.");

  const inKitchen = await call<{ hits: Hit[] }>(
    `/api/search?q=roof&project=${second.body.id}`,
  );
  assert.equal(inKitchen.status, 200);
  assert.equal(inKitchen.body.hits.length, 2);
  assert.ok(inKitchen.body.hits.every((hit) => hit.item.projectId === second.body.id));

  const unknown = await call<{ error: string }>("/api/search?q=roof&project=not-a-number");
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error, "project must be a project number");
});
