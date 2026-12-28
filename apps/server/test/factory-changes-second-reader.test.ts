// T91-04: a second reader on reading one waiting change and parsing its diff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CHANGE_NAME,
  MAX_CHANGE_BYTES,
  hasFactoryChange,
  readFactoryChange,
} from "../src/factory/changes.ts";
import { MAX_FILES, MAX_LINE_TEXT, parseDiff } from "../src/factory/parse-diff.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const AT = "2031-03-04T05:06:07.000Z";

type T = { after: (fn: () => void) => void };

function tempRoot(t: T, name: string): string {
  const root = mkdtempSync(join(tmpdir(), name));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function changesFolder(t: T, name: string): { root: string; folder: string } {
  const root = tempRoot(t, name);
  const folder = join(root, "changes");
  mkdirSync(folder);
  return { root, folder };
}

function diffFor(path: string): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
    "",
  ].join("\n");
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("hostile names answer no such change and never read outside the folder", async (t) => {
  const { root, folder } = changesFolder(t, "agnti-change-names-");
  writeFileSync(join(folder, "T90-01-notes.diff"), diffFor("docs/notes.md"));
  const outsideMarker = "OUTSIDE-CHANGE-MARKER";
  writeFileSync(join(root, "outside.diff"), diffFor(`${outsideMarker}.md`));
  const longName = "T" + "9".repeat(299);

  const dir = join(root, "data");
  const server = await startServer({ dataDir: dir, port: 0, factoryChanges: folder });
  t.after(async () => {
    await server.close();
  });
  const cookie = await signIn(server.url, dir);

  const attempts: Array<[string, string]> = [
    ["..", "%2e%2e"],
    ["../outside", "..%2Foutside"],
    ["/../outside", "%2F..%2Foutside"],
    ["T90-01-notes/..", "T90-01-notes%2f.."],
    ["T90-01-notes\\..", "T90-01-notes%5C.."],
    ["T90-01-notes%2f..", "T90-01-notes%252f.."],
    ["T90-01-notes\u0000", "T90-01-notes%00"],
    [".hidden", "%2ehidden"],
    [".diff", "%2Ediff"],
    [longName, longName],
    ["T90-01-NOTES", "T90-01-NOTES"],
    ["T90-01-notes ", "T90-01-notes%20"],
    ["T90-01-notes.diff", "T90-01-notes.diff"],
  ];
  for (const [decoded, segment] of attempts) {
    assert.equal(readFactoryChange(folder, decoded).found, false, decoded);
    assert.equal(hasFactoryChange(folder, decoded), false, decoded);
    const response = await fetch(`${server.url}/api/factory/changes/${segment}`, {
      headers: { ...H, cookie },
    });
    assert.equal(response.status, 404, decoded);
    const text = await response.text();
    // A bare `..` is resolved by the URL parser before it reaches the route.
    const expected = decoded === ".." ? { error: "no such address" } : { error: "no such change" };
    assert.deepEqual(JSON.parse(text), expected, decoded);
    assert.equal(text.includes(outsideMarker), false, decoded);
    assert.equal(text.includes(root), false, decoded);
  }

  const good = await fetch(`${server.url}/api/factory/changes/T90-01-notes`, {
    headers: { ...H, cookie },
  });
  assert.equal(good.status, 200);
  await good.text();
});

test("a link to a folder, a folder, a special file and an empty file are handled plainly", (t) => {
  const { root, folder } = changesFolder(t, "agnti-change-files-");
  const target = join(root, "elsewhere");
  mkdirSync(target);
  symlinkSync(target, join(folder, "T90-01-linkdir.diff"));
  mkdirSync(join(folder, "T90-02-folder.diff"));
  const special = join(folder, "T90-03-special.diff");
  const made = spawnSync("mkfifo", [special]);
  assert.equal(made.status, 0, made.stderr.toString());
  writeFileSync(join(folder, "T90-04-empty.diff"), "");

  for (const name of ["T90-01-linkdir", "T90-02-folder", "T90-03-special"]) {
    assert.deepEqual(readFactoryChange(folder, name), { found: false }, name);
    assert.equal(hasFactoryChange(folder, name), false, name);
  }

  const empty = readFactoryChange(folder, "T90-04-empty");
  assert.equal(empty.found, true);
  if (empty.found) {
    assert.equal(empty.tooLarge, false);
    assert.deepEqual(empty.diff, { files: [], added: 0, removed: 0, cut: false });
  }
  assert.equal(hasFactoryChange(folder, "T90-04-empty"), true);
  for (const name of ["T90-04-empty ", "t90-04-empty", ".hidden", "T" + "9".repeat(299)]) {
    assert.equal(hasFactoryChange(folder, name), false, name);
  }
});

test("a 50 MB change is read up to the limit and never read whole", async (t) => {
  assert.ok(MAX_CHANGE_BYTES < 50 * 1024 * 1024);
  const { root, folder } = changesFolder(t, "agnti-change-huge-");
  const file = join(folder, "T90-01-huge.diff");
  writeFileSync(file, diffFor("docs/big.md"));
  truncateSync(file, 50 * 1024 * 1024);
  const marker = "HUGE-CHANGE-END-MARKER";
  const fd = openSync(file, "r+");
  try {
    writeSync(fd, marker, 49 * 1024 * 1024, "utf8");
  } finally {
    closeSync(fd);
  }
  assert.equal(statSync(file).size, 50 * 1024 * 1024);

  const read = readFactoryChange(folder, "T90-01-huge");
  assert.equal(read.found, true);
  if (!read.found) return;
  assert.equal(read.tooLarge, true);
  assert.equal(read.diff.cut, true);
  assert.equal(read.diff.files.length, 1);
  const direct = JSON.stringify(read);
  assert.equal(direct.includes(marker), false);
  assert.equal(direct.includes(root), false);

  const dir = join(root, "data");
  const server = await startServer({ dataDir: dir, port: 0, factoryChanges: folder });
  t.after(async () => {
    await server.close();
  });
  const cookie = await signIn(server.url, dir);
  const response = await fetch(`${server.url}/api/factory/changes/T90-01-huge`, {
    headers: { ...H, cookie },
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  const body = JSON.parse(text) as { tooLarge: boolean; diff: { cut: boolean } };
  assert.equal(body.tooLarge, true);
  assert.equal(body.diff.cut, true);
  assert.equal(text.includes(marker), false);
  assert.equal(text.includes(root), false);
});

test("a file that is not a diff and an empty change read with no files and no echoed words", async (t) => {
  const { root, folder } = changesFolder(t, "agnti-change-empty-");
  writeFileSync(join(folder, "T90-01-words.diff"), "just some words\n<script>alert(\"x\")</script>\n");
  writeFileSync(join(folder, "T90-02-empty.diff"), "");
  const dir = join(root, "data");
  const server = await startServer({ dataDir: dir, port: 0, factoryChanges: folder });
  t.after(async () => {
    await server.close();
  });
  const cookie = await signIn(server.url, dir);

  for (const name of ["T90-01-words", "T90-02-empty"]) {
    const response = await fetch(`${server.url}/api/factory/changes/${name}`, {
      headers: { ...H, cookie },
    });
    assert.equal(response.status, 200, name);
    const text = await response.text();
    const body = JSON.parse(text) as { task: string; tooLarge: boolean; diff: unknown };
    assert.equal(body.task, name);
    assert.equal(body.tooLarge, false);
    assert.deepEqual(body.diff, { files: [], added: 0, removed: 0, cut: false });
    assert.equal(text.includes("just some words"), false);
    assert.equal(text.includes("<script>"), false);
    assert.equal(text.includes(root), false);
  }
});

test("a path inside a diff holding .. or control characters stays text and reads nothing outside", (t) => {
  const { root, folder } = changesFolder(t, "agnti-change-paths-");
  const marker = "OUTSIDE-FILE-MARKER-CONTENT";
  writeFileSync(join(root, "outside-marker.txt"), marker);
  const dotted = "../../outside-marker.txt";
  const dirty = "docs/a\u0000b\u0007c\u009f.md";
  const diff = [
    `diff --git a/${dotted} b/${dotted}`,
    `--- a/${dotted}`,
    `+++ b/${dotted}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
    `diff --git a/${dirty} b/${dirty}`,
    `--- a/${dirty}`,
    `+++ b/${dirty}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
    "",
  ].join("\n");
  writeFileSync(join(folder, "T90-01-paths.diff"), diff);

  const read = readFactoryChange(folder, "T90-01-paths");
  assert.equal(read.found, true);
  if (!read.found) return;
  assert.deepEqual(read.diff.files.map((file) => file.path), [dotted, "docs/abc.md"]);
  assert.equal(JSON.stringify(read).includes(marker), false);
});

test("a diff with 100,000 files keeps MAX_FILES and marks the rest cut", () => {
  const count = 100_000;
  const parts = new Array<string>(count);
  for (let i = 0; i < count; i += 1) {
    parts[i] = `diff --git a/f${i}.md b/f${i}.md`;
  }
  const parsed = parseDiff(parts.join("\n"));
  assert.equal(parsed.files.length, MAX_FILES);
  assert.equal(parsed.cut, true);
  assert.equal(parsed.files[0].path, "f0.md");
  assert.equal(parsed.files[MAX_FILES - 1].path, `f${MAX_FILES - 1}.md`);
  assert.equal(parsed.files[0].cut, false);
});

test("a 5 MB line is cut to MAX_LINE_TEXT and counted once", () => {
  const long = "x".repeat(5 * 1024 * 1024);
  const parsed = parseDiff([
    "diff --git a/huge-line.txt b/huge-line.txt",
    "--- a/huge-line.txt",
    "+++ b/huge-line.txt",
    "@@ -0,0 +1 @@",
    `+${long}`,
  ].join("\n"));
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.added, 1);
  assert.equal(file.cut, false);
  assert.equal(parsed.cut, false);
  assert.equal(file.hunks.length, 1);
  assert.equal(file.hunks[0].lines.length, 1);
  assert.equal(file.hunks[0].lines[0].text.length, MAX_LINE_TEXT);
  assert.equal(file.hunks[0].lines[0].text, long.slice(0, MAX_LINE_TEXT));
});

test("Windows line ends are stripped from rename headers and binary parts", () => {
  const diff = [
    "diff --git a/docs/old.md b/docs/new.md",
    "similarity index 100%",
    "rename from docs/old.md",
    "rename to docs/new.md",
    "diff --git a/assets/icon.png b/assets/icon.png",
    "new file mode 100644",
    "index 0000000..1111111",
    "GIT binary patch",
    "literal 4",
    "LcmZQzA",
    "diff --git a/assets/other.bin b/assets/other.bin",
    "Binary files a/assets/other.bin and b/assets/other.bin differ",
  ].join("\r\n") + "\r\n";
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 3);
  assert.equal(parsed.files[0].path, "docs/new.md");
  assert.equal(parsed.files[0].oldPath, "docs/old.md");
  assert.equal(parsed.files[0].change, "renamed");
  assert.equal(parsed.files[1].path, "assets/icon.png");
  assert.equal(parsed.files[1].change, "new");
  assert.equal(parsed.files[1].binary, true);
  assert.deepEqual(parsed.files[1].hunks, []);
  assert.equal(parsed.files[2].path, "assets/other.bin");
  assert.equal(parsed.files[2].binary, true);
  assert.equal(JSON.stringify(parsed).includes("\\r"), false);
});

// Flagged: splitGitHeader uses lastIndexOf(" b/") on the diff header, so a binary or mode-only file whose new path contains " b/" gets a path truncated from inside the name.
test("a binary file whose path contains ' b/' keeps its whole path", {
  skip: "Flagged: splitGitHeader uses lastIndexOf(\" b/\") on the diff header, so a binary or mode-only file whose new path contains \" b/\" gets a path truncated from inside the name",
}, () => {
  const name = "docs/a b/note.md";
  const diff = [
    `diff --git a/${name} b/${name}`,
    "new file mode 100644",
    "index 0000000..1111111",
    `Binary files /dev/null and b/${name} differ`,
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, name);
  assert.equal(parsed.files[0].binary, true);
});

test("an exact upper-case change name is read and a different case is refused", (t) => {
  const { folder } = changesFolder(t, "agnti-change-case-");
  writeFileSync(join(folder, "T90-ABC.diff"), diffFor("docs/abc.md"));
  assert.equal(CHANGE_NAME.test("T90-ABC"), true);
  const exact = readFactoryChange(folder, "T90-ABC");
  assert.equal(exact.found, true);
  if (exact.found) assert.equal(exact.task, "T90-ABC");
  for (const name of ["t90-abc", "T90-abc", "T90-Abc"]) {
    assert.deepEqual(readFactoryChange(folder, name), { found: false }, name);
    assert.equal(hasFactoryChange(folder, name), false, name);
  }
});

test("a change touching closed places is shown as text and its mark is kept and returned", async (t) => {
  const { root, folder } = changesFolder(t, "agnti-change-marks-");
  const inbox = join(root, "inbox");
  mkdirSync(inbox);
  const path = "apps/gateway/index.ts";
  writeFileSync(join(folder, "T90-closed.diff"), diffFor(path));
  const dir = join(root, "data");
  const server = await startServer({
    dataDir: dir,
    port: 0,
    factoryChanges: folder,
    factoryInbox: inbox,
    now: () => AT,
  });
  t.after(async () => {
    await server.close();
  });
  const cookie = await signIn(server.url, dir);

  const put = await fetch(`${server.url}/api/factory/changes/T90-closed/mark`, {
    method: "PUT",
    headers: { ...H, cookie },
    body: JSON.stringify({ mark: "needs-a-reader", note: "closed place" }),
  });
  assert.equal(put.status, 200);
  assert.deepEqual(await put.json(), {
    task: "T90-closed",
    mark: "needs-a-reader",
    note: "closed place",
    markedAt: AT,
  });

  const response = await fetch(`${server.url}/api/factory/changes/T90-closed`, {
    headers: { ...H, cookie },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as {
    task: string;
    mark: string | null;
    note: string;
    markedAt: string | null;
    diff: { files: { path: string }[] };
  };
  assert.equal(body.task, "T90-closed");
  assert.equal(body.mark, "needs-a-reader");
  assert.equal(body.note, "closed place");
  assert.equal(body.markedAt, AT);
  assert.deepEqual(body.diff.files.map((file) => file.path), [path]);

  const list = await fetch(`${server.url}/api/factory/changes`, { headers: { ...H, cookie } });
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), {
    kept: true,
    marks: [{ task: "T90-closed", mark: "needs-a-reader", note: "closed place", markedAt: AT }],
  });
});
