// Signing in with a short code from another device, or with Face ID, and what each of them refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PasskeyStore } from "../src/auth/passkeys.ts";
import { startServer } from "../src/http/server.ts";
import { DEVICE_CODE_MS, DeviceCode, OpenChallenges, SESSION_MS, Tries, renewed } from "../src/http/sign-in.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const RP = "agnti.example.test";
const ORIGIN = `https://${RP}`;
const DAY = 86_400_000;

type Running = Awaited<ReturnType<typeof startServer>>;
async function withServer(run: (s: Running, dir: string, again: (between?: () => void) => Promise<Running>) => Promise<void>, opts: { allowedOrigins?: string[]; host?: string } = { allowedOrigins: [ORIGIN] }): Promise<void> {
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
  });
});

test("sign-ins that say nothing of their code, or cannot be read, are not taken up, and Face ID is set up again", async () => {
  const hash = (token: string): string => createHash("sha256").update(token).digest("hex");
  const kept = "a-token-that-was-kept";
  for (const [what, spoil] of [
    ["missing", (file: string) => rmSync(file)],
    ["damaged", (file: string) => writeFileSync(file, "{\"madeWith")],
    ["empty", (file: string) => writeFileSync(file, "")],
    ["not a list", (file: string) => writeFileSync(file, "[]")],
    ["without a mark", (file: string) => writeFileSync(file, JSON.stringify({ [hash(kept)]: Date.now() + DAY }))],
  ] as const) {
    await withServer(async (s, data, again) => {
      const answer = device(s);
      const said: string[] = [];
      const log = console.log;
      console.log = (line: string) => { said.push(line); };
      let next: Running;
      try { next = await again(() => { spoil(join(data, "sessions.json")); }); } finally { console.log = log; }
      assert.equal(await isIn(next, `agnti_session=${kept}`), false, what);
      assert.equal((await post(next, "/api/session/passkey-options")).status, 409, what);
      assert.equal((await post(next, "/api/session/passkey", answer("x"))).status, 409, what);
      assert.equal(said.filter((line) => /Face ID or Touch ID must be set up again/.test(line)).length, 1, what);
      // What is set up after that stays, through a restart and an update alike.
      device(next, "new");
      next = await again();
      assert.equal((await post(next, "/api/session/passkey-options")).status, 200, what);
    });
  }
});

test("a first start, and a start with no Face ID set up, say nothing of setting it up again", async () => {
  const said: string[] = [];
  const log = console.log;
  console.log = (line: string) => { said.push(line); };
  try {
    await withServer(async (_s, data, again) => { await again(() => { rmSync(join(data, "sessions.json")); }); });
  } finally { console.log = log; }
  assert.deepEqual(said.filter((line) => /Face ID/.test(line)), []);
});

test("a code file with no code in it gets a new one, that only its owner can read", async () => {
  for (const nothing of ["", "\n", " -- \n"]) {
    await withServer(async (_s, data, again) => {
      const file = join(data, "sign-in-code.txt");
      const next = await again(() => { rmSync(file); writeFileSync(file, nothing, { mode: 0o644 }); });
      assert.match(ownCode(data), /^[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/, JSON.stringify(nothing));
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.equal((await enter(next, ownCode(data))).status, 200);
    });
  }
});

test("a passkey whose id is empty or too long to take away signs nobody in, and is gone at the next start", async () => {
  await withServer(async (s, data, again) => {
    for (const id of ["", "A".repeat(1401)]) {
      const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      new PasskeyStore(s.store.db).add({ credentialId: id, publicKeyJwk: JSON.stringify(publicKey.export({ format: "jwk" })), signCount: 0, name: "planted" });
      const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: await challengeFrom(s), origin: ORIGIN }));
      const auth = Buffer.concat([createHash("sha256").update(RP).digest(), Buffer.from([0x05, 0, 0, 0, 0])]);
      const signature = createSign("sha256").update(Buffer.concat([auth, createHash("sha256").update(client).digest()])).sign(privateKey);
      const r = await post(s, "/api/session/passkey", { credentialId: id, clientDataJSON: client.toString("base64url"), authenticatorData: auth.toString("base64url"), signature: signature.toString("base64url") });
      assert.equal(r.status, 401, `an id of ${id.length}`);
    }
    device(s, "phone");
    const next = await again();
    const cookie = cookieOf(await enter(next, ownCode(data)));
    const { passkeys } = await (await fetch(`${next.url}/api/passkeys`, { headers: { cookie } })).json() as { passkeys: { name: string }[] };
    assert.deepEqual(passkeys.map((p) => p.name), ["phone"]);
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

test("Face ID is not offered where AGNTI has no address of its own", async () => {
  await withServer(async (s) => {
    device(s);
    assert.equal((await post(s, "/api/session/passkey-options")).status, 409);
  }, { host: "0.0.0.0" });
});

test("on the computer itself Touch ID goes by the name localhost, and by no address of numbers", async () => {
  await withServer(async (s) => {
    device(s);
    const asked = await post(s, "/api/session/passkey-options");
    assert.equal(asked.status, 200);
    assert.equal((await asked.json() as { rpId: string }).rpId, "localhost");
  }, {});
});

test("whatever others on the network try, the owner's code and Face ID still sign in", async () => {
  await withServer(async (s, data) => {
    const answer = device(s);
    const waiting = await challengeFrom(s);
    for (let i = 0; i < 5; i++) assert.equal((await enter(s, `WRONG-${i}`)).status, 401);
    for (let i = 0; i < 150; i++) assert.equal((await post(s, "/api/session/passkey-options")).status, 200);
    for (let i = 0; i < 30; i++) assert.equal((await post(s, "/api/session/passkey", { ...answer(await challengeFrom(s)), signature: "AAAA" })).status, 401);
    const mine = await enter(s, ownCode(data));
    assert.equal(mine.status, 200);
    assert.equal((await post(s, "/api/session/passkey", answer(waiting))).status, 200, "the one asked for before all of that");
    const { code } = await (await post(s, "/api/session/device-code", {}, { cookie: cookieOf(mine) })).json() as { code: string };
    assert.equal((await enter(s, code)).status, 429, "a short code could be guessed, so its tries stay counted");
  });
});

test("a short code of the owner's own could be guessed, so there every try counts", async () => {
  await withServer(async (_s, data, again) => {
    const s = await again(() => { writeFileSync(join(data, "sign-in-code.txt"), "MY-OWN-CODE-123\n"); });
    for (let i = 0; i < 5; i++) assert.equal((await enter(s, `WRONG-${i}`)).status, 401);
    assert.equal((await enter(s, ownCode(data))).status, 429);
  });
});

test("putting the clock back does not keep used-up tries used up", () => {
  const [wall, realSteady] = [Date.now, performance.now];
  let gone = 0;
  try {
    performance.now = () => gone;
    const tries = new Tries(1);
    assert.deepEqual([tries.take(), tries.take()], [true, false]);
    Date.now = () => wall() - 365 * DAY;
    gone = 60_000;
    assert.equal(tries.take(), true);
  } finally { Date.now = wall; performance.now = realSteady; }
});

test("a number for Face ID is good for two minutes and one sign-in, and only when it was made here", () => {
  let now = 5_000;
  const open = new OpenChallenges(() => now);
  const one = open.make();
  assert.equal(open.good(one), true);
  assert.equal(new OpenChallenges(() => now).good(one), false, "another server's, or from before a restart");
  for (const bad of ["", "x", `${one}=`, `${one} `, one.slice(1), `B${one.slice(1)}`, `${one.slice(0, -1)}${one.endsWith("A") ? "B" : "A"}`]) assert.equal(open.good(bad), false, bad);
  open.spend(one);
  assert.equal(open.good(one), false);
  const two = open.make();
  now += 120_000;
  assert.equal(open.good(two), false);
  open.spend(open.make());
  assert.equal(open.good(one), false, "forgotten, and too old by then");
});
