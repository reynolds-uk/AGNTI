// The way to a mail server. The computer AGNTI runs on and the network round it are closed to a server somebody typed, as they are
// to a calendar's address, and the line goes only to the numbers that were looked at.
import { resolveMx } from "node:dns/promises";
import type { Duplex } from "node:stream";
import { REAL_NET as CALENDAR_NET, isOutside } from "../calendar/fetch.ts";
import { byDomain, byTakers, closedHost } from "./adapters/providers.ts";
import type { Found } from "./adapters/providers.ts";
import { MailError } from "./errors.ts";
import { Wire, secure } from "./wire.ts";
import type { Limits } from "./wire.ts";
import { plainAddress } from "./headers.ts";

export const PORT = 993;
const FIND_MS = 5_000;
export interface MailNet {
  /** Every number address a name stands for. */ look: (host: string) => Promise<string[]>;
  /** The computers that take in the mail for a domain. */ takers: (domain: string) => Promise<string[]>;
  open: (host: string, port: number, ips: readonly string[]) => Duplex;
  limits?: Partial<Limits>;
}
export const REAL_MAIL_NET: MailNet = {
  look: CALENDAR_NET.look, open: secure,
  takers: async (domain) => (await resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((m) => m.exchange),
};

/** Waits for something only as long as it is still wanted. */
async function until<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new MailError("away");
  return await Promise.race([work, new Promise<never>((_, no) => { signal.addEventListener("abort", () => no(new MailError("slow")), { once: true }); })]);
}

export async function reach(net: MailNet, host: string, port: number, halt: AbortSignal): Promise<Wire> {
  let ips: string[];
  try { ips = await until(net.look(host), AbortSignal.any([halt, AbortSignal.timeout(20_000)])); } catch (e) { throw e instanceof MailError ? e : new MailError("away"); }
  if (ips.length === 0) throw new MailError("away");
  if (!ips.every(isOutside)) throw new MailError("inside");
  return await Wire.open(net.open(host, port, ips.slice(0, 8)), halt, net.limits);
}

/** What the owner typed as their address, or null when it is none. */
export function readMailAddress(raw: unknown): string | null {
  const address = typeof raw === "string" ? plainAddress(raw) : null;
  return address !== null && /^[^@]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(address) ? address : null;
}

/** Who keeps the mail of an address: told by its domain, or by asking who takes in mail for it. */
export async function findProvider(net: MailNet, address: string): Promise<Found> {
  const domain = address.slice(address.lastIndexOf("@") + 1), known = byDomain(domain);
  if (known !== null) return known;
  try { return byTakers(await until(net.takers(domain), AbortSignal.timeout(FIND_MS))); } catch { return null; }
}

export type Server = { ok: true; host: string; port: number } | { ok: false; error: string };
/** The server and the port as the owner typed them. */
export function readServer(host: unknown, port: unknown): Server {
  const no = (error: string): Server => ({ ok: false, error });
  const name = typeof host === "string" ? host.trim().toLowerCase().replace(/^imaps?:\/\//, "").replace(/\/+$/, "") : "";
  if (name === "") return no("Type the name of your mail server. It often starts with imap.");
  if (name.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(name)) return no("That is not the name of a mail server. It looks like imap.example.com.");
  const closed = closedHost(name);
  if (closed !== null) return no(closed);
  const n = port === undefined || port === "" ? PORT : typeof port === "number" ? port : typeof port === "string" && /^\d{1,5}$/.test(port.trim()) ? Number(port.trim()) : 0;
  if (!Number.isInteger(n) || n < 1 || n > 65_535) return no("The port is a number, and 993 almost everywhere.");
  if (n === 143) return no("Port 143 begins without encryption, so AGNTI doesn't use it. Use 993.");
  if ([25, 110, 465, 587, 995].includes(n)) return no("That port is not for reading mail with IMAP. It is 993 almost everywhere.");
  return { ok: true, host: name, port: n };
}
