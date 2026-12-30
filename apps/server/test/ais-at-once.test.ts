// Two requests about the list of AIs at the same moment: the later one finds the list as it is by then.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aiRoute } from "../src/ais/routes.ts";
import type { AiDeps } from "../src/ais/routes.ts";
import { AiStore, MAX_KEYED } from "../src/ais/store.ts";
import { Meter } from "../src/ais/meter.ts";
import type { DoorClient } from "../src/ais/door-client.ts";

const gate = () => { let open = (): void => {}; const shut = new Promise<void>((done) => { open = done; }); return { shut, open }; };
function kit() {
  const root = mkdtempSync(join(tmpdir(), "agnti-at-once-")), store = new AiStore(root), now = () => "2026-12-30T10:00:00.000Z";
  const box = { door: Promise.resolve(), list: Promise.resolve() };
  const deps: AiDeps = {
    store, meter: new Meter(root, () => new Date(now()), () => 0, () => true), now, ownModel: () => ({ settings: null, offReason: "off" }),
    door: { look: async () => { await box.door; return { state: "closed" }; } } as unknown as DoorClient,
    fetchFn: (async () => { await box.list; return new Response(JSON.stringify({ data: [{ id: "big" }] })); }) as typeof fetch,
  };
  const call = async (method: string, path: string, body: Record<string, unknown> = {}) => (await aiRoute(deps, method, path, async () => body))!;
  const add = (n: number) => call("POST", "/api/ais", { company: null, address: `https://ai${n}.example.com/v1`, name: `AI ${n}`, key: "a-key-of-mine" });
  return { store, box, call, add, end: () => rmSync(root, { recursive: true, force: true }) };
}

test("the last place is taken once, and the list can still be read afterwards", async () => {
  const k = kit();
  try {
    for (let n = 1; n < MAX_KEYED; n += 1) assert.equal((await k.add(n)).status, 201);
    const g = gate(); k.box.list = g.shut;
    const both = [k.add(98), k.add(99)];
    g.open();
    assert.deepEqual((await Promise.all(both)).map((r) => r.status).sort(), [201, 400]);
    assert.equal(k.store.get().keyed.length, MAX_KEYED);
  } finally { k.end(); }
});

test("an AI that is taken away while it is being chosen does not answer in Chat", async () => {
  const k = kit();
  try {
    const { id } = (await k.add(1)).body as { id: string };
    k.store.change((s) => { s.keyed[0]!.model = "big"; s.keyed[0]!.price = { in: 0, out: 0 }; });
    const g = gate(); k.box.door = g.shut;
    const choosing = k.call("PUT", "/api/ais/chat", { id });
    assert.equal((await k.call("DELETE", `/api/ais/${id}`)).status, 200);
    g.open();
    assert.equal((await choosing).status, 404);
    assert.equal(k.store.get().chat, "local");
  } finally { k.end(); }
});
