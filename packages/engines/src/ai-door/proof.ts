// How AGNTI and the AI door know each other. Neither ever sends the password: each shows that it holds it. The door goes
// first, so a stranger that took the door's port while the door was down is given no question and no password.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD = 32;
const NONCE = /^[A-Za-z0-9_-]{32}$/;
export const newNonce = (): string => randomBytes(24).toString("base64url");
export const isNonce = (v: unknown): v is string => typeof v === "string" && NONCE.test(v);

const mark = (password: string, ...parts: string[]): string => createHmac("sha256", password).update(JSON.stringify(parts)).digest("base64url");
export const doorProof = (password: string, asked: string, challenge: string): string => mark(password, "door", asked, challenge);
export const callProof = (password: string, challenge: string, method: string, path: string, body: string): string =>
  mark(password, "call", challenge, method, path, createHash("sha256").update(body).digest("base64url"));

export function same(a: string, b: unknown): boolean {
  if (typeof b !== "string") return false;
  const left = createHash("sha256").update(a).digest();
  return timingSafeEqual(left, createHash("sha256").update(b).digest());
}
