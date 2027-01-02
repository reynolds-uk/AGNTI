// Talks to the AI door: the small program beside AGNTI on this computer that runs the companies' own tools.
import { isAbsolute } from "node:path";
import { MIN_PASSWORD, callProof, doorProof, isNonce, newNonce, same } from "../../../../packages/engines/src/ai-door/proof.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import type { ChangedFile } from "../../../../packages/shared/src/change-rules.ts";
import { readTook } from "../../../../packages/shared/src/ai-use.ts";
import type { Took } from "../../../../packages/shared/src/ai-use.ts";
import { readRoutes } from "../../../../packages/shared/src/routes-now.ts";
import type { RoutesNow } from "../../../../packages/shared/src/routes-now.ts";
import { readPrivate } from "./store.ts";

export type DoorSignIn = { how: "none" } | { how: "code" } | { how: "paste"; command: string } | { how: "key"; page: string; command: string; first: string } | { how: "command"; command: string };
export interface DoorTool {
  id: string; name: string; company: string; installed: boolean; signedIn: boolean | null;
  billed: "plan" | "use" | null; plan: string | null; models: string[]; needsModel: boolean; page: string | null; note: string | null;
  /** Whether it can change the code of a project on this computer, and if not, why. */
  builds: boolean; buildsNot: string | null; here: boolean;
  signIn: DoorSignIn; signsOut: boolean; installer: string | null; installing: boolean; installWrong: string | null;
}
/** The program that runs models on this computer: whether it is there, whether it can be got here, and how that goes. */
export interface ModelProgramHere { installed: boolean; gets: boolean; doing: "get" | "open" | null; done: number; wrong: string | null }
/** Routes on this computer. `now` is what it says when it was asked, or null, and `nowWrong` then says why. */
export interface RoutesHere { installed: boolean; installing: boolean; installWrong: string | null; now: RoutesNow | null; nowWrong: string | null }
export type BuildEvent = { kind: "took"; took: Took } | { kind: "step"; step: string; round: number } | { kind: "did" } | { kind: "done"; result: unknown };
export type DoorState = { state: "not-set-up" } | { state: "closed" } | { state: "open"; tools: DoorTool[] };

// One tool can take 15 seconds to say whether it is signed in, and 9 to name its models.
const LIST_MS = 30_000;
/** What was said of the tools this long ago is still shown while they are asked again. After that it is waited for. */
const SHOWN_MS = 60 * 60_000;
/** Within this, they are not asked again. */
const NEW_MS = 15_000;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const word = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);

const textOf = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() !== "" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "").slice(-max) : null);

const webPage = (v: unknown): string | null => { const w = word(v, 300); try { return w !== null && new URL(w).protocol === "https:" ? w : null; } catch { return null; } };

/** How it is signed in. The page for a key is the one in the list of tools here, whatever the door said. */
function readSignIn(id: string, v: Record<string, unknown>): DoorSignIn {
  const command = word(v.command, 300), known = TOOLS.find((t) => t.id === id)?.signIn;
  if (v.how === "none") return { how: "none" };
  if (v.how === "code" || command === null) return { how: "code" };
  if (v.how === "paste") return { how: "paste", command };
  return v.how === "key" && known?.how === "key" ? { how: "key", page: known.page, command, first: known.first } : { how: "command", command };
}

function readTool(v: unknown): DoorTool | null {
  if (!isObj(v) || !isObj(v.signIn)) return null;
  const id = word(v.id, 32);
  const name = word(v.name, 40);
  const company = word(v.company, 40);
  if (id === null || !/^[a-z][a-z0-9-]*$/.test(id) || name === null || company === null) return null;
  return {
    id, name, company, installed: v.installed === true, signedIn: typeof v.signedIn === "boolean" ? v.signedIn : null,
    billed: v.billed === "plan" || v.billed === "use" ? v.billed : null, plan: word(v.plan, 40),
    models: Array.isArray(v.models) ? v.models.map((m) => word(m, 100)).filter((m): m is string => m !== null).slice(0, 50) : [],
    needsModel: v.needsModel === true, page: webPage(v.page), note: word(v.note, 300), builds: v.builds === true, here: v.here === true, buildsNot: word(v.buildsNot, 200), signIn: readSignIn(id, v.signIn),
    signsOut: v.signsOut === true, installer: webPage(v.installer), installing: v.installing === true, installWrong: word(v.installWrong, 400),
  };
}

export class DoorError extends Error {
  readonly why: string;
  /** The tool's own words, when it gave any. */
  readonly said: string | null;
  constructor(why: string, said: string | null = null) { super(`the AI door said: ${why}`); this.why = why; this.said = said; }
}

export class DoorClient {
  private readonly url: string | null;
  private readonly tokenPath: string | null;
  private last: { at: number; state: DoorState } | null = null;
  private asking: Promise<DoorState> | null = null;

  constructor(env: Record<string, string | undefined>) {
    const raw = (env.AGNTI_AI_DOOR_URL ?? "").trim();
    const path = (env.AGNTI_AI_DOOR_TOKEN_PATH ?? "").trim();
    let url: string | null = null;
    try {
      const u = new URL(raw);
      // The door is on this computer. An address elsewhere would send its password, and the owner's words, over a network.
      if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") && u.port !== "" && u.pathname === "/") url = u.origin;
    } catch { /* not set up */ }
    this.url = url;
    this.tokenPath = isAbsolute(path) ? path : null;
  }

  get setUp(): boolean { return this.url !== null && this.tokenPath !== null; }

  private async call(path: string, method: string, body: unknown, signal: AbortSignal): Promise<Response> {
    if (this.url === null || this.tokenPath === null) throw new DoorError("not-set-up");
    let password: string;
    try { password = readPrivate(this.tokenPath, 4096).trim(); } catch { throw new DoorError("closed"); }
    if (password.length < MIN_PASSWORD) throw new DoorError("closed");
    try {
      // The door shows first that it holds the password. Until then nothing is said to whatever answers on that port.
      const asked = newNonce();
      const hello: unknown = await (await fetch(`${this.url}/v1/hello/${asked}`, { headers: { "X-AGNTI": "1" }, redirect: "error", signal })).json();
      if (!isObj(hello) || !isNonce(hello.challenge) || !same(doorProof(password, asked, hello.challenge), hello.proof)) throw new DoorError("closed");
      const text = body === undefined ? "" : JSON.stringify(body);
      return await fetch(`${this.url}${path}`, {
        method, redirect: "error", signal,
        headers: { "X-AGNTI-Challenge": hello.challenge, "X-AGNTI-Proof": callProof(password, hello.challenge, method, path, text), ...(text === "" ? {} : { "Content-Type": "application/json" }) },
        ...(text === "" ? {} : { body: text }),
      });
    } catch (e) {
      if (signal.aborted || e instanceof DoorError) throw e;
      throw new DoorError("closed");
    }
  }

  /** The tools there are, or the one that is named: that does not wait for the others. */
  async look(only: string | null = null): Promise<DoorState> {
    if (!this.setUp) return { state: "not-set-up" };
    try {
      const res = await this.call(only === null ? "/v1/tools" : `/v1/tools/${only}`, "GET", undefined, AbortSignal.timeout(LIST_MS));
      const body: unknown = res.ok ? await res.json() : null;
      if (!isObj(body) || !Array.isArray(body.tools)) return { state: "closed" };
      const state: DoorState = { state: "open", tools: body.tools.map(readTool).filter((t): t is DoorTool => t !== null).slice(0, 40) };
      if (only === null) this.last = { at: performance.now(), state };
      return state;
    } catch { return { state: "closed" }; }
  }

  /**
   * For a page that only shows them: what the tools said last, at once, while they are asked again behind it. `old` says that it is
   * from before. Nothing is decided by it: whoever acts on a tool asks with look().
   */
  async lately(): Promise<{ door: DoorState; old: boolean }> {
    const last = this.last, age = last === null ? Infinity : performance.now() - last.at;
    // One that is being put in changes from moment to moment.
    if (last === null || age > SHOWN_MS || (last.state.state === "open" && last.state.tools.some((t) => t.installing))) return { door: await this.look(), old: false };
    if (age < NEW_MS) return { door: last.state, old: false };
    this.asking ??= this.look().finally(() => { this.asking = null; });
    return { door: last.state, old: true };
  }

  /** What the tools said last, without waiting, or null when they have not said anything yet. They are asked behind it. */
  known(): DoorState | null {
    if (!this.setUp) return { state: "not-set-up" };
    const old = this.last === null || performance.now() - this.last.at > NEW_MS;
    if (old) this.asking ??= this.look().finally(() => { this.asking = null; });
    return this.last?.state ?? null;
  }

  /** The lines the door writes while it works, each one read. */
  private async *lines(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<Record<string, unknown>> {
    const res = await this.call(path, "POST", body, signal);
    if (!res.ok || !res.body) { void res.body?.cancel().catch(() => {}); throw new DoorError(res.status === 401 ? "closed" : "failed"); }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        // The line broke: that part of AGNTI ended or was started again, and the tool with it.
        const { value, done } = await reader.read().catch((e: unknown) => { throw signal.aborted ? e : new DoorError("lost"); });
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        let at: number;
        while ((at = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          let e: unknown;
          try { e = JSON.parse(line); } catch { throw new DoorError("failed"); }
          if (!isObj(e)) throw new DoorError("failed");
          if (typeof e.error === "string") throw new DoorError(e.error, path === "/v1/build" ? textOf(e.said, 2_000) : word(e.said, 200));
          yield e;
        }
        if (done) throw new DoorError("failed");
      }
    } finally { void reader.cancel().catch(() => {}); }
  }

  async *ask(o: { tool: string; model: string | null; system: string; prompt: string; pictures?: { type: string; data: string }[]; web?: boolean }, signal: AbortSignal, onTook?: (took: Took) => void): AsyncGenerator<string> {
    for await (const e of this.lines("/v1/ask", o, signal)) {
      if (e.done === true) return;
      if (typeof e.piece === "string") yield e.piece;
      else { const took = readTook(e.took); if (took !== null) onTook?.(took); }
    }
  }

  /** Asks a question about code, which goes along packed. `did` is called each time it looks something up there. */
  async *readCode(o: { tool: string; model: string | null; system: string; prompt: string; code: string }, signal: AbortSignal, onTook?: (took: Took) => void, did?: () => void): AsyncGenerator<string> {
    for await (const e of this.lines("/v1/read-code", o, signal)) {
      if (e.done === true) return;
      if (typeof e.piece === "string") yield e.piece;
      else if (e.did === true) did?.();
      else { const took = readTook(e.took); if (took !== null) onTook?.(took); }
    }
  }

  /** Has the code changed. The last thing it gives is the result, unread: whoever asked reads it with care. */
  async *build(o: { id: string; tool: string; model: string | null; ask: string; earlier: string | null; code: string; start: ChangedFile[]; checks: string[] | null; begun?: boolean }, signal: AbortSignal): AsyncGenerator<BuildEvent> {
    for await (const e of this.lines("/v1/build", o, signal)) {
      if (isObj(e.done)) { yield { kind: "done", result: e.done }; return; }
      if (typeof e.step === "string") yield { kind: "step", step: e.step.slice(0, 20), round: typeof e.round === "number" ? e.round : 0 };
      else if (e.did === true) yield { kind: "did" };
      else { const took = readTook(e.took); if (took !== null) yield { kind: "took", took }; }
    }
  }

  /** Has one that is being built rest where it is. It then ends by itself, with what there is. False when the door could not be asked. */
  async pauseBuild(id: string): Promise<boolean> {
    try { const res = await this.call("/v1/build/pause", "POST", { id }, AbortSignal.timeout(5_000)); void res.body?.cancel().catch(() => {}); return res.ok; } catch { return false; }
  }

  /** The company's page, and the code to put in there, or null where the page gives one to bring back. */
  async signIn(tool: string): Promise<{ url: string; code: string | null } | null> {
    const res = await this.call(`/v1/tools/${encodeURIComponent(tool)}/sign-in`, "POST", undefined, AbortSignal.timeout(25_000));
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok || !isObj(body) || typeof body.url !== "string") return null;
    // Checked here too, so that no address but the company's own is ever put in front of the owner.
    const how = TOOLS.find((t) => t.id === tool)?.signIn;
    let host: string;
    try { const u = new URL(body.url); host = u.protocol === "https:" && u.username === "" && u.port === "" ? u.hostname : ""; } catch { return null; }
    if ((how?.how !== "code" && how?.how !== "paste") || !how.hosts.includes(host)) return null;
    if (how.how === "paste") return { url: body.url, code: null };
    return typeof body.code === "string" && /^[A-Z0-9-]{8,12}$/.test(body.code) ? { url: body.url, code: body.code } : null;
  }

  /** Something the owner pressed for that ends in yes or no. The door's own word says which no, and `said` is the tool's. */
  private async press(path: string, method: string, body: unknown, ms: number): Promise<{ ok: true } | { ok: false; status: number; error: string; said: string | null }> {
    const res = await this.call(path, method, body, AbortSignal.timeout(ms));
    const v: unknown = await res.json().catch(() => null);
    // What the tools said before is no longer so.
    this.last = null;
    return res.ok ? { ok: true } : { ok: false, status: res.status, error: isObj(v) ? word(v.error, 200) ?? "" : "", said: isObj(v) ? word(v.said, 300) : null };
  }
  /** Brings back the code from the company's page, or the key of a plan. */
  bringBack(tool: string, what: { code: string } | { key: string }) { return this.press(`/v1/tools/${encodeURIComponent(tool)}/sign-in`, "PUT", what, 60_000); }
  signOut(tool: string) { return this.press(`/v1/tools/${encodeURIComponent(tool)}/sign-out`, "POST", {}, 25_000); }
  /** Starts the company's installer. How it goes is seen in the list of tools. */
  install(tool: string) { return this.press(`/v1/tools/${encodeURIComponent(tool)}/install`, "POST", {}, 10_000); }

  /** Whether Routes is here, and with `ask` what it says now. Null when the door could not be reached. */
  async routes(ask: boolean): Promise<RoutesHere | null> {
    if (!this.setUp) return null;
    try {
      const res = await this.call(ask ? "/v1/routes/now" : "/v1/routes", "GET", undefined, AbortSignal.timeout(ask ? 70_000 : 5_000));
      const v: unknown = await res.json();
      return res.ok && isObj(v) ? { installed: v.installed === true, installing: v.installing === true, installWrong: word(v.installWrong, 400), now: readRoutes(v.now), nowWrong: word(v.nowWrong, 300) } : null;
    } catch { return null; }
  }
  installRoutes() { return this.press("/v1/routes/install", "POST", {}, 10_000); }

  /** Looks at the program that runs models here, has it got and opened, or stops the getting. Null when the door could not be reached, or can do nothing about it. */
  async modelProgram(what: "look" | "ready" | "stop" = "look"): Promise<ModelProgramHere | null> {
    if (!this.setUp) return null;
    try {
      const res = await this.call("/v1/model-program", what === "look" ? "GET" : what === "ready" ? "POST" : "DELETE", undefined, AbortSignal.timeout(5_000));
      const v: unknown = await res.json();
      if (!res.ok || !isObj(v)) return null;
      return { installed: v.installed === true, gets: v.gets === true, doing: v.doing === "get" || v.doing === "open" ? v.doing : null, done: typeof v.done === "number" && v.done >= 0 && v.done <= 100 ? Math.floor(v.done) : 0, wrong: word(v.wrong, 400) };
    } catch { return null; }
  }

  async stopSignIn(tool: string): Promise<void> {
    await this.call(`/v1/tools/${encodeURIComponent(tool)}/sign-in`, "DELETE", undefined, AbortSignal.timeout(5_000)).catch(() => {});
  }
}
