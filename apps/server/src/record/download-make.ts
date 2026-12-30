// Makes the one file of "Download everything", in a process of its own: reading and packing a large record takes seconds,
// and AGNTI has to go on answering meanwhile. download.ts starts it. It says how it went in one line, and opens no connection.
import { quietNode } from "../quiet-node.ts";
import { closeSync, openSync, rmSync } from "node:fs";
import { setPriority } from "node:os";
import { join } from "node:path";
import type { MadeFile } from "./download.ts";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { everything } = await import("./export-all.ts");
const { ZipFile, ZipTooLarge } = await import("./zip.ts");

function make(dataDir: string, file: string, name: string, at: Date, includeConfidential: boolean): MadeFile {
  const db = new DatabaseSync(join(dataDir, "record.sqlite"), { readOnly: true });
  let all: ReturnType<typeof everything>;
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    all = everything(db, { as: "notes", includeConfidential });
  } finally { db.close(); }
  // Never over something that is there, and for its owner only.
  const fd = openSync(file, "wx", 0o600);
  try {
    const zip = new ZipFile(fd, at);
    // All in one folder, so that it does not spill over the one it is opened in.
    zip.folder(name);
    for (const folder of all.folders) zip.folder(`${name}/${folder}`);
    for (const o of all.outputs) zip.add(`${name}/${o.path}`, o.content);
    const bytes = zip.end();
    return { bytes, notes: all.items, chats: all.chats, leftOut: all.confidentialLeftOut };
  } finally { closeSync(fd); }
}

const [dataDir = "", file = "", name = "", at = "", confidential = ""] = process.argv.slice(2);
const parent = process.ppid;
try { setPriority(10); } catch { /* It is only slower to give way. */ }
try {
  const made = make(dataDir, file, name, new Date(at), confidential === "with-confidential");
  // AGNTI was ended meanwhile, so nobody will come for the file.
  if (process.ppid !== parent) rmSync(file, { force: true });
  console.log(JSON.stringify({ made }));
} catch (e) {
  const code = (e as { code?: unknown }).code;
  console.log(JSON.stringify({ why: e instanceof ZipTooLarge ? "too-large" : typeof code === "string" ? code : "unknown", words: e instanceof Error ? e.message : "" }));
  process.exitCode = 1;
}
