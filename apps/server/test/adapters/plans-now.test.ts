// What is left of the plans, as Routes tells it, holds AGNTI back and never lets it do more; without Routes nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlansNow, plansRoute } from "../../src/ais/plans-now.ts";
import { UseBook } from "../../src/ais/use.ts";
import type { RoutesHere } from "../../src/ais/door-client.ts";
import { readRoutes } from "../../../../packages/shared/src/routes-now.ts";

const HOUR = 3_600_000;
const worker = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ program: "codex", name: "Codex", plan: "openai-chatgpt", plan_name: "ChatGPT Plus", can: "yes", why: "x", allowed: "yes", signed_in: "yes", company_says: "not_said", ...over });
const answer = (at: Date, workers: unknown[], more: Record<string, unknown> = {}) => ({ routes_now: 1, at: at.toISOString(), answer: "", job: {}, anyone: true, workers, note: "", ...more });
const GPT = { id: "tool:chatgpt", name: "ChatGPT", outside: true };

function kit(uses = false) {
  const box0 = { uses };
  const dir = mkdtempSync(join(tmpdir(), "agnti-plans-"));
  const box = { now: new Date(2026, 11, 31, 10), asked: [] as boolean[], here: null as RoutesHere | null, installs: 0 };
  const door = { routes: async (ask: boolean) => { box.asked.push(ask); return box.here === null ? null : ask ? box.here : { ...box.here, now: null }; }, installRoutes: async () => { box.installs++; return { ok: true as const }; } };
  const plans = new PlansNow(dir, door, () => box.now, () => box0.uses);
  const says = (workers: unknown[], more = {}): void => { box.here = { installed: true, installing: false, installWrong: null, now: readRoutes(answer(box.now, workers, more)), nowWrong: null }; };
  return { dir, box, door, plans, says, connect: () => { box0.uses = true; } };
}

test("without Routes nothing is asked, and no AI is held back by it", async () => {
  const k = kit(true);
  k.plans.set({ routes: false });
  k.says([worker({ left: 0.01, company_says: "no", can: "no" })]);
  await k.plans.fresh();
  assert.deepEqual(k.box.asked, []);
  assert.deepEqual(k.plans.may(GPT), { ok: true });
  const v = await k.plans.view();
  assert.deepEqual([v.routes.on, v.routes.installed, v.left, v.takeOver, v.keep], [false, true, {}, false, 20]);
  assert.deepEqual(k.box.asked, [false], "it only looked whether Routes is there");
});

// Fault: with its file half written, "Leave it out" was forgotten and Routes was fetched.
test("a file that cannot be read fetches nothing", async () => {
  const k = kit(true);
  mkdirSync(join(k.dir, "ais"), { recursive: true });
  writeFileSync(join(k.dir, "ais", "plans.json"), '{"version":1,"rou', { mode: 0o600 });
  k.box.here = { installed: false, installing: false, installWrong: null, now: null, nowWrong: null };
  await new PlansNow(k.dir, k.door, () => k.box.now, () => true).begin();
  assert.equal(k.box.installs, 0);
  await new PlansNow(mkdtempSync(join(tmpdir(), "agnti-plans-")), k.door, () => k.box.now, () => true).begin();
  assert.equal(k.box.installs, 1, "a new AGNTI has no such file, and was told of it");
});

test("with it, what AGNTI does by itself waits while something is left for the owner", async () => {
  const k = kit();
  const resets = new Date(2027, 0, 1, 9);
  k.says([worker({ left: 0.12, window: "week", resets: resets.toISOString(), as_of: k.box.now.toISOString() })]);
  k.plans.set({ routes: true });
  await k.plans.fresh();
  const no = k.plans.may(GPT);
  assert.ok(!no.ok);
  assert.equal(no.words, "ChatGPT has 12% left, and you keep 20% for yourself. This goes on tomorrow at 09:00.");
  assert.equal(no.waitMs, 12 * HOUR, "it is looked at again within half a day, whatever was said");
  k.plans.set({ keep: 10 });
  assert.equal(k.plans.may(GPT).ok, true);
  k.plans.set({ keep: 20 });
  k.box.now = new Date(2027, 0, 1, 9, 1);
  assert.equal(k.plans.may(GPT).ok, true, "the window has begun again, so the number says nothing any more");
  assert.equal(statSync(join(k.dir, "ais", "plans.json")).mode & 0o077, 0);
});

test("exactly what is kept is still used, and the owner's own number is the line", async () => {
  const k = kit();
  k.plans.set({ routes: true, keep: 20 });
  k.says([worker({ left: 0.2, window: "week" })]);
  await k.plans.fresh();
  assert.equal(k.plans.may(GPT).ok, true);
  const one = kit();
  one.plans.set({ routes: true, keep: 0 });
  one.says([worker({ left: 0, window: "week" })]);
  await one.plans.fresh();
  assert.equal(one.plans.may(GPT).ok, true, "with nothing kept back the company says when it is over");
});

test("a company that says no is believed, with the time it gave or an hour", async () => {
  const k = kit();
  k.plans.set({ routes: true });
  k.says([worker({ can: "no", company_says: "no", until: new Date(2026, 11, 31, 15).toISOString() })]);
  await k.plans.fresh();
  const a = k.plans.may(GPT);
  assert.ok(!a.ok && a.words === "ChatGPT's limit is reached. This goes on at 15:00." && a.waitMs === 5 * HOUR, JSON.stringify(a));
  k.box.now = new Date(2026, 11, 31, 10, 6);
  k.says([worker({ can: "no", company_says: "no" })]);
  await k.plans.fresh();
  const b = k.plans.may(GPT);
  assert.ok(!b.ok && b.waitMs === HOUR && /looks again in an hour/.test(b.words), JSON.stringify(b));
  assert.deepEqual((await k.plans.view()).left, { "tool:chatgpt": { until: null } });
});

test("a yes from Routes gives nothing: the day's share and the rest at a limit stand", async () => {
  const k = kit();
  k.plans.set({ routes: true });
  k.says([worker({ left: 1, window: "week", company_says: "yes" })]);
  await k.plans.fresh();
  const use = new UseBook(k.dir, () => k.box.now);
  use.plan = (ai) => k.plans.may(ai);
  use.limit(GPT.id, "used up");
  assert.equal(use.may(GPT).ok, false);
  use.answered(GPT.id);
  assert.equal(use.may(GPT).ok, true);
  k.says([worker({ left: 0.05, window: "week" })]);
  k.box.now = new Date(k.box.now.getTime() + 6 * 60_000);
  await k.plans.fresh();
  assert.equal(use.may(GPT).ok, false);
  assert.equal(use.may({ ...GPT, outside: false }).ok, true, "one on this computer has no plan");
});

test("it is asked at most every five minutes, at once only one time, and an old answer is not believed", async () => {
  const k = kit();
  k.plans.set({ routes: true });
  k.says([worker({ left: 0.05, window: "week" })]);
  await Promise.all([k.plans.fresh(), k.plans.fresh()]);
  await k.plans.fresh();
  assert.deepEqual(k.box.asked, [true]);
  assert.equal(k.plans.may(GPT).ok, false);
  k.box.here = null;
  k.box.now = new Date(k.box.now.getTime() + 5 * 60_000);
  await k.plans.fresh();
  assert.equal(k.box.asked.length, 2);
  assert.equal(k.plans.may(GPT).ok, true, "it cannot be asked, so AGNTI goes on as without it");
  k.says([worker({ left: 0.05, window: "week" })]);
  k.box.now = new Date(k.box.now.getTime() + 5 * 60_000);
  await k.plans.fresh();
  assert.equal(k.plans.may(GPT).ok, false);
  k.box.now = new Date(k.box.now.getTime() + 2 * HOUR + 1);
  assert.equal(k.plans.may(GPT).ok, true);
});

test("one plan is never taken for another, and what is paid by use is no plan", async () => {
  const k = kit();
  k.plans.set({ routes: true });
  k.says([worker({ program: "opencode", plan: "openai-chatgpt", left: 0 }), worker({ plan: "something-else", left: 0 }), worker({ program: "claude-code", plan: "anthropic-claude", left: 0.01, pays: "by_use" })], { pick: { program: "claude-code", why: "" } });
  await k.plans.fresh();
  for (const id of ["tool:chatgpt", "tool:claude", "tool:opencode", "key-aaaaaaaaaa", "local"]) assert.equal(k.plans.may({ id, name: "X" }).ok, true, id);
  assert.equal(k.plans.first(), "tool:claude");
  k.box.now = new Date(k.box.now.getTime() + 2 * HOUR + 1);
  assert.equal(k.plans.first(), null, "an old order is no order");
});

test("the address takes only what it knows, and puts Routes in only when pressed", async () => {
  const k = kit();
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => plansRoute(k.plans, method, path, async (keys) => Object.keys(body).find((x) => !keys.includes(x)) ?? body);
  k.box.here = { installed: false, installing: false, installWrong: null, now: null, nowWrong: null };
  assert.equal((await call("PUT", "/api/plans", { keep: 21 }))!.status, 400);
  assert.equal((await call("PUT", "/api/plans", { routes: "yes" }))!.status, 400);
  assert.equal((await call("PUT", "/api/plans", { other: 1 }))!.status, 400);
  assert.equal((await call("PUT", "/api/plans", { routes: true }))!.status, 200);
  assert.equal(k.box.installs, 0);
  assert.equal((await call("POST", "/api/plans/routes"))!.status, 202);
  assert.equal(k.box.installs, 1);
  assert.equal(await call("DELETE", "/api/plans"), null);
  const again = new PlansNow(k.dir, k.door, () => k.box.now);
  assert.equal((await again.view()).routes.on, true);
});

test("an answer that is not Routes' own, or that holds something odd, is cut down or left out", () => {
  const at = new Date();
  for (const v of [null, [], {}, { routes_now: 2, at: at.toISOString(), workers: [] }, { routes_now: 1, workers: [] }, { routes_now: 1, at: "soon", workers: [] }]) assert.equal(readRoutes(v), null);
  const r = readRoutes(answer(at, [worker({ left: 7, window: "week" }), worker({ program: "<b>x</b>" }), worker({ left: 0.5, window: "week <script>", resets: "never", company_says: "maybe" }), 4], { pick: { program: "no such" } }))!;
  assert.deepEqual(r.plans, [
    { program: "codex", plan: "openai-chatgpt", left: null, window: null, resets: null, says: null, until: null },
    { program: "codex", plan: "openai-chatgpt", left: 0.5, window: null, resets: null, says: null, until: null },
  ]);
  assert.equal(r.first, null);
});

test("it comes with the first plan it knows, once, and without a press", async () => {
  const k = kit();
  k.box.here = { installed: false, installing: false, installWrong: null, now: null, nowWrong: null };
  const before = (await k.plans.view()).routes;
  assert.deepEqual([before.on, before.waits, k.box.installs], [true, true, 0], "nothing is fetched while no such plan is connected");
  k.connect();
  await Promise.all([k.plans.begin(), k.plans.begin()]);
  assert.equal(k.box.installs, 1);
  await k.plans.view();
  await new PlansNow(k.dir, k.door, () => k.box.now, () => true).begin();
  assert.equal(k.box.installs, 1, "one that failed, or was taken away by hand, is not fetched again by itself");
  assert.equal((await k.plans.view()).routes.waits, false);
});

test("whoever left it out never gets it, also after a new start, and it can be turned on again", async () => {
  const k = kit(true);
  k.box.here = { installed: false, installing: false, installWrong: null, now: null, nowWrong: null };
  k.plans.set({ routes: false });
  await k.plans.view();
  const again = new PlansNow(k.dir, k.door, () => k.box.now, () => true);
  await again.begin();
  await again.fresh();
  assert.deepEqual([k.box.installs, (await again.view()).routes.on, k.box.asked.includes(true)], [0, false, false]);
  again.set({ keep: 30 });
  assert.equal((await new PlansNow(k.dir, k.door, () => k.box.now, () => true).view()).routes.on, false, "another setting does not turn it on");
  again.set({ routes: true });
  await again.begin();
  assert.equal(k.box.installs, 1);
});

test("where Routes is here already nothing is fetched, and a part that cannot be reached is asked again", async () => {
  const k = kit(true);
  await k.plans.begin();
  assert.equal(k.box.installs, 0);
  k.says([worker()]);
  await k.plans.begin();
  assert.equal(k.box.installs, 0);
  k.box.here = { installed: false, installing: false, installWrong: null, now: null, nowWrong: null };
  await k.plans.begin();
  assert.equal(k.box.installs, 0, "it was here, and was taken away: that is the owner's");
});

test("one that was still being put in is asked as soon as it is there, not five minutes later", async () => {
  const k = kit(true);
  k.box.here = { installed: false, installing: true, installWrong: null, now: null, nowWrong: null };
  await k.plans.fresh();
  k.says([worker({ left: 0.58, window: "week" })]);
  assert.deepEqual((await k.plans.view()).left["tool:chatgpt"], { left: 0.58, window: "week", resets: null });
});

test("when it gives no answer the owner sees why, it is asked again within a minute, and a press asks at once", async () => {
  const k = kit(true), asks = (): number => k.box.asked.filter(Boolean).length;
  k.box.here = { installed: true, installing: false, installWrong: null, now: null, nowWrong: "it did not finish within 30 seconds" };
  assert.deepEqual((({ at, silent }) => [at, silent])((await k.plans.view()).routes), [null, "it did not finish within 30 seconds"]);
  assert.equal(k.plans.may(GPT).ok, true, "nothing is held back by silence");
  await k.plans.view();
  assert.equal(asks(), 1);
  k.box.now = new Date(k.box.now.getTime() + 60_000);
  await k.plans.view();
  assert.equal(asks(), 2);
  k.says([worker({ left: 0.4 })]);
  const r = await plansRoute(k.plans, "POST", "/api/plans/again", async () => ({}));
  assert.deepEqual([r!.status, (r!.body as { routes: { silent: unknown } }).routes.silent, asks()], [200, null, 3]);
});

test("a page does not wait for a slow Routes: it shows what is known, and has the answer when it looks again", async () => {
  const k = kit(true);
  let answer: () => void = () => {};
  k.says([worker({ left: 0.7 })]);
  const slow = { ...k.door, routes: async (ask: boolean) => { if (ask) await new Promise<void>((ok) => { answer = ok; }); return k.box.here; } };
  const plans = new PlansNow(k.dir, slow, () => k.box.now, () => true, 10);
  const first = await plans.view();
  assert.deepEqual([first.routes.asking, first.routes.silent, first.left], [true, null, {}]);
  answer();
  const then = await plans.view();
  assert.deepEqual([then.routes.asking, then.left["tool:chatgpt"]], [false, { left: 0.7, window: null, resets: null }]);
});
