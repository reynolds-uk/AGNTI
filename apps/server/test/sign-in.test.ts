// Signing in with a short code from another device, or with Face ID, and what each of them refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PasskeyStore } from "../src/auth/passkeys.ts";
import { startServer } from "../src/http/server.ts";
import { DEVICE_CODE_MS, DeviceCode, SESSION_MS, Tries, renewed } from "../src/http/sign-in.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const RP = "agnti.example.test";
const ORIGIN = `https://${RP}`;
const DAY = 86_400_000;

type Running = Awaited<ReturnType<typeof startServer>>;
async function withServer(run: (s: Running, dir: string, again: (between?: () => void) => Promise<Running>) => Promise<void>, opts: { allowedOrigins?: string[] } = { allowedOrigins: [ORIGIN] }): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "agnti-signin-"));
  let s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {}, ...opts });
  try {
    await run(s, join(dir, "data"), async (between = () => {}) => { await s.close(); between(); s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {}, ...opts }); return s; });
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
}
const post = (s: Running, path: string, body: unknown = {}, headers: Record<string, string> = {}, method = "POST") =>
  fetch(`${s.url}${path}`, { method, headers: { ...H, ...headers }, body: JSON.stringify(body) });
const cookieOf = (r: Response): string => (r.headers.get("set-cookie") ?? "").split(";")[0]!;
const enter = async (s: Running, code: string): Promise<Response> => post(s, "/api/session", { code });
const ownCode = (data: string): string => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
const isIn = async (s: Running, cookie: string): Promise<boolean> => (await (await fetch(`${s.url}/api/session`, { headers: { cookie } })).json() as { signedIn: boolean }).signedIn;

/** A device with a passkey, that answers as a real one does. */
function device(s: Running, name = "phone") {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = createHash("sha256").update(name).digest("base64url");
  new PasskeyStore(s.store.db).add({ credentialId: id, publicKeyJwk: JSON.stringify(publicKey.export({ format: "jwk" })), signCount: 0, name });
  return (challenge: string, over: { origin?: string; rpId?: string; flags?: number; type?: string; id?: string } = {}) => {
    const client = Buffer.from(JSON.stringify({ type: over.type ?? "webauthn.get", challenge, origin: over.origin ?? ORIGIN }));
    const data = Buffer.concat([createHash("sha256").update(over.rpId ?? RP).digest(), Buffer.from([over.flags ?? 0x05, 0, 0, 0, 0])]);
    const signature = createSign("sha256").update(Buffer.concat([data, createHash("sha256").update(client).digest()])).sign(privateKey);
    return { credentialId: over.id ?? id, clientDataJSON: client.toString("base64url"), authenticatorData: data.toString("base64url"), signature: signature.toString("base64url") };
  };
}
const challengeFrom = async (s: Running): Promise<string> => (await (await post(s, "/api/session/passkey-options")).json() as { challenge: string }).challenge;

test("a device's day is pushed on once a day, and no sooner", () => {
  assert.equal(renewed(SESSION_MS, 0), null);
  assert.equal(renewed(SESSION_MS, DAY - 1), null);
  assert.equal(renewed(SESSION_MS, DAY), DAY + SESSION_MS);
});

test("a short code works once, for five minutes, and a newer one ends the last", () => {
  let now = 1_000;
  const codes = new DeviceCode(() => now);
  const plain = (c: string): string => c.replace("-", "");
  const first = codes.make();
  assert.match(first.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(codes.use("AAAAAAAA"), false);
  assert.equal(codes.use(""), false);
  assert.equal(codes.use(plain(first.code)), true, "a wrong try does not spend it");
  assert.equal(codes.use(plain(first.code)), false, "the right one does");
  const second = codes.make();
  const third = codes.make();
  assert.equal(codes.use(plain(second.code)), false);
  now += DEVICE_CODE_MS;
  assert.equal(codes.use(plain(third.code)), false, "five minutes are over");
  assert.equal(codes.use(""), false);
});

test("tries are counted by the minute", () => {
  let now = 0;
  const tries = new Tries(2, () => now);
  assert.deepEqual([tries.take(), tries.take(), tries.take()], [true, true, false]);
  now = 60_000;
  assert.equal(tries.take(), true);
});

test("a signed-in device signs in another, and only a signed-in one can", async () => {
  await withServer(async (s, data) => {
    assert.equal((await post(s, "/api/session/device-code")).status, 401);
    const mine = cookieOf(await enter(s, ownCode(data)));
    assert.equal((await fetch(`${s.url}/api/session/device-code`, { method: "POST", headers: { cookie: mine, "Content-Type": "application/json" }, body: "{}" })).status, 403, "not from another page");
    const made = await (await post(s, "/api/session/device-code", {}, { cookie: mine })).json() as { code: string; until: string };
    assert.ok(Date.parse(made.until) > Date.now());
    const other = await enter(s, made.code.toLowerCase().replace("-", " "));
    assert.equal(other.status, 200);
    assert.equal(await isIn(s, cookieOf(other)), true);
    assert.equal((await enter(s, made.code)).status, 401, "spent");
  });
});

test("the other devices are signed out, this one is not, and a waiting code is forgotten", async () => {
  await withServer(async (s, data) => {
    const mine = cookieOf(await enter(s, ownCode(data)));
    const other = cookieOf(await enter(s, ownCode(data)));
    const { code } = await (await post(s, "/api/session/device-code", {}, { cookie: mine })).json() as { code: string };
    assert.equal((await post(s, "/api/session", { others: true }, {}, "DELETE")).status, 401);
    assert.equal((await post(s, "/api/session", { others: false }, { cookie: mine }, "DELETE")).status, 400);
    const done = await post(s, "/api/session", { others: true }, { cookie: mine }, "DELETE");
    assert.deepEqual(await done.json(), { signedIn: true, ended: 1 });
    assert.deepEqual([await isIn(s, mine), await isIn(s, other)], [true, false]);
    assert.equal((await enter(s, code)).status, 401);
  });
});

test("a new sign-in code ends every session and every passkey, for good, and a restart alone ends none", async () => {
  await withServer(async (s, data, again) => {
    const first = ownCode(data);
    const mine = cookieOf(await enter(s, first));
    device(s);
    const signsIn = async (r: Running): Promise<boolean> => (await (await fetch(`${r.url}/api/session`)).json() as { passkey: boolean }).passkey;
    let next = await again();
    assert.deepEqual([await isIn(next, mine), await signsIn(next)], [true, true]);
    next = await again(() => { writeFileSync(join(data, "sign-in-code.txt"), "NEWCO-DEFOR-THETE-ST234\n"); });
    assert.deepEqual([await isIn(next, mine), await signsIn(next)], [false, false]);
    next = await again(() => { writeFileSync(join(data, "sign-in-code.txt"), `${first}\n`); });
    assert.equal(await isIn(next, mine), false, "the old code back again brings no session back");
    // Sign-ins kept by an earlier version say nothing of their code, and are taken up.
    const older = ["kept", "by", "an", "earlier", "version"].join("-");
    next = await again(() => { writeFileSync(join(data, "sessions.json"), JSON.stringify({ [createHash("sha256").update(older).digest("hex")]: Date.now() + DAY })); });
    assert.equal(await isIn(next, `agnti_session=${older}`), true);
  });
});

test("the devices with a passkey are listed to their owner alone, and one can be taken away", async () => {
  await withServer(async (s, data) => {
    const answer = device(s, "iPhone");
    device(s, "Mac");
    assert.equal((await fetch(`${s.url}/api/passkeys`)).status, 401);
    const cookie = cookieOf(await enter(s, ownCode(data)));
    const list = async () => (await (await fetch(`${s.url}/api/passkeys`, { headers: { cookie } })).json() as { passkeys: Record<string, unknown>[] }).passkeys;
    const before = await list();
    assert.deepEqual(before.map((p) => [p.name, p.usedAt, Object.keys(p).sort().join()]), [["iPhone", null, "addedAt,id,name,usedAt"], ["Mac", null, "addedAt,id,name,usedAt"]]);
    assert.equal((await post(s, "/api/session/passkey", answer(await challengeFrom(s)))).status, 200);
    assert.notEqual((await list())[0]!.usedAt, null);
    const path = `/api/passkeys/${String(before[0]!.id)}`;
    assert.equal((await post(s, path, {}, {}, "DELETE")).status, 401);
    assert.equal((await fetch(`${s.url}${path}`, { method: "DELETE", headers: { cookie } })).status, 403, "not from another page");
    assert.equal((await post(s, path, {}, { cookie }, "DELETE")).status, 200);
    assert.deepEqual((await list()).map((p) => p.name), ["Mac"]);
    assert.equal((await post(s, path, {}, { cookie }, "DELETE")).status, 404);
    assert.equal((await post(s, "/api/session/passkey", answer(await challengeFrom(s)))).status, 401);
  });
});

test("a request still coming in when its device is signed out gets no further", async () => {
  await withServer(async (s, data) => {
    const mine = cookieOf(await enter(s, ownCode(data)));
    const lost = cookieOf(await enter(s, ownCode(data)));
    for (const path of ["/api/session/device-code", "/api/passkeys/options"]) {
      const cookie = path.endsWith("device-code") ? lost : cookieOf(await enter(s, ownCode(data)));
      const slow = request(`${s.url}${path}`, { method: "POST", headers: { ...H, cookie } });
      const status = new Promise<number>((ok, no) => { slow.on("response", (r) => { r.resume(); ok(r.statusCode ?? 0); }); slow.on("error", no); });
      slow.write("{");
      await new Promise((ok) => setTimeout(ok, 50));
      assert.equal((await post(s, "/api/session", { others: true }, { cookie: mine }, "DELETE")).status, 200);
      slow.end("}");
      assert.equal(await status, 401, path);
    }
  });
});

test("signing in again on one device is still one device", async () => {
  await withServer(async (s, data) => {
    const first = cookieOf(await enter(s, ownCode(data)));
    const second = cookieOf(await post(s, "/api/session", { code: ownCode(data) }, { cookie: first }));
    assert.deepEqual([await isIn(s, first), await isIn(s, second)], [false, true]);
    const done = await post(s, "/api/session", { others: true }, { cookie: second }, "DELETE");
    assert.deepEqual(await done.json(), { signedIn: true, ended: 0 });
  });
});

test("a sign-out that could not be written down says so", async () => {
  await withServer(async (s, data) => {
    const mine = cookieOf(await enter(s, ownCode(data)));
    await enter(s, ownCode(data));
    rmSync(join(data, "sessions.json"));
    mkdirSync(join(data, "sessions.json", "in-the-way"), { recursive: true });
    for (const body of [{ others: true }, {}]) {
      const r = await post(s, "/api/session", body, { cookie: mine }, "DELETE");
      assert.equal(r.status, 500);
      assert.match((await r.json() as { error: string }).error, /^Signed out for now/);
    }
    assert.equal(await isIn(s, mine), false);
  });
});

test("Face ID signs in, once for each challenge", async () => {
  await withServer(async (s) => {
    assert.deepEqual(await (await fetch(`${s.url}/api/session`)).json(), { signedIn: false, passkey: false });
    assert.equal((await post(s, "/api/session/passkey-options")).status, 409, "none is set up");
    const answer = device(s);
    assert.deepEqual(await (await fetch(`${s.url}/api/session`)).json(), { signedIn: false, passkey: true });
    const options = await (await post(s, "/api/session/passkey-options")).json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(options).sort(), ["challenge", "rpId"], "it names no device and no person");
    const body = answer(options.challenge as string);
    const done = await post(s, "/api/session/passkey", body);
    assert.equal(done.status, 200);
    assert.equal(await isIn(s, cookieOf(done)), true);
    const twice = await post(s, "/api/session/passkey", body);
    assert.equal(twice.status, 401);
    assert.equal(twice.headers.get("set-cookie"), null);
  });
});

test("Face ID from the wrong place, for something else, or not shown by the owner signs nobody in", async () => {
  await withServer(async (s, data) => {
    const answer = device(s);
    const stranger = device(s, "stranger");
    const refused = async (body: unknown, why: string, headers: Record<string, string> = {}, status = 401): Promise<void> => {
      const r = await post(s, "/api/session/passkey", body, headers);
      assert.equal(r.status, status, why);
      assert.equal(r.headers.get("set-cookie"), null, why);
    };
    await refused(answer("made-up-by-somebody"), "a challenge of its own");
    await refused(answer(await challengeFrom(s), { origin: "https://evil.example" }), "another site");
    await refused(answer(await challengeFrom(s), { rpId: "evil.example" }), "another site's passkey");
    await refused(answer(await challengeFrom(s), { flags: 0x01 }), "no face or finger");
    await refused(answer(await challengeFrom(s), { type: "webauthn.create" }), "another kind of answer");
    await refused({ ...answer(await challengeFrom(s)), credentialId: stranger("x").credentialId }, "signed by another key");
    await refused(answer(await challengeFrom(s), { id: "bm9ib2R5" }), "an unknown passkey");
    await refused({ ...answer(await challengeFrom(s)), signature: "AAAA" }, "no signature");
    await refused({}, "nothing");
    await refused({ ...answer(await challengeFrom(s)), more: 1 }, "an extra field", {}, 400);
    await refused(answer(await challengeFrom(s)), "a page of another site", { Origin: "https://evil.example" }, 403);
    // One made for something else, by somebody signed in, is of no use here.
    const cookie = cookieOf(await enter(s, ownCode(data)));
    const { challenge } = await (await post(s, "/api/passkeys/options", {}, { cookie })).json() as { challenge: string };
    await refused(answer(challenge), "a challenge for adding a passkey");
    const store = new PasskeyStore(s.store.db);
    const body = answer(await challengeFrom(s));
    store.retire(body.credentialId);
    await refused(body, "one that was taken away");
  });
});

test("Face ID is not offered where AGNTI has no address of its own, and its tries are counted", async () => {
  await withServer(async (s) => {
    device(s);
    assert.equal((await post(s, "/api/session/passkey-options")).status, 409);
  }, {});
  await withServer(async (s) => {
    device(s);
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) codes.push((await post(s, "/api/session/passkey-options")).status);
    assert.deepEqual([codes.filter((c) => c === 200).length, codes.at(-1)], [20, 429]);
  });
});
