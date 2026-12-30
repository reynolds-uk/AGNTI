// One notice to one browser, by the Web Push standard: written so that only that browser can read it (RFC 8291 and 8188), and
// signed so that its push service knows it comes from this AGNTI (RFC 8292). The service belongs to the browser's maker. It learns
// that a notice was sent, and nothing of what it says: every notice is filled up to the same length.
import { createCipheriv, createECDH, hkdfSync, randomBytes, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { isOutside } from "../calendar/fetch.ts";
import type { Net } from "../calendar/fetch.ts";

const CURVE = "prime256v1";
const RECORD = 4096;
/** Every notice is this long before it is closed up. The longest one, with its address, fits. */
export const FILLED = 1024;
/** The standard allows a day. Half of one is enough for a computer whose clock is off. */
export const SIGNED_FOR_S = 12 * 60 * 60;
/** Who sends it. The standard asks for an address, and it must not be one of the owner's. */
const SENDER = "https://agnti.ai";
const TIME_MS = 10_000;
const MOST_ENDPOINT = 2_000;

export interface Subscription { endpoint: string; p256dh: string; auth: string }
export interface SenderKey { publicKey: string; privateKey: KeyObject }
/**
 * How long the push service keeps a notice for a phone that is switched off, and how soon it is wanted. Both can be read by that
 * service, so they are the same for every notice: else it could tell an approval from a brief.
 */
const KEPT = { TTL: String(12 * 60 * 60), Urgency: "high" };
/** `gone`: the browser is no longer there. `inside`: the address is in the house, so nothing was sent. */
export type Went = "sent" | "gone" | "inside" | "failed";

/** What a browser gave to be reached by, when it is whole and could be used. */
export function readSubscription(v: Record<string, unknown>): Subscription | null {
  const { endpoint, p256dh, auth } = v;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (endpoint.length > MOST_ENDPOINT || /[\s\p{Cc}]/u.test(endpoint) || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return null;
  let url: URL;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.hash !== "") return null;
  try {
    const trial = createECDH(CURVE);
    trial.generateKeys();
    // Fails when the key is not a point on the curve.
    trial.computeSecret(Buffer.from(p256dh, "base64url"));
  } catch { return null; }
  return { endpoint: url.href, p256dh, auth };
}

/** Closes words up for one browser. The salt and the key of this one notice are given only by the test of the standard's example. */
export function closeUp(words: Buffer, to: Pick<Subscription, "p256dh" | "auth">, length = FILLED, once: { salt: Buffer; key: Buffer } | null = null): Buffer {
  if (words.length > Math.min(length, RECORD - 17)) throw new Error("the notice is too long");
  const salt = once?.salt ?? randomBytes(16);
  const mine = createECDH(CURVE);
  if (once === null) mine.generateKeys(); else mine.setPrivateKey(once.key);
  const theirs = Buffer.from(to.p256dh, "base64url");
  const from = mine.getPublicKey();
  const both = Buffer.from(hkdfSync("sha256", mine.computeSecret(theirs), Buffer.from(to.auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, from]), 32));
  const key = Buffer.from(hkdfSync("sha256", both, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", both, salt, "Content-Encoding: nonce\0", 12));
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // A 2 ends the words of the last record, and what fills it up comes after.
  const closed = Buffer.concat([cipher.update(Buffer.concat([words, Buffer.from([2]), Buffer.alloc(length - words.length)])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD);
  return Buffer.concat([salt, size, Buffer.from([from.length]), from, closed]);
}

/** Says to one push service, for half a day, who is sending. */
export function signedBy(key: SenderKey, endpoint: string, nowMs: number): string {
  const part = (v: object): string => Buffer.from(JSON.stringify(v)).toString("base64url");
  const words = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + SIGNED_FOR_S, sub: SENDER })}`;
  const mark = sign("sha256", Buffer.from(words), { key: key.privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${words}.${mark.toString("base64url")}, k=${key.publicKey}`;
}

/** Whether every address a push service's name stands for is out on the internet. The same rule as for a calendar. */
export async function outsideOnly(endpoint: string, net: Net): Promise<boolean | null> {
  let ips: string[];
  try { ips = await net.look(new URL(endpoint).hostname.replace(/^\[|\]$/g, "")); } catch { return null; }
  return ips.length === 0 ? null : ips.every(isOutside);
}

export interface Notice { words: Buffer }

/** Sends one notice. Never throws, and says nothing about where it was sent. */
export async function sendTo(to: Subscription, notice: Notice, key: SenderKey, net: Net, halt: AbortSignal, still: () => boolean): Promise<Went> {
  const signal = AbortSignal.any([halt, AbortSignal.timeout(TIME_MS)]);
  const over = new Promise<never>((_, no) => { signal.addEventListener("abort", () => no(new Error("stopped")), { once: true }); });
  over.catch(() => { /* Heard below, or no longer needed. */ });
  try {
    signal.throwIfAborted();
    const outside = await Promise.race([outsideOnly(to.endpoint, net), over]);
    if (outside !== true) return outside === false ? "inside" : "failed";
    // Its sign-in may have ended while the name was looked up.
    if (!still()) return "failed";
    const res = await Promise.race([net.fetchFn(to.endpoint, {
      method: "POST", redirect: "manual", credentials: "omit", signal,
      headers: { Authorization: signedBy(key, to.endpoint, Date.now()), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", ...KEPT },
      body: new Uint8Array(closeUp(notice.words, to)),
    }), over]);
    void res.body?.cancel().catch(() => {});
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch { return "failed"; }
}
