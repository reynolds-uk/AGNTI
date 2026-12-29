// Starts the AI door.   node packages/engines/src/ai-door/main.ts
//   AGNTI_AI_DOOR_TOKEN_PATH   the file with the door's password (owner-only)
//   AGNTI_AI_DOOR_PORT         default 4910
//   AGNTI_AI_DOOR_TOOLS        optional: a file naming further tools
//   AGNTI_AI_DOOR_FOLDERS      optional: folders to look for programs in, first match wins
import { lstatSync, readFileSync } from "node:fs";
import { delimiter, isAbsolute } from "node:path";
import { startDoor } from "./door.ts";
import { clearLeftovers, defaultFolders } from "./run.ts";
import { TOOLS, extraTools } from "./tools.ts";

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
const folders = (process.env.AGNTI_AI_DOOR_FOLDERS ?? "").split(delimiter).filter((f) => isAbsolute(f));
const extra = extraTools(process.env.AGNTI_AI_DOOR_TOOLS ?? null);
for (const words of extra.problems) console.error(words);
const stamp = (): string => new Date().toISOString();
clearLeftovers();
const door = await startDoor({
  token, port, tools: [...TOOLS, ...extra.tools], folders: folders.length > 0 ? folders : defaultFolders(),
  log: (line) => console.log(`${stamp()} ${line}`),
}).catch(() => fail(`The door could not open on port ${port}. Something else may be using it.`));
console.log(`${stamp()} the AI door is open on 127.0.0.1:${door.port}`);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => { void door.close().then(() => process.exit(0)); });
