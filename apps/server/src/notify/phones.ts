// The devices that show AGNTI's notices, and the key that signs what is sent to them: two private files in `notify/`, beside the
// record and never in it. A device belongs to the sign-in it was turned on with. When that ends, by its own sign-out, from another
// device, by a new code or by being left alone, it is told nothing more and is taken off the list.
import { createECDH, createPrivateKey } from "node:crypto";
import { join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";
import { REAL_NET } from "../calendar/fetch.ts";
import type { Net } from "../calendar/fetch.ts";
import { readSubscription, sendTo } from "./web-push.ts";
import type { Notice, SenderKey, Subscription } from "./web-push.ts";

export const MOST_PHONES = 10;
export const MOST_PHONE_NAME = 40;
const MAX_FILE = 64 * 1024;

/** `session` is the hash the sign-ins are kept by, never what the device signs in with. */
export interface Phone extends Subscription { session: string; name: string; addedAt: string }
export interface Sent { sent: number; failed: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readPhone(v: unknown): Phone | null {
  if (!isObj(v) || typeof v.session !== "string" || typeof v.name !== "string" || typeof v.addedAt !== "string") return null;
  const to = readSubscription(v);
  return to === null ? null : { ...to, session: v.session, name: v.name.slice(0, MOST_PHONE_NAME), addedAt: v.addedAt };
}

/** A key pair as the standard wants it said, from the 32 bytes that are kept. */
function pair(secret: Buffer): SenderKey {
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(secret);
  const open = curve.getPublicKey();
  const part = (b: Buffer): string => b.toString("base64url");
  return {
    publicKey: part(open),
    privateKey: createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: part(secret), x: part(open.subarray(1, 33)), y: part(open.subarray(33)) } }),
  };
}

export class Phones {
  private readonly keyFile: string;
  private readonly file: string;
  /** Whether a sign-in still holds. */
  private readonly live: (session: string) => boolean;
  private readonly net: Net;
  private readonly halt = new AbortController();
  private readonly going = new Set<Promise<unknown>>();
  private phones: Phone[] = [];
  private pair: SenderKey | null = null;

  constructor(dataDir: string, live: (session: string) => boolean, net: Net = REAL_NET) {
    this.keyFile = join(dataDir, "notify", "key");
    this.file = join(dataDir, "notify", "devices.json");
    this.live = live;
    this.net = net;
    let kept: string;
    try { kept = readPrivate(this.file, MAX_FILE); } catch (e) {
      if ((e as { code?: string }).code !== "ENOENT") this.lost();
      return;
    }
    try {
      this.pair = pair(this.readKey());
      const raw: unknown = JSON.parse(kept);
      if (!Array.isArray(raw)) throw new Error("not a list");
      this.phones = raw.map(readPhone).filter((p): p is Phone => p !== null).slice(0, MOST_PHONES);
    } catch { this.pair = null; this.lost(); }
  }

  /** Nothing is lost with it that one press on the device does not bring back, so it is begun again and not mended. */
  private lost(): void { console.error("The list of devices that get notices could not be read. Turn notices on again on each of them."); }

  private readKey(): Buffer {
    const secret = Buffer.from(readPrivate(this.keyFile, 1024).trim(), "base64url");
    if (secret.length !== 32) throw new Error("not a key");
    return secret;
  }

  /** The key, made the first time. A device is bound to the key it was turned on with, so a new one begins with no devices. */
  private key(): SenderKey {
    if (this.pair !== null) return this.pair;
    let secret: Buffer | null = null;
    try { secret = this.readKey(); this.pair = pair(secret); } catch {
      const made = createECDH("prime256v1");
      made.generateKeys();
      // Now and then a key begins with a nought, which is left out.
      const own = made.getPrivateKey();
      secret = Buffer.concat([Buffer.alloc(32 - own.length), own]);
      writePrivate(this.keyFile, `${secret.toString("base64url")}\n`);
      this.pair = pair(secret);
    }
    return this.pair;
  }
  /** The half of the key that a browser is given. */
  publicKey(): string { return this.key().publicKey; }

  private write(phones: Phone[]): void {
    if (this.halt.signal.aborted) return;
    writePrivate(this.file, `${JSON.stringify(phones, null, 1)}\n`);
    this.phones = phones;
  }

  /** The devices that are signed in, oldest first. One that is not is forgotten here. */
  list(): readonly Phone[] {
    const here = this.phones.filter((p) => this.live(p.session));
    if (here.length < this.phones.length) try { this.write(here); } catch { /* Not told anything all the same, and tried again at the next look. */ }
    return here;
  }
  /** How many there are now. */
  count(): number { return this.list().length; }

  /** Turns a device on, or keeps what its browser changed. False when there are too many. */
  add(to: Subscription, session: string, name: string, at: string): boolean {
    const all = this.list();
    const was = all.find((p) => p.session === session);
    if (was !== undefined && was.endpoint === to.endpoint && was.p256dh === to.p256dh && was.auth === to.auth) return true;
    // One browser is one device, also when it has signed in anew.
    const others = all.filter((p) => p.session !== session && p.endpoint !== to.endpoint);
    if (others.length >= MOST_PHONES) return false;
    this.key();
    this.write([...others, { ...to, session, name, addedAt: at }]);
    return true;
  }
  remove(session: string): void {
    const rest = this.phones.filter((p) => p.session !== session);
    if (rest.length < this.phones.length) this.write(rest);
  }
  /** The same device signed in again, and has a new sign-in in the place of the old. */
  moved(from: string, to: string): void {
    if (!this.phones.some((p) => p.session === from)) return;
    try { this.write(this.phones.map((p) => (p.session === from ? { ...p, session: to } : p))); } catch { /* It is off then, and says so. */ }
  }

  /** Sends one title, and the page it opens, to every device. Failures are counted and said nowhere. */
  send(title: string, open: string | null): Promise<Sent> {
    const sending = this.sendAll({ words: Buffer.from(JSON.stringify(open === null ? { title } : { title, open })) });
    this.going.add(sending);
    void sending.finally(() => this.going.delete(sending)).catch(() => {});
    return sending;
  }
  private async sendAll(notice: Notice): Promise<Sent> {
    const to = this.list();
    if (to.length === 0) return { sent: 0, failed: 0 };
    const key = this.key();
    const went = await Promise.all(to.map(async (p) => ({ p, how: await sendTo(p, notice, key, this.net, this.halt.signal, () => this.live(p.session)) })));
    const gone = new Set(went.filter((w) => w.how === "gone").map((w) => w.p.endpoint));
    if (gone.size > 0) this.write(this.phones.filter((p) => !gone.has(p.endpoint)));
    const sent = went.filter((w) => w.how === "sent").length;
    return { sent, failed: went.length - sent };
  }

  stop(): void { this.halt.abort(); }
  async settled(): Promise<void> { await Promise.allSettled([...this.going]); }
}
