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
import { register } from "../src/http/passkey-routes.ts";
import type { PasskeyDeps } from "../src/http/passkey-routes.ts";

const RP_ID = "record.example.test";
const ORIGIN = "https://record.example.test";

function makeDeps(t: { after: (fn: () => void) => void }): PasskeyDeps {
  const dir = mkdtempSync(join(tmpdir(), "agnti-passkey-limit-"));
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
  return deps;
}

function addPasskeys(deps: PasskeyDeps, count: number): void {
  for (let index = 0; index < count; index += 1) {
    deps.passkeys.add({
      credentialId: `credential-${index}`,
      publicKeyJwk: JSON.stringify({ kty: "EC", crv: "P-256", x: "AA", y: "AA" }),
      signCount: 0,
      name: `Face ID ${index + 1}`,
    });
  }
}

test("register refuses an eleventh Face ID with 409", (t) => {
  const deps = makeDeps(t);
  addPasskeys(deps, 10);
  assert.deepEqual(register(deps, { name: "My Face ID" }), {
    status: 409,
    body: { error: "You have 10 Face ID set-ups already" },
  });
});

test("register is not refused for a tenth Face ID with 409", (t) => {
  const deps = makeDeps(t);
  addPasskeys(deps, 9);
  const response = register(deps, { name: "My Face ID" });
  assert.notEqual(response.status, 409);
});
