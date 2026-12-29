// Pictures and files in Chat: what is read on the device, what is said about it, and what is sent again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { filesGoLine, filesMark, filesWhy, fileFaultLine, fileName, fileSort, readSaidFiles } from "../src/chat-files-model.ts";
import type { AddedFile } from "../src/chat-files-model.ts";
import { docxWords, readFile } from "../src/chat-files-read.ts";
import { askChat } from "../src/chat-stream.ts";
import { fetchChatStatus } from "../src/chat-status.ts";
import type { ChatStatus } from "../src/chat-status.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { mergeSaid } from "../src/chats-api.ts";
import type { KeptTurn } from "../src/chats-api.ts";

/** A zip file of these parts, packed as Word packs them. */
function zip(parts: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const heads: Buffer[] = [];
  let at = 0;
  for (const [name, words] of Object.entries(parts)) {
    const data = deflateRawSync(Buffer.from(words));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(name.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(data.length, 20); head.writeUInt16LE(name.length, 28); head.writeUInt32LE(at, 42);
    locals.push(local, Buffer.from(name), data);
    heads.push(head, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const middle = Buffer.concat(heads);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(heads.length / 2, 10); end.writeUInt32LE(middle.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...locals, middle, end]));
}
const pick = (name: string, body: string | Uint8Array, type = "") => {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return { name, type, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer };
};
const DOC = `<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Terms &amp; costs</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">The fee is </w:t></w:r><w:del><w:r><w:delText>£900</w:delText></w:r></w:del><w:ins><w:r><w:t>£&#55;50</w:t></w:r></w:ins><w:r><w:instrText>PAGE</w:instrText><w:tab/><w:t>a year</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Day</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Price</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>One</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>
<mc:AlternateContent><mc:Choice><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></mc:Choice><mc:Fallback><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent></w:body></w:document>`;

test("a Word document gives its words, with its tables in rows and without what an edit struck out", async () => {
  const words = await docxWords(zip({ "[Content_Types].xml": "<x/>", "word/document.xml": DOC }));
  assert.equal(words, "Terms & costs\nThe fee is £750\ta year\nDay | Price\nOne |\nBoxed");
  assert.deepEqual(await readFile(pick("a.docx", zip({ "word/other.xml": "<x/>" }))), { why: "kind" });
  assert.deepEqual(await readFile(pick("a.docx", "not a zip at all, whatever it is called")), { why: "kind" });
  assert.deepEqual(await readFile(pick("a.docx", zip({ "word/document.xml": "<w:p/>" }))), { why: "blank" });
});

test("a document that unpacks without end is given up", async () => {
  const bomb = zip({ "word/document.xml": `<w:t>${"a".repeat(41 * 1024 * 1024)}</w:t>` });
  assert.ok(bomb.length < 100_000);
  assert.deepEqual(await readFile(pick("a.docx", bomb)), { why: "kind" });
});

test("a small file made to be slow is not slow", async () => {
  const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const cell = `<w:tc>${p("")}</w:tc>`;
  for (const xml of ["<".repeat(400_000), `<w:t>${" ".repeat(400_000)}</w:t>`, `<w:tbl><w:tr>${cell.repeat(100_000)}</w:tr></w:tbl>`, `<w:tbl>${`<w:tr>${`<w:tc>${p("12")}</w:tc>`.repeat(10)}</w:tr>`.repeat(6_000)}</w:tbl>`]) {
    // The run is stopped by the suite's own limit when one of these takes minutes, as each once did.
    await readFile(pick("a.docx", zip({ "word/document.xml": xml })));
  }
  assert.deepEqual(await readFile(pick("a.docx", zip({ "word/document.xml": p("x".repeat(300_000)).repeat(2) }))), { why: "big" });
  assert.equal(await docxWords(zip({ "word/document.xml": `<w:moveFrom>${p("Moved")}</w:moveFrom>${p("Stays")}<w:moveTo>${p("Moved")}</w:moveTo>` })), "Stays\nMoved");
});

test("a file of words is read, whatever it is called, and a file of anything else is not", async () => {
  assert.deepEqual(await readFile(pick("list.csv", "\uFEFFa,b\r\n1,2")), { file: { name: "list.csv", words: "a,b\n1,2" } });
  assert.deepEqual(await readFile(pick("Makefile", "all:\n\techo hi")), { file: { name: "Makefile", words: "all:\n\techo hi" } });
  assert.deepEqual(await readFile(pick("song.mp3", new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0]))), { why: "kind" });
  assert.deepEqual(await readFile(pick("a.txt", "  \n")), { why: "blank" });
  assert.deepEqual(await readFile(pick("a.txt", "x".repeat(200_001))), { why: "big" });
  assert.deepEqual(await readFile(pick("a.pdf", "%PDF-1.7")), { why: "pdf" });
  const seen: string[] = [];
  const draw = async (p: { name: string }) => { seen.push(p.name); return p.name === "bad.heic" ? null : { type: "image/jpeg", picture: "AAAA" }; };
  assert.deepEqual(await readFile(pick("a\nb.PNG", "x"), draw), { file: { name: "a b.PNG", type: "image/jpeg", picture: "AAAA" } });
  assert.deepEqual(await readFile(pick("bad.heic", "x"), draw), { why: "picture" });
  assert.equal(seen.length, 2);
  assert.equal(fileSort("drawing.svg", "image/svg+xml"), "text", "a drawing made of words is sent as its words, never opened");
  assert.equal(fileName("  "), "File");
});

const added = (...files: (AddedFile["file"])[]): AddedFile[] => files.map((file, id) => ({ id, name: "f", file }));
const words = (n: number) => ({ name: "f", words: "x".repeat(n) });
const picture = { name: "p", type: "image/jpeg", picture: "AAAA" };
const outside: ChatStatus = { on: true, model: "m", ai: { name: "Harbour", outside: true, notes: false }, words: 200_000, pictures: false };

test("what stops a question with files is said before it is sent, and so is who will see them", () => {
  assert.equal(filesWhy("q", [], outside), null);
  assert.match(filesWhy("q", added(null), outside)!, /Wait/);
  assert.match(filesWhy("q", added(picture), outside)!, /^Harbour can't be given pictures from here/);
  assert.equal(filesWhy("q", added(picture), { on: true, model: "m", pictures: true }), null);
  assert.match(filesWhy("ab", added(words(7_999)), { on: true, model: "m", words: 8_000 })!, /hold 8,001 characters\. The local AI takes 8,000: choose another AI/);
  assert.equal(filesWhy("a", added(words(7_999)), { on: true, model: "m", words: 8_000 }), null);
  assert.equal(filesGoLine(2, outside), "These go to Harbour with your question.");
  assert.equal(filesGoLine(1, { on: true, model: "m" }), "This goes to the local AI only.");
  // Nothing is promised, and nothing goes, while it is not known who answers.
  for (const s of [null, { on: "unknown", reason: "x" }] as const) { assert.equal(filesGoLine(1, s), ""); assert.match(filesWhy("q", added(picture), s)!, /who answers/); }
  for (const why of ["picture", "pdf", "kind", "blank", "big"] as const) assert.match(fileFaultLine("x.y", why), /x\.y/);
});

test("the files are sent once with their question, and what AGNTI can take is read from it", async () => {
  const real = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  try {
    globalThis.fetch = (async (_: unknown, init: RequestInit) => { sent = JSON.parse(String(init.body)) as Record<string, unknown>; return new Response(""); }) as typeof fetch;
    await askChat("q", "c", () => {}, undefined, null, undefined, [words(2), picture]);
    assert.deepEqual(sent.files, [{ name: "f", words: "xx" }, { name: "p", picture: "AAAA" }]);
    await askChat("q", "c", () => {}, undefined, null, 4);
    assert.equal("files" in sent, false);
    await askChat("q", "c", () => {}, undefined, null, 4, 2, "key-a");
    assert.deepEqual([sent.files, sent.to], [2, "key-a"]);
    const heard: string[] = [];
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Other answers now", changed: true }), { status: 409 })) as typeof fetch;
    await askChat("q", "c", (e) => { if (e.type === "error") heard.push(e.kind, e.message); });
    assert.deepEqual(heard, ["changed", "Other answers now"]);
  } finally { globalThis.fetch = real; }
  const status = await fetchChatStatus((async () => new Response(JSON.stringify({ on: true, model: "m", words: 9, pictures: false }))) as typeof fetch);
  assert.deepEqual(status, { on: true, model: "m", words: 9, pictures: false });
});

test("only the names of files are written to the device, and what is held for sending goes with the conversation", () => {
  const box = new Map<string, string>();
  const storage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } };
  const store = createChatStore(storage);
  const said: Said = { key: 1, text: "q", kind: "note", state: "kept", asked: true, files: [{ n: 1, name: "f", picture: false }], answer: { text: "", sources: [], used: [], writing: false, error: "x" } };
  store.held.set(1, [{ name: "f", words: "SECRET WORDS" }]);
  store.set((s) => ({ ...s, said: [said] }));
  assert.equal([...box.values()].join().includes("SECRET"), false);
  assert.deepEqual(createChatStore(storage).get().said[0]!.files, said.files);
  store.show("two", [said], null);
  assert.equal(store.held.size, 1);
  store.show("three", [], null);
  assert.equal(store.held.size, 0);
  store.held.set(5, []);
  store.newConversation();
  assert.equal(store.held.size, 0);
  assert.equal(readSaidFiles([{ n: 0, name: "x", picture: true }, 4]), undefined);
});

test("two questions with the same words and other files are not taken for one", () => {
  const files = (name: string) => [{ n: 1, name, picture: true }];
  const kept: KeptTurn = { id: 7, asked: "What is this?", answer: "A boat.", state: "done", problem: null, at: "", project: null, unseen: false, sources: [], used: [], files: files("boat.jpg") };
  const mine = (name: string): Said => ({ key: 3, text: "What is this?", kind: "note", state: "kept", asked: true, files: files(name), answer: { text: "", sources: [], used: [], writing: false, error: "lost" } });
  assert.deepEqual(mergeSaid([mine("boat.jpg")], [kept], () => 9).map((s) => s.key), [3]);
  assert.deepEqual(mergeSaid([mine("shed.jpg")], [kept], () => 9).map((s) => s.key), [3, 9]);
  assert.notEqual(filesMark(files("a")), filesMark([{ n: 1, name: "a", picture: false }]));
});
