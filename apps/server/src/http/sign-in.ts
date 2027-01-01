// Signing in: how long a device stays signed in, a short code for one more device, and the device's own sign-in
// (Face ID, Touch ID). The long code in the data folder always works too.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { webcrypto } from "node:crypto";
import { CREDENTIAL_ID, checkAssertion } from "../auth/passkey.ts";
import type { PasskeyStore } from "../auth/passkeys.ts";

const DAY = 86_400_000;
/** A device that is used stays signed in. One left alone this long has to sign in again. */
export const SESSION_MS = 60 * DAY;
/** The day is pushed on once a day at most, so using the app does not write to the disk each time. */
export const RENEW_MS = DAY;

/** The new end of a session that is in use, or null when it was pushed on within the last day. */
export function renewed(expires: number, now: number): number | null {
  return now + SESSION_MS - expires >= RENEW_MS ? now + SESSION_MS : null;
}

export const DEVICE_CODE_MS = 5 * 60_000;
// No letter or digit that is easily taken for another.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 8;
const sha = (s: string): Buffer => createHash("sha256").update(s).digest();

/** One short code at a time, made by a device that is signed in, for one more device. It works once, and for five minutes. */
export class DeviceCode {
  private kept: { hash: Buffer; until: number } | null = null;
  private readonly now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  make(): { code: string; until: number } {
    const code = Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    const until = this.now() + DEVICE_CODE_MS;
    this.kept = { hash: sha(code), until };
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, until };
  }

  /** `typed` has only capitals and digits in it. The code is spent by the try that is right. */
  use(typed: string): boolean {
    const kept = this.kept;
    if (kept === null) return false;
    if (this.now() >= kept.until) { this.kept = null; return false; }
    if (typed.length !== LENGTH || !timingSafeEqual(sha(typed), kept.hash)) return false;
    this.kept = null;
    return true;
  }

  forget(): void { this.kept = null; }
}

/** Goes forward whatever is done to the computer's clock. */
const steady = (): number => performance.now();

/** At most `most` tries in a minute. */
export class Tries {
  private readonly at: number[] = [];
  private readonly most: number;
  private readonly now: () => number;
  constructor(most: number, now: () => number = steady) { this.most = most; this.now = now; }
  take(): boolean {
    const now = this.now();
    while (this.at.length > 0 && this.at[0]! <= now - 60_000) this.at.shift();
    if (this.at.length >= this.most) return false;
    this.at.push(now);
    return true;
  }
}

const CHALLENGE_MS = 2 * 60_000;
const HEAD = 6 + 16;

/**
 * The random numbers for signing in with Face ID. Anybody may ask for one, so none is written down: one that is given out
 * carries the time and a mark that only this server can make. However many are asked for, none pushes out the owner's.
 */
export class OpenChallenges {
  private readonly key = randomBytes(32);
  /** Those that signed somebody in, until they are too old to count. */
  private readonly spent = new Map<string, number>();
  private readonly now: () => number;
  constructor(now: () => number = steady) { this.now = now; }

  private mark(head: Buffer): Buffer { return createHmac("sha256", this.key).update(head).digest(); }

  make(): string {
    const head = randomBytes(HEAD);
    head.writeUIntBE(Math.floor(this.now()), 0, 6);
    return Buffer.concat([head, this.mark(head)]).toString("base64url");
  }

  /** Whether it was made here, is less than two minutes old and has signed nobody in. */
  good(challenge: string): boolean {
    const all = Buffer.from(challenge, "base64url");
    if (all.length !== HEAD + 32 || all.toString("base64url") !== challenge) return false;
    const head = all.subarray(0, HEAD);
    return timingSafeEqual(this.mark(head), all.subarray(HEAD)) && this.now() - head.readUIntBE(0, 6) < CHALLENGE_MS && !this.spent.has(challenge);
  }

  spend(challenge: string): void {
    const now = this.now();
    for (const [c, until] of this.spent) if (until <= now) this.spent.delete(c);
    this.spent.set(challenge, now + CHALLENGE_MS);
  }
}

const NO_MATCH = "Face ID did not match";
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const bytes = (v: unknown): Uint8Array | null => (typeof v === "string" && v.length <= 8192 && BASE64URL.test(v) ? new Uint8Array(Buffer.from(v, "base64url")) : null);

function challengeIn(clientDataJSON: Uint8Array): string | null {
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(clientDataJSON)) as { challenge?: unknown } | null;
    return typeof v?.challenge === "string" && v.challenge !== "" ? v.challenge : null;
  } catch { return null; }
}

/** Signing in with a passkey the owner has already added. Its challenges are its own, and an approval's are not among them. */
export class PasskeySignIn {
  private readonly challenges = new OpenChallenges();
  private readonly d: { passkeys: PasskeyStore; rpId: string; origins: string[] };
  constructor(d: { passkeys: PasskeyStore; rpId: string; origins: string[] }) { this.d = d; }

  /** Whether there is one that could be used here. This much is told to somebody who is not signed in, and no more. */
  offered(): boolean { return this.d.origins.length > 0 && this.d.passkeys.active().length > 0; }

  options(): { challenge: string; rpId: string } { return { challenge: this.challenges.make(), rpId: this.d.rpId }; }

  /** What was wrong, or null when the owner has shown who they are. */
  check(body: Record<string, unknown>): string | null {
    const clientDataJSON = bytes(body.clientDataJSON);
    const authenticatorData = bytes(body.authenticatorData);
    const signature = bytes(body.signature);
    if (typeof body.credentialId !== "string" || !CREDENTIAL_ID.test(body.credentialId) || !clientDataJSON || !authenticatorData || !signature) return NO_MATCH;
    const challenge = challengeIn(clientDataJSON);
    if (challenge === null || !this.challenges.good(challenge)) return NO_MATCH;
    const passkey = this.d.passkeys.get(body.credentialId);
    if (!passkey) return NO_MATCH;
    try {
      const { signCount } = checkAssertion(
        { clientDataJSON, authenticatorData, signature },
        { publicKeyJwk: JSON.parse(passkey.publicKeyJwk) as webcrypto.JsonWebKey, signCount: passkey.signCount },
        { challenge, origins: this.d.origins, rpId: this.d.rpId },
      );
      this.d.passkeys.used(passkey.credentialId, signCount);
      this.challenges.spend(challenge);
      return null;
    } catch { return NO_MATCH; }
  }
}
