// Starts the AI door.   node packages/engines/src/ai-door/main.ts
//   AGNTI_AI_DOOR_TOKEN_PATH   the file with the door's password (owner-only)
//   AGNTI_AI_DOOR_PORT         default 4910
//   AGNTI_AI_DOOR_TOOLS        optional: a file naming further tools
//   AGNTI_AI_DOOR_FOLDERS      optional: folders to look for programs in, first match wins
//   AGNTI_AI_DOOR_WALL         optional: a file with the wall to put round each tool, for the Mac's own sandbox
//   AGNTI_AI_DOOR_CLOSED       optional: folders that nothing it starts may open
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute } from "node:path";
import { startDoor } from "./door.ts";
import { clearLeftovers, defaultFolders } from "./run.ts";
import { keysFolder } from "./keys.ts";
import { TOOLS, extraTools } from "./tools.ts";
import { answering, closerPrograms, macWalls } from "./walls.ts";

function fail(words: string): never { console.error(words); process.exit(1); }

const path = process.env.AGNTI_AI_DOOR_TOKEN_PATH ?? "";
if (!isAbsolute(path)) fail("Set AGNTI_AI_DOOR_TOKEN_PATH to the door's password file.");
let token = "";
try {
  const info = lstatSync(path);
  if (!info.isFile() || (info.mode & 0o077) !== 0) fail("The door's password file must be a plain file only its owner can read.");
  token = readFileSync(path, "utf8").trim();
} catch { fail("The door's password file cannot be read."); }
const port = Number(process.env.AGNTI_AI_DOOR_PORT ?? "4910");
if (!Number.isInteger(port) || port < 1 || port > 65_535) fail("AGNTI_AI_DOOR_PORT must be a port number.");
const listed = (process.env.AGNTI_AI_DOOR_FOLDERS ?? "").split(delimiter).filter((f) => isAbsolute(f));
const folders = listed.length > 0 ? listed : defaultFolders();
const wall = process.env.AGNTI_AI_DOOR_WALL ?? "";
if (wall !== "" && !isAbsolute(wall)) fail("AGNTI_AI_DOOR_WALL must be the full name of a file.");
const keys = keysFolder();
// No tool, and nothing that a tool or a project starts, may open the password or a key.
const closed = [path, keys, ...(process.env.AGNTI_AI_DOOR_CLOSED ?? "").split(delimiter).filter((f) => isAbsolute(f))];
const extra = extraTools(process.env.AGNTI_AI_DOOR_TOOLS ?? null);
for (const words of extra.problems) console.error(words);
const stamp = (): string => new Date().toISOString();
clearLeftovers();
const node = realpathSync(process.execPath);
const listener = await answering();
const built = macWalls({ closed, programs: [...folders, basename(dirname(node)) === "bin" ? dirname(node) : node], answers: listener.port });
listener.server.close();
const door = await startDoor({
  token, port, tools: [...TOOLS, ...extra.tools], folders,
  wall: wall === "" ? [] : ["/usr/bin/sandbox-exec", "-f", wall],
  walls: built.walls, wallsNot: built.why, programs: closerPrograms(node), closed: [path, ...closed],
  keys,
  log: (line) => console.log(`${stamp()} ${line}`),
}).catch(() => fail(`The door could not open on port ${port}. Something else may be using it.`));
console.log(`${stamp()} the AI door is open on 127.0.0.1:${door.port}`);
console.log(`${stamp()} ${built.why === null ? "projects can be built here" : `nothing can be built here: ${built.why}`}`);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => { void door.close().then(() => process.exit(0)); });
