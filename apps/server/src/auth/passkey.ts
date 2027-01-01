import { createHash, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import type { webcrypto } from "node:crypto";
import { decodeCbor, decodeFirst } from "./cbor.ts";

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_ATTESTED_DATA = 0x40;
const HEADER_LENGTH = 37;
const ATTESTS_LENGTH = 55;
/** The longest id the standard allows, in bytes. */
const MOST_ID = 1023;
/** An id as it is kept. One of any other shape could not be taken away on the screen, so it is good for nothing. */
export const CREDENTIAL_ID = /^[A-Za-z0-9_-]{1,1400}$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });

interface ClientData {
  type: string;
  challenge: string;
  origin: string;
}

interface Expect {
  challenge: string;
  origins: string[];
  rpId: string;
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function readClientData(bytes: Uint8Array): ClientData {
  let text: string;
  try {
    text = utf8.decode(bytes);
  } catch {
    throw new Error("invalid client data");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid client data");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("invalid client data");
  }
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.type !== "string" ||
    typeof record.challenge !== "string" ||
    typeof record.origin !== "string"
  ) {
    throw new Error("invalid client data");
  }
  return { type: record.type, challenge: record.challenge, origin: record.origin };
}

function checkClientData(clientDataJSON: Uint8Array, type: string, expect: Expect): void {
  const client = readClientData(clientDataJSON);
  if (client.type !== type) throw new Error("wrong client data type");
  if (!sameString(client.challenge, expect.challenge)) throw new Error("wrong challenge");
  if (!expect.origins.includes(client.origin)) throw new Error("wrong origin");
}

function checkRpIdHash(authData: Uint8Array, rpId: string): void {
  if (authData.length < HEADER_LENGTH) throw new Error("authenticator data is too short");
  const expected = createHash("sha256").update(rpId, "utf8").digest();
  if (!timingSafeEqual(authData.subarray(0, 32), expected)) {
    throw new Error("wrong rp id");
  }
}

function checkOwner(flags: number): void {
  if ((flags & FLAG_USER_PRESENT) === 0) throw new Error("owner was not present");
  if ((flags & FLAG_USER_VERIFIED) === 0) throw new Error("not verified by the owner");
}

function readSignCount(authData: Uint8Array): number {
  return (
    ((authData[33]! << 24) |
      (authData[34]! << 16) |
      (authData[35]! << 8) |
      authData[36]!) >>>
    0
  );
}

function encodeBase64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function readRegistration(
  r: { clientDataJSON: Uint8Array; attestationObject: Uint8Array },
  expect: Expect,
): { credentialId: string; publicKeyJwk: webcrypto.JsonWebKey; signCount: number } {
  checkClientData(r.clientDataJSON, "webauthn.create", expect);

  const attestation = decodeCbor(r.attestationObject);
  if (!(attestation instanceof Map)) throw new Error("invalid attestation object");
  if (attestation.get("fmt") !== "none") throw new Error("attestation format is not none");
  const authData = attestation.get("authData");
  if (!(authData instanceof Uint8Array)) throw new Error("missing authenticator data");

  checkRpIdHash(authData, expect.rpId);
  const flags = authData[32]!;
  checkOwner(flags);
  if ((flags & FLAG_ATTESTED_DATA) === 0) throw new Error("missing attested credential data");
  const signCount = readSignCount(authData);

  if (authData.length < ATTESTS_LENGTH) throw new Error("authenticator data is too short");
  const credentialLength = (authData[53]! << 8) | authData[54]!;
  const credentialEnd = ATTESTS_LENGTH + credentialLength;
  if (credentialEnd > authData.length) throw new Error("credential id runs past the end");
  if (credentialLength < 1 || credentialLength > MOST_ID) throw new Error("credential id is empty or too long");
  const credentialId = encodeBase64url(authData.subarray(ATTESTS_LENGTH, credentialEnd));

  const { value: cose } = decodeFirst(authData, credentialEnd);
  if (!(cose instanceof Map)) throw new Error("invalid credential key");
  const kty = cose.get(1);
  const alg = cose.get(3);
  const crv = cose.get(-1);
  const x = cose.get(-2);
  const y = cose.get(-3);
  if (kty !== 2 || alg !== -7 || crv !== 1) throw new Error("unsupported credential key");
  if (!(x instanceof Uint8Array) || x.length !== 32) throw new Error("invalid credential key");
  if (!(y instanceof Uint8Array) || y.length !== 32) throw new Error("invalid credential key");

  const publicKeyJwk: webcrypto.JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: encodeBase64url(x),
    y: encodeBase64url(y),
  };
  return { credentialId, publicKeyJwk, signCount };
}

export function checkAssertion(
  a: { clientDataJSON: Uint8Array; authenticatorData: Uint8Array; signature: Uint8Array },
  key: { publicKeyJwk: webcrypto.JsonWebKey; signCount: number },
  expect: Expect,
): { signCount: number } {
  checkClientData(a.clientDataJSON, "webauthn.get", expect);

  checkRpIdHash(a.authenticatorData, expect.rpId);
  const flags = a.authenticatorData[32]!;
  checkOwner(flags);

  const signCount = readSignCount(a.authenticatorData);
  if (!(key.signCount === 0 && signCount === 0) && signCount <= key.signCount) {
    throw new Error("sign count did not rise");
  }

  let publicKey;
  try {
    publicKey = createPublicKey({ key: key.publicKeyJwk, format: "jwk" });
  } catch {
    throw new Error("invalid public key");
  }

  const clientHash = createHash("sha256").update(a.clientDataJSON).digest();
  const signed = Buffer.concat([a.authenticatorData, clientHash]);
  let valid = false;
  try {
    valid = verify("sha256", signed, { key: publicKey, dsaEncoding: "der" }, a.signature);
  } catch {
    valid = false;
  }
  if (!valid) throw new Error("bad signature");

  return { signCount };
}
