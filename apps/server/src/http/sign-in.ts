// Signing in: how long a device stays signed in, a short code for one more device, and the device's own sign-in
// (Face ID, Touch ID). The long code in the data folder always works too.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { JsonWebKey } from "node:crypto";
import { Challenges } from "../auth/challenges.ts";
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

/** At most `most` tries in a minute, right and wrong alike. */
export class Tries {
  private readonly at: number[] = [];
  private readonly most: number;
  private readonly now: () => number;
  constructor(most: number, now: () => number = Date.now) { this.most = most; this.now = now; }
  take(): boolean {
    const now = this.now();
    while (this.at.length > 0 && this.at[0]! <= now - 60_000) this.at.shift();
    if (this.at.length >= this.most) return false;
    this.at.push(now);
    return true;
  }
}

const PURPOSE = "sign-in";
const NO_MATCH = "Face ID did not match";
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const bytes = (v: unknown): Uint8Array | null => (typeof v === "string" && v.length <= 8192 && BASE64URL.test(v) ? new Uint8Array(Buffer.from(v, "base64url")) : null);

function challengeIn(clientDataJSON: Uint8Array): string | null {
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(clientDataJSON)) as { challenge?: unknown } | null;
    return typeof v?.challenge === "string" && v.challenge !== "" ? v.challenge : null;
  } catch { return null; }
}

/** Signing in with a passkey the owner has already added. Its challenges are its own, so nobody outside can push out an approval's. */
export class PasskeySignIn {
  private readonly challenges: Challenges;
  private readonly d: { passkeys: PasskeyStore; rpId: string; origins: string[] };
  constructor(d: { passkeys: PasskeyStore; rpId: string; origins: string[] }) { this.d = d; this.challenges = new Challenges(); }

  /** Whether there is one that could be used here. This much is told to somebody who is not signed in, and no more. */
  offered(): boolean { return this.d.origins.length > 0 && this.d.passkeys.active().length > 0; }

  options(): { challenge: string; rpId: string } { return { challenge: this.challenges.make(PURPOSE), rpId: this.d.rpId }; }

  /** What was wrong, or null when the owner has shown who they are. */
  check(body: Record<string, unknown>): string | null {
    const clientDataJSON = bytes(body.clientDataJSON);
    const authenticatorData = bytes(body.authenticatorData);
    const signature = bytes(body.signature);
    if (typeof body.credentialId !== "string" || !CREDENTIAL_ID.test(body.credentialId) || !clientDataJSON || !authenticatorData || !signature) return NO_MATCH;
    const challenge = challengeIn(clientDataJSON);
    // Spent before anything else is looked at, so one challenge is one try.
    if (challenge === null || !this.challenges.use(challenge, PURPOSE)) return NO_MATCH;
    const passkey = this.d.passkeys.get(body.credentialId);
    if (!passkey) return NO_MATCH;
    try {
      const { signCount } = checkAssertion(
        { clientDataJSON, authenticatorData, signature },
        { publicKeyJwk: JSON.parse(passkey.publicKeyJwk) as JsonWebKey, signCount: passkey.signCount },
        { challenge, origins: this.d.origins, rpId: this.d.rpId },
      );
      this.d.passkeys.used(passkey.credentialId, signCount);
      return null;
    } catch { return NO_MATCH; }
  }
}
