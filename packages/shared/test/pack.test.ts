import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPack } from "../src/pack.ts";

function goodPack(): Record<string, unknown> {
  return {
    packVersion: 1,
    name: "Sample project",
    project: "Sample project",
    life: "work",
    confidential: false,
    files: [
      { path: "notes/one.md", kind: "note" },
      { path: "decisions/two.md", kind: "decision" },
      { path: "facts/three.md", kind: "fact" },
      { path: "commitments/four.md", kind: "commitment" },
    ],
  };
}

function refused(pack: unknown, message: string): void {
  const result = checkPack(pack);
  assert.equal(result.ok, false, message);
  if (!result.ok) assert.ok(result.errors.length > 0, `${message}: expected an error message`);
}

test("accepts a good pack", () => {
  const result = checkPack(goodPack());
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.pack.packVersion, 1);
    assert.equal(result.pack.name, "Sample project");
    assert.equal(result.pack.project, "Sample project");
    assert.equal(result.pack.life, "work");
    assert.equal(result.pack.confidential, false);
    assert.equal(result.pack.files.length, 4);
    assert.deepEqual(result.pack.files[0], { path: "notes/one.md", kind: "note" });
  }
});

test("accepts a pack without an optional project", () => {
  const pack = goodPack();
  delete pack.project;
  const result = checkPack(pack);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.pack.project, undefined);
});

test("refuses a value that is not an object", () => {
  refused(null, "null");
  refused("pack", "string");
  refused([], "array");
});

test("refuses a wrong or missing packVersion", () => {
  refused({ ...goodPack(), packVersion: 2 }, "wrong version");
  const pack = goodPack();
  delete pack.packVersion;
  refused(pack, "missing version");
});

test("refuses a bad name", () => {
  refused({ ...goodPack(), name: "" }, "empty name");
  refused({ ...goodPack(), name: "x".repeat(81) }, "too long name");
  refused({ ...goodPack(), name: 5 }, "non-text name");
  const pack = goodPack();
  delete pack.name;
  refused(pack, "missing name");
});

test("refuses a bad project", () => {
  refused({ ...goodPack(), project: "" }, "empty project");
  refused({ ...goodPack(), project: "x".repeat(81) }, "too long project");
  refused({ ...goodPack(), project: 5 }, "non-text project");
});

test("refuses a bad life", () => {
  refused({ ...goodPack(), life: "school" }, "unknown life");
  const pack = goodPack();
  delete pack.life;
  refused(pack, "missing life");
});

test("refuses confidential when missing or not a boolean", () => {
  const missing = goodPack();
  delete missing.confidential;
  refused(missing, "missing confidential");
  refused({ ...goodPack(), confidential: "false" }, "text confidential");
  refused({ ...goodPack(), confidential: 0 }, "number confidential");
});

test("refuses bad files counts and shapes", () => {
  refused({ ...goodPack(), files: [] }, "no files");
  refused(
    { ...goodPack(), files: Array.from({ length: 501 }, (_, i) => ({ path: `notes/${i}.md`, kind: "note" })) },
    "too many files",
  );
  refused({ ...goodPack(), files: "notes/one.md" }, "files not a list");
  refused({ ...goodPack(), files: ["notes/one.md"] }, "file not an object");
  const pack = goodPack();
  delete pack.files;
  refused(pack, "missing files");
});

test("refuses a bad file kind", () => {
  const pack = goodPack();
  (pack.files as Record<string, unknown>[])[0].kind = "memo";
  refused(pack, "unknown kind");
  const missing = goodPack();
  delete (missing.files as Record<string, unknown>[])[0].kind;
  refused(missing, "missing kind");
});

test("refuses a bad path", () => {
  const replacePath = (path: string) => {
    const pack = goodPack();
    (pack.files as Record<string, unknown>[])[0].path = path;
    return pack;
  };
  refused(replacePath(""), "empty path");
  refused(replacePath("/notes/one.md"), "leading slash");
  refused(replacePath("notes\\one.md"), "backslash");
  refused(replacePath("notes/one.txt"), "wrong extension");
  refused(replacePath("notes/../one.md"), "parent segment");
  refused(replacePath(`notes/${"a".repeat(200)}.md`), "too long path");
  refused(replacePath(5 as unknown as string), "non-text path");
});

test("refuses a duplicate path", () => {
  const pack = goodPack();
  const files = pack.files as Record<string, unknown>[];
  files[1].path = files[0].path;
  refused(pack, "duplicate path");
});

test("refuses an unknown key on the manifest and on a file", () => {
  refused({ ...goodPack(), colour: "red" }, "unknown manifest key");
  const pack = goodPack();
  (pack.files as Record<string, unknown>[])[0].extra = true;
  refused(pack, "unknown file key");
});

test("collects two errors at once", () => {
  const pack = goodPack();
  pack.name = "";
  delete pack.confidential;
  const result = checkPack(pack);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.errors.length, 2);
});
