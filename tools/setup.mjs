#!/usr/bin/env node
// Sets AGNTI up on one computer and keeps it running, with no other step in Terminal. Run it as ./setup, never as root.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { quietNode } from "../apps/server/src/quiet-node.ts";
import { MAYBE_RULES, PRIVATE_FOLDERS, SETTINGS_HEAD, asTyped, changeSettings, guardedFolder, realPlace, toolWall } from "./setup/files.mjs";
import { free, quiet, services, until } from "./setup/service.mjs";
import * as phone from "./setup/adapters/phone.mjs";

quietNode();

const APP = realpathSync(resolve(fileURLToPath(new URL("..", import.meta.url))));
const PLATFORM = process.env.SETUP_TEST_PLATFORM ?? process.platform;
const HOME = realpathSync.native(homedir());
/** This command as it can be typed from any folder. */
const ME = asTyped(join(APP, "setup"), HOME);
const LABEL = "ai.agnti.app";
const DOOR = "ai.agnti.ais";
const FIRST_PORT = 4317;
const DOOR_PORT = 4910;

const HELP = `${[
  ["", "sets AGNTI up on this computer, or brings it up to date with the code in this folder"],
  ["update", "gets the newest version first, then does the same"],
  ["code", "puts your sign-in code on the clipboard"],
  ["phone", "lets your own phone reach AGNTI"],
  ["phone off", "stops that"],
  ["look", "says what is running, and changes nothing"],
  ["off", `stops AGNTI. Your record and settings stay where they are; ${ME} starts it again`],
].map(([word, what]) => `${`${ME} ${word}`.padEnd(ME.length + 12)}${what}`).join("\n")}

--no-open            does not open the browser at the end`;

class Stop extends Error {}
const stop = (words) => { throw new Stop(words); };
const say = (words = "") => console.log(words);

// What ./setup must remember between runs, apart from AGNTI's own settings: a record kept in a folder of the person's own
// choosing, and the address the phone was given.
const NOTES = join(HOME, ".config", "agnti", "setup.json");
function notes() {
  if (!existsSync(NOTES)) return {};
  try { return JSON.parse(readFileSync(NOTES, "utf8")); } catch {
    // Without it AGNTI could start on an empty record somewhere else, and look as if everything had gone.
    console.error(`\nWhere your record is kept is written in ${NOTES}, and that file is damaged. Mend it, or move it away and start with AGNTI_DATA_DIR=<your folder> ${ME}. Nothing was changed.`);
    process.exit(1);
  }
}
const USUAL = join(HOME, ".agnti-data");
const DATA = resolve(process.env.AGNTI_DATA_DIR || notes().data || USUAL);
const SETTINGS = join(DATA, "settings.env");
const AIS = join(HOME, ".agnti-ais");
const CODE = join(DATA, "sign-in-code.txt");
const LOG = join(DATA, "agnti.log");
const manager = () => services({ platform: PLATFORM, home: HOME, uid: process.getuid() });

/** The settings as the server will read them. */
function settings() {
  if (!existsSync(SETTINGS)) return {};
  const names = readFileSync(SETTINGS, "utf8").match(/^\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?=\s*=)/gm) ?? [];
  // Read by Node itself, in a process that has no settings of its own, so that what the file says is what comes back.
  const read = spawnSync(process.execPath, ["-e", `process.loadEnvFile(process.argv[1]);
    process.stdout.write(JSON.stringify(Object.fromEntries(process.argv.slice(2).map((n) => [n, process.env[n]]))))`,
  SETTINGS, ...names.map((n) => n.replace(/^\s*(?:export\s+)?/, ""))], { encoding: "utf8", env: {}, stdio: ["ignore", "pipe", "ignore"] });
  if (read.status !== 0) stop(`Your settings could not be read: ${SETTINGS}`);
  return JSON.parse(read.stdout);
}

/** Written beside its place and then moved there, so that a full disk never leaves half a file. */
function write(path, text) {
  writeFileSync(`${path}.new`, text, { mode: 0o600 });
  chmodSync(`${path}.new`, 0o600);
  renameSync(`${path}.new`, path);
}
const save = (changes) => write(SETTINGS, changeSettings(existsSync(SETTINGS) ? readFileSync(SETTINGS, "utf8") : SETTINGS_HEAD, changes));
function remember(changes) {
  mkdirSync(dirname(NOTES), { recursive: true, mode: 0o700 });
  write(NOTES, `${JSON.stringify({ ...notes(), ...changes }, null, 2)}\n`);
}

function ownFolder(path, what) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== process.getuid()) stop(`${path} is ${what}, and it is not a folder of yours.`);
  if ((info.mode & 0o077) !== 0) chmodSync(path, 0o700);
}

/** The address AGNTI listens at, as this computer can reach it itself. */
const hostOf = (s) => (!s.AGNTI_HOST || ["0.0.0.0", "::", "localhost"].includes(s.AGNTI_HOST) ? "127.0.0.1" : s.AGNTI_HOST);
const inAddress = (host) => (host.includes(":") ? `[${host}]` : host);

async function health(port, host = hostOf(settings())) {
  try {
    const r = await fetch(`http://${inAddress(host)}:${port}/api/health`, { signal: AbortSignal.timeout(3000), redirect: "error" });
    const body = await r.json();
    return body?.ok === true && Number.isInteger(body.schema) ? body : null;
  } catch { return null; }
}

/** Node by the name that stays when Node is updated, where that name leads to the Node that runs this. */
function nodePath() {
  const real = realpathSync(process.execPath);
  for (const folder of ["/opt/homebrew/bin", "/usr/local/bin", ...(process.env.PATH ?? "").split(delimiter)]) {
    const path = join(folder, "node");
    // Some Node managers make a folder for each window, and it is gone when the window is.
    if (!isAbsolute(folder) || folder.includes("_multishells")) continue;
    try { if (realpathSync(path) === real) return path; } catch { /* not here */ }
  }
  return real;
}

/** Finds Node again when the one it was set up with has gone, as happens with programs that keep a folder for each version. */
const RUN = join(APP, "tools/setup/run.sh");

/** Runs one of npm's commands and shows what it said only when it fails. */
function npm(words, args) {
  say(`   ${words}`);
  const r = spawnSync("npm", args, { cwd: APP, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) return;
  const said = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-25).join("\n") || r.error?.message;
  const why = /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENETUNREACH|SELF_SIGNED|UNABLE_TO_|CERT_/.test(said)
    ? `registry.npmjs.org, where the parts come from, could not be reached. Check the internet connection, and your VPN or proxy if you use one. Then run ${ME} again.`
    : "That did not work.";
  stop(`${why} What it said:\n\n${said}`);
}

function packages() {
  // Some parts are made for one kind of processor. A folder moved to a new Mac brings the old one's along.
  const lock = `${createHash("sha256").update(readFileSync(join(APP, "package-lock.json"))).digest("hex")} ${process.platform} ${process.arch}`;
  const mark = join(APP, "node_modules", ".agnti-lock");
  if (existsSync(mark) && readFileSync(mark, "utf8") === lock) say("   The parts it is built from are here already");
  else {
    // The screens are built from parts that a computer set up for a server would leave out.
    npm("Getting the parts it is built from. This takes a minute or two", ["ci", "--include=dev", "--include=optional", "--no-audit", "--no-fund"]);
    writeFileSync(mark, lock);
  }
  npm("Building the screens", ["run", "build:web"]);
}

/** Stops before anything is changed when the record is one this version cannot open. Says whether AGNTI is about to change it, which it copies it for. */
async function checkRecordFits(schema) {
  const file = join(DATA, "record.sqlite");
  if (!existsSync(file)) return false;
  const { DatabaseSync } = await import("node:sqlite");
  const { storedAs } = await import("../apps/server/src/record/keep-before-change.ts");
  const db = new DatabaseSync(file);
  const now = storedAs(db);
  db.close();
  if (now > schema) stop(`Your record was made by a newer AGNTI than the code in this folder. Run ${ME} update.`);
  const due = now > 0 && now < schema;
  if (due) say("   This version stores your record in a new way. AGNTI copies it first, in the same folder");
  return due;
}

const WALL = join(AIS, "wall.sb");
const inWall = (...command) => quiet("sandbox-exec", ["-f", WALL, ...command]);

/** Puts the wall up and tries it on this Mac. Gives the reason it cannot be relied on, or null. */
function wallHolds(node) {
  const known = MAYBE_RULES.filter((rule) => quiet("sandbox-exec", ["-p", `(version 1)(allow default)${rule}`, "/usr/bin/true"]).ok);
  const real = (p) => { try { return [p, realpathSync.native(p)]; } catch { return [p]; } };
  const copies = [join(HOME, "agnti-backups"), join(HOME, ".agnti-backups")];
  const nodeReal = realpathSync(node);
  write(WALL, toolWall({
    home: HOME, closed: [...new Set([DATA, join(AIS, "password"), join(AIS, "keys"), ...copies, ...PRIVATE_FOLDERS.map((f) => join(HOME, f))].flatMap(real))], kept: [...new Set([AIS, APP, node, nodeReal, dirname(NOTES)])], more: known,
  }));
  if (!inWall("/usr/bin/true").ok) return "The wall round the companies' AI tools could not be put up on this Mac";
  if (inWall("/bin/ls", DATA).ok) return "The wall round the companies' AI tools does not hold on this Mac";
  if (!inWall("/bin/ps", "-axo", "pid=").ok) return "AGNTI could not see, from behind the wall, what the companies' AI tools start";
  return null;
}

/**
 * The part that runs the companies' own tools, for a plan already paid for. On a Mac, behind the system's own wall. AGNTI
 * works without it, so nothing here stops the rest; whatever goes wrong, a part that is said to be off is off.
 */
async function aiTools(m, node) {
  if (m.kind !== "mac") return { off: "Plans you already pay for can be used on a Mac only, for now. An AI with a key works here too." };
  const off = async (why) => ({ off: `${why}${await m.remove(DOOR) ? ", so that part is off" : ". That part would not stop: restart this Mac"}. An AI with a key still works.` });
  try {
    ownFolder(AIS, "where the password between AGNTI and the AI tools is kept");
    const token = join(AIS, "password");
    if (!existsSync(token)) writeFileSync(token, `${randomBytes(32).toString("hex")}\n`, { mode: 0o600, flag: "wx" });
    const broken = wallHolds(node);
    if (broken !== null) return await off(broken);
    const earlier = settings().AGNTI_AI_DOOR_URL;
    if (!await m.stop(DOOR)) return await off("The part that runs the companies' AI tools would not stop to be started again");
    let port = Number(/^http:\/\/127\.0\.0\.1:(\d+)$/.exec(earlier ?? "")?.[1] ?? DOOR_PORT);
    for (let i = 0; !await free(port); i++, port++) if (i > 20) return await off("No free port was found for the companies' AI tools");
    const { defaultFolders, doorSettings } = await import("../packages/engines/src/ai-door/run.ts");
    const mine = (process.env.PATH ?? "").split(delimiter).filter((f) => isAbsolute(f) && !f.startsWith(`${APP}/`) && !f.includes("node_modules") && !f.includes("_multishells"));
    const problem = await m.start(DOOR, {
      // It puts this wall round each tool itself. It does not stand inside it: a wall cannot be put up inside another, and the
      // checks of a project it changes need a closer one, with no network.
      args: [RUN, node, join(APP, "packages/engines/src/ai-door/main.ts")],
      folder: AIS, log: join(AIS, "ais.log"),
      env: {
        HOME, USER: process.env.USER || process.env.LOGNAME || "", PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        ...doorSettings({ port, password: token, tools: join(AIS, "tools.json"), folders: [...new Set([...defaultFolders(HOME), ...mine, dirname(realpathSync(process.execPath))])], wall: WALL, closed: [DATA] }),
      },
    });
    if (problem !== null) return await off(`The part that runs the companies' AI tools did not start (${problem})`);
    if (!await until(() => doorOpen(port), 60)) return await off(`The part that runs the companies' AI tools did not open (its log is ${join(AIS, "ais.log")})`);
    return { url: `http://127.0.0.1:${port}`, token };
  } catch (e) {
    return await off(`The part that runs the companies' AI tools could not be set up (${e.message})`);
  }
}

async function doorOpen(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/v1/tools`, { signal: AbortSignal.timeout(2000) })).status === 401; } catch { return false; }
}

const lastWords = () => { try { return readFileSync(LOG, "utf8").trimEnd().split("\n").filter((l) => l.trim() !== "" && !/^\s+at /.test(l)).slice(-8).join("\n"); } catch { return ""; } };

async function start(m, node, port, schema, due = false) {
  const problem = await m.start(LABEL, {
    args: [RUN, node, "--no-warnings=ExperimentalWarning", `--env-file=${SETTINGS}`, join(APP, "apps/server/src/main.ts")],
    folder: DATA, log: LOG, env: { HOME, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
  });
  if (problem !== null) stop(`AGNTI did not start, and is not running now: ${problem}.`);
  const answers = async () => (await health(port))?.schema === schema;
  let up = await until(answers, 60);
  // Copying and changing a large record takes longer. It is waited for as long as it is the same program that is at it.
  const at = m.pid(LABEL);
  if (!up && due && at !== null) up = await until(async () => m.pid(LABEL) !== at || await answers(), 1800) && await answers();
  if (!up) stop(`AGNTI did not answer, so it may not be running. The end of its log:\n\n${lastWords()}\n\nThe whole log is ${LOG}`);
}

/** The address to open. On this computer it is localhost and not 127.0.0.1, because a browser gives Touch ID to a name only. */
const address = (s) => (s.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).find(Boolean) ?? `http://${hostOf(s) === "127.0.0.1" ? "localhost" : inAddress(hostOf(s))}:${s.AGNTI_PORT ?? FIRST_PORT}`;

function toClipboard(text) {
  const ways = PLATFORM === "darwin" ? [["pbcopy", []]] : [["wl-copy", []], ["xclip", ["-selection", "clipboard"]]];
  // Some of these stay behind to hold the text, so what they say is not waited for.
  return ways.some(([program, args]) => spawnSync(program, args, { input: text, stdio: ["pipe", "ignore", "ignore"], timeout: 10_000 }).status === 0);
}

function signInCode() {
  if (!existsSync(CODE)) stop(`There is no sign-in code yet. Run ${ME} first.`);
  return toClipboard(readFileSync(CODE, "utf8").trim())
    ? "Your sign-in code is on the clipboard. Paste it into AGNTI's sign-in page and nowhere else."
    : `Your sign-in code is in ${CODE}. Type it into AGNTI's sign-in page and nowhere else.`;
}

/** A Mac that nobody touches goes to sleep, and AGNTI with it. */
function sayIfItSleeps() {
  if (PLATFORM !== "darwin" || !/^\s*sleep\s+[1-9]/m.test(quiet("pmset", ["-g"]).out)) return;
  say("\nThis Mac goes to sleep when nobody uses it. Then nothing runs, and your phone cannot reach AGNTI. To keep it awake, open\nSystem Settings, Energy (on a laptop: Battery, Options) and turn on \"Prevent automatic sleeping when the display is off\".");
}

function checkComputer() {
  if (process.getuid() === 0) stop("Run this as yourself, without sudo.");
  if (PLATFORM !== "darwin" && PLATFORM !== "linux") stop("AGNTI runs on a Mac or on Linux.");
  if (!quiet("npm", ["--version"]).ok) stop(`npm is not here. It comes with Node: get it from https://nodejs.org and run ${ME} again.`);
  if (PLATFORM === "darwin") {
    const there = guardedFolder(realPlace(APP), HOME);
    if (there !== null) {
      const to = asTyped(join(HOME, existsSync(join(HOME, "agnti")) ? "agnti-app" : "agnti"), HOME);
      stop(`This folder is inside ${there}, and macOS keeps programs that run in the background out of there. Nothing was changed.\nMove it into your home folder and start it there, with these two lines:\n\n   mv ${asTyped(APP, HOME)} ${to}\n   ${to}/setup`);
    }
    const kept = guardedFolder(realPlace(DATA), HOME);
    if (kept !== null) stop(`AGNTI's data folder, ${DATA}, is inside ${kept}, and macOS keeps programs that run in the background out of there. Nothing was changed.\nChoose another place, straight in your home folder, with AGNTI_DATA_DIR=<folder> ${ME}. If your record is in there already, move that folder first.`);
  }
}

/** The programs that hold the record open, where the computer can say. */
function holders(m) {
  const r = quiet("lsof", ["-t", join(DATA, "record.sqlite")]);
  return r.out.split("\n").filter((l) => /^\d+$/.test(l) && l !== m?.pid(LABEL));
}

async function setUp({ browser = true } = {}) {
  checkComputer();
  const { assertOutsideRepository } = await import("../apps/server/src/http/server.ts");
  try { assertOutsideRepository(DATA); } catch { stop(`Your record would be in ${DATA}, which is inside a code folder. Choose another with AGNTI_DATA_DIR=<folder> ${ME}`); }
  const m = manager();
  const isNew = !existsSync(join(DATA, "record.sqlite"));
  const { MIGRATIONS } = await import("../apps/server/src/record/schema.ts");
  const schema = MIGRATIONS.length;

  say(isNew ? "Setting AGNTI up on this computer." : "Bringing AGNTI up to date on this computer.");
  if (notes().data && notes().data !== DATA) say(`Your earlier record stays in ${notes().data}, and is not used from here on.`);
  say("\n1. The app");
  build();

  say("\n2. Your record");
  ownFolder(DATA, "where your record is kept");
  const before = settings();
  const wanted = process.env.AGNTI_PORT || before.AGNTI_PORT;
  let port = Number(wanted ?? FIRST_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) stop("AGNTI_PORT is not a port number.");
  const running = m !== null && m.running(LABEL);
  if (holders(m).length > 0) stop(`Another program has your record open: AGNTI started another way, or a backup. Stop it, or wait for it to end, and run ${ME} again. Nothing was changed.`);
  if (!(running && String(port) === before.AGNTI_PORT) && !await free(port, hostOf(before))) {
    if (await health(port)) stop(`AGNTI is already running in another window. Stop it there with Ctrl+C, and run ${ME} again. Nothing was changed.`);
    if (wanted !== undefined) stop(`Another program is using port ${port}, which AGNTI is set to use. Stop it, or choose another with AGNTI_PORT=<number> ${ME}. Nothing was changed.`);
    while (!await free(port, hostOf(before))) if (++port > FIRST_PORT + 20) stop("No free port was found.");
  }
  const due = await checkRecordFits(schema);
  // Without git, asking for it makes a Mac offer to install it.
  const built = existsSync(join(APP, ".git")) ? quiet("git", ["-C", APP, "rev-parse", "--short", "HEAD"]) : { ok: false };
  const release = [JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).version, ...(built.ok ? [built.out.trim()] : [])].join("-");
  save({ AGNTI_DATA_DIR: DATA, AGNTI_PORT: port, AGNTI_RELEASE: release });
  if (DATA !== USUAL || notes().data) remember({ data: DATA });
  say(`   It is kept in ${DATA}, which only you can open`);

  if (m === null) {
    say("\n3. Running it");
    say(`   This computer has no service manager for a person, so AGNTI runs here until you press Ctrl+C.\n   In another window, ${ME} code gives you the sign-in code.\n`);
    process.exitCode = spawnSync(process.execPath, ["--no-warnings=ExperimentalWarning", `--env-file=${SETTINGS}`, join(APP, "apps/server/src/main.ts")], { stdio: "inherit", cwd: DATA }).status ?? 1;
    return;
  }

  say("\n3. Keeping it running");
  const node = nodePath();
  const door = await aiTools(m, node);
  // One that somebody set up another way is left as it is.
  if (door.url) save({ AGNTI_AI_DOOR_URL: door.url, AGNTI_AI_DOOR_TOKEN_PATH: door.token });
  else if (settings().AGNTI_AI_DOOR_TOKEN_PATH === join(AIS, "password")) save({ AGNTI_AI_DOOR_URL: null, AGNTI_AI_DOOR_TOKEN_PATH: null });
  await start(m, node, port, schema, due);
  const stays = m.stays?.();
  say(`   It is running, and starts by itself when ${stays === true ? "this computer starts" : "you sign in to this computer"}`);
  if (m.kind === "mac" && isNew) say("   macOS may say that run.sh can run in the background. That is AGNTI: leave it on");
  if (stays === false) say("   It stops when you sign out. On a server, run this once, and it keeps running and starts with the computer:\n      sudo loginctl enable-linger $USER");
  if (door.off) say(`   ${door.off}`);
  if (notes().phone && notes().phonePort !== port) say(`   AGNTI is on another port now, so your phone cannot reach it. Run ${ME} phone`);

  const at = address(settings());
  say(`\nAGNTI is ready:   ${at}\n`);
  if (isNew) {
    say(signInCode());
    sayIfItSleeps();
    say(`\nThen, in AGNTI:\n   Today shows the first few things to do.\n   System, Your AIs is where you choose who answers you.\n\nTo use it from your phone:   ${ME} phone`);
  } else say(`Your sign-in code, if you need it:   ${ME} code`);
  if (browser) quiet(PLATFORM === "darwin" ? "open" : "xdg-open", [at]);
}

function update() {
  checkComputer();
  if (!existsSync(join(APP, ".git"))) stop(`This folder was not made with git, so there is nothing to get the new code from. Download AGNTI again, put it in this folder's place, and run ${ME}.`);
  const git = (...args) => quiet("git", ["-C", APP, ...args]);
  if (!git("--version").ok) stop(`git does not work on this computer.${PLATFORM === "darwin" ? ` macOS can take it out when it is updated. Put it back with xcode-select --install, wait until that has finished, and run ${ME} update again.` : ""}`);
  const changed = git("status", "--porcelain", "--untracked-files=no");
  if (!changed.ok || changed.out.trim() !== "") stop("AGNTI's own code was changed in this folder, so it is left alone. Keep or undo your changes, then run this again.");
  const old = git("rev-parse", "HEAD").out.trim();
  say("Getting the newest code.");
  const r = git("fetch", "--tags", "--force", "--quiet");
  if (!r.ok) stop(`The newest code could not be fetched: ${r.err.split("\n").at(-1)}`);
  // The newest version that was given out, where there is one. What was written since then waits for the next. One that was
  // given out to be tried first (v1.0.0-rc1) is not taken: git would put it after the real one.
  const newest = git("tag", "--list", "v[0-9]*", "--sort=-v:refname", "--merged", "@{upstream}").out.split("\n").find((t) => /^v\d+\.\d+\.\d+$/.test(t));
  if (newest && git("merge-base", "--is-ancestor", `refs/tags/${newest}`, "HEAD").ok) say(`You have the newest version, ${newest.slice(1)}.`);
  else {
    const went = git("merge", "--ff-only", "--quiet", newest ? `refs/tags/${newest}` : "@{upstream}");
    if (!went.ok) stop(`The newest code does not fit on what is in this folder: ${went.err.split("\n").at(-1)}`);
    if (newest) say(`This is version ${newest.slice(1)}.`);
  }
  // What was fetched may hold a newer ./setup, so that one goes on from here, and goes back to the old code if it cannot be built.
  process.exitCode = spawnSync(join(APP, "setup"), process.argv.slice(2).filter((w) => w !== "update"), { stdio: "inherit", env: { ...process.env, SETUP_CAME_FROM: old } }).status ?? 1;
}

/** Builds the app. After an update, code that cannot be built is not left for the next start to run. */
function build() {
  const old = process.env.SETUP_CAME_FROM ?? "";
  try { packages(); } catch (e) {
    if (!(e instanceof Stop) || !/^[0-9a-f]{40}$/.test(old)) throw e;
    const back = quiet("git", ["-C", APP, "reset", "--keep", old]).ok;
    stop(`${e.message}\n\n${back ? "The code is back to the version you had, and AGNTI was not touched." : `The code could not be put back. Do it with: git -C ${APP} reset --keep ${old}`}`);
  }
}

/** Every address but these, as the setting holds them. */
const without = (s, ...gone) => (s.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).filter((o) => o !== "" && !gone.includes(o));

async function forPhone(off) {
  checkComputer();
  const m = manager();
  const s = settings();
  const port = Number(s.AGNTI_PORT ?? FIRST_PORT);
  const { MIGRATIONS } = await import("../apps/server/src/record/schema.ts");
  const isOn = m !== null && existsSync(m.file(LABEL));
  const { phone: earlier, phonePort } = notes();
  if (off) {
    const problem = phone.close(phonePort ?? port);
    // AGNTI's own side changes whatever the other program says, so that it can be opened on this computer again.
    const left = without(s, earlier);
    if (existsSync(SETTINGS)) save({ AGNTI_ORIGINS: left.length > 0 ? left.join(",") : null, AGNTI_SECURE: left.length > 0 ? s.AGNTI_SECURE ?? null : null });
    if (problem === null) remember({ phone: undefined, phonePort: undefined });
    say(problem ?? "Your phone can no longer reach AGNTI.");
    if (isOn) {
      await start(m, nodePath(), port, MIGRATIONS.length, await checkRecordFits(MIGRATIONS.length));
      say(`On this computer it is at ${address(settings())}`);
    }
    if (problem !== null) process.exitCode = 1;
    return;
  }
  if (!isOn) stop(`AGNTI is not set up to run by itself here yet. Run ${ME} first.`);
  if (hostOf(s) !== "127.0.0.1") stop(`AGNTI is set to listen at ${s.AGNTI_HOST} only, and your phone would come in at 127.0.0.1. Take the line AGNTI_HOST out of ${SETTINGS}, run ${ME}, and then this again.`);
  // AGNTI's own address from before, when its port has changed since, is not somebody else's.
  if (phonePort !== undefined && phonePort !== port) phone.close(phonePort);
  const there = phone.look(port);
  if (there.problem) stop(there.problem);
  const origin = `https://${there.host}`;
  remember({ phone: origin, phonePort: port });
  if (there.now === "nothing") { const problem = phone.open(there, port); if (problem !== null) stop(problem); }
  save({ AGNTI_ORIGINS: [origin, ...without(s, origin, earlier)].join(","), AGNTI_SECURE: "1" });
  await start(m, nodePath(), port, MIGRATIONS.length, await checkRecordFits(MIGRATIONS.length));
  say("Asking for it the way your phone will. The first time can take a minute.");
  const answers = await until(async () => { try { return (await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(10_000) })).ok; } catch { return false; } }, Number(process.env.SETUP_TEST_WAIT_S ?? 90));
  say(`\nAGNTI is at:   ${origin}\n`);
  if (!answers) say("It did not answer from this computer yet. Try it on the phone in a few minutes.\n");
  say(`On your phone: turn ${phone.NAME} on, open that address, and sign in with your code (${ME} code).
Then use the browser's Share button, and Add to Home Screen.
Only devices in your ${phone.NAME} network can open it. If you share that network, so can the others in it, and they still need your code.
Use the same address on this computer from now on. If you had set up Touch ID in AGNTI, set it up again there.`);
  sayIfItSleeps();
}

async function look() {
  const m = manager();
  const s = settings();
  const doorAt = /:(\d+)$/.exec(s.AGNTI_AI_DOOR_URL ?? "")?.[1];
  const answer = await health(Number(s.AGNTI_PORT ?? FIRST_PORT));
  say(`AGNTI:               ${answer ? "running" : "not running"}${answer && answer.record !== "ok" ? ", and its record has a problem: run npm run doctor" : ""}`);
  say(`Address:             ${address(s)}`);
  say(`Starts by itself:    ${m !== null && existsSync(m.file(LABEL)) ? "yes" : "no"}`);
  say(`Companies' AI tools: ${doorAt !== undefined && await doorOpen(doorAt) ? "running" : "off"}`);
  say(`Your record:         ${existsSync(join(DATA, "record.sqlite")) ? `${DATA}, ${Math.ceil(statSync(join(DATA, "record.sqlite")).size / 1024)} KB` : "none yet"}`);
  say(`Settings:            ${existsSync(SETTINGS) ? SETTINGS : "none yet"}`);
}

async function off() {
  const m = manager();
  if (m === null) stop("Nothing runs in the background here. Stop AGNTI in its own window with Ctrl+C.");
  for (const label of [LABEL, DOOR]) if (!await m.remove(label)) stop("It would not stop.");
  say(`AGNTI is off, and does not start by itself. Your record and settings are still in ${DATA}. Start it again with ${ME}`);
  if (notes().phone) say(`The address for your phone still leads to this computer. To take it away: ${ME} phone off`);
}

const words = process.argv.slice(2).filter((w) => w !== "--no-open");
const browser = !process.argv.includes("--no-open");
try {
  const [what = "", more, ...rest] = words;
  if (rest.length > 0 || (more !== undefined && !(what === "phone" && more === "off"))) { console.error(HELP); process.exitCode = 2; }
  else if (what === "") await setUp({ browser });
  else if (what === "update") update();
  else if (what === "code") say(signInCode());
  else if (what === "phone") await forPhone(more === "off");
  else if (what === "look") await look();
  else if (what === "off") await off();
  else if (what === "help" || what === "--help" || what === "-h") say(HELP);
  else { console.error(HELP); process.exitCode = 2; }
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  console.error(`\n${e.message}`);
  process.exitCode = 1;
}
