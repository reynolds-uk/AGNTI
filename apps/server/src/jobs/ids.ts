// Job ids: sort by time and stay safe in a path and a URL.
import { randomInt } from "node:crypto";

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const NEW_SHAPE = /^job-\d{8}-\d{4}-[abcdefghijkmnpqrstuvwxyz23456789]{6}$/;
const OLD_SHAPE = /^[a-z0-9-]{3,64}$/;

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

export function newJobId(now: Date): string {
  const y = now.getUTCFullYear();
  const mo = pad(now.getUTCMonth() + 1, 2);
  const d = pad(now.getUTCDate(), 2);
  const h = pad(now.getUTCHours(), 2);
  const mi = pad(now.getUTCMinutes(), 2);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `job-${pad(y, 4)}${mo}${d}-${h}${mi}-${suffix}`;
}

export function isJobId(s: string): boolean {
  return NEW_SHAPE.test(s) || OLD_SHAPE.test(s);
}
