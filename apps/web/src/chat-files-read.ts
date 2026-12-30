// Reads a chosen file on this device, so that only its words, or a smaller picture, are sent. Loaded when a file is added.
import { decodeNotes } from "./bring-in-model.ts";
import { fileName, fileSort } from "./chat-files-model.ts";
import type { ChatFile, FileFault } from "./chat-files-model.ts";

/** More words than any AI is given here. AGNTI refuses more too. */
const MAX_WORDS = 200_000;
const TOO_LONG = "too long";
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_WORD_BYTES = 50 * 1024 * 1024;
const MAX_PICTURE_BYTES = 60 * 1024 * 1024;
/** What a Word document's words may unpack to. A small file can be made to unpack to a very large one. */
const MAX_UNPACKED = 40 * 1024 * 1024;
const MAX_DOTS = 120_000_000;
/** What AGNTI takes, a little under. */
const PICTURE_BYTES = 950_000;

export interface Picked { name: string; type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }
export type ReadFile = { file: ChatFile } | { why: FileFault };

export async function readFile(picked: Picked, draw: (picked: Picked) => Promise<{ type: string; picture: string } | "huge" | null> = smaller): Promise<ReadFile> {
  const name = fileName(picked.name);
  const sort = fileSort(picked.name, picked.type);
  if (sort === "pdf") return { why: "pdf" };
  try {
    if (sort === "picture") {
      if (picked.size > MAX_PICTURE_BYTES) return { why: "huge" };
      const made = await draw(picked);
      return made === null ? { why: "picture" } : made === "huge" ? { why: "huge" } : { file: { name, ...made } };
    }
    if (picked.size > (sort === "word" ? MAX_WORD_BYTES : MAX_TEXT_BYTES)) return { why: "big" };
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const words = sort === "word" ? await docxWords(bytes) : plainWords(bytes);
    if (words === null) return { why: "kind" };
    if (words.trim() === "") return { why: "blank" };
    return words.length > MAX_WORDS ? { why: "big" } : { file: { name, words } };
  } catch (e) {
    if (e instanceof Error && e.message === TOO_LONG) return { why: "big" };
    return { why: sort === "picture" ? "picture" : "kind" };
  }
}

/** Words, or null when the file is something else. A program or a song can hold runs that read as words, but never without a zero. */
function plainWords(bytes: Uint8Array): string | null {
  const words = decodeNotes(bytes);
  // eslint-disable-next-line no-control-regex
  return words === null || /[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(words) ? null : words.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/** One part of a zip file, unpacked, or null when it is not there. */
async function zipPart(bytes: Uint8Array, wanted: string): Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < stop) return null;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) return null;
    const [method, packed, nameLength] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true)];
    if (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)) === wanted) {
      const local = view.getUint32(at + 42, true);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(from, from + packed);
      return method === 0 ? new TextDecoder().decode(data) : method === 8 ? unpack(data) : null;
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return null;
}

async function unpack(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let words = "";
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return words + decoder.decode();
    size += value.length;
    if (size > MAX_UNPACKED) {
      void reader.cancel();
      throw new Error("too large");
    }
    words += decoder.decode(value, { stream: true });
  }
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const plain = (s: string): string => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex: string, ten: string, name: string) => {
  if (name) return NAMED[name.toLowerCase()]!;
  const code = hex ? parseInt(hex, 16) : Number(ten);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** The words of a Word document's body: a line for each paragraph, a table's row on one line. Words struck out by an edit are left out. */
export async function docxWords(bytes: Uint8Array): Promise<string | null> {
  const xml = await zipPart(bytes, "word/document.xml");
  if (xml === null) return null;
  let out = "";
  let inWords = false;
  let cells = 0;
  // A text box is written twice, the second time for older programs.
  let older = 0;
  let line = 0;
  for (const [, tag, words] of xml.matchAll(/<([^<>]*)>|([^<]+)/g)) {
    if (out.length > MAX_WORDS * 2) throw new Error(TOO_LONG);
    if (words !== undefined) { if (inWords && older === 0) out += plain(words); continue; }
    const closes = tag!.startsWith("/");
    const alone = tag!.endsWith("/");
    const name = /^\/?([\w:]+)/.exec(tag!)?.[1];
    // What an edit moved away stands again where it was moved to.
    if ((name === "mc:Fallback" || name === "w:moveFrom") && !alone) older += closes ? -1 : 1;
    if (older > 0) continue;
    if (name === "w:t") inWords = !closes && !alone;
    else if (name === "w:tab" && !closes) out += "\t";
    else if ((name === "w:br" || name === "w:cr") && !closes) out += cells > 0 ? " " : "\n";
    else if (name === "w:tc" && !alone) { cells += closes ? -1 : 1; if (closes) out = `${out.slice(0, line)}${out.slice(line).trimEnd()} | `; line = out.length; }
    else if (name === "w:tr" && closes) { out = `${out.endsWith(" | ") ? out.slice(0, -3) : out}\n`; line = out.length; }
    else if (name === "w:p" && (closes || alone)) out += cells > 0 ? " " : "\n";
  }
  return out.replace(/(?<![ \t])[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The longest side a picture is sent with. A company's AI makes a larger one smaller by itself. */
const SIDE = 1568;

/** A picture drawn again, smaller, as a JPEG. What the camera wrote beside it, the place included, is not carried over. */
async function smaller(picked: Picked): Promise<{ type: string; picture: string } | "huge" | null> {
  const from = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(picked as unknown as Blob);
  });
  const img = new Image();
  // Its size is known before it is opened out: a small file can hold a picture that fills a phone's memory.
  await new Promise<void>((done, fail) => { img.onload = () => done(); img.onerror = () => fail(new Error("not a picture")); img.src = from; });
  if (img.naturalWidth * img.naturalHeight > MAX_DOTS) return "huge";
  await img.decode();
  if (img.naturalWidth === 0 || img.naturalHeight === 0) return null;
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  if (pen === null) return null;
  for (const [side, quality] of [[SIDE, 0.86], [SIDE, 0.7], [1200, 0.7], [900, 0.6]] as const) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    // A JPEG has no see-through parts: they would come out black.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(img, 0, 0, canvas.width, canvas.height);
    const picture = /^data:image\/jpeg;base64,(.+)$/.exec(canvas.toDataURL("image/jpeg", quality))?.[1];
    if (picture !== undefined && picture.length * 0.75 <= PICTURE_BYTES) return { type: "image/jpeg", picture };
  }
  return null;
}
