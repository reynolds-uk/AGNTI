// "Download everything": the file it sends, who may ask for it, and that nothing of it stays behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { Downloads } from "../src/record/download.ts";
import { exportAll } from "../src/record/export-all.ts";

const UNZIP = spawnSync("unzip", ["-v"]).status === 0;
const SECRET = "The offer for the boathouse is 412,000";

function folder(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-download-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

async function signedIn(root: string) {
  const data = join(root, "data");
  const s = await startServer({ dataDir: data, port: 0, now: () => "2027-01-03T12:00:00.000Z" });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const first = await fetch(`${s.url}/api/session`, { method: "POST", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify({ code }) });
  const cookie = first.headers.get("set-cookie")!.split(";")[0]!;
  const ask = (body: unknown = {}, headers: Record<string, string> = { "X-AGNTI": "1" }, method = "POST") =>
    fetch(`${s.url}/api/download`, { method, headers: { "Content-Type": "application/json", cookie, ...headers }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
  return { s, data, ask };
}

/** Every file under a folder, with its bytes. */
function files(root: string, under = ""): Map<string, string> {
  const all = new Map<string, string>();
  for (const e of readdirSync(join(root, under), { withFileTypes: true })) {
    const path = under === "" ? e.name : `${under}/${e.name}`;
    if (e.isDirectory()) { all.set(`${path}/`, ""); for (const [k, v] of files(root, path)) all.set(k, v); }
    else all.set(path, readFileSync(join(root, path), "base64"));
  }
  return all;
}

async function opened(res: Response, root: string, name: string): Promise<Map<string, string>> {
  const zip = join(root, `${name}.zip`), out = join(root, name);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  const r = spawnSync("unzip", ["-q", zip, "-d", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(readdirSync(out), ["agnti-2027-01-03"], "one folder, with the day in its name");
  return files(join(out, "agnti-2027-01-03"));
}

test("the file holds what the command writes as notes, byte for byte, and confidential notes only when asked", { skip: !UNZIP }, async (t) => {
  const root = folder(t), { s, data, ask } = await signedIn(root);
  try {
    const said = s.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const cafe = s.store.addProject("Café / Ünïcode 🌊", "work"), quiet = s.store.addProject("../..", "personal");
    s.store.save({ projectId: cafe, kind: "decision", text: "Coffee & cake: only", origin: "said", sourceId: said });
    s.store.save({ projectId: quiet, kind: "note", text: "日本 for the spring", origin: "said", sourceId: said });
    s.store.save({ projectId: null, kind: "commitment", text: "Call the glazier", origin: "said", sourceId: said });
    s.store.save({ projectId: cafe, kind: "fact", text: SECRET, origin: "said", sourceId: said, confidential: true });
    for (const confidential of [false, true]) {
      const res = await ask({ confidential });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "application/zip");
      assert.equal(res.headers.get("content-disposition"), 'attachment; filename="agnti-2027-01-03.zip"');
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'self'/);
      assert.deepEqual(JSON.parse(res.headers.get("x-agnti-holds")!), { notes: confidential ? 4 : 3, chats: 0, leftOut: confidential ? 0 : 1 });
      const got = await opened(res, root, `out-${confidential}`), by = join(root, `by-command-${confidential}`);
      exportAll(s.store, by, { as: "notes", includeConfidential: confidential });
      assert.deepEqual([...got].sort(), [...files(by)].sort());
      assert.equal([...got.values()].some((v) => Buffer.from(v, "base64").includes(SECRET)), confidential);
      assert.equal([...got.keys()].some((k) => k.includes("offer")), confidential, "nor does a file's name say it");
    }
    assert.deepEqual(readdirSync(data).filter((f) => f.startsWith("download")), [], "nothing stays in the data folder");
  } finally { await s.close(); }
});

test("only AGNTI's own page can ask for it, and only in one way", async (t) => {
  const { s, ask } = await signedIn(folder(t));
  try {
    assert.equal((await ask({}, {}, "GET")).status, 404, "a link gives nothing");
    assert.equal((await ask({}, {})).status, 403, "nor does a form, which can't carry the header");
    assert.equal((await ask({}, { "X-AGNTI": "1", Origin: "https://other.example" })).status, 403);
    assert.equal((await ask({ to: "/tmp/x" })).status, 400);
    assert.equal((await ask({ confidential: "yes" })).status, 400);
    assert.equal((await ask()).status, 200);
  } finally { await s.close(); }
});

/** The sending alone, with another program in the place of the one that makes the file. */
async function alone(t: { after: (fn: () => unknown) => void }, maker: string) {
  const root = folder(t), data = join(root, "data"), program = join(root, "maker.mjs");
  mkdirSync(data);
  writeFileSync(join(data, "download.zip.part"), "left by one that was cut off");
  writeFileSync(program, `import { writeFileSync } from "node:fs"; const [data, file] = process.argv.slice(2);\n${maker}`);
  const downloads = new Downloads(data, program);
  assert.deepEqual(readdirSync(data), [], "what was left is taken away at the start");
  const server = createServer((_req, res) => { void downloads.send(res, { confidential: false, now: new Date(2027, 0, 3), headers: {} }); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => { await downloads.stop(); server.closeAllConnections(); server.close(); });
  return { data, downloads, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
}
const until = async (is: () => boolean): Promise<void> => { while (!is()) await new Promise((ok) => setTimeout(ok, 10)); };
const quiet = (t: { mock: { method: (o: object, k: string, f: () => void) => { mock: { calls: { arguments: unknown[] }[] } } } }) => t.mock.method(console, "error", () => {});

const WAITS = `writeFileSync(file, "half"); writeFileSync(data + "/pid", String(process.pid)); setInterval(() => {}, 1000);`;

test("only one at a time, and when the line drops the making ends and its file goes", async (t) => {
  const { data, url } = await alone(t, WAITS), line = new AbortController();
  const first = assert.rejects(fetch(url, { signal: line.signal }));
  await until(() => existsSync(join(data, "pid")));
  const second = await fetch(url);
  assert.equal(second.status, 409);
  assert.match(((await second.json()) as { error: string }).error, /^A file is being made .* Wait/);
  assert.ok(existsSync(join(data, "download.zip.part")), "the second one leaves the first alone");
  line.abort();
  await first;
  // Pressed again at once, while the first is still being ended.
  const next = new AbortController(), pressed = assert.rejects(fetch(url, { signal: next.signal }), { name: "AbortError" });
  const old = Number(readFileSync(join(data, "pid"), "utf8"));
  await until(() => { const now = Number(readFileSync(join(data, "pid"), "utf8")); return now !== 0 && now !== old; });
  next.abort();
  await pressed;
  await until(() => !existsSync(join(data, "download.zip.part")));
  const pid = Number(readFileSync(join(data, "pid"), "utf8"));
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
});

test("a server that is closed leaves nothing behind", async (t) => {
  quiet(t as never);
  const { data, url, downloads } = await alone(t, WAITS);
  const asked = fetch(url);
  await until(() => existsSync(join(data, "pid")));
  await downloads.stop();
  assert.equal((await asked).status, 500);
  assert.ok(!existsSync(join(data, "download.zip.part")));
});

test("when it goes wrong the owner is told what, without the names of folders, and nothing stays", async (t) => {
  const log = quiet(t as never);
  for (const [maker, status, words] of [
    [`writeFileSync(file, "half"); console.log(JSON.stringify({ why: "ENOSPC", words: "ENOSPC: no space left, write " + file }));`, 507, /no room left for the file\. Make room/],
    [`console.log(JSON.stringify({ why: "too-large", words: "x" }));`, 413, /more than 4 GB.*command/],
    [`writeFileSync(file, "half"); throw new Error("fell over in " + file);`, 500, /could not be made.*Try again/],
    [`console.log(JSON.stringify({ made: { bytes: 4, notes: 1, chats: 0, leftOut: 0 } }));`, 500, /could not be made/],
  ] as const) {
    const { data, url } = await alone(t, maker), res = await fetch(url), said = await res.text();
    assert.equal(res.status, status, maker);
    assert.match(JSON.parse(said).error, words);
    assert.ok(!said.includes(data), "no folder is named");
    assert.deepEqual(readdirSync(data), []);
  }
  assert.equal(log.mock.calls.length, 4, "each is in the log");
});
