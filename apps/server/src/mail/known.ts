// Whether the owner ever wrote to somebody. The mailbox is asked, and only the yes or no is kept. Many are asked about at once, so
// that a crowd of strangers costs a few questions and nobody the owner knows is lost among them.
import { headerOf, headersOf, peopleIn } from "./headers.ts";
import { quoted } from "./wire.ts";
import type { Wire } from "./wire.ts";
import { MailError } from "./errors.ts";
import { fetched, found } from "./visit.ts";

const AT_ONCE = 15;
const MOST_ASKED = 80;
/** A server finds a part of an address too: asked for one that ends in .co, it gives the ones that end in .com. So the mails it finds are looked at. */
const LOOKED_AT = 50;
const TO_CC = "BODY.PEEK[HEADER.FIELDS (TO CC)]<0.16384>";

/** Asks about these, and writes into `wrote` what is sure. The sent mail is open. */
export async function askWritten(wire: Wire, addresses: readonly string[], wrote: Record<string, boolean>): Promise<void> {
  let asked = 0;
  const hits = async (some: readonly string[]): Promise<number[] | null> => {
    asked++;
    const to = some.map((a) => `TO ${quoted(a)}`), r = await wire.ask("UID SEARCH", to.map((t, i) => (i < to.length - 1 ? `OR ${t}` : t)).join(" "));
    return r.ok === "OK" ? found(r) : null;
  };
  const written = async (uids: readonly number[]): Promise<Set<string>> => {
    asked++;
    const heads = await fetched(wire, uids.slice(-LOOKED_AT), TO_CC);
    return new Set([...heads.values()].flatMap(({ bytes }) => { const h = headersOf(bytes.toString("latin1")); return [...peopleIn(headerOf(h, "to"), 500), ...peopleIn(headerOf(h, "cc"), 500)].map((p) => p.address); }));
  };
  const look = async (some: readonly string[]): Promise<void> => {
    if (some.length === 0 || asked >= MOST_ASKED) return;
    const uids = await hits(some);
    if (uids !== null) {
      const to = uids.length === 0 ? new Set<string>() : await written(uids);
      const sure = uids.length <= LOOKED_AT || some.length === 1, open: string[] = [];
      for (const a of some) if (to.has(a)) wrote[a] = true; else if (sure) wrote[a] = false; else open.push(a);
      for (const a of open) await look([a]);
    } else if (some.length > 1) for (const a of some) await look([a]);
    // It can't be asked this at all.
    else asked = MOST_ASKED;
  };
  const all = addresses.filter((a) => quoted(a) !== null);
  try { for (let i = 0; i < all.length; i += AT_ONCE) await look(all.slice(i, i + AT_ONCE)); } catch (e) { if (!(e instanceof MailError) || e.why !== "strange") throw e; }
}
