// The built app's own files, sent smaller when the browser says it can unpack them.
// Only for the files of the app itself, which hold nothing of the owner's: an API reply is never packed here.
import { gzipSync } from "node:zlib";

/** Kinds of text that shrink; a picture or a font is packed already. */
const TEXT = /^(?:text\/|application\/(?:javascript|json|manifest\+json)|image\/svg\+xml)/i;
/** Below this, packing saves nothing worth the work. */
const LEAST_BYTES = 1024;
/** The most packed files kept in memory; the built app has far fewer. */
const MOST_KEPT = 200;

/** True when an Accept-Encoding header allows gzip: named, or covered by *, and not with a weight of 0. */
export function takesGzip(header: string | string[] | undefined): boolean {
  const text = Array.isArray(header) ? header.join(",") : header;
  if (typeof text !== "string") return false;
  let any: boolean | null = null;
  for (const part of text.split(",")) {
    const [name, ...rest] = part.split(";").map((word) => word.trim().toLowerCase());
    const weight = rest.map((word) => /^q\s*=\s*(.*)$/.exec(word)?.[1]).find((found) => found !== undefined);
    const wanted = weight === undefined || Number(weight) > 0;
    if (name === "gzip" || name === "x-gzip") return wanted;
    if (name === "*") any = wanted;
  }
  return any === true;
}

export interface PackedReply {
  body: Buffer;
  headers: Record<string, string>;
}

/** Packs each file once and keeps it until the file changes. */
export class PackedFiles {
  private readonly kept = new Map<string, { data: Buffer; packed: Buffer | null }>();

  /** The body and the headers that go with it. path is only the name it is kept under. */
  reply(path: string, data: Buffer, type: string, accept: string | string[] | undefined): PackedReply {
    if (!TEXT.test(type) || data.length < LEAST_BYTES) return { body: data, headers: {} };
    // A cache between here and the browser must keep the two forms apart, whichever is sent now.
    const headers: Record<string, string> = { Vary: "Accept-Encoding" };
    if (!takesGzip(accept)) return { body: data, headers };
    let entry = this.kept.get(path);
    if (entry === undefined || !entry.data.equals(data)) {
      const packed = gzipSync(data);
      entry = { data, packed: packed.length < data.length ? packed : null };
      if (this.kept.size >= MOST_KEPT && !this.kept.has(path)) this.kept.clear();
      this.kept.set(path, entry);
    }
    if (entry.packed === null) return { body: data, headers };
    return { body: entry.packed, headers: { ...headers, "Content-Encoding": "gzip" } };
  }
}
