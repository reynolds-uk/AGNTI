import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { JsonWebKey, KeyObject } from "node:crypto";
import { checkAssertion, readRegistration } from "../src/auth/passkey.ts";

const RP_ID = "record.example.test";
const ORIGIN = "https://record.example.test";
const challenge = randomBytes(32).toString("base64url");
const expect = { challenge, origins: [ORIGIN], rpId: RP_ID };

interface Overrides {
  challenge?: string;
  origin?: string;
  rpId?: string;
  flags?: number;
  signCount?: number;
  fmt?: string;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function cborHead(major: number, n: number): Uint8Array {
  if (n < 24) return new Uint8Array([(major << 5) | n]);
  if (n < 0x100) return new Uint8Array([(major << 5) | 24, n]);
  if (n < 0x10000) return new Uint8Array([(major << 5) | 25, n >> 8, n & 0xff]);
  return new Uint8Array([
    (major << 5) | 26,
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
  ]);
}

function cbor(value: unknown): Uint8Array {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    return concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    return concat([cborHead(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts: Uint8Array[] = [cborHead(5, value.size)];
    for (const [key, item] of value) {
      parts.push(cbor(key), cbor(item));
    }
    return concat(parts);
  }
  throw new Error("unsupported CBOR test value");
}

function u16(n: number): Uint8Array {
  return new Uint8Array([(n >> 8) & 0xff, n & 0xff]);
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function clientData(type: string, overrides: Overrides = {}): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      type,
      challenge: overrides.challenge ?? challenge,
      origin: overrides.origin ?? ORIGIN,
      crossOrigin: false,
    }),
  );
}

function coseKey(x: Uint8Array, y: Uint8Array): Uint8Array {
  return cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, x],
      [-3, y],
    ]),
  );
}

function makeRegistration(overrides: Overrides = {}, credentialId = Buffer.from("test-credential-id")) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const authData = concat([
    createHash("sha256")
      .update(overrides.rpId ?? RP_ID)
      .digest(),
    new Uint8Array([overrides.flags ?? 0x45]),
    u32(overrides.signCount ?? 0),
    new Uint8Array(16),
    u16(credentialId.length),
    credentialId,
    coseKey(Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")),
  ]);
  const attestationObject = cbor(
    new Map<string, unknown>([
      ["fmt", overrides.fmt ?? "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]),
  );
  return {
    privateKey,
    expectedJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y } as JsonWebKey,
    credentialId: credentialId.toString("base64url"),
    input: { clientDataJSON: clientData("webauthn.create", overrides), attestationObject },
  };
}

function assertionAuthData(overrides: Overrides = {}): Uint8Array {
  return concat([
    createHash("sha256")
      .update(overrides.rpId ?? RP_ID)
      .digest(),
    new Uint8Array([overrides.flags ?? 0x05]),
    u32(overrides.signCount ?? 0),
  ]);
}

function signAssertion(
  privateKey: KeyObject,
  clientDataJSON: Uint8Array,
  authenticatorData: Uint8Array,
): Uint8Array {
  const data = concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
  return sign("sha256", data, { key: privateKey, dsaEncoding: "der" });
}

function assertion(
  privateKey: KeyObject,
  overrides: Overrides = {},
  options: { authOverrides?: Overrides; clientOverrides?: Overrides } = {},
) {
  const clientDataJSON = clientData("webauthn.get", { ...overrides, ...options.clientOverrides });
  const authenticatorData = assertionAuthData({ ...overrides, ...options.authOverrides });
  const signature = signAssertion(privateKey, clientDataJSON, authenticatorData);
  return { clientDataJSON, authenticatorData, signature };
}

test("reads a good registration", () => {
  const registration = makeRegistration();
  const result = readRegistration(registration.input, expect);
  assert.equal(result.credentialId, registration.credentialId);
  assert.equal(result.signCount, 0);
  assert.deepEqual(result.publicKeyJwk, registration.expectedJwk);
});

test("checks a good assertion", () => {
  const registration = makeRegistration({ signCount: 4 });
  const key = readRegistration(registration.input, expect);
  const assertionData = assertion(registration.privateKey, { signCount: 5 });
  const result = checkAssertion(assertionData, key, expect);
  assert.equal(result.signCount, 5);
});

test("allows a sign count of 0 when the old one was 0", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  const assertionData = assertion(registration.privateKey, { signCount: 0 });
  assert.deepEqual(checkAssertion(assertionData, key, expect), { signCount: 0 });
});

test("refuses a wrong challenge", () => {
  const wrong = randomBytes(32).toString("base64url");
  assert.throws(
    () => readRegistration(makeRegistration({ challenge: wrong }).input, expect),
    /wrong challenge/,
  );

  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { challenge: wrong }), key, expect),
    /wrong challenge/,
  );
});

test("refuses a wrong origin", () => {
  const origin = "https://evil.example";
  assert.throws(
    () => readRegistration(makeRegistration({ origin }).input, expect),
    /wrong origin/,
  );

  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { origin }), key, expect),
    /wrong origin/,
  );
});

test("refuses a wrong relying party id", () => {
  const rpId = "other.example.test";
  assert.throws(
    () => readRegistration(makeRegistration({ rpId }).input, expect),
    /wrong rp id/,
  );

  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { rpId }), key, expect),
    /wrong rp id/,
  );
});

test("refuses a registration that the owner did not verify", () => {
  assert.throws(
    () => readRegistration(makeRegistration({ flags: 0x41 }).input, expect),
    /not verified by the owner/,
  );
});

test("refuses an assertion that the owner did not verify", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { flags: 0x01 }), key, expect),
    /not verified by the owner/,
  );
});

test("refuses a registration without user presence", () => {
  assert.throws(
    () => readRegistration(makeRegistration({ flags: 0x44 }).input, expect),
    /not present/,
  );
});

test("refuses an attestation format other than none", () => {
  assert.throws(
    () => readRegistration(makeRegistration({ fmt: "packed" }).input, expect),
    /not none/,
  );
});

test("refuses attested data missing at registration", () => {
  assert.throws(
    () => readRegistration(makeRegistration({ flags: 0x05 }).input, expect),
    /attested/,
  );
});

test("refuses the wrong client data type", () => {
  const registration = makeRegistration();
  assert.throws(
    () =>
      readRegistration(
        { ...registration.input, clientDataJSON: clientData("webauthn.get") },
        expect,
      ),
    /client data type/,
  );

  const key = readRegistration(registration.input, expect);
  const assertionData = assertion(registration.privateKey);
  assert.throws(
    () =>
      checkAssertion(
        { ...assertionData, clientDataJSON: clientData("webauthn.create") },
        key,
        expect,
      ),
    /client data type/,
  );
});

test("refuses a bad signature", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  const assertionData = assertion(registration.privateKey, { signCount: 1 });
  const tampered = Buffer.from(assertionData.signature);
  tampered[tampered.length - 1]! ^= 0xff;
  assert.throws(
    () => checkAssertion({ ...assertionData, signature: tampered }, key, expect),
    /bad signature/,
  );
});

test("refuses a sign count that did not rise", () => {
  const registration = makeRegistration({ signCount: 7 });
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { signCount: 7 }), key, expect),
    /sign count did not rise/,
  );
  assert.throws(
    () => checkAssertion(assertion(registration.privateKey, { signCount: 0 }), key, expect),
    /sign count did not rise/,
  );
});

test("a passkey is only taken with an id that can be written down and taken away again", () => {
  for (const [size, taken] of [[0, false], [1, true], [1023, true], [1024, false], [1100, false]] as const) {
    const { input } = makeRegistration({}, Buffer.alloc(size, 7));
    if (taken) assert.match(readRegistration(input, expect).credentialId, /^[A-Za-z0-9_-]{1,1400}$/);
    else assert.throws(() => readRegistration(input, expect), /credential id/, `${size} bytes`);
  }
});
