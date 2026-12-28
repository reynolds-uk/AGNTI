// T63-04: one waiting change, read for the review screen and nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANGE_NAME, MAX_CHANGE_BYTES, changesSetting, readFactoryChange } from "../src/factory/changes.ts";
import { settingByName } from "../src/settings/registry.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

const SMALL = [
  "diff --git a/docs/notes.md b/docs/notes.md",
  "index 1111111..2222222 100644",
  "--- a/docs/notes.md",
  "+++ b/docs/notes.md",
  "@@ -1,3 +1,4 @@",
  " one",
  "-two",
  "+two, changed",
  "+two and a half",
  " three",
  "",
].join("\n");

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-changes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function folderWith(t: { after: (fn: () => void) => void }, files: Record<string, string>): string {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  mkdirSync(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("a change is read as files and lines", (t) => {
  const folder = folderWith(t, { "T90-01-notes.diff": SMALL });
  const read = readFactoryChange(folder, "T90-01-notes");
  assert.equal(read.found, true);
  if (!read.found) return;
  assert.equal(read.task, "T90-01-notes");
  assert.equal(read.tooLarge, false);
  assert.equal(read.diff.files.length, 1);
  assert.equal(read.diff.files[0].path, "docs/notes.md");
  assert.equal(read.diff.added, 2);
  assert.equal(read.diff.removed, 1);
});

test("only a plain task name is ever looked for", (t) => {
  const folder = folderWith(t, { "T90-01-notes.diff": SMALL, "secret.txt": "not a change" });
  const bad = [
    "", ".", "..", "../T90-01-notes", "T90-01-notes.diff", "T90-01-notes/", "a/b", "a\\b", "secret.txt",
    "-starts-with-a-hyphen", "has space", "has.dot", "T90-01-notes\u0000", "%2e%2e", "x".repeat(82),
  ];
  for (const name of bad) {
    assert.equal(CHANGE_NAME.test(name), false, JSON.stringify(name));
    assert.deepEqual(readFactoryChange(folder, name), { found: false }, JSON.stringify(name));
  }
  for (const name of [null, undefined, 7, {}, ["T90-01-notes"]]) {
    assert.deepEqual(readFactoryChange(folder, name), { found: false });
  }
  assert.equal(CHANGE_NAME.test("x".repeat(81)), true);
});

test("a missing change, a folder in its place and a link are all refused the same way", (t) => {
  const folder = folderWith(t, { "T90-01-notes.diff": SMALL });
  mkdirSync(join(folder, "T90-02-a-folder.diff"));
  const outside = join(folder, "..", "outside.txt");
  writeFileSync(outside, SMALL);
  symlinkSync(outside, join(folder, "T90-03-a-link.diff"));
  assert.deepEqual(readFactoryChange(folder, "T90-09-not-there"), { found: false });
  assert.deepEqual(readFactoryChange(folder, "T90-02-a-folder"), { found: false });
  assert.deepEqual(readFactoryChange(folder, "T90-03-a-link"), { found: false });
});

test("the folder must be set and absolute", (t) => {
  folderWith(t, { "T90-01-notes.diff": SMALL });
  assert.deepEqual(readFactoryChange(null, "T90-01-notes"), { found: false });
  assert.deepEqual(readFactoryChange("", "T90-01-notes"), { found: false });
  assert.deepEqual(readFactoryChange("changes", "T90-01-notes"), { found: false });
  assert.equal(changesSetting({ factoryChanges: null }), null);
  assert.equal(changesSetting({ factoryChanges: "   " }), null);
  assert.equal(changesSetting({ factoryChanges: " /somewhere/changes " }), "/somewhere/changes");
});

test("a very large change is read up to the limit and marked as cut", (t) => {
  const lines = ["diff --git a/big.txt b/big.txt", "--- a/big.txt", "+++ b/big.txt", "@@ -0,0 +1,40000 @@"];
  for (let i = 0; i < 40000; i += 1) lines.push(`+line ${i} of a very large made-up change`);
  const text = lines.join("\n") + "\n";
  assert.ok(Buffer.byteLength(text) > MAX_CHANGE_BYTES);
  const folder = folderWith(t, { "T90-04-big.diff": text });
  const read = readFactoryChange(folder, "T90-04-big");
  assert.equal(read.found, true);
  if (!read.found) return;
  assert.equal(read.tooLarge, true);
  assert.equal(read.diff.cut, true);
  assert.equal(read.diff.files.length, 1);
  assert.ok(read.diff.added > 1000 && read.diff.added < 40000);
});

test("text that is not a change gives no files and does not throw", (t) => {
  const folder = folderWith(t, { "T90-05-empty.diff": "", "T90-06-words.diff": "just some words\n" });
  for (const name of ["T90-05-empty", "T90-06-words"]) {
    const read = readFactoryChange(folder, name);
    assert.equal(read.found, true);
    if (read.found) assert.deepEqual(read.diff.files, []);
  }
});

test("the setting exists, lives in the file and is not changed in the app", () => {
  const setting = settingByName("AGNTI_FACTORY_CHANGES");
  assert.ok(setting);
  assert.equal(setting.type, "path");
  assert.equal(setting.editable, false);
  assert.equal(setting.secret, false);
});

test("the route: signed in only, not set up says so, a bad name and a missing change look the same", async (t) => {
  const folder = folderWith(t, { "T90-01-notes.diff": SMALL });
  const dir = tempDir(t);
  const server = await startServer({ dataDir: join(dir, "data"), port: 0, factoryChanges: folder });
  const off = await startServer({ dataDir: join(dir, "data-off"), port: 0, factoryChanges: null });
  t.after(async () => { await server.close(); await off.close(); });

  const unsigned = await fetch(`${server.url}/api/factory/changes/T90-01-notes`, { headers: H });
  assert.equal(unsigned.status, 401);
  await unsigned.text();

  const cookie = await signIn(server.url, join(dir, "data"));
  const good = await fetch(`${server.url}/api/factory/changes/T90-01-notes`, { headers: { ...H, cookie } });
  assert.equal(good.status, 200);
  const body = await good.json() as { task: string; tooLarge: boolean; diff: { files: { path: string }[]; added: number } };
  assert.deepEqual(Object.keys(body).sort(), ["diff", "mark", "markedAt", "note", "task", "tooLarge"]);
  assert.equal(body.task, "T90-01-notes");
  assert.equal(body.diff.files[0].path, "docs/notes.md");
  assert.doesNotMatch(JSON.stringify(body), new RegExp(folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  for (const name of ["T90-09-not-there", "T90-01-notes.diff", "has.dot"]) {
    const response = await fetch(`${server.url}/api/factory/changes/${name}`, { headers: { ...H, cookie } });
    assert.equal(response.status, 404, name);
    assert.deepEqual(await response.json(), { error: "no such change" }, name);
  }
  // Names that try to leave the folder never reach a file: each is a plain 404 with no change in it.
  for (const name of ["..%2FT90-01-notes", "%2e%2e", "%E0%A4%A", "a%2Fb", "..%5CT90-01-notes", "T90-01-notes%00"]) {
    const response = await fetch(`${server.url}/api/factory/changes/${name}`, { headers: { ...H, cookie } });
    assert.equal(response.status, 404, name);
    const answer = await response.json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(answer), ["error"], name);
  }

  const post = await fetch(`${server.url}/api/factory/changes/T90-01-notes`, { method: "POST", headers: { ...H, cookie }, body: "{}" });
  assert.notEqual(post.status, 200);
  await post.text();

  const offCookie = await signIn(off.url, join(dir, "data-off"));
  const notSet = await fetch(`${off.url}/api/factory/changes/T90-01-notes`, { headers: { ...H, cookie: offCookie } });
  assert.equal(notSet.status, 409);
  assert.deepEqual(await notSet.json(), { error: "Reviewing changes is not set up." });
});
