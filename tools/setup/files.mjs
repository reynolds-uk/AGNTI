// The files ./setup writes, as text: the settings, the two services and the wall round the AI tools. Nothing here
// changes the disk.
import { realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const NAME = /^[A-Z][A-Z0-9_]*$/;

/** One value as Node's own reader of settings files (`--env-file`) reads it back. */
export function settingLine(name, value) {
  const text = String(value);
  if (!NAME.test(name)) throw new Error(`${name} is not a setting's name`);
  if (/[\r\n\0]/.test(text)) throw new Error(`${name} cannot hold a line break`);
  if (/^[A-Za-z0-9_./:@,+-]*$/.test(text)) return `${name}=${text}`;
  const quote = ['"', "'", "`"].find((q) => !text.includes(q) && !(q === '"' && text.includes("\\")));
  if (quote === undefined) throw new Error(`${name} holds every kind of quote mark, so it cannot be written down`);
  return `${name}=${quote}${text}${quote}`;
}

const nameOf = (line) => /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line)?.[1] ?? null;

/** Changes the settings named and leaves every other line as it is. A value of null takes the setting out. */
export function changeSettings(text, changes) {
  const left = new Map(Object.entries(changes));
  const out = [];
  for (const line of text === "" ? [] : text.replace(/\n$/, "").split("\n")) {
    const name = nameOf(line);
    if (name === null || !Object.hasOwn(changes, name)) { out.push(line); continue; }
    // A setting written twice is written once from here: the first place is kept.
    if (left.has(name) && left.get(name) !== null) out.push(settingLine(name, left.get(name)));
    left.delete(name);
  }
  for (const [name, value] of left) if (value !== null) out.push(settingLine(name, value));
  return `${out.join("\n")}\n`;
}

export const SETTINGS_HEAD = `# AGNTI's settings on this computer. Change a line, then run ./setup in AGNTI's folder.
# Every setting is explained in deploy/record/record.env.example.
`;

const xml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A service file for a Mac: started when you sign in, and again if it stops. */
export function launchAgent({ label, args, folder, env, log }) {
  const words = (list) => list.map((a) => `    <string>${xml(a)}</string>`).join("\n");
  const pairs = Object.entries(env).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key><array>
${words(args)}
  </array>
  <key>WorkingDirectory</key><string>${xml(folder)}</string>
  <key>EnvironmentVariables</key><dict>
${pairs}
  </dict>
  <key>Umask</key><integer>63</integer>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}

// In a service file for Linux a % and a $ mean something, and a \ and a " end or change the word.
const word = (text) => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`;

/** A service file for Linux, for the person's own service manager. */
export function systemdUnit({ args, folder, env, log }) {
  return `[Unit]
Description=AGNTI

[Service]
ExecStart=${args.map(word).join(" ")}
WorkingDirectory=${folder.replace(/%/g, "%%")}
${Object.entries(env).map(([k, v]) => `Environment=${word(`${k}=${v}`).replace(/\$\$/g, "$")}`).join("\n")}
UMask=0077
StandardOutput=append:${log.replace(/%/g, "%%")}
StandardError=append:${log.replace(/%/g, "%%")}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
}

/** Folders of a person's own that no AI tool has any business in, beside AGNTI's record. */
export const PRIVATE_FOLDERS = [
  "Documents", "Desktop", "Downloads", "Pictures", "Movies", "Music", ".ssh", ".gnupg", ".aws", ".kube",
  "Library/Mail", "Library/Messages", "Library/Safari", "Library/Calendars", "Library/Mobile Documents", "Library/CloudStorage",
];
/** Places from which a program could have itself started again, outside the wall. */
export const STARTING_PLACES = ["Library/LaunchAgents", ".zshrc", ".zprofile", ".zshenv", ".zlogin", ".bashrc", ".bash_profile", ".profile", ".config/fish"];

/** Programs that ask the system to start something else, which would then stand outside the wall. */
export const STARTERS = ["/bin/launchctl", "/usr/bin/open", "/usr/bin/osascript", "/usr/bin/at", "/usr/bin/crontab"];
/**
 * Rules whose names differ between versions of macOS. One that a Mac does not know would make the whole wall void, so
 * each is tried on its own first and left out where it is not known.
 */
export const MAYBE_RULES = ["(deny job-creation)", "(deny appleevent-send)", "(deny lsopen)"];

/**
 * The wall round the AI tools on a Mac, for the system's own sandbox. The companies' tools run as the person who set
 * AGNTI up, so that a sign-in made in Terminal is found; this keeps them out of the record and of private folders.
 * The last rule that fits wins. `closed` may not be read or changed, `kept` may be read and not changed.
 */
export function toolWall({ home, closed, kept, more = [] }) {
  const quoted = (p) => {
    if (/[\r\n\0]/.test(p)) throw new Error("a folder's name holds a line break");
    return `"${p.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  };
  const under = (paths) => paths.map((p) => `  (subpath ${quoted(p)})`).join("\n");
  const all = [...closed, ...PRIVATE_FOLDERS.map((p) => `${home}/${p}`)];
  const still = [...kept, ...STARTING_PLACES.map((p) => `${home}/${p}`)];
  // A rule is about a path. A folder above a closed one could be given another name, and the rule would then fit nothing.
  const above = new Set();
  for (const p of [...all, ...still]) {
    for (let up = p.slice(0, p.lastIndexOf("/")); up.startsWith(`${home}/`); up = up.slice(0, up.lastIndexOf("/"))) above.add(up);
  }
  return `(version 1)
(allow default)
; how AGNTI finds what a tool started, to stop it: this one program may not run inside a wall
(allow process-exec (literal "/bin/ps") (with no-sandbox))
; AGNTI's record, its sign-in code, its keys and the copies of it, and what is private and nothing to do with a question
(deny file-read* file-write*
${under(all)})
; this wall, AGNTI's own code, and the places that start programs
(deny file-write*
${under(still)})
(deny file-write-unlink
${[...above].map((p) => `  (literal ${quoted(p)})`).join("\n")})
; programs that have the system start something else
(deny process-exec
${STARTERS.map((p) => `  (literal ${quoted(p)})`).join("\n")})
${more.join("\n")}
`;
}

/** Folders macOS keeps background programs out of. AGNTI would start from Terminal there and then never again. */
export const GUARDED = ["Documents", "Desktop", "Downloads", "Library/Mobile Documents", "Library/CloudStorage"];
export function guardedFolder(folder, home) {
  if (folder.startsWith("/Volumes/")) return "/Volumes";
  return GUARDED.map((g) => `${home}/${g}`).find((g) => folder === g || folder.startsWith(`${g}/`)) ?? null;
}

/** Where a folder really is, also one that is not there yet: past every link, and with the capitals the disk has, which a Mac lets a person leave out. */
export function realPlace(path) {
  for (let up = path; ; up = dirname(up)) {
    try { return join(realpathSync.native(up), relative(up, path)); } catch { if (up === dirname(up)) return path; }
  }
}

/** A program's place as a person would type it in Terminal, from any folder. */
export function asTyped(path, home) {
  const short = path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
  return /^[A-Za-z0-9_./~@+-]+$/.test(short) ? short : `'${path.replace(/'/g, "'\\''")}'`;
}
