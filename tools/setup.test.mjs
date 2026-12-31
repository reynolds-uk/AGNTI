// ./setup from end to end, on a copy of the code and with stand-ins for the Mac's own programs. No network.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { asTyped, changeSettings, guardedFolder, launchAgent, realPlace, settingLine, systemdUnit, toolWall } from "./setup/files.mjs";
import { free } from "./setup/service.mjs";
import { NAME, connected, nameOf, servedNow } from "./setup/adapters/phone.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const NODE = process.execPath;

// The Mac's service manager, sandbox, clipboard and browser, as small programs that write down what they were asked.
const STANDINS = {
  launchctl: `
const [what, ...rest] = process.argv.slice(2);
const file = (label) => join(at, label.split("/").at(-1) + ".pid");
const alive = (label) => { try { process.kill(Number(readFileSync(file(label), "utf8")), 0); return true; } catch { return false; } };
if (what === "print" && /^gui\\/\\d+$/.test(rest[0])) process.exit(0);
if (what === "print") { if (!alive(rest[0])) process.exit(1); console.log("\\tpid = " + readFileSync(file(rest[0]), "utf8")); process.exit(0); }
if (what === "bootout") { try { process.kill(Number(readFileSync(file(rest[0]), "utf8")), "SIGTERM"); } catch {} process.exit(0); }
if (what === "bootstrap") {
  const refuse = join(at, "refuse-" + rest[1].split("/").at(-1).replace(".plist", ""));
  if (existsSync(refuse)) { const n = Number(readFileSync(refuse, "utf8")); if (n > 0) { writeFileSync(refuse, String(n - 1)); console.error("Bootstrap failed: 5: Input/output error"); process.exit(5); } }
  const text = readFileSync(rest[1], "utf8").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const one = (key) => new RegExp("<key>" + key + "</key><string>(.*?)</string>").exec(text)[1];
  let args = [...text.split("<array>")[1].split("</array>")[0].matchAll(/<string>(.*?)<\\/string>/g)].map((m) => m[1]);
  const env = Object.fromEntries([...text.split("<dict>")[2].split("</dict>")[0].matchAll(/<key>(.*?)<\\/key><string>(.*?)<\\/string>/g)].map((m) => [m[1], m[2]]));
  if (args[0] === "/usr/bin/sandbox-exec") args = args.slice(3);
  const log = openSync(one("StandardOutPath"), "a");
  const child = spawn(args[0], args.slice(1), { env, cwd: one("WorkingDirectory"), detached: true, stdio: ["ignore", log, log] });
  writeFileSync(file(one("Label")), String(child.pid)); child.unref();
}`,
  "sandbox-exec": `
const [how, wall, program, ...args] = process.argv.slice(2);
if (how === "-p" && wall.includes("(deny lsopen)")) { console.error("unbound variable: lsopen"); process.exit(65); }
if (how === "-f") {
  const text = readFileSync(wall, "utf8");
  if (existsSync(join(at, "no-wall")) || text.includes("(deny lsopen)")) process.exit(65);
  const denied = [...text.matchAll(/deny file-read\\*[^]*?\\)\\)/g)].flatMap((m) => [...m[0].matchAll(/subpath "(.*?)"/g)].map((x) => x[1]));
  if (!existsSync(join(at, "weak")) && args.some((a) => denied.some((d) => a === d || a.startsWith(d + "/")))) process.exit(1);
}
process.exit(spawnSync(program, args).status ?? 1);`,
  pbcopy: `writeFileSync(join(at, "clipboard"), readFileSync(0));`,
  open: `writeFileSync(join(at, "opened"), process.argv[2]);`,
  xattr: `appendFileSync(join(at, "xattr"), process.argv.slice(2).join(" ") + "\\n");`,
  pmset: `console.log("Currently in use:\\n standby              1\\n sleep                " + (existsSync(join(at, "awake")) ? "0" : "1 (sleep prevented by powerd)") + "\\n displaysleep         10");`,
  npm: `
appendFileSync(join(at, "npm"), process.argv.slice(2).join(" ") + "\\n");
if (process.argv[2] === "ci") mkdirSync(join(process.cwd(), "node_modules"), { recursive: true });
if (existsSync(join(at, "npm-fails")) && process.argv[2] === "run") { console.error(readFileSync(join(at, "npm-fails"), "utf8") || "the build broke here"); process.exit(1); }`,
  [NAME.toLowerCase()]: `
const [a, b] = process.argv.slice(2); const served = join(at, "served.json");
const gone = existsSync(join(at, "signed-out"));
if (a === "status") console.log(JSON.stringify(gone ? { BackendState: "NeedsLogin" } : { BackendState: "Running", Self: { DNSName: "Box.tail.example." }, CertDomains: ["box.tail.example"] }));
else if (a === "serve" && b === "status") { if (gone) process.exit(1); console.log(existsSync(served) ? readFileSync(served, "utf8") : "{}"); }
else if (a === "serve" && b === "--bg") writeFileSync(served, JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { "box.tail.example:443": { Handlers: { "/": { Proxy: process.argv.at(-1) } } } } }));
else if ((a === "serve" || a === "funnel") && !existsSync(join(at, "stuck"))) writeFileSync(served, "{}");`,
};

const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
const made = [];
after(() => { for (const c of made) { c.run("off"); rmSync(c.root, { recursive: true, force: true }); } });

async function computer({ folder = "agnti" } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agnti-setup-")));
  const [home, bin, at] = ["home", "bin", "at"].map((f) => join(root, f));
  for (const f of [home, bin, at]) mkdirSync(f);
  for (const [name, body] of Object.entries(STANDINS)) {
    writeFileSync(join(bin, `${name}.mjs`), `import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"; import { join } from "node:path"; import { spawn, spawnSync } from "node:child_process"; const at = ${JSON.stringify(at)};${body}`);
    writeFileSync(join(bin, name), `#!/bin/sh\nexec "${NODE}" "${join(bin, name)}.mjs" "$@"\n`, { mode: 0o755 });
  }
  const app = join(home, folder);
  mkdirSync(app, { recursive: true });
  for (const f of ["setup", "package.json", "package-lock.json", "tools", "docs/site/src/content", "apps/server", "apps/web/src", "packages"]) cpSync(join(REPO, f), join(app, f), { recursive: true, filter: (p) => !p.includes("node_modules") });
  mkdirSync(join(app, "apps/web/dist"), { recursive: true });
  writeFileSync(join(app, "apps/web/dist/index.html"), "<!doctype html><title>AGNTI</title>");
  const port = await freePort();
  const c = {
    root, home, at, app, port, data: join(home, ".agnti-data"),
    env: {},
    run: (...args) => c.runWith({}, ...args),
    runWith: (env, ...args) => {
      const r = spawnSync(join(app, "setup"), args, {
        encoding: "utf8", timeout: 120_000,
        env: { HOME: home, USER: "someone", TMPDIR: tmpdir(), PATH: `${bin}:${join(NODE, "..")}:/usr/bin:/bin`, SETUP_TEST_PLATFORM: "darwin", SETUP_TEST_WAIT_S: "1", AGNTI_PORT: String(port), ...env },
      });
      return { status: r.status, out: `${r.stdout}${r.stderr}` };
    },
    read: (name) => (existsSync(join(at, name)) ? readFileSync(join(at, name), "utf8") : null),
    settings: () => readFileSync(join(home, ".agnti-data", "settings.env"), "utf8"),
  };
  made.push(c);
  return c;
}
const root = process.getuid?.() === 0 ? "it refuses to run as root" : false;

test("one command sets AGNTI up, runs it, opens it, and a second one brings it up to date", { skip: root }, async () => {
  const c = await computer();
  const first = c.run();
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, new RegExp(`AGNTI is ready: +http://localhost:${c.port}`));
  const health = await (await fetch(`http://127.0.0.1:${c.port}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(c.read("opened"), `http://localhost:${c.port}`);
  const code = readFileSync(join(c.data, "sign-in-code.txt"), "utf8").trim();
  assert.equal(c.read("clipboard"), code);
  assert.ok(!first.out.includes(code), "the code is never printed");
  assert.match(first.out, /run\.sh can run in the background[^]*goes to sleep when nobody uses it[^]*To use it from your phone: +~\/agnti\/setup phone\n/);
  assert.match(c.read("xattr"), /^-d com\.apple\.quarantine .*\/LaunchAgents\/ai\.agnti\.app\.plist$/m);
  assert.deepEqual(c.read("npm").trim().split("\n"), ["--version", "ci --include=dev --include=optional --no-audit --no-fund", "run build:web"]);
  for (const f of [c.data, join(c.home, ".agnti-ais")]) assert.equal(statSync(f).mode & 0o777, 0o700, f);
  for (const f of [join(c.data, "settings.env"), join(c.home, ".agnti-ais", "password")]) assert.equal(statSync(f).mode & 0o777, 0o600, f);

  // The person signs in with that code, and AGNTI has found the part that runs the companies' tools.
  const h = { "Content-Type": "application/json", "X-AGNTI": "1" };
  const signedIn = await fetch(`http://127.0.0.1:${c.port}/api/session`, { method: "POST", headers: h, body: JSON.stringify({ code }) });
  const cookie = signedIn.headers.get("set-cookie").split(";")[0];
  const ais = await (await fetch(`http://127.0.0.1:${c.port}/api/ais`, { headers: { cookie } })).json();
  assert.equal(ais.door, "open");

  // A setting of the person's own is kept, and the packages are not fetched twice.
  writeFileSync(join(c.data, "settings.env"), `${c.settings()}# mine\nAGNTI_JOB_TIME_LIMIT_S=900\n`);
  writeFileSync(join(c.at, "awake"), "");
  const again = c.run("--no-open");
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /Bringing AGNTI up to date/);
  assert.match(c.settings(), /# mine\nAGNTI_JOB_TIME_LIMIT_S=900/);
  assert.equal(c.read("npm").match(/^ci /gm).length, 1);
  assert.equal(readFileSync(join(c.data, "sign-in-code.txt"), "utf8").trim(), code);
  assert.match(c.run("look").out, /AGNTI: +running[^]*Starts by itself: +yes[^]*AI tools: running/);

  // The phone: an https address of its own, and back again.
  const phone = c.run("phone");
  assert.equal(phone.status, 0, phone.out);
  assert.doesNotMatch(phone.out, /goes to sleep/);
  assert.match(c.settings(), /AGNTI_ORIGINS=https:\/\/box\.tail\.example\nAGNTI_SECURE=1/);
  assert.match(phone.out, /AGNTI is at: +https:\/\/box\.tail\.example\n/);
  assert.equal(c.run("phone", "off").status, 0);
  assert.doesNotMatch(c.settings(), /AGNTI_ORIGINS|AGNTI_SECURE/);
  assert.equal(c.read("served.json"), "{}");

  const off = c.run("off");
  assert.equal(off.status, 0, off.out);
  await assert.rejects(fetch(`http://127.0.0.1:${c.port}/api/health`));
  assert.ok(existsSync(join(c.data, "record.sqlite")), "the record stays");
  assert.ok(!existsSync(join(c.home, "Library/LaunchAgents/ai.agnti.app.plist")));
});

test("what is in the way is said plainly, and nothing is half done", { skip: root }, async () => {
  const inside = await computer({ folder: "Downloads/agnti" });
  const r = inside.run();
  assert.equal(r.status, 1);
  assert.match(r.out, /This folder is inside .*Downloads, and macOS keeps[^]*\n   mv ~\/Downloads\/agnti ~\/agnti\n   ~\/agnti\/setup\n/);
  assert.ok(!existsSync(inside.data));

  const c = await computer();
  writeFileSync(join(c.at, "npm-fails"), "");
  const broken = c.run();
  assert.equal(broken.status, 1);
  assert.match(broken.out, /the build broke here/);
  assert.ok(!existsSync(c.data));
  writeFileSync(join(c.at, "npm-fails"), "npm error code ENOTFOUND");
  assert.match(c.run().out, /npmjs\.org, where the parts come from, could not be reached[^]*ENOTFOUND/);
  rmSync(join(c.at, "npm-fails"));
  // A record behind a link that leads into Documents.
  mkdirSync(join(c.home, "Documents"));
  symlinkSync(join(c.home, "Documents"), join(c.home, "papers"));
  assert.match(c.runWith({ AGNTI_DATA_DIR: join(c.home, "papers", "agnti") }).out, /data folder[^]*inside .*Documents, and macOS keeps/);

  // The part for the AI tools is running, and then its wall no longer holds, or cannot be put up: it goes, and AGNTI stays.
  assert.equal(c.run("--no-open").status, 0);
  assert.match(c.run("look").out, /AI tools: running/);
  writeFileSync(join(c.at, "no-wall"), "");
  const none = c.run("--no-open");
  assert.equal(none.status, 0, none.out);
  assert.match(none.out, /could not be put up on this Mac, so that part is off/);
  assert.match(c.run("look").out, /AGNTI: +running[^]*AI tools: off/);
  assert.ok(!existsSync(join(c.home, "Library/LaunchAgents/ai.agnti.ais.plist")));
  rmSync(join(c.at, "no-wall"));

  // A wall that does not hold keeps the tools off, and AGNTI still runs.
  writeFileSync(join(c.at, "weak"), "");
  const weak = c.run("--no-open");
  assert.equal(weak.status, 0, weak.out);
  assert.match(weak.out, /does not hold on this Mac, so that part is off/);
  assert.doesNotMatch(c.settings(), /AI_DOOR/);
  assert.equal(c.run("phone", "please").status, 2);
  assert.equal(c.run("nonsense").status, 2);
});

test("a record from an older AGNTI is copied before this one changes it, and a newer one is left alone", { skip: root }, async () => {
  const c = await computer();
  assert.equal(c.run("--no-open").status, 0);
  assert.equal(c.run("off").status, 0);
  const { DatabaseSync } = await import("node:sqlite");
  const file = join(c.data, "record.sqlite");
  const set = (sql) => { const db = new DatabaseSync(file); db.exec(sql); db.close(); };
  const version = (path) => { const db = new DatabaseSync(path); try { return db.prepare("PRAGMA user_version").get().user_version; } finally { db.close(); } };
  const now = version(file);
  set("PRAGMA user_version = 999");
  const newer = c.run("--no-open");
  assert.equal(newer.status, 1);
  assert.match(newer.out, /made by a newer AGNTI/);
  // What came after version 13 is taken out again, as it was before it was there.
  set("DROP TABLE recordings; DROP TABLE standing_jobs; DROP TABLE project_briefs; DROP TABLE chat_files; DROP TABLE chat_turns; DROP TABLE chats; PRAGMA user_version = 13");
  const older = c.run("--no-open");
  assert.equal(older.status, 0, older.out);
  assert.match(older.out, /AGNTI copies it first/);
  const copies = readdirSync(c.data).filter((n) => n.startsWith("record-before-update-"));
  assert.equal(copies.length, 1);
  assert.equal(version(join(c.data, copies[0])), 13, "the copy is of the record before the change");
  assert.equal(version(file), now);
});

test("trouble with the AI tools never leaves AGNTI stopped, and a short refusal is waited out", { skip: root }, async () => {
  const c = await computer();
  writeFileSync(join(c.at, "refuse-ai.agnti.ais"), "99");
  writeFileSync(join(c.at, "refuse-ai.agnti.app"), "2");
  const r = c.run("--no-open");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /did not start \(macOS refused it: Bootstrap failed: 5: Input\/output error\. Open System Settings, General, Login Items[^]*so that part is off/);
  assert.equal((await fetch(`http://127.0.0.1:${c.port}/api/health`)).status, 200);
});

test("a folder for services that belongs to somebody else is said, with what mends it", { skip: root }, async () => {
  const c = await computer();
  const agents = join(c.home, "Library/LaunchAgents");
  mkdirSync(agents, { recursive: true });
  chmodSync(agents, 0o500);
  const r = c.run("--no-open");
  chmodSync(agents, 0o700);
  assert.equal(r.status, 1);
  assert.match(r.out, /AGNTI did not start[^]*belongs to somebody else[^]*sudo chown/);
  assert.doesNotMatch(r.out, /\n +at /);
  assert.equal(c.run("--no-open").status, 0);
});

test("parts fetched on another kind of Mac are fetched again, and a git that a Mac's update took out is named", { skip: root }, async () => {
  const c = await computer();
  assert.equal(c.run("--no-open").status, 0);
  const mark = join(c.app, "node_modules", ".agnti-lock");
  writeFileSync(mark, readFileSync(mark, "utf8").replace(/\S+$/, "another"));
  const asked = join(c.at, "git-asked");
  writeFileSync(join(c.root, "bin", "git"), `#!/bin/sh\ntouch "${asked}"\necho 'xcrun: error: invalid active developer path' >&2\nexit 1\n`, { mode: 0o755 });
  assert.equal(c.run("--no-open").status, 0);
  assert.equal(c.read("npm").match(/^ci /gm).length, 2);
  assert.ok(!existsSync(asked), "a Mac without git is not made to offer it for a folder that did not come from git");
  mkdirSync(join(c.app, ".git"));
  const r = c.run("update");
  assert.equal(r.status, 1);
  assert.match(r.out, /xcode-select --install[^]*run ~\/agnti\/setup update again/);
});

test("an old Node that Terminal finds first gives way to a newer one, and without one it says where to get it", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-node-"));
  const old = join(dir, "old"), home = join(dir, "a home"), kept = join(home, ".nvm/versions/node/v99/bin");
  for (const f of [old, kept]) mkdirSync(f, { recursive: true });
  const fake = (folder, version) => writeFileSync(join(folder, "node"), `#!/bin/sh\nif [ "$1" = --version ]; then echo v${version}; exit; fi\nexec "${NODE}" -r "${join(folder, "as.cjs")}" "$@"\n`, { mode: 0o755 });
  const as = (folder, version) => { fake(folder, version); writeFileSync(join(folder, "as.cjs"), `Object.defineProperty(process.versions, "node", { value: "${version}" });`); };
  const run = (path) => spawnSync("/bin/sh", [join(REPO, "setup"), "help"], { encoding: "utf8", env: { HOME: home, PATH: `${path}:/usr/bin:/bin` } });
  const there = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"].some((p) => existsSync(p));
  for (const version of ["18.20.8", "22.17.1", "23.5.0"]) {
    as(old, version);
    if (!there) {
      const none = run(old);
      assert.equal(none.status, 1);
      assert.match(none.stdout, new RegExp(`22\\.18 or newer, and this computer has v${version}[^]*nodejs\\.org/en/download`));
      assert.match(run(dir).stdout, /it is not on this computer[^]*run this again:\n   .*\/setup\n/);
    }
  }
  as(kept, "24.1.0");
  const newer = run(old);
  assert.equal(newer.status, 0, newer.stderr);
  assert.match(newer.stdout, /Terminal finds Node v23\.5\.0, which is too old\. Going on with[^]*setup update/);
  assert.doesNotMatch(run(dir).stdout, /too old/);
  rmSync(dir, { recursive: true, force: true });
});

test("a port that another program holds is not free, on every address or on this one", async () => {
  for (const host of ["0.0.0.0", "127.0.0.1"]) {
    const s = createServer();
    await new Promise((ok) => s.listen(0, host, ok));
    const { port } = s.address();
    assert.equal(await free(port), false, host);
    await new Promise((ok) => s.close(ok));
    assert.equal(await free(port), true);
  }
});

test("a record kept in a folder of one's own choosing is found again at the next run", { skip: root }, async () => {
  const c = await computer();
  const mine = join(c.home, "stuff", "my record");
  assert.equal(c.runWith({ AGNTI_DATA_DIR: mine }, "--no-open").status, 0);
  const again = c.run("--no-open");
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /Bringing AGNTI up to date/);
  assert.ok(!existsSync(c.data), "no second, empty record is made");
  assert.match(readFileSync(join(c.home, ".agnti-ais", "wall.sb"), "utf8"), /subpath "[^"]*\/stuff\/my record"[^]*deny file-write-unlink[^]*literal "[^"]*\/stuff"/);
  // Started another way as well, on another port: two would write to one record.
  c.run("off");
  const byHand = spawn(NODE, [join(c.app, "apps/server/src/main.ts")], { env: { PATH: "/usr/bin:/bin", HOME: c.home, AGNTI_DATA_DIR: mine, AGNTI_PORT: String(await freePort()) }, stdio: "ignore" });
  try {
    if (spawnSync("lsof", ["-v"]).error) return;
    for (let i = 0; i < 100 && spawnSync("lsof", ["-t", join(mine, "record.sqlite")]).status !== 0; i++) await new Promise((ok) => setTimeout(ok, 100));
    const two = c.run("--no-open");
    assert.equal(two.status, 1, two.out);
    assert.match(two.out, /Another program has your record open/);
  } finally { byHand.kill(); }
  // What it must remember is damaged: it stops, and does not start on an empty record.
  writeFileSync(join(c.home, ".config", "agnti", "setup.json"), "{ broken");
  const lost = c.run("--no-open");
  assert.equal(lost.status, 1);
  assert.match(lost.out, /is damaged/);
  assert.ok(!existsSync(c.data));
});

test("phone off gives this computer its own address back whatever happens, and never says closed when it is not", { skip: root }, async () => {
  const c = await computer();
  assert.equal(c.run("--no-open").status, 0);
  const served = join(c.at, "served.json");
  const on = () => { const r = c.run("phone"); assert.equal(r.status, 0, r.out); };
  const back = (r) => { assert.doesNotMatch(c.settings(), /AGNTI_ORIGINS|AGNTI_SECURE/, r.out); assert.match(r.out, new RegExp(`On this computer it is at http://localhost:${c.port}`)); };

  on();
  writeFileSync(join(c.at, "signed-out"), "");
  const unsure = c.run("phone", "off");
  back(unsure);
  assert.equal(unsure.status, 1);
  assert.match(unsure.out, /would not say what it serves/);
  assert.doesNotMatch(unsure.out, /can no longer reach/);
  rmSync(join(c.at, "signed-out"));

  // Somebody opened it to the whole internet: that is closed too, and said when it cannot be.
  const internet = () => writeFileSync(served, JSON.stringify({ ...JSON.parse(readFileSync(served, "utf8")), AllowFunnel: { "box.tail.example:443": true } }));
  internet();
  assert.equal(c.run("phone").status, 1, "it is not opened further while it is open to the internet");
  writeFileSync(join(c.at, "stuck"), "");
  const stuck = c.run("phone", "off");
  back(stuck);
  assert.equal(stuck.status, 1);
  assert.match(stuck.out, /still leads to AGNTI, from the whole internet/);
  rmSync(join(c.at, "stuck"));
  const closed = c.run("phone", "off");
  assert.equal(closed.status, 0, closed.out);
  assert.equal(readFileSync(served, "utf8"), "{}");

  // Something else was put beside it since: AGNTI can still be reached, and that is said.
  on();
  const beside = JSON.parse(readFileSync(served, "utf8"));
  beside.Web["box.tail.example:443"].Handlers["/other"] = { Proxy: "http://127.0.0.1:9" };
  writeFileSync(served, JSON.stringify({ ...beside, AllowFunnel: { "box.tail.example:443": true } }));
  const two = c.run("phone", "off");
  back(two);
  assert.equal(two.status, 1);
  assert.match(two.out, /still leads to AGNTI, from the whole internet, beside something else/);
  writeFileSync(served, "{}");

  // On another port since: its own earlier address is not taken for somebody else's.
  on();
  const port = await freePort();
  const moved = c.runWith({ AGNTI_PORT: String(port) }, "--no-open");
  assert.equal(moved.status, 0, moved.out);
  assert.match(moved.out, /on another port now[^]*Run ~\/agnti\/setup phone/);
  const again = c.runWith({ AGNTI_PORT: String(port) }, "phone");
  assert.equal(again.status, 0, again.out);
  assert.match(readFileSync(served, "utf8"), new RegExp(`127\\.0\\.0\\.1:${port}`));
  // With AGNTI itself off, the address can still be taken away.
  assert.match(c.run("off").out, /still leads to this computer/);
  assert.equal(c.run("phone", "off").status, 0);
  assert.equal(readFileSync(served, "utf8"), "{}");
  assert.equal(c.runWith({ AGNTI_PORT: String(c.port) }, "--no-open").status, 0);

  // Something else is served there now. It is left alone.
  writeFileSync(served, JSON.stringify({ Web: { "box.tail.example:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:9" } } } } }));
  assert.equal(c.run("phone").status, 1);
  assert.equal(c.run("phone", "off").status, 0);
  assert.match(readFileSync(served, "utf8"), /127\.0\.0\.1:9/);
});

test("an update that cannot be built goes back to the version that was there", { skip: root }, async () => {
  const c = await computer();
  const git = (dir, ...args) => { const r = spawnSync("git", ["-C", dir, "-c", "user.name=A", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: c.home } }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  writeFileSync(join(c.app, ".gitignore"), "node_modules\ndist\n");
  git(c.app, "init", "-q", "-b", "main"); git(c.app, "add", "-A"); git(c.app, "commit", "-qm", "one");
  const from = join(c.root, "from");
  spawnSync("git", ["clone", "-q", c.app, from], { env: { PATH: process.env.PATH, HOME: c.home } });
  git(c.app, "remote", "add", "origin", from); git(c.app, "fetch", "-q"); git(c.app, "branch", "-q", "-u", "origin/main");
  assert.equal(c.run("--no-open").status, 0);
  const old = git(c.app, "rev-parse", "HEAD");
  writeFileSync(join(from, "new"), "new"); git(from, "add", "-A"); git(from, "commit", "-qm", "two");
  writeFileSync(join(c.at, "npm-fails"), "");
  const bad = c.run("--no-open", "update");
  assert.equal(bad.status, 1, bad.out);
  assert.match(bad.out, /back to the version you had, and AGNTI was not touched/);
  assert.equal(git(c.app, "rev-parse", "HEAD"), old);
  assert.equal((await fetch(`http://127.0.0.1:${c.port}/api/health`)).status, 200);
  rmSync(join(c.at, "npm-fails"));
  const good = c.run("update", "--no-open");
  assert.equal(good.status, 0, good.out);
  assert.equal(git(c.app, "rev-parse", "HEAD"), git(from, "rev-parse", "HEAD"));

  // Once versions are given out, an update goes to the newest of them and leaves what is still being worked on.
  const next = (name) => { writeFileSync(join(from, name), name); git(from, "add", "-A"); git(from, "commit", "-qm", name); return git(from, "rev-parse", "HEAD"); };
  const first = next("three"); git(from, "tag", "v0.9.0"); const tenth = next("four"); git(from, "tag", "v0.10.0"); next("five"); git(from, "tag", "v0.11.0-rc1");
  const given = c.run("update", "--no-open");
  assert.equal(given.status, 0, given.out);
  assert.match(given.out, /This is version 0\.10\.0/);
  assert.equal(git(c.app, "rev-parse", "HEAD"), tenth);
  assert.notEqual(first, tenth);
  assert.match(c.settings(), /AGNTI_RELEASE=\d+\.\d+\.\d+-[0-9a-f]{7,}/);
  assert.match(c.run("update", "--no-open").out, /You have the newest version, 0\.10\.0/);
  git(c.app, "-c", "advice.detachedHead=false", "reset", "-q", "--hard", old);
  writeFileSync(join(c.app, "mine"), "mine"); git(c.app, "add", "-A"); git(c.app, "commit", "-qm", "mine");
  assert.match(c.run("update", "--no-open").out, /does not fit on what is in this folder/);
});

test("when the Node it was set up with is gone, it goes on with another one, or says what is missing", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-run-"));
  const run = (first, home) => spawnSync("/bin/sh", [join(REPO, "tools/setup/run.sh"), first, "-p", "'it ' + 'ran'"], { encoding: "utf8", env: { HOME: home, PATH: "/usr/bin:/bin" } });
  assert.equal(run(NODE, dir).stdout, "it ran\n");
  const there = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"].some((p) => existsSync(p));
  if (!there) assert.match(run(join(dir, "gone"), dir).stdout, /cannot start: Node 22\.18 or newer is not at/);
  const kept = join(dir, "Library/Application Support/fnm/node-versions/v99/installation/bin");
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "node"), `#!/bin/sh\nexec "${NODE}" "$@"\n`, { mode: 0o755 });
  assert.match(run(join(dir, "gone"), dir).stdout, /Going on with .*\nit ran\n$/);
  rmSync(dir, { recursive: true, force: true });
});

test("settings: a value is read back as it was written, and other lines are left alone", () => {
  for (const value of ["plain", "/a folder/it's here", 'say "hi"', "a#b", "back\\slash", ""]) {
    const dir = mkdtempSync(join(tmpdir(), "agnti-env-"));
    writeFileSync(join(dir, "f"), settingLine("AGNTI_X", value));
    const r = spawnSync(NODE, [`--env-file=${join(dir, "f")}`, "-p", "JSON.stringify(process.env.AGNTI_X)"], { encoding: "utf8", env: {} });
    rmSync(dir, { recursive: true });
    assert.equal(JSON.parse(r.stdout), value);
  }
  assert.throws(() => settingLine("AGNTI_X", "a\nAGNTI_SECURE=0"));
  assert.equal(changeSettings("# top\nA=1\nB=2\nA=3\n\nC=4\n", { A: "9", B: null, D: "5" }), "# top\nA=9\n\nC=4\nD=5\n");
});

test("service files hold a folder's name whatever is in it", () => {
  const spec = { label: "x", args: ["/n", "/a & <b>/50% $HOME \"q\""], folder: "/f", env: { HOME: "/h & h" }, log: "/l%" };
  assert.match(launchAgent(spec), /<string>\/a &amp; &lt;b&gt;\/50% \$HOME "q"<\/string>/);
  assert.match(systemdUnit(spec), /ExecStart="\/n" "\/a & <b>\/50%% \$\$HOME \\"q\\""\n/);
  assert.match(systemdUnit(spec), /StandardError=append:\/l%%\n/);
});

test("the wall keeps the tools out of the record, private folders and the places that start programs", () => {
  const wall = toolWall({ home: "/h", closed: ["/h/deep/record", '/odd "name"'], kept: ["/h/agnti", "/h/.agnti-ais"], more: ["(deny job-creation)"] });
  const rule = (start) => wall.split(/\n(?=\()/).filter((r) => r.startsWith(start)).join("\n");
  assert.match(rule("(deny file-read* file-write*"), /"\/h\/deep\/record"[^]*"\/odd \\"name\\""[^]*"\/h\/\.ssh"/);
  assert.match(rule("(deny file-write*"), /"\/h\/agnti"[^]*"\/h\/\.agnti-ais"[^]*"\/h\/Library\/LaunchAgents"/);
  assert.match(rule("(deny file-write-unlink"), /\(literal "\/h\/deep"\)/);
  assert.match(rule("(deny process-exec"), /"\/bin\/launchctl"[^]*"\/usr\/bin\/open"[^]*"\/usr\/bin\/osascript"/);
  assert.match(rule("(allow process-exec"), /\(literal "\/bin\/ps"\) \(with no-sandbox\)/);
  assert.match(wall, /\n\(deny job-creation\)\n$/);
  assert.equal((wall.match(/\(/g) ?? []).length, (wall.match(/\)/g) ?? []).length);
  assert.throws(() => toolWall({ home: "/h", closed: ["/a\nb"], kept: [] }));
  assert.equal(guardedFolder("/h/Documents/x", "/h"), "/h/Documents");
  assert.equal(guardedFolder("/h/Documents-old", "/h"), null);
  assert.equal(realPlace(join(realpathSync(tmpdir()), "not", "there")), join(realpathSync(tmpdir()), "not", "there"));
  assert.deepEqual(["/h/agnti/setup", "/h/my it's/setup", "/other/setup"].map((p) => asTyped(p, "/h")), ["~/agnti/setup", "'/h/my it'\\''s/setup'", "/other/setup"]);
});

test("the phone's address: never in place of something else, never open to the internet", () => {
  const web = (at, path, to) => ({ TCP: { 443: { HTTPS: true } }, Web: { [at]: { Handlers: { [path]: { Proxy: to } } } } });
  const ours = web("b.example:443", "/", "http://127.0.0.1:4317");
  const is = (serve, port = 4317) => { const { what, internet } = servedNow(serve, "b.example", port); return `${what}${internet ? ", internet" : ""}`; };
  assert.equal(is({}), "nothing");
  assert.equal(connected(["left", "app"], (p) => (p === "app" ? { BackendState: "Running" } : null)), "app");
  assert.equal(connected(["left", "app"], () => null), "left");
  assert.equal(is(ours), "agnti");
  assert.equal(is(ours, 4318), "other");
  assert.equal(is({ TCP: { 443: { TCPForward: "x" } } }), "other");
  assert.equal(is({ ...ours, AllowFunnel: { "b.example:443": true } }), "agnti, internet");
  assert.equal(is(null), "null");
  const reaches = (to) => servedNow(web("b.example:443", "/x", to), "b.example", 4317).reaches;
  assert.deepEqual(["http://127.0.0.1:4317", "http://localhost:4317/a", "127.0.0.1:4317", "http://127.0.0.1:43170", "http://127.0.0.1:80"].map(reaches), [true, true, true, false, false]);
  assert.match(nameOf({ BackendState: "Stopped" }).problem, /not connected/);
  assert.match(nameOf({ BackendState: "Running", Self: { DNSName: "a.b." }, CertDomains: null }).problem, /certificates off\. .*https:\/\/login\.[a-z]+\.com\/admin\/dns/);
});
