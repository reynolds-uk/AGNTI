import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const RP_ID = "record.example.test";
const ORIGIN = "https://record.example.test";
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-passkey-api-"));
  const data = join(root, "data");
  return { root, data, done: () => rmSync(root, { recursive: true, force: true }) };
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie")!.split(";")[0];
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

function makeRegistration(challenge: string, rpId: string, origin: string) {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const credentialId = randomBytes(16);
  const authData = concat([
    createHash("sha256").update(rpId).digest(),
    new Uint8Array([0x45]),
    u32(0),
    new Uint8Array(16),
    u16(credentialId.length),
    credentialId,
    coseKey(Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")),
  ]);
  const attestationObject = cbor(
    new Map<string, unknown>([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]),
  );
  const clientDataJSON = new TextEncoder().encode(
    JSON.stringify({
      type: "webauthn.create",
      challenge,
      origin,
      crossOrigin: false,
    }),
  );
  return {
    credentialId: credentialId.toString("base64url"),
    clientDataJSON: Buffer.from(clientDataJSON).toString("base64url"),
    attestationObject: Buffer.from(attestationObject).toString("base64url"),
  };
}

test("signed out, each passkey route answers 401", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, allowedOrigins: [ORIGIN] });
  try {
    const routes: [string, object][] = [
      ["/api/passkeys/options", {}],
      ["/api/passkeys", { name: "Phone" }],
      ["/api/approvals/missing/passkey-options", {}],
      ["/api/approvals/missing/passkey", { answer: "approve" }],
    ];
    for (const [path, payload] of routes) {
      const response = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: H,
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 401, path);
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("a passkey change without the app header is refused", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, allowedOrigins: [ORIGIN] });
  try {
    const cookie = await signIn(s.url, t.data);
    const paths = [
      "/api/passkeys/options",
      "/api/passkeys",
      "/api/approvals/missing/passkey-options",
      "/api/approvals/missing/passkey",
    ];
    for (const path of paths) {
      const response = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: "{}",
      });
      assert.equal(response.status, 403, path);
    }
    const foreign = await fetch(`${s.url}/api/passkeys/options`, {
      method: "POST",
      headers: { ...H, cookie, Origin: "https://evil.example" },
      body: "{}",
    });
    assert.equal(foreign.status, 403);
  } finally {
    await s.close();
    t.done();
  }
});

test("registration options then a registration through the routes", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, allowedOrigins: [ORIGIN] });
  try {
    const cookie = await signIn(s.url, t.data);
    const optionsResponse = await fetch(`${s.url}/api/passkeys/options`, {
      method: "POST",
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(optionsResponse.status, 200);
    const options = await optionsResponse.json() as {
      challenge: string;
      rpId: string;
      userId: string;
      userName: string;
    };
    assert.equal(options.rpId, RP_ID);
    assert.equal(options.userName, "owner");
    assert.ok(options.challenge.length > 0);
    assert.ok(options.userId.length > 0);

    const registration = makeRegistration(options.challenge, options.rpId, ORIGIN);
    const registerResponse = await fetch(`${s.url}/api/passkeys`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({
        name: "My Face ID",
        clientDataJSON: registration.clientDataJSON,
        attestationObject: registration.attestationObject,
      }),
    });
    assert.equal(registerResponse.status, 200);
    assert.deepEqual(await registerResponse.json(), { credentialId: registration.credentialId });
  } finally {
    await s.close();
    t.done();
  }
});

test("rpId comes from the option, else localhost when no origin is allowed", async () => {
  const t = tmp();
  const s = await startServer({
    dataDir: t.data,
    port: 0,
    allowedOrigins: [ORIGIN],
    rpId: "custom.example.test",
  });
  try {
    const cookie = await signIn(s.url, t.data);
    const response = await fetch(`${s.url}/api/passkeys/options`, {
      method: "POST",
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { rpId: string }).rpId, "custom.example.test");
  } finally {
    await s.close();
    t.done();
  }

  const t2 = tmp();
  const s2 = await startServer({ dataDir: t2.data, port: 0 });
  try {
    const cookie = await signIn(s2.url, t2.data);
    const response = await fetch(`${s2.url}/api/passkeys/options`, {
      method: "POST",
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { rpId: string }).rpId, "localhost");
  } finally {
    await s2.close();
    t2.done();
  }
});
