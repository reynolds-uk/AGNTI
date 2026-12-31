import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { startDoor } from "../../../packages/engines/src/ai-door/door.ts";
import { TOOLS } from "../../../packages/engines/src/ai-door/tools.ts";
import { diffFile } from "../../../packages/shared/src/line-diff.ts";
import { packedFiles } from "../src/building/packed.ts";
import { readBack } from "../src/building/runner.ts";
import { CodeHost, readRepo, isBranch } from "../src/building/adapters/code-host.ts";
import type { Tried } from "../src/building/adapters/code-host.ts";
import { AI, KEY, MODEL, REPO, SPELT, buildingTool, codeHost } from "./adapters/building-kit.ts";

const SHOP = { "price.js": "module.exports = (n) => n;\n", "test.js": "require('node:assert').ok(require('./price.js')(2) > 0);\n", "run.sh": "echo hi\n", "old.md": "old\n" };
const DOUBLE = `used("edit"); fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); fs.appendFileSync("run.sh", "echo there\\n"); fs.rmSync("old.md", { force: true }); words("Prices are doubled.");`;
const open = { files: () => ["/usr/bin/env"], packages: () => ["/usr/bin/env"], checks: () => ["/usr/bin/env"] };

async function kit(work = DOUBLE) {
  const root = mkdtempSync(join(tmpdir(), "agnti-building-"));
  mkdirSync(join(root, "bin"));
  buildingTool(join(root, "bin"), work);
  const token = "w".repeat(40);
  writeFileSync(join(root, "token"), token, { mode: 0o600 });
  const door = await startDoor({ token, tools: TOOLS, folders: [join(root, "bin"), "/usr/bin", "/bin"], walls: open });
  const host = await codeHost(SHOP);
  const start = () => startServer({ dataDir: join(root, "data"), port: 0, codeHostApi: host.api, aiEnv: { AGNTI_AI_DOOR_URL: `http://127.0.0.1:${door.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(root, "token") } });
  const s = await start();
  const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const r = await fetch(s.url + path, { method, headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: r.status, body: await r.json() };
  };
  await call("POST", "/api/session", { code });
  const project = (await call("POST", "/api/projects", { name: "Corner shop", life: "work" })).body.id as number;
  const ready = async (): Promise<void> => {
    assert.equal((await call("PUT", `/api/ais/${AI}`, { model: MODEL })).status, 200);
    assert.equal((await call("PUT", "/api/building/key", { key: KEY })).status, 200);
    assert.equal((await call("PUT", `/api/building/code/${project}`, { repo: SPELT[1], checks: ["node test.js"] })).status, 200);
  };
  const over = async (id: string): Promise<any> => { for (;;) { const c = (await call("GET", `/api/building/${id}`)).body.change; if (c.state !== "working" && c.state !== "waiting") return c; await new Promise((ok) => setTimeout(ok, 50)); } };
  const ask = async (more: Record<string, unknown> = {}) => { const r = await call("POST", "/api/building", { ask: "Double every price.", projectId: project, ai: AI, ...more }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.made as string; };
  return { root, host, call, project, ready, over, ask, start, close: async () => { await s.close(); await door.close(); host.close(); rmSync(root, { recursive: true, force: true }); }, stop: () => s.close() };
}

test("a change is asked for, made, checked, shown against the real code, and put in", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    const c = await k.over(id);
    assert.deepEqual([c.state, c.sound, c.words, c.title, c.repo], ["ready", true, "Prices are doubled.", "Double every price", REPO]);
    assert.deepEqual(c.checks.map((x: any) => [x.name, x.passed, x.before]), [["node test.js", true, true]]);
    assert.deepEqual(c.diff.files.map((f: any) => [f.path, f.change, f.added, f.removed]), [["old.md", "deleted", 0, 1], ["price.js", "changed", 1, 1], ["run.sh", "changed", 1, 0]]);
    assert.deepEqual(k.host.files("main"), SHOP, "nothing is put in by itself");
    const put = await k.call("POST", `/api/building/${id}/put-in`, {});
    assert.deepEqual([put.status, put.body.change.state], [200, "in"]);
    assert.match(put.body.change.url, new RegExp(`^https://[a-z.]+/${REPO}/commit/[0-9a-f]{40}$`));
    assert.deepEqual(k.host.files("main"), { "price.js": "module.exports = (n) => n * 2;\n", "test.js": SHOP["test.js"], "run.sh": "echo hi\necho there\n" });
    assert.match(k.host.message("main"), /^Double every price\n/);
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`, {})).status, 409, "once only");
    const found = await k.call("GET", "/api/search?q=doubled");
    assert.match(JSON.stringify(found.body), /Put into the code of sam\/shop: Double every price/);
    assert.deepEqual([...k.host.box.keys], ["packed:none"], "the key goes to the one address only");
  } finally { await k.close(); }
});

test("a change made on code that has moved on is not put in, and can go on a branch", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    await k.over(id);
    k.host.box.unpacked.push("price.txt");
    k.host.push("new.md", "x");
    const no = await k.call("POST", `/api/building/${id}/put-in`, {});
    assert.deepEqual([no.status, /has changed/.test(no.body.error)], [409, true]);
    assert.equal(k.host.files("main")["price.js"], SHOP["price.js"]);
    assert.equal((await k.call("GET", `/api/building/${id}`)).body.change.behind, true);
    const yes = await k.call("POST", `/api/building/${id}/branch`, {});
    assert.deepEqual([yes.status, yes.body.change.state], [200, "branch"]);
    const branch = k.host.branches().find((b) => b.startsWith("agnti/double-every-price-"))!;
    assert.equal(k.host.files(branch)["price.js"], "module.exports = (n) => n * 2;\n");
    assert.equal(k.host.files("main")["price.js"], SHOP["price.js"]);
  } finally { await k.close(); }
});

test("a branch that takes nothing directly is said to be closed, and not to have moved on", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    await k.over(id);
    k.host.box.closed = true;
    const no = await k.call("POST", `/api/building/${id}/put-in`, {});
    assert.deepEqual([no.status, /takes no changes directly/.test(no.body.error)], [409, true], no.body.error);
    assert.deepEqual(k.host.files("main"), SHOP);
    assert.equal((await k.call("GET", `/api/building/${id}`)).body.change.behind, false);
    assert.equal((await k.call("POST", `/api/building/${id}/branch`, {})).body.change.state, "branch");
  } finally { await k.close(); }
});

test("a key that has run out is asked for again, one that may only read is found out before the work, and so is a new name", async () => {
  const k = await kit();
  try {
    await k.ready();
    const hasKey = async (): Promise<boolean> => (await k.call("GET", "/api/building")).body.host.hasKey;
    const id = await k.ask();
    await k.over(id);
    k.host.box.keyEnded = true;
    assert.match((await k.call("POST", `/api/building/${id}/put-in`, {})).body.error, /run out/);
    assert.equal(await hasKey(), false);
    assert.equal((await k.call("PUT", "/api/building/key", { key: KEY.replaceAll("A1", "C3") })).status, 409);
    assert.equal(await hasKey(), false, "a wrong new one does not bring the old one back");
    k.host.box.keyEnded = false;
    assert.equal((await k.call("PUT", "/api/building/key", { key: KEY })).body.host.hasKey, true);
    for (const [set, words] of [[{ keyWrites: false }, /not change it/], [{ keyWrites: true, renamed: true }, /another name/]] as const) {
      Object.assign(k.host.box, set);
      const c = await k.over(await k.ask());
      assert.deepEqual([c.state, words.test(c.problem), c.did], ["failed", true, 0], c.problem);
    }
    k.host.box.renamed = false;
    assert.deepEqual(k.host.branches(), ["main"], "nothing is made by asking whether the key may write");
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`, {})).body.change.state, "in", "the change waited");
  } finally { await k.close(); }
});

test("it goes on from an earlier change, is thrown away, and is news until it is opened", async () => {
  const k = await kit(`if (SAID.includes("made for this")) { fs.appendFileSync("price.js", "// and more\\n"); words("More."); } else { ${DOUBLE} }`);
  try {
    await k.ready();
    const first = await k.ask();
    let news: any[] = [];
    for (let i = 0; i < 200 && news.length === 0; i++) { news = (await k.call("GET", "/api/activity")).body.events.filter((e: any) => e.opens === `/build/${first}`); if (news.length === 0) await new Promise((ok) => setTimeout(ok, 50)); }
    assert.deepEqual([news[0]?.kind, news[0]?.title, news[0]?.project], ["job-finished", "Double every price", "Corner shop"]);
    await k.over(first);
    assert.equal((await k.call("GET", "/api/activity")).body.events.some((e: any) => e.opens === `/build/${first}`), false);
    const second = await k.over(await k.ask({ from: first, ask: "Say so in a comment." }));
    assert.equal(second.diff.files.find((f: any) => f.path === "price.js").added, 2);
    assert.equal(second.earlier.ask, "Double every price.");
    assert.deepEqual((await k.call("GET", "/api/building")).body.changes.length, 2);
    const away = await k.call("POST", `/api/building/${first}/throw-away`, {});
    assert.deepEqual([away.body.change.state, away.body.change.diff], ["thrown-away", null]);
    assert.deepEqual((await k.call("GET", "/api/building")).body.changes.map((c: any) => c.id), [second.id]);
    assert.equal((await k.call("POST", "/api/building", { ask: "x", from: first, ai: AI })).status, 404);
  } finally { await k.close(); }
});

test("an answer that is lost on the way does not make AGNTI put the same thing in twice, or say that the code has moved on", async () => {
  const k = await kit(DOUBLE);
  try {
    await k.ready();
    const one = await k.ask();
    await k.over(one);
    k.host.box.lose = true;
    const put = await k.call("POST", `/api/building/${one}/put-in`, {});
    assert.deepEqual([put.status, put.body.change?.state], [200, "in"]);
    // AGNTI may also go down just after the branch was written, and somebody else may put something on top.
    const place = new CodeHost(() => KEY, { api: k.host.api });
    const at = { repo: REPO, branch: "main" };
    let tried: Tried | null = null;
    const placed = await place.put({ ...at, commit: await place.head(REPO, "main"), title: "x", words: "", files: [{ path: "new.md", change: "added", text: "x", mode: "100644" }] }, null, (t) => { tried = t; });
    k.host.push("other.md", "x");
    assert.deepEqual(await place.landed(at, tried!), placed);
    assert.equal(await place.landed(at, { sha: "0".repeat(40), branch: "main" }), null);
    assert.equal(await place.landed(at, { ...tried!, branch: "agnti/never-made" }), null);
  } finally { await k.close(); }
});

test("a change that arrives late, while it is tried again, is found and not put in twice", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    await k.over(id);
    k.host.box.late = true;
    const lost = await k.call("POST", `/api/building/${id}/put-in`);
    assert.equal(lost.status, 409);
    assert.deepEqual(k.host.files("main"), SHOP, "it is still under way");
    const again = await k.call("POST", `/api/building/${id}/put-in`);
    assert.deepEqual([again.status, again.body.change?.state], [200, "in"], JSON.stringify(again.body));
    assert.notDeepEqual(k.host.files("main"), SHOP);
  } finally { await k.close(); }
});

test("a project that takes no new branch is said to, and its main code can still be changed", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    await k.over(id);
    k.host.box.noBranches = true;
    const branch = await k.call("POST", `/api/building/${id}/branch`);
    assert.equal(branch.status, 409);
    assert.match(branch.body.error, /takes no new branch/);
    assert.equal((await k.call("GET", `/api/building/${id}`)).body.change.behind, false);
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`)).status, 200);
  } finally { await k.close(); }
});

test("a file that is there and was left out of the code handed over is never written over", async () => {
  const k = await kit(`fs.writeFileSync("secret-list.md", "mine\\n"); words("Added.");`);
  try {
    await k.ready();
    k.host.box.unpacked.push("secret-list.md");
    const id = await k.ask();
    assert.equal((await k.over(id)).diff.files[0].change, "new");
    const no = await k.call("POST", `/api/building/${id}/put-in`, {});
    assert.deepEqual([no.status, /left out of the code/.test(no.body.error)], [409, true]);
    assert.deepEqual(k.host.files("main"), SHOP);
  } finally { await k.close(); }
});

test("a change that may not be made, and nothing else, is said to have failed, with why", async () => {
  const k = await kit(`if (!SAID.includes("could not be taken")) fs.writeFileSync(".npmrc", "x"); words("Done.");`);
  try {
    await k.ready();
    const c = await k.over(await k.ask());
    assert.deepEqual([c.state, /may not be made/.test(c.problem), /\.npmrc/.test(c.problem)], ["failed", true, true]);
  } finally { await k.close(); }
});

test("putting in a change that went on from another clears the first one away", async () => {
  const k = await kit(`if (SAID.includes("made for this")) { fs.appendFileSync("price.js", "// and more\\n"); words("More."); } else { ${DOUBLE} }`);
  try {
    await k.ready();
    const first = await k.ask();
    await k.over(first);
    const second = await k.ask({ from: first, ask: "Say so in a comment." });
    await k.over(second);
    assert.equal((await k.call("POST", `/api/building/${second}/put-in`, {})).body.change.state, "in");
    assert.deepEqual((await k.call("GET", "/api/building")).body.changes.map((c: any) => c.id), [second]);
    assert.match(k.host.files("main")["price.js"]!, /\* 2;\n\/\/ and more/);
  } finally { await k.close(); }
});

test("nothing starts before there is a key, a place, an AI on a plan with a model, and room", async () => {
  const k = await kit(`await new Promise((ok) => setTimeout(ok, 60000));`);
  try {
    const ask = { ask: "Double it.", projectId: k.project, ai: AI };
    const want = async (body: unknown, status: number, words: RegExp): Promise<void> => { const r = await k.call("POST", "/api/building", body); assert.deepEqual([r.status, words.test(r.body.error)], [status, true], r.body.error); };
    await want(ask, 409, /where this project's code is/);
    assert.match((await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO })).body.error, /no key/);
    assert.equal((await k.call("PUT", "/api/building/key", { key: "hello" })).status, 400);
    assert.match((await k.call("PUT", "/api/building/key", { key: KEY.replaceAll("A1b2", "Zz9z") })).body.error, /does not know that key/);
    assert.equal((await k.call("GET", "/api/building")).body.host.hasKey, false, "a key that is refused is not kept");
    await k.call("PUT", "/api/building/key", { key: KEY });
    assert.match((await k.call("PUT", `/api/building/code/${k.project}`, { repo: "sam/other" })).body.error, /shows no sam\/other/);
    k.host.box.canWrite = false;
    assert.match((await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO })).body.error, /not change it/);
    k.host.box.canWrite = true;
    k.host.box.keyWrites = false;
    assert.match((await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO })).body.error, /Contents to Read and write/, "the place says what the owner may do, and not what the key may");
    k.host.box.keyWrites = true;
    k.host.box.empty = true;
    assert.match((await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO })).body.error, /no code in it/);
    k.host.box.empty = false;
    assert.equal((await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO, branch: "nowhere" })).status, 409);
    // A project may come with its code. A slip in the address leaves no project behind, and asking twice makes one.
    const count = async (): Promise<string[]> => (await k.call("GET", "/api/projects")).body.projects.map((p: any) => p.name).sort();
    assert.equal((await k.call("PUT", "/api/building/code/new", { repo: "sam/shp" })).status, 409);
    assert.deepEqual(await count(), ["Corner shop"]);
    const fresh = await k.call("PUT", "/api/building/code/new", { repo: REPO }), again = await k.call("PUT", "/api/building/code/new", { repo: SPELT[2] });
    assert.deepEqual([await count(), fresh.body.project, fresh.body.code[0].project.name], [["Corner shop", "Shop"], again.body.project, "Shop"]);
    assert.equal((await k.call("DELETE", "/api/building/code/new", {})).status, 404);
    await k.call("PUT", `/api/building/code/${fresh.body.project}`, { repo: REPO, checks: ["node own.js"] });
    assert.deepEqual((await k.call("PUT", "/api/building/code/new", { repo: REPO })).body.code[0].checks, ["node own.js"], "what the owner set for it stays");
    await k.call("DELETE", `/api/building/code/${fresh.body.project}`, {});
    await k.call("PUT", `/api/projects/${fresh.body.project}`, { name: "Old" });
    await k.call("POST", "/api/projects", { name: "shop", life: "personal" });
    const other = await k.call("PUT", "/api/building/code/new", { repo: REPO });
    assert.equal(other.body.code[0].project.name, REPO, "a personal project of the same name is left alone");
    await k.call("DELETE", `/api/building/code/${other.body.project}`, {});
    assert.equal((await k.call("PUT", "/api/building/code/new", { repo: REPO })).body.project, other.body.project, "taken away and given again, it is the same project");
    await k.call("DELETE", `/api/building/code/${other.body.project}`, {});
    await k.call("DELETE", `/api/building/code/${fresh.body.project}`, {});
    const set = await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO });
    assert.deepEqual([set.body.code[0].repo, set.body.code[0].branch, set.body.code[0].private, set.body.host.hasKey], [REPO, "main", true, true]);
    assert.equal(JSON.stringify(set.body).includes(KEY), false);
    await want(ask, 409, /Choose a model/);
    await k.call("PUT", `/api/ais/${AI}`, { model: MODEL });
    await want({ ...ask, ai: "local" }, 400, /Choose an AI/);
    await want({ ...ask, ask: " " }, 400, /Say what should change/);
    const id = await k.ask();
    const stopped = await k.call("POST", `/api/building/${id}/stop`, {});
    assert.deepEqual([stopped.body.change.state, stopped.body.change.problem], ["stopped", null]);
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`, {})).status, 409);
    assert.equal(statSync(join(k.root, "data", "building", "host.key")).mode & 0o077, 0);
    await k.call("DELETE", "/api/building/key", {});
    assert.equal(readdirSync(join(k.root, "data", "building")).includes("host.key"), false);
  } finally { await k.close(); }
});

test("what the AI's side says is measured against the real code", () => {
  const block = (name: string, text: string, kind = "0", mode = "644"): Buffer => {
    const h = Buffer.alloc(512);
    h.write(name); h.write(`0000${mode}\0`, 100); h.write(`${Buffer.byteLength(text).toString(8).padStart(11, "0")}\0`, 124); h.write(kind, 156); h.write("ustar\0", 257);
    return Buffer.concat([h, Buffer.from(text), Buffer.alloc((512 - (Buffer.byteLength(text) % 512)) % 512)]);
  };
  const long = `top/${"deep/".repeat(30)}x.md`, record = ` path=${long}\n`, size = record.length + String(record.length + 3).length;
  const packed = gzipSync(Buffer.concat([block("top/", "", "5"), block("top/a.sh", "one\n", "0", "755"), block("top/link", "", "2"), block("PaxHeader", `${size}${record}`, "x"), block("top/cut", "long\n"), Buffer.alloc(1024)]));
  const files = packedFiles(packed, () => true);
  assert.deepEqual([...files], [["a.sh", { mode: "100755", text: "one\n", bytes: null }], [long.slice(4), { mode: "100644", text: "long\n", bytes: null }]]);
  assert.throws(() => packedFiles(gzipSync(Buffer.concat([block("top/a", "x").subarray(0, 512)])), () => true));

  const done = (list: unknown[], more = {}) => ({ files: list, checks: [], words: "x", problems: [], short: null, ...more });
  const said = readBack(done([{ path: "a.sh", change: "added", text: "two\n" }, { path: "gone", change: "deleted", text: null }]), packed);
  assert.deepEqual(said.files, [{ path: "a.sh", change: "changed", text: "two\n", mode: "100755" }], "whether it is new is not for the other side to say");
  assert.deepEqual(readBack(done([{ path: "a.sh", change: "changed", text: "one\n" }]), packed).files, []);
  assert.match(readBack(done([{ path: ".husky/pre-commit", change: "added", text: "run me" }]), packed).problems[0]!, /takes its orders from it/);
  assert.match(readBack(done([{ path: "b", change: "added", text: "a\u202eb" }]), packed).problems[0]!, /do not show/);
  for (const bad of [null, {}, done([{ path: "x", change: "added", text: null }]), { ...done([]), words: 1 }]) assert.throws(() => readBack(bad, packed));
});

test("taking out a picture is shown as taking it out", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-packed-"));
  mkdirSync(join(dir, "top"));
  writeFileSync(join(dir, "top", "logo.png"), Buffer.from([0x89, 0x50, 0xff, 0xfe, 0]));
  spawnSync("tar", ["-czf", join(dir, "c.tgz"), "-C", dir, "top"]);
  const back = readBack({ files: [{ path: "logo.png", change: "deleted", text: null }], checks: [], words: "", problems: [] }, readFileSync(join(dir, "c.tgz")));
  rmSync(dir, { recursive: true, force: true });
  assert.deepEqual([back.diff!.files[0]!.change, back.diff!.files[0]!.binary], ["deleted", true]);
});

test("the lines that differ, and the names of projects and branches", () => {
  const f = diffFile("a", "1\n2\n3\n4\n5\n6\n7\n8\n9\n", "1\n2\n3\n4\nfive\n6\n7\n8\n9\n10\n");
  assert.deepEqual([f.added, f.removed, f.hunks.map((h) => h.header)], [2, 1, ["@@ -2,8 +2,9 @@"]]);
  assert.deepEqual(f.hunks[0]!.lines.filter((l) => l.kind !== "context").map((l) => [l.kind, l.text, l.oldLine, l.newLine]), [["removed", "5", 5, null], ["added", "five", null, 5], ["added", "10", null, 10]]);
  assert.deepEqual(diffFile("a", "1\n2\n", "1\n2").hunks[0]!.lines.map((l) => `${l.kind} ${l.text}`), ["context 1", "removed 2", "added 2  (no new line at the end)"]);
  assert.deepEqual(diffFile("a", "1", "1").hunks, []);
  assert.equal(diffFile("a", "1  (no new line at the end)\n", "1").removed, 1, "words that look like the mark are not the mark");
  assert.deepEqual([diffFile("a", null, "x\n").change, diffFile("a", "x\n", null).change, diffFile("a", null, "").hunks], ["new", "deleted", []]);
  for (const v of SPELT) assert.equal(readRepo(v), "sam/shop", v);
  for (const v of ["shop", "https://example.com/sam/shop", "sam/..", "sam/shop x", "", null, "../sam/shop"]) assert.equal(readRepo(v), null, String(v));
  assert.deepEqual(["main", "a/b", "a..b", "/a", "a b", "x.lock"].map(isBranch), [true, true, false, false, false, false]);
});

test("one that was tried on a branch first goes into the main code from here, and once", async () => {
  const k = await kit();
  try {
    await k.ready();
    const id = await k.ask();
    assert.equal((await k.over(id)).first, true, "nothing from here is in this code yet");
    const beside = await k.call("POST", `/api/building/${id}/branch`, {});
    assert.deepEqual([beside.body.change.state, beside.body.change.first], ["branch", false]);
    assert.deepEqual(k.host.files("main"), SHOP, "the main code is as it was");
    assert.equal((await k.call("POST", `/api/building/${id}/branch`, {})).status, 409, "one branch is enough");
    const put = await k.call("POST", `/api/building/${id}/put-in`, {});
    assert.deepEqual([put.status, put.body.change.state], [200, "in"], JSON.stringify(put.body));
    assert.equal(k.host.files("main")["price.js"], "module.exports = (n) => n * 2;\n");
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`, {})).status, 409, "once only");
    assert.equal((await k.over(await k.ask({ ask: "Again." }))).first, false);
  } finally { await k.close(); }
});

test("one on a branch does not go over code that has changed since", async () => {
  const k = await kit();
  try {
    await k.ready();
    const one = await k.ask(), two = await k.ask({ ask: "Another." });
    await k.over(one); await k.over(two);
    assert.equal((await k.call("POST", `/api/building/${one}/branch`, {})).body.change.state, "branch");
    assert.equal((await k.call("POST", `/api/building/${two}/put-in`, {})).body.change.state, "in");
    const now = k.host.files("main");
    assert.equal((await k.call("POST", `/api/building/${one}/put-in`, {})).status, 409);
    const c = (await k.call("GET", `/api/building/${one}`)).body.change;
    assert.deepEqual([c.state, c.behind], ["branch", true]);
    assert.deepEqual(k.host.files("main"), now);
  } finally { await k.close(); }
});

test("the projects that the key's owner may change are listed, without those that are here already", async () => {
  const k = await kit();
  try {
    k.host.box.others = ["sam/site", "Sam/tools"];
    const without = await k.call("GET", "/api/building/there");
    assert.equal(without.status, 409);
    assert.match(without.body.error, /^AGNTI has no key for .+ yet\. Put one in first\.$/);
    await k.call("PUT", "/api/building/key", { key: KEY });
    const there = async () => (await k.call("GET", "/api/building/there")).body.there.map((r: any) => r.repo);
    assert.deepEqual(await there(), [REPO, "sam/site", "Sam/tools"], "not an old one that is closed, nor one that is only read");
    await k.call("PUT", `/api/building/code/${k.project}`, { repo: REPO });
    assert.deepEqual(await there(), ["sam/site", "Sam/tools"]);
    k.host.box.keyEnded = true;
    assert.match((await k.call("GET", "/api/building/there")).body.error, /refused the key/);
  } finally { await k.close(); }
});
