// The plans AGNTI knows: what each gives, its own rules kept, and no favourite among the companies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMPANIES } from "../src/ais/adapters/companies.ts";
import { AiStore } from "../src/ais/store.ts";
import { Meter } from "../src/ais/meter.ts";
import { aiRoute, aisView } from "../src/ais/routes.ts";
import type { AiDeps } from "../src/ais/routes.ts";
import { chooseAnswerer, howPaid } from "../src/ais/answerer.ts";

const PLANS = COMPANIES.filter((c) => c.plan !== undefined);
/** One that offers more models at its address than are in it. */
const PASS = PLANS.find((c) => c.plan!.only !== undefined)!;

function kit(list: unknown = { data: [{ id: "zai/glm-5.3" }, { id: "somebody/dear-one" }] }, status = 200) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-plans-"));
  const store = new AiStore(dir), asked: string[] = [];
  const d = { store, meter: new Meter(dir, () => new Date(2026, 11, 30), () => 0, () => false), door: { look: async () => ({ state: "not-set-up" }) }, now: () => "2026-12-30T10:00:00Z", ownModel: () => ({ settings: null, offReason: "" }),
    fetchFn: (async (url: string) => { asked.push(String(url)); return new Response(JSON.stringify(list), { status }); }) as typeof fetch } as unknown as AiDeps;
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => aiRoute(d, method, path, async () => body) as Promise<{ status: number; body: any }>;
  return { store, d, asked, call };
}

test("the companies stand in the order of the alphabet, and every plan says what it gives, its rules and the day it was read", () => {
  const names = COMPANIES.map((c) => c.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")));
  assert.equal(new Set(COMPANIES.map((c) => c.id)).size, COMPANIES.length);
  assert.equal(PLANS.length, 6);
  for (const c of PLANS) {
    const p = c.plan!;
    assert.ok(p.costs !== "" && p.gives !== "" && p.models !== "" && /^\d{4}-\d{2}-\d{2}$/.test(p.read) && p.page.startsWith("https://"), c.id);
    // One that may be used from here has an address and says how its key can't cost more; one that may not has neither.
    assert.equal(p.not === undefined, c.root !== "" && p.key !== "", c.id);
  }
});

test("a plan whose own rules leave AGNTI out can't be added, and nothing is sent to it", async () => {
  const k = kit();
  for (const c of PLANS.filter((p) => p.plan!.not !== undefined)) {
    const r = await k.call("POST", "/api/ais", { company: c.id, key: "abc", agreed: true });
    assert.deepEqual([r.status, r.body.error], [409, c.plan!.not]);
  }
  assert.deepEqual(k.asked, []);
});

test("a plan is added when its key can't cost more, offers only its own models, and asks for no price", async () => {
  const k = kit();
  const no = await k.call("POST", "/api/ais", { company: PASS.id, key: "abc" });
  assert.match(no.body.error, /turn on/);
  assert.deepEqual(k.asked, []);
  const made = await k.call("POST", "/api/ais", { company: PASS.id, key: "abc", agreed: true });
  assert.deepEqual([made.status, made.body.models], [201, ["zai/glm-5.3"]]);
  const id = made.body.id;
  assert.match((await k.call("PUT", `/api/ais/${id}`, { model: "somebody/dear-one" })).body.error, /not in this plan/);
  assert.equal((await k.call("PUT", `/api/ais/${id}`, { model: "zai/glm-5.3" })).status, 200);
  const ai = (await aisView(k.d)).ais.find((a) => a.id === id)!;
  assert.deepEqual([ai.state, ai.billed, "price" in ai], ["untried", "plan", false]);
  assert.equal(await howPaid(k.d.door, id, k.store), "nothing more");
  assert.equal(chooseAnswerer(k.store, k.d.door, k.d.meter, null, "", id).ok, true);
  const other = chooseAnswerer(k.store, k.d.door, k.d.meter, null, "", id, "zai/glm-5.4");
  assert.equal(other.ok && other.answerer.model, "zai/glm-5.4");
  // Wherever the model comes from, one that is not in the plan would be billed.
  const outside = chooseAnswerer(k.store, k.d.door, k.d.meter, null, "", id, "somebody/dear-one");
  assert.match(outside.ok ? "" : outside.reason, /not in your .* plan/);
  // A new key is made the same way as the first.
  assert.match((await k.call("PUT", `/api/ais/${id}`, { key: "def" })).body.error, /Say first/);
});

test("the models of a plan are known where its company gives no list, and one paid by use keeps to the model with a price", async () => {
  const k = kit({}, 404);
  const made = await k.call("POST", "/api/ais", { company: PASS.id, key: "abc", agreed: true });
  assert.equal(made.body.models.length, 9);
  const use = (await k.call("POST", "/api/ais", { company: "kilo", key: "abc" })).body.id;
  await k.call("PUT", `/api/ais/${use}`, { model: "one" });
  await k.call("PUT", `/api/ais/${use}`, { price: { in: 1, out: 2 } });
  assert.equal(chooseAnswerer(k.store, k.d.door, k.d.meter, null, "", use).ok, true);
  const no = chooseAnswerer(k.store, k.d.door, k.d.meter, null, "", use, "two");
  assert.match(no.ok ? "" : no.reason, /paid by use/);
});
