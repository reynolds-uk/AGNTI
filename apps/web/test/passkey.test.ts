import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertionJson,
  createOptions,
  fromBase64url,
  getOptions,
  passkeysAvailable,
  registrationJson,
  toBase64url,
} from "../src/passkey.ts";

function bytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = (i * 37 + 11) & 255;
  return out;
}

test("base64url round trips for 0 to 70 bytes", () => {
  for (let n = 0; n <= 70; n += 1) {
    const input = bytes(n);
    const text = toBase64url(input);
    assert.equal(/^[A-Za-z0-9_-]*$/.test(text), true);
    assert.equal(text.includes("="), false);
    assert.deepEqual(Array.from(fromBase64url(text)), Array.from(input));
    assert.deepEqual(Array.from(fromBase64url(toBase64url(input.buffer))), Array.from(input));
  }
});

test("base64url refuses a bad character", () => {
  assert.throws(() => fromBase64url("abc="), /bad base64url/);
  assert.throws(() => fromBase64url("a+b"), /bad base64url/);
  assert.throws(() => fromBase64url("a/b"), /bad base64url/);
  assert.throws(() => fromBase64url("ab cd"), /bad base64url/);
});

test("createOptions uses ES256, required verification and no attestation", () => {
  const challenge = bytes(32);
  const userId = bytes(16);
  const options = createOptions({
    challenge: toBase64url(challenge),
    userId: toBase64url(userId),
    userName: "person@example.test",
    rpId: "agnti.test",
    rpName: "AGNTI",
  });
  const publicKey = options.publicKey;
  assert.ok(publicKey);
  assert.deepEqual(Array.from(publicKey.challenge as Uint8Array), Array.from(challenge));
  assert.deepEqual(publicKey.rp, { id: "agnti.test", name: "AGNTI" });
  assert.equal(publicKey.user.name, "person@example.test");
  assert.deepEqual(Array.from(publicKey.user.id as Uint8Array), Array.from(userId));
  assert.deepEqual(publicKey.pubKeyCredParams, [{ type: "public-key", alg: -7 }]);
  assert.deepEqual(publicKey.authenticatorSelection, {
    residentKey: "preferred",
    userVerification: "required",
  });
  assert.equal(publicKey.attestation, "none");
  assert.equal(publicKey.timeout, 60000);
});

test("getOptions lists public-key credentials and requires verification", () => {
  const challenge = bytes(24);
  const id = bytes(20);
  const options = getOptions({
    challenge: toBase64url(challenge),
    rpId: "agnti.test",
    credentialIds: [toBase64url(id)],
  });
  const publicKey = options.publicKey;
  assert.ok(publicKey);
  assert.deepEqual(Array.from(publicKey.challenge as Uint8Array), Array.from(challenge));
  assert.equal(publicKey.rpId, "agnti.test");
  assert.equal(publicKey.userVerification, "required");
  assert.equal(publicKey.timeout, 60000);
  assert.equal(publicKey.allowCredentials?.length, 1);
  assert.equal(publicKey.allowCredentials?.[0].type, "public-key");
  assert.deepEqual(Array.from(publicKey.allowCredentials?.[0].id as Uint8Array), Array.from(id));
});

test("registrationJson turns response buffers into base64url strings", () => {
  const clientData = bytes(12);
  const attestation = bytes(40);
  const credential = {
    id: "cred-1",
    response: { clientDataJSON: clientData.buffer, attestationObject: attestation.buffer },
  } as unknown as PublicKeyCredential;
  assert.deepEqual(registrationJson(credential), {
    id: "cred-1",
    clientDataJSON: toBase64url(clientData),
    attestationObject: toBase64url(attestation),
  });
});

test("assertionJson turns response buffers into base64url strings", () => {
  const clientData = bytes(14);
  const authenticator = bytes(37);
  const signature = bytes(64);
  const credential = {
    id: "cred-2",
    response: {
      clientDataJSON: clientData.buffer,
      authenticatorData: authenticator.buffer,
      signature: signature.buffer,
    },
  } as unknown as PublicKeyCredential;
  assert.deepEqual(assertionJson(credential), {
    id: "cred-2",
    clientDataJSON: toBase64url(clientData),
    authenticatorData: toBase64url(authenticator),
    signature: toBase64url(signature),
  });
});

test("passkeysAvailable is false with no window", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    Object.defineProperty(globalThis, "window", { value: undefined, configurable: true });
    assert.equal(await passkeysAvailable(), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete (globalThis as { window?: unknown }).window;
  }
});
