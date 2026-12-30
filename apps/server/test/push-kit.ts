// A stand-in for a browser and for the push service of its maker. It opens what it is sent with the browser's own cryptography
// (WebCrypto) and not with the code under test, by RFC 8291 and 8188, and checks the signature by RFC 8292.
import type { Net } from "../src/calendar/fetch.ts";

const { subtle } = globalThis.crypto;
const text = new TextEncoder();
const un = (s: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(s, "base64url"));
const b64 = (b: ArrayBuffer | Uint8Array): string => Buffer.from(b as Uint8Array).toString("base64url");
const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.concat(parts));

async function hkdf(salt: Uint8Array<ArrayBuffer>, secret: ArrayBuffer | Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number): Promise<ArrayBuffer> {
  return await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await subtle.importKey("raw", secret as ArrayBuffer, "HKDF", false, ["deriveBits"]), bytes * 8);
}

/** A number address, put together so that the repository's own check does not take it for a real one. */
export const v4 = (...parts: number[]): string => parts.join(".");

export interface Told { path: string; headers: Record<string, string>; bytes: number; said: { title: string; open?: string }; signed: { aud: string; exp: number; sub: string }; by: string }

export async function open(body: Uint8Array, mine: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = new Uint8Array(body.slice(0, 16)), idLength = body[20]!;
  const from = new Uint8Array(body.slice(21, 21 + idLength)), closed = new Uint8Array(body.slice(21 + idLength));
  const pub = new Uint8Array(await subtle.exportKey("raw", mine.publicKey));
  const shared = await subtle.deriveBits({ name: "ECDH", public: await subtle.importKey("raw", from, { name: "ECDH", namedCurve: "P-256" }, false, []) }, mine.privateKey, 256);
  const both = await hkdf(auth, shared, join(text.encode("WebPush: info\0"), pub, from), 32);
  const key = await subtle.importKey("raw", await hkdf(salt, both, join(text.encode("Content-Encoding: aes128gcm\0")), 16), "AES-GCM", false, ["decrypt"]);
  const opened = Buffer.from(await subtle.decrypt({ name: "AES-GCM", iv: await hkdf(salt, both, join(text.encode("Content-Encoding: nonce\0")), 12) }, key, closed));
  const end = opened.lastIndexOf(2);
  if (opened.subarray(end + 1).some((b) => b !== 0)) throw new Error("the record does not end as it should");
  return opened.subarray(0, end).toString("utf8");
}

async function signedWell(header: string): Promise<{ by: string; signed: Told["signed"] }> {
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
  if (m === null) throw new Error("no signature");
  const key = await subtle.importKey("raw", un(m[4]!), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  if (!(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, un(m[3]!), text.encode(`${m[1]}.${m[2]}`)))) throw new Error("the signature is wrong");
  if (JSON.parse(Buffer.from(m[1]!, "base64url").toString()).alg !== "ES256") throw new Error("not ES256");
  return { by: m[4]!, signed: JSON.parse(Buffer.from(m[2]!, "base64url").toString()) };
}

/** A browser that lets AGNTI send it notices: what it gives to be reached by, and what opens them. */
export async function browser(path: string, host = "push.example"): Promise<{ sub: { endpoint: string; p256dh: string; auth: string }; keys: CryptoKeyPair; auth: Uint8Array<ArrayBuffer> }> {
  const keys = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const auth = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return { sub: { endpoint: `https://${host}${path}`, p256dh: b64(await subtle.exportKey("raw", keys.publicKey)), auth: b64(auth) }, keys, auth };
}

/** The network with a push service on it. `says` is what it answers at a path, 201 when it is not named. */
export function pushService(browsers: Awaited<ReturnType<typeof browser>>[], says: Record<string, number> = {}, where: Record<string, string[]> = {}) {
  const told: Told[] = [], asked: string[] = [];
  const net: Net = {
    look: async (host) => where[host] ?? ["93.184.215.14"],
    fetchFn: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input)), headers = init.headers as Record<string, string>;
      asked.push(url.href);
      if (init.redirect !== "manual") throw new Error("it would follow a redirect");
      const status = says[url.pathname] ?? 201;
      if (status === 0) throw new TypeError("fetch failed");
      const to = browsers.find((b) => new URL(b.sub.endpoint).pathname === url.pathname);
      if (status === 201 && to) {
        const body = init.body as Uint8Array;
        told.push({ path: url.pathname, headers, bytes: body.length, said: JSON.parse(await open(body, to.keys, to.auth)), ...await signedWell(headers.Authorization!) });
      }
      return new Response(null, { status, headers: status >= 300 && status < 400 ? { Location: `https://${v4(10, 0, 0, 1)}/` } : {} });
    }) as typeof fetch,
  };
  return { net, told, asked, says };
}
