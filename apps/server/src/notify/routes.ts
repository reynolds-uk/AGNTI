// The requests of one device about its notices: whether they are on, turning them on, and turning them off. What a browser gave
// to be reached by goes in and never comes out, and of the key only the half that is for browsers is told.
import type { Net } from "../calendar/fetch.ts";
import { MOST_PHONES, MOST_PHONE_NAME } from "./phones.ts";
import type { Phones } from "./phones.ts";
import { outsideOnly, readSubscription } from "./web-push.ts";

export interface NotifyDeps { phones: Phones; net: Net; /** Whether an address in the settings file is told too. */ address: boolean; now: () => string }
export interface NotifyReply { status: number; body: unknown }
const no = (error: string, status = 400): NotifyReply => ({ status, body: { error } });
const NOT_KEPT = "It could not be written down, so nothing was changed. Is the disk full?";

function view(d: NotifyDeps, session: string): NotifyReply {
  const all = d.phones.list();
  return { status: 200, body: { key: d.phones.publicKey(), on: all.some((p) => p.session === session), others: all.filter((p) => p.session !== session).map((p) => p.name), address: d.address } };
}

/** Answers a request about this device's notices, or null when the address is not one of these. */
export async function notifyRoute(d: NotifyDeps, method: string, path: string, session: string, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<NotifyReply | null> {
  try {
    if (path === "/api/notify" && method === "GET") return view(d, session);
    if (path === "/api/notify" && method === "PUT") {
      const b = await body(["endpoint", "p256dh", "auth", "name"]);
      if (typeof b === "string") return no(b);
      const to = readSubscription(b);
      if (to === null) return no("This browser gave an address for notices that AGNTI can't use.");
      const name = typeof b.name === "string" ? b.name.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, MOST_PHONE_NAME) : "";
      const outside = await outsideOnly(to.endpoint, d.net);
      if (outside === false) return no("This browser gave an address for notices that is on your own network. AGNTI sends them over the internet only.");
      if (outside === null) return no("The service that brings notices to this device could not be reached. Is the computer at home on the internet? Try again.", 502);
      if (!d.phones.add(to, session, name === "" ? "A device" : name, d.now())) return no(`Notices are on for ${MOST_PHONES} devices, which is the most there can be. Turn them off on another one first.`, 409);
      return view(d, session);
    }
    if (path === "/api/notify" && method === "DELETE") {
      const b = await body([]);
      if (typeof b === "string") return no(b);
      d.phones.remove(session);
      return view(d, session);
    }
    return null;
  } catch (e) {
    if (typeof (e as { code?: unknown }).code !== "string") throw e;
    return no(NOT_KEPT, 507);
  }
}
