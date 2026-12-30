// Reads the files out of a project's packed code (.tar.gz), in memory. AGNTI looks at the code itself, so that what it shows
// the owner is measured against the code as it was, and not against what the AI's side says it was.
import { gunzipSync } from "node:zlib";
import { MAX_OPEN } from "../../../../packages/shared/src/change-rules.ts";

const BLOCK = 512;

export interface PackedFile { mode: "100644" | "100755"; text: string | null; /** Its bytes, for one that is not text. */ bytes: Buffer | null }

const word = (b: Buffer): string => { const end = b.indexOf(0); return b.subarray(0, end === -1 ? b.length : end).toString("utf8"); };

/** The plain files, by their place in the project; the one folder at the top is left off. `want` keeps only some. Throws when it is not such a file. */
export function packedFiles(packed: Buffer, want: (path: string) => boolean): Map<string, PackedFile> {
  const data = gunzipSync(packed, { maxOutputLength: MAX_OPEN });
  const out = new Map<string, PackedFile>();
  let long: string | null = null;
  for (let at = 0; at + BLOCK <= data.length;) {
    const head = data.subarray(at, at + BLOCK);
    if (head.every((b) => b === 0)) break;
    const size = Number.parseInt(word(head.subarray(124, 136)).trim() || "0", 8);
    if (!Number.isSafeInteger(size) || size < 0 || at + BLOCK + size > data.length) throw new Error("the packed code is damaged");
    const body = data.subarray(at + BLOCK, at + BLOCK + size);
    const kind = String.fromCharCode(head[156]!);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (kind === "x") {
      // Records of "<length> <name>=<value>\n": only a long name matters here.
      for (let i = 0; i < body.length;) {
        const space = body.indexOf(0x20, i);
        const length = Number(body.subarray(i, space).toString("ascii"));
        if (space < 0 || !Number.isInteger(length) || length <= 0) throw new Error("the packed code is damaged");
        const record = body.subarray(space + 1, i + length - 1).toString("utf8");
        if (record.startsWith("path=")) long = record.slice(5);
        i += length;
      }
      continue;
    }
    if (kind === "L") { long = word(body); continue; }
    if (kind === "g") continue;
    const prefix = word(head.subarray(257, 262)) === "ustar" ? word(head.subarray(345, 500)) : "";
    const name = long ?? (prefix === "" ? word(head.subarray(0, 100)) : `${prefix}/${word(head.subarray(0, 100))}`);
    long = null;
    if (kind !== "0" && kind !== "\u0000") continue;
    const path = name.replace(/^\.\//, "").split("/").slice(1).join("/");
    if (path === "" || !want(path)) continue;
    let text: string | null = null;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body); } catch { /* not a text file */ }
    out.set(path, { mode: (Number.parseInt(word(head.subarray(100, 108)).trim() || "0", 8) & 0o100) !== 0 ? "100755" : "100644", text, bytes: text === null ? body : null });
  }
  return out;
}
