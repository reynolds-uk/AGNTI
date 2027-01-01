import type { webcrypto } from "node:crypto";
import { Challenges } from "../auth/challenges.ts";
import { PasskeyStore } from "../auth/passkeys.ts";
import { CREDENTIAL_ID, checkAssertion, readRegistration } from "../auth/passkey.ts";
import { ApprovalStore } from "../jobs/approvals.ts";
import { JobStore } from "../jobs/jobs.ts";

export interface PasskeyDeps {
  challenges: Challenges;
  passkeys: PasskeyStore;
  approvals: ApprovalStore;
  jobs: JobStore;
  rpId: string;
  origins: string[];
  /** The server's own clock, in milliseconds. */
  now?: () => number;
}

type Response = { status: number; body: object };

/** The job was stopped while it waited, so its approval has nothing left to start. */
export const JOB_NOT_WAITING = "This job was stopped, so there is nothing left to answer.";

const utf8 = new TextDecoder("utf-8", { fatal: true });
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function fail(status: number, error: string): Response {
  return { status, body: { error } };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function decodeBase64url(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !BASE64URL.test(value)) return null;
  try {
    return new Uint8Array(Buffer.from(value, "base64url"));
  } catch {
    return null;
  }
}

function readChallenge(clientDataJSON: Uint8Array): string | null {
  try {
    const parsed = JSON.parse(utf8.decode(clientDataJSON)) as unknown;
    const record = asRecord(parsed);
    if (!record) return null;
    return typeof record.challenge === "string" && record.challenge.length > 0
      ? record.challenge
      : null;
  } catch {
    return null;
  }
}

export function registrationOptions(d: PasskeyDeps): Response {
  const challenge = d.challenges.make("register");
  return {
    status: 200,
    body: {
      challenge,
      rpId: d.rpId,
      userId: Buffer.from("owner", "utf8").toString("base64url"),
      userName: "owner",
    },
  };
}

export function register(d: PasskeyDeps, body: unknown): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "Invalid request");

  const name = input.name;
  if (typeof name !== "string" || name.length < 1 || name.length > 40 || name.trim().length === 0) {
    return fail(400, "Name must be 1 to 40 characters");
  }
  if (d.passkeys.active().length >= 10) return fail(409, "You have 10 Face ID set-ups already");

  const clientDataJSON = decodeBase64url(input.clientDataJSON);
  const attestationObject = decodeBase64url(input.attestationObject);
  if (!clientDataJSON || !attestationObject) return fail(400, "Could not add this Face ID");

  const challenge = readChallenge(clientDataJSON);
  if (!challenge) return fail(400, "Could not add this Face ID");
  if (!d.challenges.use(challenge, "register")) return fail(400, "Could not add this Face ID");

  try {
    const result = readRegistration(
      { clientDataJSON, attestationObject },
      { challenge, origins: d.origins, rpId: d.rpId },
    );
    d.passkeys.add({
      credentialId: result.credentialId,
      publicKeyJwk: JSON.stringify(result.publicKeyJwk),
      signCount: result.signCount,
      name,
    });
    return { status: 200, body: { credentialId: result.credentialId } };
  } catch {
    return fail(400, "Could not add this Face ID");
  }
}

export function approvalOptions(d: PasskeyDeps, approvalId: string): Response {
  const approval = d.approvals.get(approvalId);
  if (!approval) return fail(404, "Approval not found");
  if (approval.state !== "waiting" || Date.parse(approval.expiresAt) <= (d.now ?? Date.now)()) {
    return fail(409, "This approval is not waiting");
  }
  if (d.jobs.get(approval.jobId)?.status !== "needs-you") return fail(409, JOB_NOT_WAITING);

  const active = d.passkeys.active();
  if (active.length === 0) return fail(409, "No Face ID set up yet");

  return {
    status: 200,
    body: {
      challenge: d.challenges.make(`approve:${approvalId}`),
      rpId: d.rpId,
      credentialIds: active.map((passkey) => passkey.credentialId),
    },
  };
}

export function answerWithPasskey(
  d: PasskeyDeps,
  approvalId: string,
  body: unknown,
): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "Invalid request");

  const answer = input.answer;
  if (answer !== "approve" && answer !== "decline") return fail(400, "Invalid request");
  if (typeof input.credentialId !== "string" || input.credentialId.length === 0) {
    return fail(400, "Invalid request");
  }

  const clientDataJSON = decodeBase64url(input.clientDataJSON);
  const authenticatorData = decodeBase64url(input.authenticatorData);
  const signature = decodeBase64url(input.signature);
  if (!clientDataJSON || !authenticatorData || !signature) return fail(400, "Invalid request");

  const approval = d.approvals.get(approvalId);
  if (!approval) return fail(404, "Approval not found");
  if (approval.state !== "waiting") return fail(409, "This approval was already answered");
  if (d.jobs.get(approval.jobId)?.status !== "needs-you") return fail(409, JOB_NOT_WAITING);

  const passkey = CREDENTIAL_ID.test(input.credentialId) ? d.passkeys.get(input.credentialId) : null;
  if (!passkey) return fail(401, "Face ID did not match");

  const challenge = readChallenge(clientDataJSON);
  if (!challenge) return fail(401, "Face ID did not match");
  if (!d.challenges.use(challenge, `approve:${approvalId}`)) {
    return fail(401, "Face ID did not match");
  }

  let signCount: number;
  try {
    const publicKeyJwk = JSON.parse(passkey.publicKeyJwk) as webcrypto.JsonWebKey;
    const checked = checkAssertion(
      { clientDataJSON, authenticatorData, signature },
      { publicKeyJwk, signCount: passkey.signCount },
      { challenge, origins: d.origins, rpId: d.rpId },
    );
    signCount = checked.signCount;
    d.passkeys.used(passkey.credentialId, signCount);
  } catch {
    return fail(401, "Face ID did not match");
  }

  let answered;
  try {
    answered = d.approvals.answer(approvalId, answer, "passkey");
  } catch {
    return fail(409, "This approval was already answered");
  }

  if (answered.state === "approved") {
    d.jobs.release(answered.jobId);
  } else if (answered.state === "declined" || answered.state === "expired") {
    d.jobs.finish(answered.jobId, "stopped", "Not approved");
  }

  return { status: 200, body: { state: answered.state } };
}
