import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { JsonWebKey, KeyObject } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Challenges } from "../src/auth/challenges.ts";
import { PasskeyStore } from "../src/auth/passkeys.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { RecordStore } from "../src/record/record.ts";
import {
  answerWithPasskey,
  approvalOptions,
  register,
  registrationOptions,
} from "../src/http/passkey-routes.ts";
import type { PasskeyDeps } from "../src/http/passkey-routes.ts";

const RP_ID = "record.example.test";
const ORIGIN = "https://record.example.test";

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

function clientData(type: string, challenge: string, overrides: Overrides = {}): Uint8Array {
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

function makeRegistration(challenge: string, overrides: Overrides = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const credentialId = randomBytes(16);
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
    input: {
      clientDataJSON: clientData("webauthn.create", challenge, overrides),
      attestationObject,
    },
  };
}

function assertionAuthData(challenge: string, overrides: Overrides = {}): Uint8Array {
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
  challenge: string,
  overrides: Overrides = {},
): { clientDataJSON: Uint8Array; authenticatorData: Uint8Array; signature: Uint8Array } {
  const clientDataJSON = clientData("webauthn.get", challenge, overrides);
  const authenticatorData = assertionAuthData(challenge, overrides);
  const signature = signAssertion(privateKey, clientDataJSON, authenticatorData);
  return { clientDataJSON, authenticatorData, signature };
}

function encodedAssertion(
  registration: ReturnType<typeof makeRegistration>,
  challenge: string,
  overrides: Overrides = {},
): { clientDataJSON: string; authenticatorData: string; signature: string } {
  const data = assertion(registration.privateKey, challenge, { signCount: 1, ...overrides });
  return {
    clientDataJSON: Buffer.from(data.clientDataJSON).toString("base64url"),
    authenticatorData: Buffer.from(data.authenticatorData).toString("base64url"),
    signature: Buffer.from(data.signature).toString("base64url"),
  };
}

interface Context {
  dir: string;
  record: RecordStore;
  deps: PasskeyDeps;
  passkeys: PasskeyStore;
  approvals: ApprovalStore;
  jobs: JobStore;
}

function makeContext(t: { after: (fn: () => void) => void }): Context {
  const dir = mkdtempSync(join(tmpdir(), "agnti-passkey-routes-"));
  const record = new RecordStore({ path: join(dir, "record.sqlite") });
  const challenges = new Challenges();
  const passkeys = new PasskeyStore(record.db);
  const approvals = new ApprovalStore(record.db);
  const jobs = new JobStore(record.db);
  const deps: PasskeyDeps = {
    challenges,
    passkeys,
    approvals,
    jobs,
    rpId: RP_ID,
    origins: [ORIGIN],
  };
  t.after(() => {
    try {
      (record as unknown as { close?: () => void }).close?.();
    } catch {
      // The temporary file is removed below either way.
    }
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, record, deps, passkeys, approvals, jobs };
}

function waitingSpend(
  context: Context,
  suffix: string,
): { jobId: string; approvalId: string } {
  const jobId = `job-${suffix}`;
  context.jobs.create({
    id: jobId,
    title: "A spend",
    lane: "research",
    budgetPence: 5000,
  });
  context.jobs.waitFor(jobId, "Waiting for approval");
  const approvalId = `approval-${suffix}`;
  context.approvals.create({
    id: approvalId,
    jobId,
    amountPence: 1200,
    reason: "A tool",
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  });
  return { jobId, approvalId };
}

function addPasskey(context: Context, name = "My Face ID") {
  const optionsResponse = registrationOptions(context.deps);
  assert.equal(optionsResponse.status, 200);
  const options = optionsResponse.body as { challenge: string; rpId: string; userName: string };
  assert.equal(options.rpId, RP_ID);
  assert.equal(options.userName, "owner");
  const registration = makeRegistration(options.challenge);
  const result = register(context.deps, {
    name,
    clientDataJSON: Buffer.from(registration.input.clientDataJSON).toString("base64url"),
    attestationObject: Buffer.from(registration.input.attestationObject).toString("base64url"),
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { credentialId: registration.credentialId });
  return registration;
}

function optionFields(response: { body: object }): {
  challenge: string;
  rpId: string;
  credentialIds: string[];
} {
  return response.body as { challenge: string; rpId: string; credentialIds: string[] };
}

test("registers and approves a waiting spend with a good assertion", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "one");
  const registration = addPasskey(context);

  const optionsResponse = approvalOptions(context.deps, approvalId);
  assert.equal(optionsResponse.status, 200);
  const options = optionFields(optionsResponse);
  assert.equal(options.rpId, RP_ID);
  assert.deepEqual(options.credentialIds, [registration.credentialId]);

  const response = answerWithPasskey(context.deps, approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...encodedAssertion(registration, options.challenge),
  });
  assert.equal(response.status, 200);
  assert.equal(context.approvals.get(approvalId)?.state, "approved");
  assert.equal(context.approvals.get(approvalId)?.answeredHow, "passkey");
  assert.equal(context.jobs.get(jobId)?.status, "queued");
});

test("declines a waiting spend and stops the job", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "decline");
  const registration = addPasskey(context);
  const options = optionFields(approvalOptions(context.deps, approvalId));

  const response = answerWithPasskey(context.deps, approvalId, {
    answer: "decline",
    credentialId: registration.credentialId,
    ...encodedAssertion(registration, options.challenge),
  });
  assert.equal(response.status, 200);
  assert.equal(context.approvals.get(approvalId)?.state, "declined");
  const job = context.jobs.get(jobId);
  assert.equal(job?.status, "stopped");
  assert.equal(job?.verdict, "Not approved");
});

test("refuses a challenge made for another approval", (t) => {
  const context = makeContext(t);
  const first = waitingSpend(context, "first");
  const second = waitingSpend(context, "second");
  const registration = addPasskey(context);
  const secondOptions = optionFields(approvalOptions(context.deps, second.approvalId));

  const response = answerWithPasskey(context.deps, first.approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...encodedAssertion(registration, secondOptions.challenge),
  });
  assert.equal(response.status, 401);
  assert.equal(context.approvals.get(first.approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(first.jobId)?.status, "needs-you");
});

test("refuses a replayed challenge", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "replay");
  const registration = addPasskey(context);
  const options = optionFields(approvalOptions(context.deps, approvalId));
  const good = encodedAssertion(registration, options.challenge);

  const tampered = Buffer.from(good.signature, "base64url");
  tampered[tampered.length - 1]! ^= 0xff;
  const first = answerWithPasskey(context.deps, approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...good,
    signature: tampered.toString("base64url"),
  });
  assert.equal(first.status, 401);

  const replay = answerWithPasskey(context.deps, approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...good,
  });
  assert.equal(replay.status, 401);
  assert.equal(context.approvals.get(approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(jobId)?.status, "needs-you");
});

test("refuses a wrong signature with 401", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "signature");
  const registration = addPasskey(context);
  const options = optionFields(approvalOptions(context.deps, approvalId));
  const good = encodedAssertion(registration, options.challenge);
  const tampered = Buffer.from(good.signature, "base64url");
  tampered[0]! ^= 0xff;

  const response = answerWithPasskey(context.deps, approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...good,
    signature: tampered.toString("base64url"),
  });
  assert.equal(response.status, 401);
  assert.equal((response.body as { error: string }).error, "Face ID did not match");
  assert.equal(context.approvals.get(approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(jobId)?.status, "needs-you");
});

test("refuses a retired passkey", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "retired");
  const registration = addPasskey(context);
  const options = optionFields(approvalOptions(context.deps, approvalId));
  context.passkeys.retire(registration.credentialId);

  const response = answerWithPasskey(context.deps, approvalId, {
    answer: "approve",
    credentialId: registration.credentialId,
    ...encodedAssertion(registration, options.challenge),
  });
  assert.equal(response.status, 401);
  assert.equal(context.approvals.get(approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(jobId)?.status, "needs-you");
});

test("refuses an approval that was already answered with 409", (t) => {
  const context = makeContext(t);
  const { approvalId } = waitingSpend(context, "answered");
  const registration = addPasskey(context);
  const options = optionFields(approvalOptions(context.deps, approvalId));
  const body = {
    answer: "approve",
    credentialId: registration.credentialId,
    ...encodedAssertion(registration, options.challenge),
  };
  assert.equal(answerWithPasskey(context.deps, approvalId, body).status, 200);

  assert.equal(approvalOptions(context.deps, approvalId).status, 409);
  assert.equal(answerWithPasskey(context.deps, approvalId, body).status, 409);
});
