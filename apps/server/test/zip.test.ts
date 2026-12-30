// The .zip writer, read back by programs that have nothing to do with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { ZipFile, ZipTooLarge } from "../src/record/zip.ts";

const there = (program: string, ...args: string[]): boolean => spawnSync(program, args).status === 0;
const PYTHON = there("python3", "--version"), UNZIP = there("unzip", "-v");

function made(t: { after: (fn: () => void) => void }, write: (zip: ZipFile) => void, at = new Date(2027, 0, 3, 9, 41, 28), most?: { bytes: number; files: number }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-zip-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "a.zip"), fd = openSync(file, "wx");
  try {
    const zip = new ZipFile(fd, at, most);
    write(zip);
    const size = zip.end();
    assert.equal(size, statSync(file).size, "the size it gives is the size it has");
  } finally { closeSync(fd); }
  return file;
}

/** What Python's own reader finds: names, dates, rights and the bytes themselves. It checks every sum. */
function read(file: string): { name: string; folder: boolean; at: number[]; rights: number; method: number; hex: string }[] {
  const r = spawnSync("python3", ["-I", "-c", `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps([{"name": i.filename, "folder": i.is_dir(), "at": list(i.date_time), "rights": (i.external_attr >> 16) & 0o777, "method": i.compress_type, "hex": z.read(i).hex()} for i in z.infolist()]))`, file], { encoding: "utf8", maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const photo = randomBytes(300_000);
const FILES: [string, string | Buffer][] = [
  ["a/Café, déjà vu 日本 🌊.md", "Ünïcode in the words, and a line\n".repeat(500)],
  ["a/empty.md", ""],
  ["a/one.md", "x"],
  ["a/deep/photo.png", photo],
  ["a/large.json", "0123456789\n".repeat(300_000)],
];
const write = (zip: ZipFile): void => { zip.folder("a"); zip.folder("a/deep"); for (const [name, content] of FILES) zip.add(name, content); };

test("another reader finds every file, with its name, its bytes, its day and its rights", { skip: !PYTHON }, (t) => {
  const file = made(t, write), found = read(file);
  assert.deepEqual(found.map((f) => f.name), ["a/", "a/deep/", ...FILES.map(([name]) => name)]);
  assert.deepEqual(found.map((f) => f.folder), [true, true, false, false, false, false, false]);
  for (const [i, [name, content]] of FILES.entries()) assert.ok(Buffer.from(found[i + 2]!.hex, "hex").equals(Buffer.from(content as string)), name);
  for (const f of found) {
    assert.deepEqual(f.at, [2027, 1, 3, 9, 41, 28]);
    assert.equal(f.rights, f.folder ? 0o700 : 0o600, f.name);
  }
  assert.equal(found[5]!.method, 0, "a picture is not packed twice");
  assert.ok(statSync(file).size < 400_000, "and the words are packed");
});

test("the usual unzip opens it too", { skip: !UNZIP }, (t) => {
  const file = made(t, write);
  const said = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
  assert.equal(said.status, 0, said.stdout + said.stderr);
  assert.match(said.stdout, /No errors detected/);
  const out = join(file, "..", "out");
  assert.equal(spawnSync("unzip", ["-q", file, "-d", out]).status, 0);
  assert.ok(readFileSync(join(out, "a", "deep", "photo.png")).equals(photo));
});

test("more files than the old form can count", { skip: !PYTHON }, (t) => {
  const many = 66_000;
  const file = made(t, (zip) => { for (let i = 0; i < many; i++) zip.add(`${i}.md`, ""); });
  const r = spawnSync("python3", ["-I", "-c", "import sys, zipfile; print(len(zipfile.ZipFile(sys.argv[1]).infolist()))", file], { encoding: "utf8" });
  assert.equal(r.stdout.trim(), String(many), r.stderr);
  assert.equal(spawnSync("python3", ["-I", "-m", "zipfile", "-t", file]).status, 0);
});

test("a name that could lead out of the folder is refused, and so is a file that gets too large", (t) => {
  made(t, (zip) => {
    for (const name of ["../a", "a/../../b", "/etc/a", "a\\b", "a\0b", "", "./a", "x".repeat(70_000)]) assert.throws(() => zip.add(name, "x"), /can't stand/, name.slice(0, 20));
    zip.add("..a", "x");
  });
  assert.throws(() => made(t, (zip) => zip.add("a", randomBytes(2_000)), undefined, { bytes: 1_000, files: 10 }), ZipTooLarge);
});

test("a clock that stands before 1980 gives the first day there is", { skip: !PYTHON }, (t) => {
  assert.deepEqual(read(made(t, (zip) => zip.add("a", "x"), new Date(1970, 5, 5)))[0]!.at, [1980, 1, 1, 0, 0, 0]);
});
