// Face ID on the sign-in screen, the offer of it after a typed code, and the words of the device sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { othersWords, passkeyLine } from "../src/device-sheet-words.ts";
import { signInWithPasskey } from "../src/passkey-api.ts";
import type { PasskeyDeps } from "../src/passkey-api.ts";
import { PASSKEY_OFFERED_KEY, offerPasskey } from "../src/passkey-offer.ts";
import { PASSKEY_FAILED_LINE, UNREACHABLE_LINE, passkeyFailure } from "../src/sign-in-model.ts";

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const bytes = (...v: number[]): ArrayBuffer => new Uint8Array(v).buffer;

function deps(replies: Record<string, Response>, get: PasskeyDeps["credentials"]["get"]) {
  const calls: { path: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetchFn = (async (path: string, init: RequestInit) => {
    calls.push({ path, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
    return replies[path];
  }) as unknown as typeof fetch;
  return { calls, deps: { fetchFn, credentials: { create: async () => null, get } } as PasskeyDeps };
}
const key = { id: "BwgJ", type: "public-key", response: { clientDataJSON: bytes(1, 2), authenticatorData: bytes(3), signature: bytes(4) } } as unknown as Credential;

test("Face ID asks for any passkey of this place, and sends what the device answered", async () => {
  let asked: CredentialRequestOptions | undefined;
  const { calls, deps: d } = deps({ "/api/session/passkey-options": json({ challenge: "AAAA", rpId: "a.example" }), "/api/session/passkey": json({ signedIn: true }) }, async (o) => { asked = o; return key; });
  await signInWithPasskey(d);
  assert.deepEqual([asked?.publicKey?.rpId, asked?.publicKey?.allowCredentials, asked?.publicKey?.userVerification], ["a.example", [], "required"]);
  assert.deepEqual(calls.map((c) => c.path), ["/api/session/passkey-options", "/api/session/passkey"]);
  assert.deepEqual(calls[1]!.body, { credentialId: "BwgJ", clientDataJSON: "AQI", authenticatorData: "Aw", signature: "BA" });
  assert.ok(calls.every((c) => c.headers["X-AGNTI"] === "1"));
});

test("putting Face ID away says nothing, and a real failure says what to do", async () => {
  const away = Object.assign(new Error("no"), { name: "NotAllowedError" });
  const one = deps({ "/api/session/passkey-options": json({ challenge: "AAAA", rpId: "a.example" }) }, async () => { throw away; });
  await assert.rejects(signInWithPasskey(one.deps), (e) => passkeyFailure(e) === null);
  const refused = deps({ "/api/session/passkey-options": json({ challenge: "AAAA", rpId: "a.example" }), "/api/session/passkey": json({ error: "Face ID did not match" }, 401) }, async () => key);
  await assert.rejects(signInWithPasskey(refused.deps), (e) => passkeyFailure(e) === PASSKEY_FAILED_LINE);
  const often = deps({ "/api/session/passkey-options": json({ error: "too many tries; wait a minute" }, 429) }, async () => key);
  await assert.rejects(signInWithPasskey(often.deps), (e) => /^Too many tries/.test(passkeyFailure(e) ?? ""));
  assert.equal(passkeyFailure(new TypeError("Failed to fetch")), UNREACHABLE_LINE);
});

test("Face ID is offered once after a typed code, where it would work and none is set up", async () => {
  const kept = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  const before = { window: g.window, fetch: g.fetch };
  const world = (protocol: string, passkey: boolean, able = true): void => {
    g.window = {
      location: { protocol }, localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } },
      PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => able },
    };
    g.fetch = async () => json({ signedIn: true, passkey });
  };
  try {
    world("http:", false); assert.equal(await offerPasskey(), false, "not on an address that is not secure");
    world("https:", true); assert.equal(await offerPasskey(), false, "one is there already");
    world("https:", false, false); assert.equal(await offerPasskey(), false, "this device has none");
    assert.equal(kept.size, 0, "and none of these used up the offer");
    world("https:", false); assert.equal(await offerPasskey(), true);
    assert.deepEqual([...kept.keys()], [PASSKEY_OFFERED_KEY]);
    assert.equal(await offerPasskey(), false, "once");
  } finally { g.window = before.window; g.fetch = before.fetch; }
});

test("signing out the others says how many there were", () => {
  assert.deepEqual([0, 1, 3].map((n) => othersWords(n)), ["No other device was signed in.", "The other device is signed out.", "The 3 other devices are signed out."]);
  assert.equal(othersWords(1, true), "The other device is signed out. Other AI apps can't read your notes any more.");
});

test("each device in the list says when it was added and last used", () => {
  const day = (d: Date): string => d.toISOString().slice(0, 10);
  assert.equal(passkeyLine({ addedAt: "2026-12-29T10:00:00Z", usedAt: null }, day), "Added 2026-12-29. Not used yet.");
  assert.equal(passkeyLine({ addedAt: "2026-12-29T10:00:00Z", usedAt: "2026-12-30T10:00:00Z" }, day), "Added 2026-12-29. Last used 2026-12-30.");
});
