// Signing in with a short code from another device, or with Face ID, and what each of them refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
async function withServer(run: (s: Running, dir: string, again: () => Promise<Running>) => Promise<void>, opts: { allowedOrigins?: string[] } = { allowedOrigins: [ORIGIN] }): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "agnti-signin-"));
  let s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {}, ...opts });
  try {
    await run(s, join(dir, "data"), async () => { await s.close(); s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {}, ...opts }); return s; });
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

test("a new sign-in code ends every session made with the old one", async () => {
  await withServer(async (s, data, again) => {
    const mine = cookieOf(await enter(s, ownCode(data)));
    let next = await again();
    assert.equal(await isIn(next, mine), true, "a restart alone does not");
    writeFileSync(join(data, "sign-in-code.txt"), "NEWCO-DEFOR-THETE-ST234\n");
    next = await again();
    assert.equal(await isIn(next, mine), false);
    // Sign-ins kept by an earlier version say nothing of their code, and are taken up.
    const mark = createHash("sha256").update("a-token-from-an-earlier-version").digest("hex");
    await next.close();
    writeFileSync(join(data, "sessions.json"), JSON.stringify({ [mark]: Date.now() + DAY }));
    next = await again().catch(() => again());
    assert.equal(await isIn(next, "agnti_session=a-token-from-an-earlier-version"), true);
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
