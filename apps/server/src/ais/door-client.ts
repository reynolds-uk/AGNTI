// Talks to the AI door: the small program, run by another user of this computer, that runs the companies' own tools.
import { isAbsolute } from "node:path";
import { MIN_PASSWORD, callProof, doorProof, isNonce, newNonce, same } from "../../../../packages/engines/src/ai-door/proof.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import { readPrivate } from "./store.ts";

export interface DoorTool {
  id: string; name: string; company: string; installed: boolean; signedIn: boolean | null;
  billed: "plan" | "use" | null; plan: string | null; models: string[]; needsModel: boolean; page: string | null; note: string | null;
  signIn: { how: "code" } | { how: "command"; command: string };
}
export type DoorState = { state: "not-set-up" } | { state: "closed" } | { state: "open"; tools: DoorTool[] };

const LIST_MS = 20_000;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const word = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);

const webPage = (v: unknown): string | null => { const w = word(v, 300); try { return w !== null && new URL(w).protocol === "https:" ? w : null; } catch { return null; } };

function readTool(v: unknown): DoorTool | null {
  if (!isObj(v) || !isObj(v.signIn)) return null;
  const id = word(v.id, 32);
  const name = word(v.name, 40);
  const company = word(v.company, 40);
  if (id === null || !/^[a-z][a-z0-9-]*$/.test(id) || name === null || company === null) return null;
  const command = word(v.signIn.command, 300);
  return {
    id, name, company, installed: v.installed === true, signedIn: typeof v.signedIn === "boolean" ? v.signedIn : null,
    billed: v.billed === "plan" || v.billed === "use" ? v.billed : null, plan: word(v.plan, 40),
    models: Array.isArray(v.models) ? v.models.map((m) => word(m, 100)).filter((m): m is string => m !== null).slice(0, 50) : [],
    needsModel: v.needsModel === true, page: webPage(v.page), note: word(v.note, 300), signIn: v.signIn.how === "code" || command === null ? { how: "code" } : { how: "command", command },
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
      const hello: unknown = await (await fetch(`${this.url}/v1/hello/${asked}`, { redirect: "error", signal })).json();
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

  async look(): Promise<DoorState> {
    if (!this.setUp) return { state: "not-set-up" };
    try {
      const res = await this.call("/v1/tools", "GET", undefined, AbortSignal.timeout(LIST_MS));
      const body: unknown = res.ok ? await res.json() : null;
      if (!isObj(body) || !Array.isArray(body.tools)) return { state: "closed" };
      return { state: "open", tools: body.tools.map(readTool).filter((t): t is DoorTool => t !== null).slice(0, 40) };
    } catch { return { state: "closed" }; }
  }

  async *ask(o: { tool: string; model: string | null; system: string; prompt: string; pictures?: { type: string; data: string }[]; web?: boolean }, signal: AbortSignal): AsyncGenerator<string> {
    const res = await this.call("/v1/ask", "POST", o, signal);
    if (!res.ok || !res.body) { void res.body?.cancel().catch(() => {}); throw new DoorError(res.status === 401 ? "closed" : "failed"); }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        let at: number;
        while ((at = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          let e: unknown;
          try { e = JSON.parse(line); } catch { throw new DoorError("failed"); }
          if (!isObj(e)) throw new DoorError("failed");
          if (typeof e.error === "string") throw new DoorError(e.error, word(e.said, 200));
          if (e.done === true) return;
          if (typeof e.piece === "string") yield e.piece;
        }
        if (done) throw new DoorError("failed");
      }
    } finally { void reader.cancel().catch(() => {}); }
  }

  async signIn(tool: string): Promise<{ url: string; code: string } | null> {
    const res = await this.call(`/v1/tools/${encodeURIComponent(tool)}/sign-in`, "POST", undefined, AbortSignal.timeout(25_000));
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok || !isObj(body) || typeof body.url !== "string" || typeof body.code !== "string") return null;
    // Checked here too, so that no address but the company's own is ever put in front of the owner.
    const how = TOOLS.find((t) => t.id === tool)?.signIn;
    let host: string;
    try { const u = new URL(body.url); host = u.protocol === "https:" && u.username === "" && u.port === "" ? u.hostname : ""; } catch { return null; }
    return how?.how === "code" && how.hosts.includes(host) && /^[A-Z0-9-]{8,12}$/.test(body.code) ? { url: body.url, code: body.code } : null;
  }

  async stopSignIn(tool: string): Promise<void> {
    await this.call(`/v1/tools/${encodeURIComponent(tool)}/sign-in`, "DELETE", undefined, AbortSignal.timeout(5_000)).catch(() => {});
  }
}
