import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, createPrivateKey } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TITLES, addressWay, noticeByAll } from "../src/notify/push.ts";
import type { NoticeKind } from "../src/notify/notice-rules.ts";
import { TEST_NOTICE_WORDS } from "../src/notify/test-notice.ts";
import { FILLED, closeUp, readSubscription, sendTo, signedBy } from "../src/notify/web-push.ts";
import { Phones } from "../src/notify/phones.ts";
import { startServer } from "../src/index.ts";
import type { ServerOptions } from "../src/index.ts";
import { browser, pushService, v4 } from "./push-kit.ts";

const b = (s: string): Buffer => Buffer.from(s, "base64url");
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
delete process.env.AGNTI_PUSH_URL;

test("the worked example of RFC 8291, appendix A, comes out letter for letter", () => {
  const own = b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), theirs = createECDH("prime256v1");
  theirs.setPrivateKey(b("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"));
  const p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  assert.equal(theirs.getPublicKey("base64url"), p256dh);
  const words = Buffer.from("When I grow up, I want to be a watermelon");
  assert.equal(
    closeUp(words, { p256dh, auth: "BTBZMqHH6r4Tts7J_aSIgg" }, words.length, { salt: b("DGv6ra1nlYgDCS1FRnbzlw"), key: own }).toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});

test("what a browser gives is taken only when it is whole, https and could be used", async () => {
  const { sub } = await browser("/a");
  assert.deepEqual(readSubscription(sub), sub);
  const off = `${sub.p256dh.slice(0, 40)}${sub.p256dh[40] === "A" ? "B" : "A"}${sub.p256dh.slice(41)}`;
  for (const wrong of [{ endpoint: "http://push.example/a" }, { endpoint: "https://a:b@push.example/a" }, { endpoint: "not one" }, { endpoint: `https://push.example/${"a".repeat(2_000)}` }, { endpoint: 4 }, { p256dh: off }, { p256dh: "" }, { auth: "short" }, { auth: undefined }]) {
    assert.equal(readSubscription({ ...sub, ...wrong }), null, JSON.stringify(wrong).slice(0, 80));
  }
});

test("each notice is closed up anew, signed for its own service for half a day, and as long as any other", async () => {
  const one = await browser("/one"), two = await browser("/two", "other.example"), service = pushService([one, two]);
  const dir = mkdtempSync(join(tmpdir(), "agnti-web-push-"));
  try {
    const phones = new Phones(dir, () => true, service.net);
    phones.add(one.sub, "s1", "iPhone", "x");
    phones.add(two.sub, "s2", "Mac", "x");
    for (const [what, title] of Object.entries(TITLES)) assert.deepEqual(await phones.send(title, what === "brief" ? null : `/work?approval=${"a".repeat(480)}`), { sent: 2, failed: 0 });
    assert.equal(service.told.length, 2 * Object.keys(TITLES).length);
    assert.deepEqual(new Set(service.told.map((t) => t.bytes)), new Set([86 + FILLED + 17]));
    for (const t of service.told) {
      assert.ok(Object.values(TITLES).includes(t.said.title));
      assert.equal(t.signed.aud, t.path === "/one" ? "https://push.example" : "https://other.example");
      assert.equal(t.signed.sub, "https://agnti.ai");
      const left = t.signed.exp - Date.now() / 1000;
      assert.ok(left > 0 && left <= 12 * 60 * 60, String(left));
      assert.equal(t.by, phones.publicKey());
      assert.deepEqual([t.headers.TTL, t.headers.Urgency, t.headers["Content-Encoding"]], ["43200", "high", "aes128gcm"]);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the key and the devices are kept in files only their owner can read, over a restart, and a damaged file starts anew", async () => {
  const one = await browser("/one"), service = pushService([one]), dir = mkdtempSync(join(tmpdir(), "agnti-web-push-"));
  const said: string[] = [], error = console.error;
  console.error = (...a: unknown[]) => { said.push(a.join(" ")); };
  try {
    const first = new Phones(dir, () => true, service.net), open = first.publicKey();
    first.add(one.sub, "s1", "iPhone", "x");
    for (const name of readdirSync(join(dir, "notify"))) assert.equal(statSync(join(dir, "notify", name)).mode & 0o777, 0o600, name);
    const again = new Phones(dir, () => true, service.net);
    assert.deepEqual([again.publicKey(), again.count()], [open, 1]);
    assert.deepEqual(said, []);
    // Bound to a key that is gone, the device could not be reached any more.
    writeFileSync(join(dir, "notify", "key"), "broken\n", { mode: 0o600 });
    const anew = new Phones(dir, () => true, service.net);
    assert.equal(anew.count(), 0);
    assert.notEqual(anew.publicKey(), open);
    assert.equal(said.length, 1);
    assert.ok(!said[0]!.includes("push.example"));
  } finally { console.error = error; rmSync(dir, { recursive: true, force: true }); }
});

test("a device that is gone is taken away, any other failure only counted, and nothing in the house is called", async () => {
  const names = ["ok", "gone", "missing", "busy", "sent-on", "down", "house"], all = await Promise.all(names.map((n) => browser(`/${n}`, `${n}.example`)));
  const service = pushService(all, { "/gone": 410, "/missing": 404, "/busy": 503, "/sent-on": 307, "/down": 0 }, { "house.example": ["93.184.215.14", v4(192, 168, 1, 9)] });
  const dir = mkdtempSync(join(tmpdir(), "agnti-web-push-"));
  try {
    const phones = new Phones(dir, () => true, service.net);
    all.forEach((x, i) => { phones.add(x.sub, `s${i}`, names[i]!, "x"); });
    assert.deepEqual(await phones.send("A job finished", null), { sent: 1, failed: 6 });
    assert.deepEqual(phones.list().map((p) => p.name), ["ok", "busy", "sent-on", "down", "house"]);
    assert.ok(service.asked.every((u) => !u.includes("house") && !u.includes(v4(10, 0, 0, 1))), service.asked.join());
    const key = { publicKey: phones.publicKey(), privateKey: createPrivateKey({ format: "jwk", key: JSON.parse(JSON.stringify({ ...jwk() })) }) };
    for (const ip of [v4(127, 0, 0, 1), v4(10, 1, 2, 3), v4(192, 168, 0, 1), v4(169, 254, 169, 254), v4(100, 64, 0, 1), "::1", `::ffff:${v4(127, 0, 0, 1)}`, "fd00::1"]) {
      const net = { ...service.net, look: async () => [ip] };
      assert.equal(await sendTo(all[0]!.sub, { words: Buffer.from("{}") }, key, net, new AbortController().signal, () => true), "inside", ip);
    }
    assert.match(signedBy(key, "https://push.example/secret-word", 0), /^vapid t=/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function jwk(): object {
  const c = createECDH("prime256v1");
  c.setPrivateKey(Buffer.alloc(32, 7));
  const p = c.getPublicKey();
  return { kty: "EC", crv: "P-256", d: Buffer.alloc(32, 7).toString("base64url"), x: p.subarray(1, 33).toString("base64url"), y: p.subarray(33).toString("base64url") };
}

test("the rules are asked once for both ways: held back from both, sent by both, and lost only when neither got through", async () => {
  const at = new Date(2026, 11, 30, 23, 30), quiet = { env: { AGNTI_NOTICE_QUIET_HOURS: "22:00-07:00" }, db: null };
  const got: string[] = [], log: string[] = [];
  let up = true;
  const address = addressWay({ url: "https://notices.example/a-long-word" }, (async (_u: unknown, init: RequestInit) => { got.push(`address ${(init.headers as Record<string, string>).Title}`); return new Response("", { status: up ? 200 : 500 }); }) as typeof fetch)!;
  const phone = async (title: string, open: string | null): Promise<boolean> => { got.push(`phone ${title} ${open}`); return false; };
  const later: (() => unknown)[] = [];
  const options = { ...quiet, now: at, log: (l: string) => { log.push(l); }, stillWaiting: () => true, schedule: (run: () => unknown) => { later.push(run); } };
  for (const kind of Object.keys(TITLES) as NoticeKind[]) assert.equal(await noticeByAll([address, phone], kind, options), false);
  assert.deepEqual([got, log.length, later.length], [[], 6, 1]);
  assert.equal(await noticeByAll([address, phone], "brief", { env: { AGNTI_NOTICE_BRIEF: "false" }, db: null, log: () => {} }), false);
  assert.deepEqual(got, []);
  assert.equal(await noticeByAll([address, phone], "job-finished", { env: {}, db: null }, "/work?job=1"), true);
  assert.deepEqual(got.splice(0), ["address A job finished", "phone A job finished /work?job=1"]);
  up = false;
  assert.equal(await noticeByAll([address, phone], "job-finished", { env: {}, db: null }, "https://evil.example/"), false);
  assert.deepEqual(got, ["address A job finished", "phone A job finished null"]);
});

async function run(more: Partial<ServerOptions>, use: (s: { url: string; dir: string; code: string; tick: () => boolean; signIn: (cookie?: string) => Promise<string>; ask: (cookie: string, method: string, path?: string, body?: unknown) => Promise<{ status: number; body: any }>; again: () => Promise<void> }) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "agnti-web-push-")), dataDir = join(dir, "data"), up = () => startServer({ dataDir, port: 0, ...more });
  let s = await up();
  const ask = async (cookie: string, method: string, path = "/api/notify", body?: unknown) => {
    const res = await fetch(`${s.url}${path}`, { method, headers: { ...H, cookie }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    const said = await res.text();
    return { status: res.status, body: (said.startsWith("{") ? JSON.parse(said) : said) as any };
  };
  const code = readFileSync(join(dataDir, "sign-in-code.txt"), "utf8").trim();
  const signIn = async (cookie = ""): Promise<string> => {
    const res = await fetch(`${s.url}/api/session`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify({ code }) });
    assert.equal(res.status, 200);
    return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  };
  try { await use({ get url() { return s.url; }, dir: dataDir, code, tick: () => s.briefTick(), signIn, ask, again: async () => { await s.close(); s = await up(); } }); } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
}

test("a device is turned on with its sign-in, gets the test notice, and gets nothing once it is signed out", async () => {
  const phone = await browser("/phone"), mac = await browser("/mac"), service = pushService([phone, mac]);
  let at = Date.parse("2026-12-30T10:00:00Z");
  await run({ noticeNet: service.net, now: () => new Date(at).toISOString() }, async ({ ask, signIn, dir, again }) => {
    const a = await signIn(), c = await signIn();
    const before = await ask(a, "GET");
    assert.deepEqual({ ...before.body, key: before.body.key.length }, { key: 87, on: false, others: [], address: false });
    assert.equal((await ask(a, "POST", "/api/notify/test")).body.reason, "Phone notices are off.");
    assert.deepEqual((await ask(a, "PUT", undefined, { ...phone.sub, name: " iPhone\u202e\n " })).body, { ...before.body, on: true });
    assert.deepEqual((await ask(c, "PUT", undefined, { ...mac.sub, name: "Mac" })).body.others, ["iPhone"]);
    assert.deepEqual((await ask(a, "GET", "/api/system")).body.status.notices, { configured: true, devices: 2 });
    assert.deepEqual((await ask(a, "POST", "/api/notify/test")).body, { sent: 2, failed: 0 });
    assert.deepEqual(service.told.map((t) => t.said), [{ title: TEST_NOTICE_WORDS }, { title: TEST_NOTICE_WORDS }]);

    // Signing in again on the same device keeps its notices on, also over a restart.
    const a2 = await signIn(a);
    assert.equal((await ask(a2, "GET")).body.on, true);
    await again();
    assert.equal((await ask(a2, "GET")).body.on, true);

    // The key's private half and where the devices are reached are in the private files, and in no answer.
    const secret = readFileSync(join(dir, "notify", "key"), "utf8").trim();
    for (const path of ["/api/notify", "/api/system", "/api/system/diagnostics"]) {
      const said = JSON.stringify((await ask(a2, "GET", path)).body);
      for (const word of [secret, "push.example", phone.sub.auth, phone.sub.p256dh]) assert.ok(!said.includes(word), `${path} ${word}`);
    }

    // Signed out from another device.
    at += 60_000;
    await ask(c, "DELETE", "/api/session", { others: true });
    assert.deepEqual((await ask(c, "POST", "/api/notify/test")).body, { sent: 1, failed: 0 });
    assert.equal(service.told.at(-1)!.path, "/mac");
    assert.ok(!readFileSync(join(dir, "notify", "devices.json"), "utf8").includes("/phone"));
    // By itself.
    await ask(c, "DELETE", "/api/session");
    const d = await signIn();
    assert.deepEqual((await ask(d, "GET", "/api/system")).body.status.notices, { configured: false, devices: 0 });
  });
});

test("turning on is refused in words, and turning off holds for this device alone", async () => {
  const all = await Promise.all(Array.from({ length: 11 }, (_, i) => browser(`/p${i}`))), house = await browser("/h", "house.example"), lost = await browser("/l", "lost.example");
  const service = pushService(all, {}, { "house.example": [v4(192, 168, 1, 2)], "lost.example": [] });
  await run({ noticeNet: service.net }, async ({ ask, signIn, url }) => {
    const a = await signIn();
    assert.equal((await fetch(`${url}/api/notify`, { method: "PUT", headers: { "Content-Type": "application/json", cookie: a }, body: "{}" })).status, 403);
    assert.equal((await ask(a, "PUT", undefined, { ...all[0]!.sub, more: 1 })).body.error, "unexpected field");
    assert.match((await ask(a, "PUT", undefined, { endpoint: "https://127.0.0.1/" })).body.error, /can't use/);
    assert.match((await ask(a, "PUT", undefined, house.sub)).body.error, /your own network/);
    assert.equal((await ask(a, "PUT", undefined, lost.sub)).status, 502);
    assert.equal((await ask(a, "POST")).status, 404);
    const cookies = [a];
    while (cookies.length < 11) cookies.push(await signIn());
    for (let i = 0; i < 10; i++) assert.equal((await ask(cookies[i]!, "PUT", undefined, all[i]!.sub)).status, 200);
    const full = await ask(cookies[10]!, "PUT", undefined, all[10]!.sub);
    assert.equal(full.status, 409);
    assert.match(full.body.error, /10 devices/);
    // The same browser, or the same sign-in, is no further one.
    assert.equal((await ask(cookies[10]!, "PUT", undefined, all[3]!.sub)).status, 200);
    assert.equal((await ask(cookies[3]!, "GET")).body.on, false);
    assert.equal((await ask(cookies[10]!, "DELETE")).body.on, false);
    assert.equal((await ask(a, "GET")).body.others.length, 8);
  });
});

test("the morning brief goes to a device that was turned on while AGNTI ran, and is tried again when it was lost", async () => {
  const phone = await browser("/phone"), service = pushService([phone], { "/phone": 503 });
  let at = new Date(2026, 11, 30, 6, 0);
  await run({ noticeNet: service.net, now: () => at.toISOString() }, async ({ ask, signIn, tick }) => {
    const a = await signIn();
    await ask(a, "POST", "/api/records", { kind: "commitment", text: "Call the glazier today" });
    at = new Date(2026, 11, 30, 8, 0);
    assert.equal(tick(), false, "nobody gets notices");
    await ask(a, "PUT", undefined, phone.sub);
    assert.equal(tick(), false, "turned on at eight, it begins with the next morning");
    at = new Date(2026, 11, 31, 6, 59);
    await ask(a, "POST", "/api/records", { kind: "commitment", text: "Call the baker today" });
    assert.equal(tick(), false);
    at = new Date(2026, 11, 31, 7, 1);
    assert.equal(tick(), true);
    while (service.asked.length < 1) await new Promise((ok) => setImmediate(ok));
    await ask(a, "GET");
    service.says["/phone"] = 201;
    let sent = tick();
    for (let i = 0; !sent && i < 200; i++) { await ask(a, "GET"); sent = tick(); }
    assert.equal(sent, true, "lost, so sent again");
    while (service.told.length < 1) await new Promise((ok) => setImmediate(ok));
    assert.deepEqual([service.told[0]!.said, service.told[0]!.headers.TTL], [{ title: "Your morning brief is ready" }, "43200"]);
    await ask(a, "GET");
    assert.equal(tick(), false, "and once only");
    assert.ok(!JSON.stringify(service.told).includes("baker"));
  });
});
