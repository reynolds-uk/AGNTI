import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { JsonWebKey, KeyObject } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Challenges } from "../src/auth/challenges.ts";
import { checkAssertion, readRegistration } from "../src/auth/passkey.ts";
import { PasskeyStore } from "../src/auth/passkeys.ts";
import type { PasskeyInput } from "../src/auth/passkeys.ts";
import { MIGRATIONS } from "../src/record/schema.ts";

const RP_ID = "record.example.test";
const ORIGIN = "https://record.example.test";
const challenge = randomBytes(32).toString("base64url");
const expect = { challenge, origins: [ORIGIN], rpId: RP_ID };
const OMIT = Symbol("omit");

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
  if (value === null) return new Uint8Array([0xf6]);
  if (typeof value === "boolean") return new Uint8Array([value ? 0xf5 : 0xf4]);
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
  if (Array.isArray(value)) {
    return concat([cborHead(4, value.length), ...value.map((item) => cbor(item))]);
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

function sha256(text: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(text, "utf8").digest());
}

function clientData(type: unknown, overrides: Record<string, unknown> = {}): Uint8Array {
  const value: Record<string, unknown> = { type, challenge, origin: ORIGIN };
  for (const [name, item] of Object.entries(overrides)) {
    if (item === OMIT) delete value[name];
    else value[name] = item;
  }
  return new TextEncoder().encode(JSON.stringify(value));
}

interface KeyInfo {
  privateKey: KeyObject;
  x: Uint8Array;
  y: Uint8Array;
}

function makeKey(): KeyInfo {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  return {
    privateKey,
    x: new Uint8Array(Buffer.from(jwk.x, "base64url")),
    y: new Uint8Array(Buffer.from(jwk.y, "base64url")),
  };
}

type CoseName = "kty" | "alg" | "crv" | "x" | "y";

function coseKey(
  key: KeyInfo,
  overrides: Partial<Record<CoseName, unknown>> = {},
): Uint8Array {
  const map = new Map<number, unknown>([
    [1, 2],
    [3, -7],
    [-1, 1],
    [-2, key.x],
    [-3, key.y],
  ]);
  const ids: Record<CoseName, number> = { kty: 1, alg: 3, crv: -1, x: -2, y: -3 };
  for (const [name, value] of Object.entries(overrides)) {
    const id = ids[name as CoseName];
    if (value === OMIT) map.delete(id);
    else map.set(id, value);
  }
  return cbor(map);
}

interface RegistrationOptions {
  rpId?: string;
  flags?: number;
  signCount?: number;
  fmt?: unknown;
  omitFmt?: boolean;
  omitAuthData?: boolean;
  authDataValue?: unknown;
  authData?: Uint8Array;
  cose?: Uint8Array;
  coseOverrides?: Partial<Record<CoseName, unknown>>;
  credentialId?: Uint8Array;
  credentialLength?: number;
  clientFields?: Record<string, unknown>;
  clientDataJSON?: Uint8Array;
  attestationObject?: Uint8Array;
}

function attestationFor(authData: unknown): Uint8Array {
  return cbor(
    new Map<string, unknown>([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]),
  );
}

function makeRegistration(options: RegistrationOptions = {}) {
  const key = makeKey();
  const credentialId = options.credentialId ?? Buffer.from("test-credential-id");
  const keyBytes = options.cose ?? coseKey(key, options.coseOverrides ?? {});
  const authData =
    options.authData ??
    concat([
      sha256(options.rpId ?? RP_ID),
      new Uint8Array([options.flags ?? 0x45]),
      u32(options.signCount ?? 0),
      new Uint8Array(16),
      u16(options.credentialLength ?? credentialId.length),
      credentialId,
      keyBytes,
    ]);
  const attestation = new Map<string, unknown>();
  if (!options.omitFmt) attestation.set("fmt", options.fmt === undefined ? "none" : options.fmt);
  attestation.set("attStmt", new Map());
  if (!options.omitAuthData) {
    attestation.set(
      "authData",
      options.authDataValue !== undefined ? options.authDataValue : authData,
    );
  }
  const attestationObject = options.attestationObject ?? cbor(attestation);
  const clientDataJSON =
    options.clientDataJSON ?? clientData("webauthn.create", options.clientFields);
  return {
    key,
    authData,
    credentialId: Buffer.from(credentialId).toString("base64url"),
    input: { clientDataJSON, attestationObject },
  };
}

interface AssertionOptions {
  rpId?: string;
  flags?: number;
  signCount?: number;
  clientFields?: Record<string, unknown>;
  clientDataJSON?: Uint8Array;
  authenticatorData?: Uint8Array;
  signature?: Uint8Array;
  signWith?: KeyObject;
}

function assertionAuthData(options: {
  rpId?: string;
  flags?: number;
  signCount?: number;
} = {}): Uint8Array {
  return concat([
    sha256(options.rpId ?? RP_ID),
    new Uint8Array([options.flags ?? 0x05]),
    u32(options.signCount ?? 0),
  ]);
}

function signAssertion(
  privateKey: KeyObject,
  clientDataJSON: Uint8Array,
  authenticatorData: Uint8Array,
): Uint8Array {
  const data = concat([
    authenticatorData,
    new Uint8Array(createHash("sha256").update(clientDataJSON).digest()),
  ]);
  return new Uint8Array(sign("sha256", data, { key: privateKey, dsaEncoding: "der" }));
}

function makeAssertion(key: KeyInfo, options: AssertionOptions = {}) {
  const clientDataJSON = options.clientDataJSON ?? clientData("webauthn.get", options.clientFields);
  const authenticatorData = options.authenticatorData ?? assertionAuthData(options);
  const signature =
    options.signature ??
    signAssertion(options.signWith ?? key.privateKey, clientDataJSON, authenticatorData);
  return { clientDataJSON, authenticatorData, signature };
}

function openStore(now?: () => string) {
  const db = new DatabaseSync(":memory:");
  for (const sql of MIGRATIONS) db.exec(sql);
  let tick = Date.parse("2026-12-16T09:00:00Z");
  const fallback = () => {
    const value = new Date(tick).toISOString();
    tick += 60_000;
    return value;
  };
  const store = new PasskeyStore(db, now ?? fallback);
  return { db, store };
}

function passkeyInput(
  credentialId: string,
  overrides: Partial<PasskeyInput> = {},
): PasskeyInput {
  return {
    credentialId,
    publicKeyJwk: '{"kty":"EC","crv":"P-256","x":"AA","y":"AA"}',
    signCount: 0,
    name: "Laptop",
    ...overrides,
  };
}

test("empty client data is refused for registration and assertion", () => {
  const registration = makeRegistration();
  assert.throws(
    () => readRegistration({ ...registration.input, clientDataJSON: new Uint8Array() }, expect),
    /invalid client data/,
  );
  const key = readRegistration(registration.input, expect);
  const assertionData = makeAssertion(registration.key);
  assert.throws(
    () => checkAssertion({ ...assertionData, clientDataJSON: new Uint8Array() }, key, expect),
    /invalid client data/,
  );
});

test("client data that is not UTF-8, not JSON or not an object is refused", () => {
  const registration = makeRegistration();
  const badValues = [
    new Uint8Array([0xff, 0xfe]),
    new TextEncoder().encode("not json"),
    new TextEncoder().encode("null"),
    new TextEncoder().encode("[]"),
    new TextEncoder().encode("42"),
    new TextEncoder().encode('"text"'),
  ];
  for (const bytes of badValues) {
    assert.throws(
      () => readRegistration({ ...registration.input, clientDataJSON: bytes }, expect),
      /invalid client data/,
    );
  }
  const key = readRegistration(registration.input, expect);
  const assertionData = makeAssertion(registration.key);
  assert.throws(
    () =>
      checkAssertion(
        { ...assertionData, clientDataJSON: new TextEncoder().encode("[1]") },
        key,
        expect,
      ),
    /invalid client data/,
  );
});

test("client data with a missing or wrong-typed type, challenge or origin is refused", () => {
  const registration = makeRegistration();
  const badFields: Record<string, unknown>[] = [
    { type: OMIT },
    { challenge: OMIT },
    { origin: OMIT },
    { type: 7 },
    { type: null },
    { type: ["webauthn.create"] },
    { challenge: 7 },
    { challenge: null },
    { challenge: {} },
    { origin: true },
    { origin: ["https://record.example.test"] },
    { origin: null },
  ];
  for (const clientFields of badFields) {
    assert.throws(
      () =>
        readRegistration(
          { ...registration.input, clientDataJSON: clientData("webauthn.create", clientFields) },
          expect,
        ),
      /invalid client data/,
    );
  }
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(makeAssertion(registration.key, { clientFields: { origin: 8 } }), key, expect),
    /invalid client data/,
  );
});

test("client data of the wrong operation type is refused in both directions", () => {
  const registration = makeRegistration();
  assert.throws(
    () =>
      readRegistration(
        { ...registration.input, clientDataJSON: clientData("webauthn.get") },
        expect,
      ),
    /wrong client data type/,
  );
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () =>
      checkAssertion(
        makeAssertion(registration.key, { clientDataJSON: clientData("webauthn.create") }),
        key,
        expect,
      ),
    /wrong client data type/,
  );
});

test("a challenge differing by one character is refused for registration and assertion", () => {
  const near = challenge.slice(0, -1) + (challenge.endsWith("A") ? "B" : "A");
  const registration = makeRegistration();
  assert.throws(
    () =>
      readRegistration(
        {
          ...registration.input,
          clientDataJSON: clientData("webauthn.create", { challenge: near }),
        },
        expect,
      ),
    /wrong challenge/,
  );
  assert.throws(
    () =>
      readRegistration(
        {
          ...registration.input,
          clientDataJSON: clientData("webauthn.create", { challenge: challenge + "x" }),
        },
        expect,
      ),
    /wrong challenge/,
  );
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () =>
      checkAssertion(
        makeAssertion(registration.key, { clientFields: { challenge: near } }),
        key,
        expect,
      ),
    /wrong challenge/,
  );
  assert.throws(
    () =>
      checkAssertion(
        makeAssertion(registration.key, { clientFields: { challenge: "" } }),
        key,
        expect,
      ),
    /wrong challenge/,
  );
});

test("an origin outside the allowed list is refused for registration and assertion", () => {
  const registration = makeRegistration();
  for (const origin of [
    "https://evil.example",
    ORIGIN + "/",
    ORIGIN.toUpperCase(),
    ORIGIN + ":443",
  ]) {
    assert.throws(
      () =>
        readRegistration(
          { ...registration.input, clientDataJSON: clientData("webauthn.create", { origin }) },
          expect,
        ),
      /wrong origin/,
    );
  }
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () =>
      checkAssertion(
        makeAssertion(registration.key, { clientFields: { origin: "https://evil.example" } }),
        key,
        expect,
      ),
    /wrong origin/,
  );
  assert.throws(
    () => readRegistration(registration.input, { ...expect, origins: [] }),
    /wrong origin/,
  );
});

test("authenticator data shorter than 37 bytes is refused as too short", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  for (const length of [0, 32, 33, 36]) {
    const assertionData = makeAssertion(registration.key, {
      authenticatorData: new Uint8Array(length),
    });
    assert.throws(() => checkAssertion(assertionData, key, expect), /too short/);
  }
  const shortRegistration = makeRegistration({
    attestationObject: attestationFor(new Uint8Array(36)),
  });
  assert.throws(() => readRegistration(shortRegistration.input, expect), /too short/);
});

test("assertion authenticator data of exactly 37 bytes is accepted", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  const authData = concat([sha256(RP_ID), new Uint8Array([0x05]), u32(1)]);
  assert.equal(authData.length, 37);
  const result = checkAssertion(
    makeAssertion(registration.key, { authenticatorData: authData }),
    key,
    expect,
  );
  assert.deepEqual(result, { signCount: 1 });
});

test("a wrong relying party id is refused for registration and assertion", () => {
  const other = "other.example.test";
  const badRegistration = makeRegistration({ rpId: other });
  assert.throws(() => readRegistration(badRegistration.input, expect), /wrong rp id/);
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  assert.throws(
    () => checkAssertion(makeAssertion(registration.key, { rpId: other }), key, expect),
    /wrong rp id/,
  );
});

test("an owner who is not present is refused for registration and assertion", () => {
  for (const flags of [0x00, 0x04, 0x44]) {
    const registration = makeRegistration({ flags });
    assert.throws(() => readRegistration(registration.input, expect), /not present/);
  }
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  for (const flags of [0x00, 0x04, 0x44]) {
    assert.throws(
      () => checkAssertion(makeAssertion(registration.key, { flags }), key, expect),
      /not present/,
    );
  }
});

test("an owner who is not verified is refused for registration and assertion", () => {
  for (const flags of [0x01, 0x41]) {
    const registration = makeRegistration({ flags });
    assert.throws(() => readRegistration(registration.input, expect), /not verified by the owner/);
  }
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  for (const flags of [0x01, 0x41]) {
    assert.throws(
      () => checkAssertion(makeAssertion(registration.key, { flags }), key, expect),
      /not verified by the owner/,
    );
  }
});

test("a registration without attested credential data is refused", () => {
  const registration = makeRegistration({ flags: 0x05 });
  assert.throws(
    () => readRegistration(registration.input, expect),
    /missing attested credential data/,
  );
});

test("an empty, truncated or non-map attestation object is refused", () => {
  const registration = makeRegistration();
  const badObjects: [Uint8Array, RegExp][] = [
    [new Uint8Array(), /end/],
    [new Uint8Array([0xa1, 0x63]), /end|past the end/],
    [cbor(42), /invalid attestation object/],
    [cbor("text"), /invalid attestation object/],
    [cbor(new Uint8Array([1, 2])), /invalid attestation object/],
    [cbor([1, 2]), /invalid attestation object/],
  ];
  for (const [attestationObject, pattern] of badObjects) {
    assert.throws(
      () => readRegistration({ ...registration.input, attestationObject }, expect),
      pattern,
    );
  }
});

test("an attestation object that declares a huge length or too many items is refused", () => {
  const registration = makeRegistration();
  const hugeLength = new Uint8Array([0x9b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  assert.throws(
    () =>
      readRegistration({ ...registration.input, attestationObject: hugeLength }, expect),
    /past the end/,
  );
  const count = 10_001;
  const tooMany = new Uint8Array([
    0x99,
    (count >> 8) & 0xff,
    count & 0xff,
    ...new Array(count).fill(0x00),
  ]);
  assert.throws(
    () => readRegistration({ ...registration.input, attestationObject: tooMany }, expect),
    /too many items/,
  );
});

test("an attestation format other than none is refused", () => {
  for (const fmt of ["packed", "NONE", "", 0, null, true]) {
    const registration = makeRegistration({ fmt });
    assert.throws(
      () => readRegistration(registration.input, expect),
      /attestation format is not none/,
    );
  }
  const missing = makeRegistration({ omitFmt: true });
  assert.throws(
    () => readRegistration(missing.input, expect),
    /attestation format is not none/,
  );
});

test("a registration without authenticator data bytes or with a wrong type is refused", () => {
  const missing = makeRegistration({ omitAuthData: true });
  assert.throws(() => readRegistration(missing.input, expect), /missing authenticator data/);
  for (const authDataValue of [null, 7, "auth-data", [1, 2, 3], new Map()]) {
    const registration = makeRegistration({ authDataValue });
    assert.throws(
      () => readRegistration(registration.input, expect),
      /missing authenticator data/,
    );
  }
  const empty = makeRegistration({ authDataValue: new Uint8Array() });
  assert.throws(() => readRegistration(empty.input, expect), /too short/);
});

test("registration authenticator data cut off before 55 bytes is refused as too short", () => {
  const registration = makeRegistration();
  for (const length of [37, 40, 54]) {
    const input = {
      ...registration.input,
      attestationObject: attestationFor(registration.authData.subarray(0, length)),
    };
    assert.throws(() => readRegistration(input, expect), /too short/);
  }
});

test("a credential id whose declared length runs past the end is refused", () => {
  const credentialId = Buffer.from("three");
  const authDataWith = (declaredLength: number, trailing: Uint8Array) =>
    concat([
      sha256(RP_ID),
      new Uint8Array([0x45]),
      u32(0),
      new Uint8Array(16),
      u16(declaredLength),
      credentialId,
      trailing,
    ]);
  const base = makeRegistration();

  const exactEnd = {
    ...base.input,
    attestationObject: attestationFor(authDataWith(credentialId.length, new Uint8Array())),
  };
  assert.throws(() => readRegistration(exactEnd, expect), /end/);

  const onePast = {
    ...base.input,
    attestationObject: attestationFor(authDataWith(credentialId.length + 1, new Uint8Array())),
  };
  assert.throws(() => readRegistration(onePast, expect), /credential id runs past the end/);

  const hugeDeclared = concat([
    sha256(RP_ID),
    new Uint8Array([0x45]),
    u32(0),
    new Uint8Array(16),
    u16(65_535),
    new Uint8Array(8),
  ]);
  assert.throws(
    () =>
      readRegistration(
        { ...base.input, attestationObject: attestationFor(hugeDeclared) },
        expect,
      ),
    /credential id runs past the end/,
  );
});

test("a credential key that is not a CBOR map is refused", () => {
  for (const value of [42, "key", new Uint8Array([1]), [1, 2]]) {
    const registration = makeRegistration({ cose: cbor(value) });
    assert.throws(
      () => readRegistration(registration.input, expect),
      /invalid credential key/,
    );
  }
});

test("a truncated credential key is refused", () => {
  const registration = makeRegistration();
  const truncated = registration.authData.subarray(0, registration.authData.length - 1);
  const input = {
    ...registration.input,
    attestationObject: attestationFor(truncated),
  };
  assert.throws(() => readRegistration(input, expect), /end|past the end/);
});

test("a credential key with the wrong type, algorithm or curve is refused", () => {
  const cases: Partial<Record<CoseName, unknown>>[] = [
    { kty: 3 },
    { kty: "2" },
    { kty: null },
    { alg: -8 },
    { alg: 0 },
    { alg: "ES256" },
    { crv: 2 },
    { crv: 0 },
    { crv: "P-256" },
    { kty: OMIT },
    { alg: OMIT },
    { crv: OMIT },
  ];
  for (const coseOverrides of cases) {
    const registration = makeRegistration({ coseOverrides });
    assert.throws(
      () => readRegistration(registration.input, expect),
      /unsupported credential key/,
    );
  }
});

test("a credential key with a missing or wrong-typed coordinate is refused", () => {
  const cases: Partial<Record<CoseName, unknown>>[] = [
    { x: OMIT },
    { y: OMIT },
    { x: "text" },
    { y: null },
    { x: 7 },
    { y: [1, 2] },
  ];
  for (const coseOverrides of cases) {
    const registration = makeRegistration({ coseOverrides });
    assert.throws(
      () => readRegistration(registration.input, expect),
      /invalid credential key/,
    );
  }
});

test("credential key coordinates of 32 bytes are accepted and 31 or 33 bytes are refused", () => {
  const good = makeRegistration();
  const result = readRegistration(good.input, expect);
  assert.equal(result.publicKeyJwk.kty, "EC");
  assert.equal(result.publicKeyJwk.crv, "P-256");
  assert.equal(result.publicKeyJwk.x, Buffer.from(good.key.x).toString("base64url"));
  assert.equal(result.publicKeyJwk.y, Buffer.from(good.key.y).toString("base64url"));
  for (const length of [31, 33]) {
    const badX = makeRegistration({ coseOverrides: { x: new Uint8Array(length) } });
    assert.throws(
      () => readRegistration(badX.input, expect),
      /invalid credential key/,
    );
    const badY = makeRegistration({ coseOverrides: { y: new Uint8Array(length) } });
    assert.throws(
      () => readRegistration(badY.input, expect),
      /invalid credential key/,
    );
  }
});

test("a registration returns the sign count at zero, the maximum and an arbitrary count", () => {
  for (const signCount of [0, 1, 0x01020304, 0xffffffff]) {
    const registration = makeRegistration({ signCount });
    const result = readRegistration(registration.input, expect);
    assert.equal(result.signCount, signCount);
    assert.equal(result.credentialId, registration.credentialId);
  }
  const bytes = Buffer.from("some credential bytes").subarray(0, 7);
  const registration = makeRegistration({ credentialId: bytes });
  assert.equal(
    readRegistration(registration.input, expect).credentialId,
    Buffer.from(bytes).toString("base64url"),
  );
});

test("a credential id at the standard's limit of 1023 bytes is accepted, and one at the 65535 the field can hold is not", () => {
  assert.throws(() => readRegistration(makeRegistration({ credentialId: new Uint8Array(65_535) }).input, expect), /too long/);
  const credentialId = new Uint8Array(1_023);
  const registration = makeRegistration({ credentialId });
  const result = readRegistration(registration.input, expect);
  assert.equal(result.credentialId, Buffer.from(credentialId).toString("base64url"));
});

test("a very long client data payload is read without accepting a wrong challenge", () => {
  const registration = makeRegistration();
  const padding = "p".repeat(200_000);
  const goodData = clientData("webauthn.create", { padding });
  const result = readRegistration({ ...registration.input, clientDataJSON: goodData }, expect);
  assert.equal(result.credentialId, registration.credentialId);
  const wrongData = clientData("webauthn.create", { padding, challenge: challenge + "x" });
  assert.throws(
    () => readRegistration({ ...registration.input, clientDataJSON: wrongData }, expect),
    /wrong challenge/,
  );
});

test("an assertion sign count is accepted at the maximum and refused when it does not rise", () => {
  const registration = makeRegistration({ signCount: 0xfffffffe });
  const key = readRegistration(registration.input, expect);
  const atMax = checkAssertion(
    makeAssertion(registration.key, { signCount: 0xffffffff }),
    key,
    expect,
  );
  assert.equal(atMax.signCount, 0xffffffff);
  const updated = { publicKeyJwk: key.publicKeyJwk, signCount: 0xffffffff };
  for (const signCount of [0xffffffff, 0xfffffffe, 0]) {
    assert.throws(
      () => checkAssertion(makeAssertion(registration.key, { signCount }), updated, expect),
      /sign count did not rise/,
    );
  }
});

test("both zero sign counts are accepted and a zero after a nonzero count is refused", () => {
  const registration = makeRegistration({ signCount: 0 });
  const key = readRegistration(registration.input, expect);
  assert.deepEqual(
    checkAssertion(makeAssertion(registration.key, { signCount: 0 }), key, expect),
    { signCount: 0 },
  );
  assert.deepEqual(
    checkAssertion(makeAssertion(registration.key, { signCount: 1 }), key, expect),
    { signCount: 1 },
  );
  assert.throws(
    () =>
      checkAssertion(makeAssertion(registration.key, { signCount: 0 }), { ...key, signCount: 1 }, expect),
    /sign count did not rise/,
  );
});

test("a repeated assertion with the same sign count is refused", () => {
  const registration = makeRegistration({ signCount: 2 });
  const registered = readRegistration(registration.input, expect);
  const assertionData = makeAssertion(registration.key, { signCount: 3 });
  const first = checkAssertion(assertionData, registered, expect);
  assert.deepEqual(first, { signCount: 3 });
  assert.throws(
    () =>
      checkAssertion(
        assertionData,
        { publicKeyJwk: registered.publicKeyJwk, signCount: first.signCount },
        expect,
      ),
    /sign count did not rise/,
  );
});

test("an assertion with a tampered, empty, truncated or wrongly signed signature is refused", () => {
  const registration = makeRegistration({ signCount: 1 });
  const key = readRegistration(registration.input, expect);
  const assertionData = makeAssertion(registration.key, { signCount: 2 });

  const tampered = Uint8Array.from(assertionData.signature);
  tampered[tampered.length - 1]! ^= 0xff;
  assert.throws(
    () => checkAssertion({ ...assertionData, signature: tampered }, key, expect),
    /bad signature/,
  );
  assert.throws(
    () => checkAssertion({ ...assertionData, signature: new Uint8Array() }, key, expect),
    /bad signature/,
  );
  assert.throws(
    () =>
      checkAssertion(
        { ...assertionData, signature: assertionData.signature.subarray(0, 4) },
        key,
        expect,
      ),
    /bad signature/,
  );

  const otherKey = makeKey();
  const signedByOther = {
    ...assertionData,
    signature: signAssertion(
      otherKey.privateKey,
      assertionData.clientDataJSON,
      assertionData.authenticatorData,
    ),
  };
  assert.throws(() => checkAssertion(signedByOther, key, expect), /bad signature/);

  const changedAuth = {
    ...assertionData,
    authenticatorData: assertionAuthData({ signCount: 3 }),
  };
  assert.throws(() => checkAssertion(changedAuth, key, expect), /bad signature/);
});

test("an assertion with an unusable public key is refused", () => {
  const registration = makeRegistration();
  const assertionData = makeAssertion(registration.key, { signCount: 1 });
  const badKeys: JsonWebKey[] = [
    { kty: "EC", crv: "P-256", x: "AA", y: "AA" },
    {},
    { kty: "oct", k: "AA" },
    { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43) },
    { kty: "EC", crv: "P-256", x: 7 as unknown as string, y: "AA" },
  ];
  for (const publicKeyJwk of badKeys) {
    assert.throws(
      () => checkAssertion(assertionData, { publicKeyJwk, signCount: 0 }, expect),
      /invalid public key/,
    );
  }
});

test("client data with whitespace and reordered fields is accepted for an assertion", () => {
  const registration = makeRegistration();
  const key = readRegistration(registration.input, expect);
  const text = `{ "origin" : ${JSON.stringify(ORIGIN)}, "challenge" : ${JSON.stringify(challenge)}, "type" : "webauthn.get" }`;
  const clientDataJSON = new TextEncoder().encode(text);
  const assertionData = makeAssertion(registration.key, { clientDataJSON, signCount: 1 });
  assert.deepEqual(checkAssertion(assertionData, key, expect), { signCount: 1 });
});

test("the passkey list is empty and empty or unknown ids give null", () => {
  const { db, store } = openStore();
  try {
    assert.deepEqual(store.active(), []);
    assert.equal(store.get(""), null);
    assert.equal(store.get("missing"), null);
    assert.throws(() => store.used("", 1), /no passkey/);
    assert.throws(() => store.retire(""), /no passkey/);
  } finally {
    db.close();
  }
});

test("adding a passkey refuses a negative count, wrong or missing fields and duplicate ids", () => {
  const { db, store } = openStore();
  try {
    const base = passkeyInput("cred-1");
    assert.throws(
      () => store.add({ ...base, credentialId: "neg", signCount: -1 }),
      /CHECK|constraint/i,
    );
    assert.throws(
      () =>
        store.add({
          ...base,
          credentialId: "text-count",
          signCount: "one" as unknown as number,
        }),
      /INTEGER|constraint|type/i,
    );
    assert.throws(
      () => store.add({ ...base, credentialId: "null-name", name: null as unknown as string }),
      /NOT NULL|constraint/i,
    );
    assert.throws(
      () => store.add({ ...base, credentialId: null as unknown as string }),
      /NOT NULL|constraint/i,
    );
    assert.throws(
      () =>
        store.add({
          ...base,
          credentialId: "null-key",
          publicKeyJwk: null as unknown as string,
        }),
      /NOT NULL|constraint/i,
    );
    const first = store.add(base);
    assert.equal(first.signCount, 0);
    assert.throws(
      () => store.add({ ...passkeyInput("cred-1"), name: "Second" }),
      /UNIQUE|constraint/i,
    );
    assert.equal(store.get("cred-1")?.name, "Laptop");
  } finally {
    db.close();
  }
});

test("active passkeys are listed by creation time and insertion order on ties", () => {
  const db = new DatabaseSync(":memory:");
  for (const sql of MIGRATIONS) db.exec(sql);
  try {
    let tick = Date.parse("2026-12-16T09:00:00Z");
    const store = new PasskeyStore(db, () => new Date(tick).toISOString());
    store.add(passkeyInput("first"));
    store.add(passkeyInput("same-time"));
    tick += 60_000;
    store.add(passkeyInput("later"));
    assert.equal(store.get("first")?.createdAt, "2026-12-16T09:00:00.000Z");
    assert.deepEqual(
      store.active().map((passkey) => passkey.credentialId),
      ["first", "same-time", "later"],
    );
  } finally {
    db.close();
  }
});

test("using a passkey updates its count and last used time only when the count rises", () => {
  const { db, store } = openStore();
  try {
    const added = store.add(passkeyInput("cred-1", { signCount: 0 }));
    assert.equal(added.lastUsedAt, null);
    const afterOne = store.used("cred-1", 1);
    assert.equal(afterOne.signCount, 1);
    assert.ok(afterOne.lastUsedAt);
    const savedTime = afterOne.lastUsedAt;
    assert.throws(() => store.used("cred-1", 1), /did not rise/);
    assert.throws(() => store.used("cred-1", 0), /did not rise/);
    assert.equal(store.get("cred-1")?.signCount, 1);
    assert.equal(store.get("cred-1")?.lastUsedAt, savedTime);
  } finally {
    db.close();
  }
});

test("using a passkey repeatedly with both counts zero is allowed", () => {
  const { db, store } = openStore();
  try {
    store.add(passkeyInput("cred-zero", { signCount: 0 }));
    const first = store.used("cred-zero", 0);
    assert.equal(first.signCount, 0);
    const firstTime = first.lastUsedAt;
    const second = store.used("cred-zero", 0);
    assert.equal(second.signCount, 0);
    assert.notEqual(second.lastUsedAt, firstTime);
  } finally {
    db.close();
  }
});

test("the store accepts the largest count and refuses any repeat or smaller count after it", () => {
  const { db, store } = openStore();
  try {
    store.add(passkeyInput("cred-max", { signCount: 0xfffffffe }));
    assert.equal(store.used("cred-max", 0xffffffff).signCount, 0xffffffff);
    for (const count of [0xffffffff, 0xfffffffe, 0]) {
      assert.throws(() => store.used("cred-max", count), /did not rise/);
    }
    assert.equal(store.get("cred-max")?.signCount, 0xffffffff);
  } finally {
    db.close();
  }
});

test("retiring a passkey hides it, keeps the row and its fields, and refuses further use", () => {
  const { db, store } = openStore();
  try {
    const added = store.add(passkeyInput("cred-retire", { signCount: 2 }));
    const used = store.used("cred-retire", 3);
    store.add(passkeyInput("cred-keep"));
    store.retire("cred-retire");
    assert.equal(store.get("cred-retire"), null);
    assert.deepEqual(
      store.active().map((passkey) => passkey.credentialId),
      ["cred-keep"],
    );
    assert.throws(() => store.used("cred-retire", 4), /no passkey/);
    assert.throws(() => store.retire("cred-retire"), /no passkey/);
    const row = db
      .prepare("SELECT * FROM passkeys WHERE credential_id = ?")
      .get("cred-retire") as Record<string, unknown> | undefined;
    assert.ok(row);
    assert.equal(row.sign_count, 3);
    assert.equal(row.last_used_at, used.lastUsedAt);
    assert.equal(row.created_at, added.createdAt);
    assert.equal(typeof row.retired_at, "string");
    assert.ok(String(row.retired_at));
    assert.throws(
      () => db.prepare("DELETE FROM passkeys WHERE credential_id = ?").run("cred-retire"),
      /never deleted/,
    );
  } finally {
    db.close();
  }
});

test("a retired credential id cannot be added back as a new passkey", () => {
  const { db, store } = openStore();
  try {
    store.add(passkeyInput("cred-once"));
    store.retire("cred-once");
    assert.throws(() => store.add(passkeyInput("cred-once")), /UNIQUE|constraint/i);
  } finally {
    db.close();
  }
});

test("a passkey challenge can be used once and repeated use is refused", () => {
  const challenges = new Challenges({ now: () => 1_000 });
  const issued = challenges.make("approve:approval-1");
  assert.equal(challenges.use(issued, "approve:approval-1"), true);
  assert.equal(challenges.use(issued, "approve:approval-1"), false);
  assert.equal(challenges.use(issued, "approve:approval-1"), false);
});

test("a passkey challenge is refused for a different purpose", () => {
  const challenges = new Challenges({ now: () => 1_000 });
  const issued = challenges.make("approve:approval-1");
  assert.equal(challenges.use(issued, "approve:approval-2"), false);
  const register = challenges.make("register");
  assert.equal(challenges.use(register, "register"), true);
});

test("a passkey challenge is usable just before expiry and refused at expiry", () => {
  let now = 1_000;
  const challenges = new Challenges({ ttlMs: 500, now: () => now });
  const before = challenges.make("approve:approval-1");
  now += 499;
  assert.equal(challenges.use(before, "approve:approval-1"), true);

  const at = challenges.make("approve:approval-2");
  now += 500;
  assert.equal(challenges.use(at, "approve:approval-2"), false);
  assert.equal(challenges.use(at, "approve:approval-2"), false);
});
