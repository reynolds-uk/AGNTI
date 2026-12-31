// Bringing notes in from the screen, and what a hostile or broken request gets instead.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { BRING_IN_LIMITS, fileLabel, isNotesFile } from "../../../packages/shared/src/bring-in.ts";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { packFromFolder, scanNote } from "../src/packs/from-folder.ts";
import { importPack } from "../src/packs/import.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { decodeNotes } from "../../web/src/bring-in-model.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const KITCHEN = "# Kitchen\n\nWe looked at three layouts.\n\n- Oak worktop, oiled twice a year\n- [ ] Ask [[Sam]] about the **sink**\n1. Measure the alcove\n";

type Body = { files: BringInFile[]; notes: number; projectId: number | null; projectName: string; firstId: number | null; error?: string };
type Reply = { status: number; body: Body };

async function start(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agnti-bring-in-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const session = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  await session.text();
  const cookie = (session.headers.get("set-cookie") ?? "").split(";")[0];
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const res = await fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { ...H, cookie, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() as Body };
  };
  const rows = (table: "records" | "sources" | "projects") =>
    Number((server.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  return { root, data, server, cookie, post, rows };
}

const into = (files: { name: string; text: string }[], more: Record<string, unknown> = {}) =>
  ({ files, projectName: "House", life: "personal", confidential: false, ...more });

test("the check says what would come in and saves nothing", async (t) => {
  const { post, rows } = await start(t);
  const reply = await post("/api/bring-in/check", { files: [
    { name: "kitchen.md", text: KITCHEN },
    { name: "photo.jpg", text: "x" },
    { name: "diary.txt", text: "Only sentences here,\r\non two lines.\r\n\r\nAnd another thought." },
  ] });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body, {
    files: [
      { name: "kitchen.md", notes: 4, leftOut: 0, tooLong: 0, already: 0, why: null },
      { name: "photo.jpg", notes: 0, leftOut: 0, tooLong: 0, already: 0, why: "kind" },
      { name: "diary.txt", notes: 2, leftOut: 0, tooLong: 0, already: 0, why: null },
    ],
    notes: 6,
    projectId: null,
  });
  assert.deepEqual([rows("records"), rows("sources"), rows("projects")], [0, 0, 0]);
});

test("each note keeps its words by the folder's own rules, its file's name and its line", async (t) => {
  const { server, post } = await start(t);
  const reply = await post("/api/bring-in", into([{ name: "kitchen.md", text: KITCHEN }]));
  assert.equal(reply.status, 201);
  const items = server.store.listProjectItems(reply.body.projectId!).reverse();
  assert.deepEqual(items.map((item) => item.text), scanNote(KITCHEN, "note", { paragraphs: true }).items.map((item) => item.text));
  assert.deepEqual(items.map((item) => [item.kind, item.source.kind, item.source.title, item.passage]), [
    ["note", "file", "kitchen.md", "kitchen.md › Kitchen:3"],
    ["note", "file", "kitchen.md", "kitchen.md › Kitchen:5"],
    ["note", "file", "kitchen.md", "kitchen.md › Kitchen:6"],
    ["note", "file", "kitchen.md", "kitchen.md › Kitchen:7"],
  ]);
  assert.equal(items[0].id, reply.body.firstId);
  assert.equal(server.store.getProject(reply.body.projectId!)?.life, "personal");
});

test("the same request twice adds nothing twice, whatever the file is called the second time", async (t) => {
  const { post, rows } = await start(t);
  const first = await post("/api/bring-in", into([{ name: "kitchen.md", text: KITCHEN }]));
  const again = await post("/api/bring-in", into([{ name: "kitchen.md", text: KITCHEN }]));
  assert.equal(again.status, 200);
  assert.equal(again.body.notes, 0);
  assert.equal(again.body.projectId, first.body.projectId);
  assert.equal(again.body.files[0].why, "same");
  assert.equal((await post("/api/bring-in", into([{ name: "kitchen (1).md", text: KITCHEN }]))).body.files[0].why, "same");
  const twice = await post("/api/bring-in/check", { files: [{ name: "a.md", text: "- One" }, { name: "b.md", text: "- One" }] });
  assert.deepEqual(twice.body.files.map((file) => file.why), [null, "same"]);
  assert.deepEqual([rows("records"), rows("sources"), rows("projects")], [4, 1, 1]);
});

test("a file with a line added brings in only the new note", async (t) => {
  const { server, post, rows } = await start(t);
  await post("/api/bring-in", into([{ name: "kitchen.md", text: KITCHEN }]));
  const more = await post("/api/bring-in", into([{ name: "kitchen.md", text: `${KITCHEN}2. Order the tap\n` }]));
  assert.equal(more.status, 201);
  assert.deepEqual([more.body.notes, more.body.files[0].already], [1, 4]);
  assert.equal(rows("records"), 5);
  assert.equal(server.store.search("tap").length, 1);
});

// A file brought in when only lists were read: its bullets are here, under this name or another.
test("a file first brought in for its lists alone now brings in only its paragraphs, once", async (t) => {
  for (const name of ["kitchen.md", "kitchen (1).md"]) {
    const { server, post } = await start(t);
    const { store } = server;
    const project = store.addProject("House", "personal");
    const sourceId = store.addSource({ kind: "file", title: "kitchen.md", content: KITCHEN });
    for (const item of scanNote(KITCHEN).items) {
      store.save({ kind: "note", text: item.text, origin: "said", sourceId, passage: `kitchen.md:${item.line}`, projectId: project });
    }
    const files = [{ name, text: KITCHEN }];
    const check = await post("/api/bring-in/check", { files });
    assert.deepEqual([check.body.notes, check.body.files[0].already, check.body.files[0].why], [1, 3, null], name);
    const saved = await post("/api/bring-in", into(files));
    assert.deepEqual(saved.body.files, check.body.files, "what was shown is what was kept");
    assert.equal(store.get(saved.body.firstId!)?.text, "We looked at three layouts.");
    assert.equal(store.getProject(project)?.total, 4);
    assert.equal((await post("/api/bring-in", into(files))).body.files[0].why, "same");
    assert.equal(store.getProject(project)?.total, 4);
  }
});

test("a file loaded with the folder command is known too, whatever it was called", async (t) => {
  const { root, server, post } = await start(t);
  const folder = join(root, "notes");
  mkdirSync(folder);
  writeFileSync(join(folder, "k.md"), KITCHEN);
  const { manifest } = packFromFolder(folder, { life: "personal", confidential: false });
  writeFileSync(join(folder, "pack.json"), JSON.stringify(manifest));
  importPack(server.store, readPack(folder));
  const reply = await post("/api/bring-in", into([{ name: "kitchen.md", text: KITCHEN }]));
  assert.deepEqual([reply.body.notes, reply.body.files[0].already], [1, 3]);
});

test("a file that begins with a byte-order mark is known from the folder command, and its first note is read", async (t) => {
  const { root, server, post } = await start(t);
  const folder = join(root, "notes");
  mkdirSync(folder);
  const bytes = Buffer.from(`\ufeff${KITCHEN}`);
  writeFileSync(join(folder, "k.md"), bytes);
  writeFileSync(join(folder, "pack.json"), JSON.stringify(packFromFolder(folder, { life: "personal", confidential: false }).manifest));
  importPack(server.store, readPack(folder));
  const reply = await post("/api/bring-in", into([{ name: "kitchen.md", text: decodeNotes(bytes)! }]));
  assert.deepEqual([reply.body.notes, reply.body.files[0].already], [1, 3]);
});

test("a file with a very long name comes in", async (t) => {
  const { post } = await start(t);
  const reply = await post("/api/bring-in", into([{ name: `${"long name ".repeat(24)}.md`, text: "- One note.\n" }]));
  assert.deepEqual([reply.body.notes, reply.body.files[0].why], [1, null]);
});

test("the check and the save agree on a whole page of prose, and a paragraph too long is left out like any note", async (t) => {
  const { post } = await start(t);
  const files = [{ name: "page.md", text: `# House\n\nOne\nthought.\n\n${"long ".repeat(4_001)}\n\n| a | b |\n|---|---|\n| c | d |\n\n- A bullet\n` }];
  const check = await post("/api/bring-in/check", { files });
  assert.deepEqual(check.body.files, [{ name: "page.md", notes: 3, leftOut: 0, tooLong: 1, already: 0, why: null }]);
  assert.deepEqual((await post("/api/bring-in", into(files))).body.files, check.body.files);
});

test("the same words twice in one file are two notes", async (t) => {
  const { post } = await start(t);
  assert.equal((await post("/api/bring-in", into([{ name: "shop.md", text: "- Milk\n- Milk\n" }]))).body.notes, 2);
});

test("a project that is there is chosen by number, and one that is not is refused", async (t) => {
  const { server, post, rows } = await start(t);
  const id = server.store.addProject("Garden", "work");
  const files = [{ name: "a.md", text: "- One" }];
  const reply = await post("/api/bring-in", { files, projectId: id, confidential: false });
  assert.deepEqual([reply.status, reply.body.projectId, reply.body.projectName], [201, id, "Garden"]);
  const other = [{ name: "b.md", text: "- Two" }];
  assert.equal((await post("/api/bring-in", { files: other, projectId: 999, confidential: false })).status, 404);
  assert.equal((await post("/api/bring-in", { files: other, projectId: "1", confidential: false })).status, 404);
  assert.equal((await post("/api/bring-in", { files: other, confidential: false })).status, 400);
  assert.equal((await post("/api/bring-in", into(other, { projectId: id }))).status, 400);
  assert.equal((await post("/api/bring-in", into(other, { life: "both" }))).status, 400);
  assert.equal((await post("/api/bring-in", into(other, { projectName: " " }))).status, 400);
  assert.equal(rows("records"), 1);
});

test("confidential is a plain yes or no, and confidential notes stay out of search and lists", async (t) => {
  const { server, post, rows } = await start(t);
  const files = [{ name: "a.md", text: "- The alarm code is in the tin" }];
  for (const confidential of [undefined, null, "true", 1]) {
    assert.equal((await post("/api/bring-in", into(files, { confidential }))).status, 400);
  }
  assert.equal(rows("records"), 0);
  const reply = await post("/api/bring-in", into(files, { confidential: true }));
  assert.equal(reply.status, 201);
  assert.equal(server.store.get(reply.body.firstId!)?.confidential, true);
  assert.equal(server.store.search("alarm").length, 0);
});

test("a path in a file name is only ever a label", async (t) => {
  const { root, data, server, post } = await start(t);
  const names = ["../../etc/passwd.md", "/etc/shadow.md", "C:\\Users\\me\\notes.md", "a/b/../c.md"];
  const before = [readdirSync(root), readdirSync(data).sort()];
  const reply = await post("/api/bring-in", into(names.map((name, i) => ({ name, text: `- Note ${i}` }))));
  assert.equal(reply.status, 201);
  assert.deepEqual(reply.body.files.map((file) => file.name), ["passwd.md", "shadow.md", "notes.md", "c.md"]);
  assert.deepEqual([readdirSync(root), readdirSync(data).sort()], before);
  assert.deepEqual(server.store.listProjectItems(reply.body.projectId!).map((item) => item.source.locator), [null, null, null, null]);
});

test("labels lose control characters and turned text, and are never empty or endless", () => {
  assert.equal(fileLabel("a\u0000b\u001b[31m\nc.md"), "a b [31m c.md");
  assert.equal(fileLabel("photo\u202egpj.md"), "photogpj.md");
  assert.equal(fileLabel("../"), "A file with no name");
  assert.equal(Array.from(fileLabel(`${"é".repeat(500)}.md`)).length, 200);
  assert.deepEqual(["a.md", "a.MD", "a.markdown", "a.txt", "a.md.exe", "md", "a.html", ""].map(isNotesFile),
    [true, true, true, true, false, false, false, false]);
});

test("a null character goes, and HTML stays as the words it is", async (t) => {
  const { server, post } = await start(t);
  const html = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const reply = await post("/api/bring-in", into([{ name: "a.md", text: `- one\u0000two\n- ${html}\n` }]));
  assert.deepEqual(server.store.listProjectItems(reply.body.projectId!).map((item) => item.text).reverse(), ["onetwo", html]);
});

test("a huge file, a thousand files and too much together are refused or left out, and nothing is saved", async (t) => {
  const { post, rows } = await start(t);
  const line = `- ${"word ".repeat(20)}\n`;
  const huge = line.repeat(Math.ceil((BRING_IN_LIMITS.fileBytes + 1) / line.length));
  const big = await post("/api/bring-in", into([{ name: "huge.md", text: huge }]));
  assert.deepEqual([big.status, big.body.notes, big.body.files[0].why], [200, 0, "big"]);

  const thousand = Array.from({ length: 1000 }, (_, i) => ({ name: `${i}.md`, text: `- ${i}` }));
  const refused = await post("/api/bring-in", into(thousand));
  assert.equal(refused.status, 413);
  assert.match(refused.body.error!, /^Up to 200 files/);

  const part = line.repeat(Math.floor(BRING_IN_LIMITS.fileBytes / line.length));
  assert.equal((await post("/api/bring-in", into(Array.from({ length: 6 }, (_, i) => ({ name: `${i}.md`, text: part }))))).status, 413);
  assert.equal((await post("/api/bring-in", into([{ name: "a.md", text: "x".repeat(13 * 1024 * 1024) }]))).status, 413);
  const many = await post("/api/bring-in/check", { files: [{ name: "a.md", text: Array.from({ length: 5001 }, (_, i) => `- ${i}`).join("\n") }] });
  assert.equal(many.status, 413);
  assert.match(many.body.error!, /5,000 notes/);
  assert.deepEqual([rows("records"), rows("sources"), rows("projects")], [0, 0, 0]);
});

test("a note too long to keep is counted and the rest come in", async (t) => {
  const { post } = await start(t);
  const reply = await post("/api/bring-in", into([{ name: "a.md", text: `- ${"x".repeat(20_001)}\n- Short\n` }]));
  assert.deepEqual([reply.body.notes, reply.body.files[0].tooLong], [1, 1]);
});

test("a line made to be slow to read is left out in no time", async (t) => {
  const { post } = await start(t);
  const began = performance.now();
  const reply = await post("/api/bring-in/check", { files: [{ name: "a.md", text: `- ${"[".repeat(1_000_000)}` }] });
  assert.equal(reply.body.files[0].why, "tangled");
  // The same marks spread over the lines of one long paragraph, each line too short to be left out.
  const spread = await post("/api/bring-in/check", { files: [{ name: "b.md", text: `${"[".repeat(140)}\n`.repeat(7_000) }] });
  assert.equal(spread.status, 200);
  assert.ok(performance.now() - began < 5_000);
  const links = "- See [one](https://example.com/one) and [two](https://example.com/two)\n".repeat(12_000);
  assert.equal((await post("/api/bring-in/check", { files: [{ name: "links.md", text: links.slice(0, 300_000) }] })).body.files[0].why, null);
});

test("bodies of the wrong shape are refused and nothing is saved", async (t) => {
  const { post, rows } = await start(t);
  const good = { name: "a.md", text: "- One" };
  for (const files of [undefined, [], {}, "a.md", [null], ["a.md"], [{ name: "a.md" }], [{ name: 1, text: "- x" }],
    [{ ...good, path: "/etc/passwd" }], [good, { name: "b.md", text: null }]]) {
    assert.equal((await post("/api/bring-in", into(files as never))).status, 400, JSON.stringify(files));
    assert.equal((await post("/api/bring-in/check", { files })).status, 400, JSON.stringify(files));
  }
  for (const extra of [{ path: "/etc" }, { pack: "x" }, { kind: "fact" }]) {
    assert.deepEqual((await post("/api/bring-in", into([good], extra))).body, { error: "unexpected field" });
    assert.deepEqual((await post("/api/bring-in/check", { files: [good], ...extra })).body, { error: "unexpected field" });
  }
  assert.equal((await post("/api/bring-in", '{"files":[{"name":"a.md","text":"- On')).status, 400, "cut short");
  assert.equal((await post("/api/bring-in", into([good]), { "Content-Type": "text/plain" })).status, 400);
  assert.equal(rows("records"), 0);
});

test("a connection dropped part way through the body saves nothing and the server carries on", async (t) => {
  const { server, cookie, post, rows } = await start(t);
  const url = new URL(server.url);
  const whole = JSON.stringify(into([{ name: "a.md", text: "- One" }]));
  await new Promise<void>((done) => {
    const req = request({ host: url.hostname, port: url.port, path: "/api/bring-in", method: "POST",
      headers: { ...H, cookie, "Content-Length": whole.length } });
    req.on("error", () => done());
    req.write(whole.slice(0, 40), () => setTimeout(() => req.destroy(new Error("dropped")), 50));
  });
  assert.equal((await post("/api/bring-in/check", { files: [{ name: "a.md", text: "- One" }] })).status, 200);
  assert.equal(rows("records"), 0);
});

test("both routes need sign-in, this app's own page and its header", async (t) => {
  const { post, rows } = await start(t);
  const body = into([{ name: "a.md", text: "- One" }]);
  for (const path of ["/api/bring-in", "/api/bring-in/check"]) {
    assert.equal((await post(path, body, { cookie: "" })).status, 401);
    assert.equal((await post(path, body, { Origin: "https://elsewhere.example" })).status, 403);
    assert.equal((await post(path, body, { "X-AGNTI": "" })).status, 403);
  }
  assert.equal(rows("records"), 0);
});

test("a task that was ticked since takes the place of the open one, and a row with no words in it stops nothing", async (t) => {
  const { server, post } = await start(t);
  const of = (text: string) => post("/api/bring-in", into([{ name: "list.md", text }]));
  await of("- [ ] Buy cups\n- [ ] Buy plates\n");
  const reply = await of("- [x] Buy cups\n- [ ] Buy plates\n- [-] Buy bowls\n\n| a | b |\n|---|---|\n| [^1] | |\n");
  assert.deepEqual([reply.body.notes, reply.body.files[0].already, reply.body.files[0].leftOut], [2, 1, 1]);
  assert.deepEqual(server.store.listProjectItems(reply.body.projectId!).map((i) => i.text).sort(), ["Buy bowls", "Done: Buy cups", "To do: Buy plates"]);
});

test("a task opened again is open again, and the same words twice in one file stay two notes", async (t) => {
  const { server, post } = await start(t);
  const of = async (text: string) => (await post("/api/bring-in", into([{ name: "list.md", text }]))).body.projectId!;
  const texts = (id: number) => server.store.listProjectItems(id).map((i) => i.text).sort();
  const id = await of("- [ ] Pay staff\n");
  await of("- [x] Pay staff\n");
  assert.deepEqual(texts(id), ["Done: Pay staff"]);
  await of("- [ ] Pay staff\n");
  assert.deepEqual(texts(id), ["To do: Pay staff"]);
  const two = (await post("/api/bring-in", into([{ name: "week.md", text: "This week\n- [ ] Pay staff\n\nLast week\n- [x] Pay staff\n" }], { projectName: "Two weeks" }))).body.projectId!;
  assert.deepEqual(texts(two), ["Done: Pay staff", "Last week", "This week", "To do: Pay staff"]);
});
