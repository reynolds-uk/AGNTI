import { test } from "node:test";
import assert from "node:assert/strict";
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

interface Context {
  dir: string;
  record: RecordStore;
  deps: PasskeyDeps;
  passkeys: PasskeyStore;
  approvals: ApprovalStore;
  jobs: JobStore;
}

function makeContext(t: { after: (fn: () => void) => void }): Context {
  const dir = mkdtempSync(join(tmpdir(), "agnti-passkey-routes-edges-"));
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
  expiresAt = new Date(Date.now() + 5 * 60_000).toISOString(),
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
    expiresAt,
  });
  return { jobId, approvalId };
}

function addFakePasskey(context: Context, credentialId: string, name = "My Face ID"): void {
  context.passkeys.add({
    credentialId,
    publicKeyJwk: JSON.stringify({ kty: "EC", crv: "P-256", x: "AA", y: "AA" }),
    signCount: 0,
    name,
  });
}

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

function shapedBody(credentialId: string): {
  answer: string;
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
} {
  return {
    answer: "approve",
    credentialId,
    clientDataJSON: b64("{}"),
    authenticatorData: b64("AA"),
    signature: b64("AA"),
  };
}

test("register refuses non-object bodies with 400", (t) => {
  const context = makeContext(t);
  for (const body of [null, undefined, [], "text", 42, true]) {
    assert.deepEqual(register(context.deps, body), {
      status: 400,
      body: { error: "Invalid request" },
    });
  }
});

test("register enforces the 1 to 40 character name boundary", (t) => {
  const context = makeContext(t);
  const nameError = { status: 400, body: { error: "Name must be 1 to 40 characters" } };
  for (const name of ["", "a".repeat(41), "a".repeat(1000), " ", "\t\n ", undefined]) {
    assert.deepEqual(register(context.deps, { name }), nameError);
  }
  for (const name of ["a", "a".repeat(40)]) {
    assert.deepEqual(register(context.deps, { name }), {
      status: 400,
      body: { error: "Could not add this Face ID" },
    });
  }
});

test("register rejects wrong types for a name with the name error", (t) => {
  const context = makeContext(t);
  const nameError = { status: 400, body: { error: "Name must be 1 to 40 characters" } };
  for (const name of [null, 7, ["a"], { name: "a" }, true]) {
    assert.deepEqual(register(context.deps, { name }), nameError);
  }
});

test("register counts emoji as two name units and allows quotes and non-English letters", (t) => {
  const context = makeContext(t);
  assert.deepEqual(register(context.deps, { name: "😀".repeat(20) }), {
    status: 400,
    body: { error: "Could not add this Face ID" },
  });
  assert.deepEqual(register(context.deps, { name: "😀".repeat(20) + "a" }), {
    status: 400,
    body: { error: "Name must be 1 to 40 characters" },
  });
  assert.deepEqual(register(context.deps, { name: "Zoë's \"Face ID\" 🔑 日本語" }), {
    status: 400,
    body: { error: "Could not add this Face ID" },
  });
});

test("register refuses missing, empty and malformed attestation fields", (t) => {
  const context = makeContext(t);
  const expected = { status: 400, body: { error: "Could not add this Face ID" } };
  const badValues = [undefined, "", 42, [], "not base64!", "a+b/", "===="];
  for (const field of ["clientDataJSON", "attestationObject"] as const) {
    for (const bad of badValues) {
      const body: Record<string, unknown> = {
        name: "My Face ID",
        clientDataJSON: b64("{}"),
        attestationObject: b64("AA"),
      };
      body[field] = bad;
      assert.deepEqual(register(context.deps, body), expected);
    }
  }
});

test("register refuses base64url client data with no usable challenge", (t) => {
  const context = makeContext(t);
  const expected = { status: 400, body: { error: "Could not add this Face ID" } };
  const clientDataValues = [
    "not json",
    "[]",
    "{}",
    JSON.stringify({ challenge: "" }),
    JSON.stringify({ challenge: 7 }),
    JSON.stringify({ challenge: null }),
    JSON.stringify({ challenge: "never-issued" }),
  ];
  for (const clientData of clientDataValues) {
    assert.deepEqual(
      register(context.deps, {
        name: "My Face ID",
        clientDataJSON: b64(clientData),
        attestationObject: b64("AA"),
      }),
      expected,
    );
  }
});

test("registrationOptions returns the owner identity and a fresh challenge each time", (t) => {
  const context = makeContext(t);
  const first = registrationOptions(context.deps);
  const second = registrationOptions(context.deps);
  assert.equal(first.status, 200);
  assert.deepEqual(
    { ...(first.body as { challenge: string; rpId: string; userId: string; userName: string }) },
    {
      challenge: (first.body as { challenge: string }).challenge,
      rpId: RP_ID,
      userId: Buffer.from("owner", "utf8").toString("base64url"),
      userName: "owner",
    },
  );
  const firstFields = first.body as { challenge: string };
  const secondFields = second.body as { challenge: string };
  assert.match(firstFields.challenge, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(firstFields.challenge, secondFields.challenge);
});

test("approvalOptions returns 404 for an unknown approval and repeats the same answer", (t) => {
  const context = makeContext(t);
  const expected = { status: 404, body: { error: "Approval not found" } };
  assert.deepEqual(approvalOptions(context.deps, "missing-approval"), expected);
  assert.deepEqual(approvalOptions(context.deps, "missing-approval"), expected);
});

test("approvalOptions refuses expired and answered approvals with 409", (t) => {
  const context = makeContext(t);
  const expired = waitingSpend(context, "expired", "2000-01-01T00:00:00.000Z");
  assert.deepEqual(approvalOptions(context.deps, expired.approvalId), {
    status: 409,
    body: { error: "This approval is not waiting" },
  });

  const answered = waitingSpend(context, "answered");
  context.approvals.answer(answered.approvalId, "approve", "session");
  assert.deepEqual(approvalOptions(context.deps, answered.approvalId), {
    status: 409,
    body: { error: "This approval is not waiting" },
  });
});

test("approvalOptions refuses when no passkey is active with 409", (t) => {
  const context = makeContext(t);
  const { approvalId } = waitingSpend(context, "no-passkey");
  const expected = { status: 409, body: { error: "No Face ID set up yet" } };
  assert.deepEqual(approvalOptions(context.deps, approvalId), expected);

  addFakePasskey(context, "cred-retired");
  context.passkeys.retire("cred-retired");
  assert.deepEqual(approvalOptions(context.deps, approvalId), expected);
});

test("approvalOptions lists active credential ids in order and omits retired ones", (t) => {
  const context = makeContext(t);
  const { approvalId } = waitingSpend(context, "order");
  addFakePasskey(context, "cred-first", "First");
  addFakePasskey(context, "cred-second", "Second");
  addFakePasskey(context, "cred-third", "Third");
  context.passkeys.retire("cred-second");

  const response = approvalOptions(context.deps, approvalId);
  assert.equal(response.status, 200);
  const body = response.body as { challenge: string; rpId: string; credentialIds: string[] };
  assert.equal(body.rpId, RP_ID);
  assert.deepEqual(body.credentialIds, ["cred-first", "cred-third"]);
  assert.match(body.challenge, /^[A-Za-z0-9_-]+$/);
});

test("answerWithPasskey refuses non-object bodies and invalid answers with 400", (t) => {
  const context = makeContext(t);
  const invalid = { status: 400, body: { error: "Invalid request" } };
  for (const body of [null, undefined, [], "text", 42, true]) {
    assert.deepEqual(answerWithPasskey(context.deps, "any", body), invalid);
  }
  for (const answer of [undefined, "", "Approve", "YES", null, 1, ["approve"]]) {
    assert.deepEqual(
      answerWithPasskey(context.deps, "any", { ...shapedBody("cred"), answer }),
      invalid,
    );
  }
});

test("answerWithPasskey refuses missing or empty credentialId with 400", (t) => {
  const context = makeContext(t);
  const invalid = { status: 400, body: { error: "Invalid request" } };
  for (const credentialId of [undefined, "", 7, null, [], {}]) {
    assert.deepEqual(
      answerWithPasskey(context.deps, "any", { ...shapedBody("cred"), credentialId }),
      invalid,
    );
  }
});

test("answerWithPasskey refuses malformed base64url values with 400 before lookup", (t) => {
  const context = makeContext(t);
  const invalid = { status: 400, body: { error: "Invalid request" } };
  const badValues = [undefined, "", 42, null, [], "not base64!", "a+b/", "===="];
  for (const field of ["clientDataJSON", "authenticatorData", "signature"] as const) {
    for (const bad of badValues) {
      const body: Record<string, unknown> = shapedBody("cred");
      body[field] = bad;
      assert.deepEqual(answerWithPasskey(context.deps, "missing-approval", body), invalid);
    }
  }
});

test("answerWithPasskey returns 404 for an unknown approval and repeats the same answer", (t) => {
  const context = makeContext(t);
  const expected = { status: 404, body: { error: "Approval not found" } };
  const body = shapedBody("cred");
  assert.deepEqual(answerWithPasskey(context.deps, "missing-approval", body), expected);
  assert.deepEqual(answerWithPasskey(context.deps, "missing-approval", body), expected);
});

test("answerWithPasskey refuses an approval answered outside passkey with 409", (t) => {
  const context = makeContext(t);
  const { approvalId } = waitingSpend(context, "answered-outside");
  context.approvals.answer(approvalId, "approve", "session");
  const response = answerWithPasskey(context.deps, approvalId, shapedBody("unknown-credential"));
  assert.deepEqual(response, {
    status: 409,
    body: { error: "This approval was already answered" },
  });
  assert.equal(context.approvals.get(approvalId)?.answeredHow, "session");
});

test("answerWithPasskey refuses an unknown or very long credentialId with 401", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "unknown-credential");
  const expected = { status: 401, body: { error: "Face ID did not match" } };
  for (const credentialId of ["missing-credential", "x".repeat(10_000)]) {
    assert.deepEqual(
      answerWithPasskey(context.deps, approvalId, shapedBody(credentialId)),
      expected,
    );
  }
  assert.equal(context.approvals.get(approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(jobId)?.status, "needs-you");
});

test("answerWithPasskey refuses a known passkey with unusable client data with 401", (t) => {
  const context = makeContext(t);
  const { jobId, approvalId } = waitingSpend(context, "bad-client-data");
  addFakePasskey(context, "cred-known");
  const expected = { status: 401, body: { error: "Face ID did not match" } };
  const clientDataValues = [
    "not json",
    "[]",
    "{}",
    JSON.stringify({ challenge: "" }),
    JSON.stringify({ challenge: 5 }),
    JSON.stringify({ challenge: null }),
    JSON.stringify({ challenge: "never-issued" }),
  ];
  for (const clientData of clientDataValues) {
    assert.deepEqual(
      answerWithPasskey(context.deps, approvalId, {
        ...shapedBody("cred-known"),
        clientDataJSON: b64(clientData),
      }),
      expected,
    );
  }
  assert.equal(context.approvals.get(approvalId)?.state, "waiting");
  assert.equal(context.jobs.get(jobId)?.status, "needs-you");
});
