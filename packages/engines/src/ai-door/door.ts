// The AI door: a small server on this computer only, that lets AGNTI ask a company's own tool a question.
// It runs apart from the record: behind the system's own wall on a Mac, as ./setup has it, or as a user of its own. It keeps no question
// and no answer, and logs neither. A tool that takes a picture as a file finds it in a folder of its own, which goes with the run.
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { Family, PASTED, ask, findProgram, modelsHere, planModels, readSignInCode, readSignInPage, shortRun, signedIn, toolEnv } from "./run.ts";
import { KEY, PlanKeys } from "./keys.ts";
import { install } from "./install.ts";
import { ModelProgram } from "./model-program.ts";
import type { ModelProgramParts } from "./model-program.ts";
import { ROUTES, askRoutes, routesFolders, routesHere } from "./routes.ts";
import type { RoutesSaid } from "./routes.ts";
import { plain, saidBy } from "./readers.ts";
import type { DoorPicture } from "./run.ts";
import { MIN_PASSWORD, callProof, doorProof, isNonce, newNonce, same } from "./proof.ts";
import type { SignInCode } from "./run.ts";
import { listsModels, majorOf, onItsOwn, unknownSwitch, withoutSwitches } from "./tools.ts";
import type { ToolSpec } from "./tools.ts";
import { build } from "./build.ts";
import { readCode } from "./read-code.ts";
import { tryCloser } from "./walls.ts";
import type { Walls } from "./walls.ts";
import { realpathSync, statSync } from "node:fs";
import { MAX_CHANGE_CHARS, readChecks, readFiles } from "../../../shared/src/change-rules.ts";

// A question with its files in any language, and six pictures.
const MAX_BODY = 10 * 1024 * 1024;
/** A project's code, packed, as letters. */
const MAX_BUILD_BODY = 90 * 1024 * 1024;
const ALIVE_MS = 15_000;
const MAX_PICTURES = 6;
const PICTURES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Three that the owner asked, and one of a standing job. */
const MAX_ASKS = 4;
/** Changes that are made side by side, each in a folder and behind walls of its own. How many are asked for is for AGNTI to say. */
const MAX_BUILDS = 3;
const BUILD_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SIGN_IN_MS = 15 * 60_000;
/** How long a tool has to take the pasted code. */
const TAKE_MS = 45_000;
const STATUS_KEEP_MS = 20_000;
/** How long the list may go by what a tool last said. */
const LIST_KEEP_MS = 60 * 60_000;
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/;

export interface DoorTool {
  id: string; name: string; company: string; installed: boolean; signedIn: boolean | null;
  billed: "plan" | "use" | null; plan: string | null; models: string[]; needsModel: boolean; page: string | null; note: string | null;
  /** Whether it can change the code of a project here, and if not, why. */
  builds: boolean; buildsNot: string | null;
  /** It uses models on this computer, and only builds. */
  here: boolean;
  signIn: DoorSignIn;
  /** Whether it can be signed out from here. */
  signsOut: boolean;
  /** Where its company's installer is, when the door can run it; whether that is going on; and what went wrong last time. */
  installer: string | null; installing: boolean; installWrong: string | null;
}
export type DoorSignIn = { how: "none" } | { how: "code" } | { how: "paste"; command: string } | { how: "key"; page: string; command: string; first: string } | { how: "command"; command: string };

export interface DoorOptions {
  token: string; tools: readonly ToolSpec[]; folders: string[]; port?: number; log?: (line: string) => void;
  /** Words put before every tool that answers a question: a wall round it, where the door runs as a person. */
  wall?: string[];
  /** The walls for building. Without them nothing is built. */
  walls?: Walls | null;
  /** Why there are none. */
  wallsNot?: string | null;
  /** Folders of programs that a tool's commands may read, and files and folders that they may not. */
  programs?: string[]; closed?: string[];
  /** Where the keys of plans are kept. Without it none is taken. */
  keys?: string;
  /** Stands in for Routes in a test. */
  routes?: typeof askRoutes;
  /** Stands in for the company's installer in a test. */
  installs?: typeof install;
  /** What stands in for parts of getting and opening the program that runs models here. */
  models?: Partial<ModelProgramParts>;
}

/** A sign-in that is going on. `ended` says how the tool ended, and its last words. */
interface Signing { id: string; family: Family; child: ChildProcess; shown: Promise<SignInShown | null>; ended: Promise<{ ok: boolean; said: string | null }>; pasted: boolean }
/** What the owner is shown: the page, and the code to put in there, or null where the page gives one to bring back. */
type SignInShown = { url: string; code: string | null };

/** A challenge is good for one call, soon after it was given. */
const CHALLENGE_MS = 30_000;
const MAX_CHALLENGES = 200;

async function readText(req: IncomingMessage, most: number): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > most) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function readBody(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text || "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export function startDoor(o: DoorOptions): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
  if (o.token.length < MIN_PASSWORD) throw new Error("the door's password is too short");
  const challenges = new Map<string, number>();
  const fresh = (c: string): boolean => {
    const at = challenges.get(c);
    challenges.delete(c);
    return at !== undefined && Date.now() - at < CHALLENGE_MS;
  };
  const log = o.log ?? (() => {});
  const seen = new Map<string, { at: number; tool: DoorTool }>();
  const running = new Set<AbortController>();
  /** What is being built, by the name that whoever asked gave it. `pause` asks it to rest, and give back what there is. */
  const builds = new Map<string, { control: AbortController; pause: AbortController }>();
  const wall = o.wall ?? [];
  const programs = o.programs ?? [];
  // A tool with a wall of its own cannot stand inside another one, so where every tool must, it does not build.
  const cannotBuild = (tool: ToolSpec): string | null => (tool.build === undefined ? "it does not build"
    : o.walls === undefined || o.walls === null ? o.wallsNot ?? "there is no wall to keep it in"
    : tool.build.wall === "alone" && o.walls.alone === undefined ? o.walls.aloneNot ?? "there is no wall that keeps it on this computer"
    : tool.build.wall === "own" && wall.length > 0 ? (closer.get(tool.id) ?? { why: "its own wall has not been tried yet" }).why : null);
  /** Where the door runs as a person, whether the closer wall of a tool held when it was tried, for the program as it is now. */
  const closer = new Map<string, { of: string; why: string | null }>();
  /** Ends what looks at the tools when the door is closed. */
  const ending = new AbortController();
  const modelProgram = new ModelProgram({ folders: o.folders, wall, signal: ending.signal, log, ...(o.installs === undefined ? {} : { installs: o.installs }), ...o.models });
  const trying = new Map<string, Promise<void>>();
  /** One trial at a time: a second one waits for the first and is told the same. */
  const tried = (tool: ToolSpec, program: string, again = false): Promise<void> => {
    const now = trying.get(tool.id) ?? tryIt(tool, program, again).finally(() => { trying.delete(tool.id); });
    trying.set(tool.id, now);
    return now;
  };
  const tryIt = async (tool: ToolSpec, program: string, again: boolean): Promise<void> => {
    if (tool.build?.wall !== "own" || wall.length === 0 || o.walls === undefined || o.walls === null) return;
    let of = "";
    try { const real = realpathSync(program), i = statSync(real); of = `${real}:${i.size}:${i.mtimeMs}`; } catch { /* tried again next time */ }
    // Only a wall that held is remembered. One that did not may have been a computer that was too busy.
    const kept = closer.get(tool.id);
    if (!again && of !== "" && kept?.of === of && kept.why === null) return;
    const why = await tryCloser(tool, program, o.folders, programs, o.closed ?? [], undefined, undefined, ending.signal).catch(() => "its own wall could not be tried");
    closer.set(tool.id, { of, why });
    log(`${tool.id}'s own wall: ${why ?? "it holds"}`);
  };
  // Known from the moment it is started, so that it can always be stopped.
  let signing: Signing | null = null;
  const keys = o.keys === undefined ? null : new PlanKeys(o.keys);
  const installing = new Map<string, AbortController>();
  const installWrong = new Map<string, string>();
  /** A tool as it is started: with its key, where it is signed in with one. */
  const byId = (id: unknown): ToolSpec | undefined => { const t = o.tools.find((x) => x.id === id), given = t === undefined ? undefined : keys?.given(t) ?? t, less = given && lacking.get(given.id); const as = given !== undefined && less !== undefined ? withoutSwitches(given, less) : given; return as !== undefined && own.get(as.id)?.is === true ? onItsOwn(as) : as; };
  /** For a tool that may work through a server it leaves running, whether the program that is here now does. */
  const own = new Map<string, { of: string; is: boolean }>();
  /** Looked at before the tool is started for anything else. One that can't say its version is taken for a new one: it then answers nothing, and that is better than answering by other rules. */
  const settled = async (id: string): Promise<ToolSpec> => {
    const tool = byId(id)!, program = tool.ownServer === undefined ? null : findProgram(tool, o.folders);
    if (tool.ownServer === undefined || program === null) return tool;
    let of = program;
    try { const real = realpathSync(program), i = statSync(real); of = `${real}:${i.size}:${i.mtimeMs}`; } catch { /* asked again next time */ }
    if (own.get(id)?.of !== of) {
      const said = await shortRun(tool, program, ["--version"], o.folders, { wall, signal: ending.signal }).catch(() => ({ ok: false, output: "" }));
      const major = majorOf(said.output);
      own.set(id, { of, is: major === null || major >= tool.ownServer.from });
    }
    return byId(id)!;
  };
  /** The switches that the programs on this computer said they do not know. Learnt again after a start. */
  const lacking = new Map<string, Set<string>>();
  const learnt = (tool: ToolSpec, said: string | undefined): boolean => {
    const name = unknownSwitch(tool, said);
    if (name === null || lacking.get(tool.id)?.has(name) === true) return false;
    lacking.set(tool.id, new Set([...(lacking.get(tool.id) ?? []), name]));
    log(`${tool.id} does not know the switch ${name}, and is started without it`);
    return true;
  };
  const send = (res: ServerResponse, status: number, body: unknown): void => {
    if (res.headersSent) return;
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  };

  const look = async (asked: ToolSpec): Promise<DoorTool> => {
    const tool = await settled(asked.id);
    const kept = seen.get(tool.id);
    if (kept?.tool.installed && Date.now() - kept.at < STATUS_KEEP_MS) return kept.tool;
    const program = findProgram(tool, o.folders);
    // One tool that will not start is one tool that cannot say; it does not take the others with it.
    const s = program === null ? { signedIn: false, billed: null, plan: null }
      : await signedIn(tool, program, o.folders, { wall, signal: ending.signal }).catch(() => ({ signedIn: null, billed: null, plan: null }));
    const offered = program === null || !listsModels(tool) || s.signedIn === false ? [] : tool.here !== undefined ? await modelsHere(tool.here.port, ending.signal) : await planModels(tool, program, o.folders, { wall, signal: ending.signal }).catch(() => []);
    if (tool.here !== undefined ? program !== null : tool.planOnly !== undefined && offered.length > 0) s.signedIn = true;
    // The list does not wait for this. Until it is known, the tool does not build.
    if (program !== null && s.signedIn !== false) void tried(tool, program).catch(() => {});
    const found: DoorTool = {
      id: tool.id, name: tool.name, company: tool.company, installed: program !== null, ...s, models: listsModels(tool) ? offered : [...tool.models], needsModel: listsModels(tool), here: tool.here !== undefined, page: tool.page, note: tool.note, builds: cannotBuild(tool) === null, buildsNot: cannotBuild(tool),
      signIn: signInOf(tool), signsOut: tool.signOut !== undefined || (keys?.read(tool) ?? null) !== null,
      installer: null, installing: false, installWrong: null,
    };
    seen.set(tool.id, { at: Date.now(), tool: found });
    return found;
  };

  const signInOf = (tool: ToolSpec): DoorSignIn => {
    const how = tool.signIn;
    if (how.how === "code" || how.how === "none") return { how: how.how };
    if (how.how === "paste") return { how: "paste", command: how.command };
    return how.how === "key" && keys !== null ? { how: "key", page: how.page, command: how.command, first: how.first } : { how: "command", command: how.command };
  };

  /** Whether it can build is known a little later than the rest. */
  const lookingBehind = new Set<string>();
  /** For the list: a tool that was signed in a while ago is shown so at once, and is asked again behind it. Each start of its program takes a second or more. */
  const listed = (tool: ToolSpec): Promise<DoorTool> => {
    const kept = seen.get(tool.id);
    if (kept === undefined || !kept.tool.installed || kept.tool.signedIn !== true || Date.now() - kept.at > LIST_KEEP_MS || findProgram(tool, o.folders) === null) return look(tool);
    if (Date.now() - kept.at >= STATUS_KEEP_MS && !lookingBehind.has(tool.id)) {
      lookingBehind.add(tool.id);
      void look(tool).catch(() => {}).finally(() => { lookingBehind.delete(tool.id); });
    }
    return Promise.resolve(kept.tool);
  };
  const asItIs = (t: DoorTool): DoorTool => {
    const spec = byId(t.id)!;
    return { ...t, builds: cannotBuild(spec) === null, buildsNot: cannotBuild(spec), installer: spec.install?.from ?? null, installing: installing.has(t.id), installWrong: t.installed ? null : installWrong.get(t.id) ?? null };
  };

  const askRoute = async (body: Record<string, unknown> | null, res: ServerResponse): Promise<void> => {
    if (body === null) { send(res, 400, { error: "the question could not be read" }); return; }
    const named = byId(body.tool);
    if (!named) { send(res, 404, { error: "no such tool" }); return; }
    const tool = await settled(named.id);
    if (tool.here !== undefined) { send(res, 409, { error: "it only builds" }); return; }
    const model = body.model === null || body.model === undefined ? null : body.model;
    if (model !== null && (typeof model !== "string" || !MODEL_NAME.test(model))) { send(res, 400, { error: "that model name cannot be used" }); return; }
    if (typeof body.system !== "string" || typeof body.prompt !== "string" || body.prompt.trim() === "" || body.system.length > 8_000) {
      send(res, 400, { error: "a question is needed" });
      return;
    }
    const pictures = body.pictures === undefined ? [] : body.pictures;
    if (!Array.isArray(pictures) || pictures.length > MAX_PICTURES || !pictures.every((p: unknown): p is DoorPicture => typeof p === "object" && p !== null
      && PICTURES.has(String((p as DoorPicture).type)) && typeof (p as DoorPicture).data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test((p as DoorPicture).data))) {
      send(res, 400, { error: "a picture could not be read" });
      return;
    }
    if (pictures.length > 0 && tool.pictures === null) { send(res, 409, { error: "it takes no pictures" }); return; }
    if (body.web !== undefined && typeof body.web !== "boolean") { send(res, 400, { error: "web must be yes or no" }); return; }
    const web = body.web === true;
    if (web && tool.web !== true) { send(res, 409, { error: "it cannot look at the web from here" }); return; }
    res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    const line = (value: unknown): void => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
    const program = findProgram(tool, o.folders);
    if (program === null) { line({ error: "not-installed" }); res.end(); return; }
    if (running.size >= MAX_ASKS) { line({ error: "busy" }); res.end(); return; }
    const control = new AbortController();
    running.add(control);
    const gone = (): void => { if (!res.writableEnded) control.abort(); };
    res.on("close", gone);
    // Looking on the web can take minutes without a word, and a line that is silent for so long is given up at the other end.
    const alive = setInterval(() => line({ alive: true }), ALIVE_MS);
    try {
      if (listsModels(tool)) {
        // Asked without a sign-in, or without a model of the plan, this tool would hand the question to a free model.
        if ((await look(tool)).signedIn !== true) seen.delete(tool.id);
        const now = await look(tool);
        const why = now.signedIn !== true ? "signed-out" : model === null || !now.models.includes(model) ? "needs-model" : null;
        if (why !== null) { seen.delete(tool.id); line({ error: why }); log(`asked ${tool.id}: ${why}`); res.end(); return; }
      }
      const { system, prompt } = body as { system: string; prompt: string };
      const once = (as: ToolSpec) => ask({
        tool: as, program, folders: o.folders, model, system, prompt, pictures, web, wall,
        onPiece: (text) => line({ piece: text }), onTook: (took) => line({ took }), signal: control.signal,
      });
      let result = await once(tool);
      for (let i = 0; i < (tool.mayLack?.length ?? 0) && !result.ok && learnt(tool, result.said); i++) result = await once(byId(tool.id)!);
      if (result.ok) line({ done: true });
      else {
        // A tool that has just said it is signed out is asked again at once, not after the kept answer goes stale.
        if (result.why === "signed-out") seen.delete(tool.id);
        line({ error: result.why, ...(result.said === undefined ? {} : { said: result.said }) });
      }
      log(`asked ${tool.id}: ${result.ok ? "answered" : result.why}${!result.ok && result.why === "used-a-tool" && result.said !== undefined ? ` (${result.said})` : ""}`);
      res.end();
    } finally {
      clearInterval(alive);
      running.delete(control);
      res.off("close", gone);
    }
  };

  const buildRoute = async (body: Record<string, unknown> | null, res: ServerResponse): Promise<void> => {
    const named = byId(body?.tool), tool = named === undefined ? undefined : await settled(named.id);
    if (body === null || !tool) { send(res, tool || body === null ? 400 : 404, { error: "no such tool" }); return; }
    const model = body.model ?? null;
    const checks = body.checks === null ? null : readChecks(body.checks);
    const start = readFiles(body.start);
    const words = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v.length <= 20_000;
    if ((model !== null && (typeof model !== "string" || !MODEL_NAME.test(model))) || typeof checks === "string" || start === null || !words(body.ask) || (body.earlier !== null && !words(body.earlier))
      || (body.begun !== undefined && typeof body.begun !== "boolean") || (body.id !== undefined && (typeof body.id !== "string" || !BUILD_ID.test(body.id))) || typeof body.code !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.code) || start.reduce((n, f) => n + (f.text?.length ?? 0), 0) > MAX_CHANGE_CHARS) {
      send(res, 400, { error: "that could not be read" });
      return;
    }
    if (cannotBuild(tool) !== null) { send(res, 409, { error: "it cannot build here" }); return; }
    res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    const line = (value: unknown): void => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
    // Without a name it is the only one, as it was before several could be built.
    const id = typeof body.id === "string" ? body.id : "";
    if (builds.size >= MAX_BUILDS || builds.has(id) || builds.has("")) { line({ error: "busy" }); res.end(); return; }
    const control = new AbortController();
    const pause = new AbortController();
    builds.set(id, { control, pause });
    const gone = (): void => { if (!res.writableEnded) control.abort(); };
    res.on("close", gone);
    const alive = setInterval(() => line({ alive: true }), ALIVE_MS);
    try {
      const program = findProgram(tool, o.folders);
      if (program === null) { line({ error: "not-installed" }); return; }
      if (listsModels(tool)) {
        const now = await look(tool);
        const why = now.signedIn !== true ? "signed-out" : model === null || !now.models.includes(model) ? "needs-model" : null;
        if (why !== null) { seen.delete(tool.id); line({ error: why }); return; }
      }
      // What starts the program can stay the same while the program changes, and so can an organisation's settings. So it is tried each time.
      await tried(tool, program, true);
      if (cannotBuild(tool) !== null) { seen.delete(tool.id); line({ error: "cannot-build" }); return; }
      const end = await build({
        ...(tool.build!.wall === "own" && wall.length > 0 ? { closer: programs } : {}),
        tool, program, folders: o.folders, model, walls: o.walls!, ask: body.ask, earlier: body.earlier, code: Buffer.from(body.code, "base64"), start, checks,
        onStep: (step, round) => line({ step, round }), onTool: () => line({ did: true }), onTook: (took) => line({ took }), signal: control.signal, pause: pause.signal, begun: body.begun === true,
      });
      if (!end.ok && end.why === "signed-out") seen.delete(tool.id);
      if (!end.ok) learnt(tool, end.said);
      line(end.ok ? { done: end.done } : { error: end.why, ...(end.said === undefined ? {} : { said: end.said }) });
      log(`built with ${tool.id}: ${end.ok ? `${end.done.rounds} rounds` : end.why}`);
    } finally {
      clearInterval(alive);
      builds.delete(id);
      res.off("close", gone);
      res.end();
    }
  };

  /** A question about a project's code: the same program and walls as for a change, and an answer in words. */
  const readRoute = async (body: Record<string, unknown> | null, res: ServerResponse): Promise<void> => {
    const named = byId(body?.tool), tool = named === undefined ? undefined : await settled(named.id);
    if (body === null || !tool) { send(res, body === null ? 400 : 404, { error: "no such tool" }); return; }
    const model = body.model ?? null;
    if ((model !== null && (typeof model !== "string" || !MODEL_NAME.test(model))) || typeof body.system !== "string" || body.system.length > 8_000 || typeof body.prompt !== "string" || body.prompt.trim() === "" || body.prompt.length > MAX_BODY / 4
      || typeof body.code !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.code)) { send(res, 400, { error: "that could not be read" }); return; }
    const { system, prompt, code } = body as { system: string; prompt: string; code: string };
    res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    const line = (value: unknown): void => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
    if (running.size >= MAX_ASKS) { line({ error: "busy" }); res.end(); return; }
    const control = new AbortController();
    running.add(control);
    const gone = (): void => { if (!res.writableEnded) control.abort(); };
    res.on("close", gone);
    const alive = setInterval(() => line({ alive: true }), ALIVE_MS);
    try {
      const program = findProgram(tool, o.folders);
      if (program === null) { line({ error: "not-installed" }); return; }
      if (listsModels(tool)) {
        const now = await look(tool);
        const why = now.signedIn !== true ? "signed-out" : model === null || !now.models.includes(model) ? "needs-model" : null;
        if (why !== null) { seen.delete(tool.id); line({ error: why }); return; }
      }
      // What starts the program can stay the same while the program changes, so its own wall is tried each time.
      await tried(tool, program, true);
      if (cannotBuild(tool) !== null || tool.here !== undefined) { line({ error: "cannot-read-code" }); return; }
      const end = await readCode({
        ...(tool.build!.wall === "own" && wall.length > 0 ? { closer: programs } : {}),
        tool, program, folders: o.folders, model, walls: o.walls!, system, prompt, code: Buffer.from(code, "base64"),
        onPiece: (text) => line({ piece: text }), onTool: () => line({ did: true }), onTook: (took) => line({ took }), signal: control.signal,
      });
      if (!end.ok && end.why === "signed-out") seen.delete(tool.id);
      if (!end.ok) learnt(tool, end.said);
      line(end.ok ? { done: true } : { error: end.why, ...(end.said === undefined ? {} : { said: end.said }) });
      log(`asked ${tool.id} about code: ${end.ok ? "answered" : end.why}`);
    } finally {
      clearInterval(alive);
      running.delete(control);
      res.off("close", gone);
      res.end();
    }
  };

  const endSigning = (): void => { const s = signing; signing = null; s?.family.stop(); };

  const beginSigning = (tool: ToolSpec, program: string, how: Extract<ToolSpec["signIn"], { how: "code" | "paste" }>): Signing => {
    const tmp = tmpdir();
    const [first, ...rest] = [...wall, program, ...how.argv];
    const child: ChildProcess = spawn(first!, rest, { cwd: tmp, env: { ...toolEnv(tool, o.folders, tmp), ...(how.how === "paste" ? how.env : {}) }, stdio: [how.how === "paste" ? "pipe" : "ignore", "pipe", "pipe"], detached: true });
    child.stdin?.on("error", () => { /* it ended before it read the code; its end says so */ });
    const family = new Family(child);
    let output = "";
    let finish: (e: { ok: boolean; said: string | null }) => void = () => {};
    const ended = new Promise<{ ok: boolean; said: string | null }>((resolve) => { finish = resolve; });
    const shown = new Promise<SignInShown | null>((resolve) => {
      const wait = setTimeout(() => over(false), 20_000);
      const limit = setTimeout(() => over(false), SIGN_IN_MS);
      let told = false;
      const tell = (code: SignInShown | null): void => { if (told) return; told = true; clearTimeout(wait); resolve(code); };
      function over(ok: boolean): void {
        clearTimeout(limit);
        family.stop();
        tell(null);
        if (signing?.family === family) signing = null;
        seen.delete(tool.id);
        // Its last line, without the question it was waiting at and without the address, which holds this sign-in.
        const last = plain(output).split("\n").map((l) => l.replace(/^.*prompted\s*>?\s*/i, "").trim()).filter((l) => l !== "" && !l.includes("https://")).at(-1);
        finish({ ok, said: ok || last === undefined ? null : saidBy(last) });
      }
      const hear = (chunk: Buffer): void => {
        if (output.length > 40_000) return;
        output += chunk.toString("utf8");
        if (told) return;
        if (how.how === "code") { const code: SignInCode | null = readSignInCode(output, how.hosts); if (code !== null) tell(code); return; }
        const url = readSignInPage(output, how.hosts);
        if (url !== null) tell({ url, code: null });
      };
      child.stdout!.on("data", hear);
      child.stderr!.on("data", hear);
      child.on("error", () => over(false));
      // What it printed last may still be on its way.
      child.on("exit", (code) => { setTimeout(() => over(code === 0), 200).unref(); });
    });
    return { id: tool.id, family, child, shown, ended, pasted: false };
  };

  const signInRoute = async (tool: ToolSpec, res: ServerResponse): Promise<void> => {
    const how = tool.signIn;
    if (how.how !== "code" && how.how !== "paste") { send(res, 409, { error: "this one is signed in another way" }); return; }
    const program = findProgram(tool, o.folders);
    if (program === null) { send(res, 409, { error: "it is not installed" }); return; }
    // One that was already given a code is spent, whatever came of it.
    if (signing?.id !== tool.id || signing.pasted) { endSigning(); signing = beginSigning(tool, program, how); }
    const code = await signing.shown;
    send(res, code === null ? 502 : 200, code ?? { error: "it did not give a sign-in code" });
  };

  /** Brings back what the company's page gave: a code for the tool that waits for it, or the key of a plan. */
  const broughtRoute = async (tool: ToolSpec, body: Record<string, unknown> | null, res: ServerResponse): Promise<void> => {
    if (tool.signIn.how === "key" && keys !== null) {
      const key = typeof body?.key === "string" ? body.key.trim() : "";
      if (!KEY.test(key)) { send(res, 400, { error: "that is not a key" }); return; }
      const program = findProgram(tool, o.folders);
      if (program === null) { send(res, 409, { error: "it is not installed" }); return; }
      const before = keys.read(tool);
      keys.save(tool, key);
      seen.delete(tool.id);
      // With a key it lists the models of the plan. Whether the key is right, only an answer shows, and that is asked for next.
      const listed = tool.planOnly === undefined ? [""] : await planModels(byId(tool.id)!, program, o.folders, { wall, signal: ending.signal }).catch(() => []);
      if (listed.length === 0) {
        if (before === null) keys.remove(tool); else keys.save(tool, before);
        seen.delete(tool.id);
        send(res, 502, { error: "it named no model of the plan with that key" });
        return;
      }
      log(`${tool.id}: a key was put in`);
      send(res, 200, {});
      return;
    }
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (tool.signIn.how !== "paste" || !PASTED.test(code)) { send(res, 400, { error: "that is not a code" }); return; }
    const now = signing;
    if (now?.id !== tool.id || now.pasted) { send(res, 409, { error: "that sign-in is over" }); return; }
    now.pasted = true;
    now.child.stdin?.write(`${code}\n`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = await Promise.race([now.ended, new Promise<null>((late) => { timer = setTimeout(() => late(null), TAKE_MS); })]);
    clearTimeout(timer);
    if (signing === now) endSigning();
    seen.delete(tool.id);
    log(`${tool.id}: ${end?.ok === true ? "signed in" : "the sign-in did not go through"}`);
    if (end?.ok === true) send(res, 200, {});
    else send(res, 502, { error: "it did not take the code", ...(end === null || end.said === null ? {} : { said: end.said }) });
  };

  const signOutRoute = async (tool: ToolSpec, res: ServerResponse): Promise<void> => {
    if (signing?.id === tool.id) endSigning();
    const kept = keys?.read(tool) ?? null;
    if (kept !== null) keys!.remove(tool);
    const program = findProgram(tool, o.folders);
    const ran = tool.signOut === undefined ? { ok: kept !== null } : program === null ? { ok: false } : await shortRun(tool, program, tool.signOut, o.folders, { wall, signal: ending.signal });
    seen.delete(tool.id);
    log(`${tool.id}: ${ran.ok ? "signed out" : "could not be signed out"}`);
    send(res, ran.ok ? 200 : 502, ran.ok ? {} : { error: "it could not be signed out" });
  };

  const installRoute = (tool: ToolSpec, res: ServerResponse): void => {
    if (tool.install === undefined) { send(res, 409, { error: "it has no installer that AGNTI can run" }); return; }
    if (findProgram(tool, o.folders) === null && !installing.has(tool.id)) {
      const control = new AbortController();
      installing.set(tool.id, control);
      installWrong.delete(tool.id);
      log(`${tool.id}: its installer was started`);
      void (o.installs ?? install)(tool, tool === ROUTES ? routesFolders(o.folders) : o.folders, AbortSignal.any([control.signal, ending.signal]), undefined, wall).catch(() => "its installer could not be started").then((wrong) => {
        installing.delete(tool.id);
        seen.delete(tool.id);
        if (wrong !== null) installWrong.set(tool.id, wrong);
        log(`${tool.id}: ${wrong ?? "installed"}`);
      });
    }
    send(res, 202, {});
  };

  // Asked twice at once, it is run once.
  let routesAsked: Promise<RoutesSaid> | null = null;
  const routesRoute = async (ask: boolean, res: ServerResponse): Promise<void> => {
    const installed = routesHere(o.folders);
    if (installed && ask) routesAsked ??= (o.routes ?? askRoutes)(o.folders, { wall, signal: ending.signal }).catch((): RoutesSaid => ({ now: null, why: "it could not be started" })).then((r) => { if (r.why !== null) log(`${ROUTES.id}: no answer, ${r.why}`); return r; }).finally(() => { routesAsked = null; });
    const said = installed && ask ? await routesAsked : null;
    send(res, 200, { installed, installing: installing.has(ROUTES.id), installWrong: installed ? null : installWrong.get(ROUTES.id) ?? null, now: said?.now ?? null, nowWrong: said?.why ?? null });
  };

  const server = createServer((req, res) => {
    void (async () => {
      const host = (req.headers.host ?? "").replace(/:\d+$/, "");
      // A web page can never use the door: it answers only to this computer's own names, and never to a browser.
      if ((host !== "127.0.0.1" && host !== "localhost") || req.headers.origin !== undefined) { send(res, 403, { error: "not allowed" }); return; }
      const path = (req.url ?? "").split("?")[0];
      const hello = /^\/v1\/hello\/([^/]+)$/.exec(path);
      // The header is one that a web page cannot send here, so a page cannot use up the challenges either.
      if (req.method === "GET" && hello && isNonce(hello[1]) && req.headers["x-agnti"] === "1") {
        // The oldest go first, so that asking for many keeps no memory.
        while (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value!);
        const challenge = newNonce();
        challenges.set(challenge, Date.now());
        send(res, 200, { challenge, proof: doorProof(o.token, hello[1], challenge) });
        return;
      }
      const challenge = req.headers["x-agnti-challenge"];
      // Whoever has no challenge is not listened to at all.
      if (!isNonce(challenge) || !fresh(challenge)) { res.once("finish", () => req.destroy()); send(res, 401, { error: "not allowed" }); return; }
      const text = await readText(req, path === "/v1/build" || path === "/v1/read-code" ? MAX_BUILD_BODY : MAX_BODY);
      if (text === null || !same(callProof(o.token, challenge, req.method ?? "", path, text), req.headers["x-agnti-proof"])) {
        send(res, 401, { error: "not allowed" });
        return;
      }
      if (req.method === "GET" && path === "/v1/tools") { send(res, 200, { tools: (await Promise.all(o.tools.map((t) => listed(byId(t.id)!)))).map(asItIs) }); return; }
      const one = req.method === "GET" && path.startsWith("/v1/tools/") ? byId(path.slice("/v1/tools/".length)) : undefined;
      if (one !== undefined) { send(res, 200, { tools: [asItIs(await look(one))] }); return; }
      if (req.method === "GET" && (path === "/v1/routes" || path === "/v1/routes/now")) { await routesRoute(path.endsWith("/now"), res); return; }
      if (req.method === "POST" && path === "/v1/routes/install") { installRoute(ROUTES, res); return; }
      if (path === "/v1/model-program") {
        if (req.method === "POST" && !modelProgram.ready()) { send(res, 409, { error: "it cannot be got from here" }); return; }
        if (req.method === "DELETE") modelProgram.stop();
        send(res, req.method === "POST" ? 202 : 200, modelProgram.view());
        return;
      }
      if (req.method === "POST" && path === "/v1/ask") { await askRoute(readBody(text), res); return; }
      if (req.method === "POST" && path === "/v1/read-code") { await readRoute(readBody(text), res); return; }
      if (req.method === "POST" && path === "/v1/build") { await buildRoute(readBody(text), res); return; }
      if (req.method === "POST" && path === "/v1/build/pause") {
        const id = readBody(text)?.id, one = builds.get(typeof id === "string" ? id : "");
        one?.pause.abort();
        send(res, 200, { pausing: one !== undefined });
        return;
      }
      const press = /^\/v1\/tools\/([a-z0-9-]{1,32})\/(sign-out|install)$/.exec(path), pressed = press ? byId(press[1]) : undefined;
      if (pressed && req.method === "POST") { if (press![2] === "install") installRoute(pressed, res); else await signOutRoute(pressed, res); return; }
      const sign = /^\/v1\/tools\/([a-z0-9-]{1,32})\/sign-in$/.exec(path);
      const tool = sign ? byId(sign[1]) : undefined;
      if (sign && !tool) { send(res, 404, { error: "no such tool" }); return; }
      if (tool && req.method === "POST") { await signInRoute(tool, res); return; }
      if (tool && req.method === "PUT") { await broughtRoute(tool, readBody(text), res); return; }
      if (tool && req.method === "DELETE") { if (signing?.id === tool.id) endSigning(); send(res, 200, {}); return; }
      send(res, 404, { error: "not found" });
    })().catch(() => { log("a request failed"); if (!res.headersSent) send(res, 500, { error: "something went wrong" }); else res.end(); });
  });
  server.requestTimeout = 30_000;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port ?? 0, "127.0.0.1", () => {
      const at = server.address();
      resolve({
        server, port: typeof at === "object" && at !== null ? at.port : 0,
        close: () => new Promise((done) => {
          endSigning();
          ending.abort();
          for (const b of builds.values()) b.control.abort();
          for (const c of running) c.abort();
          server.close(() => done());
          server.closeAllConnections();
        }),
      });
    });
  });
}
