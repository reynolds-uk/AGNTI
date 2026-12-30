// The AI on the owner's own computer: which models its model server has, choosing one, and fetching one without a Terminal.
// Fetching is a thing of Ollama's own; everything else goes by the common list of models, so another server works too.
import { totalmem } from "node:os";
import { listModels } from "../../model/list.ts";
import { passedOn } from "../../model/passed-on.ts";
import type { ModelSettings } from "../../model/client.ts";

export interface Offer { model: string; words: string; /** What is fetched, in GB. */ size: number }
export interface LocalView {
  /** Whether a model server answers, and the name and page of the program to get where none does. */
  running: boolean; program: string; page: string;
  models: string[]; offers: Offer[];
  fetching: { model: string; done: number } | null; wrong: string | null;
}

const PROGRAM = "Ollama", PAGE = "https://ollama.com/download";
/** From the smallest up, with the memory a computer should have for each. */
const KNOWN: (Offer & { memory: number })[] = [
  { model: "qwen3.5:4b", words: "Small and quick. Good for simple questions about your notes.", size: 3.4, memory: 8 },
  { model: "qwen3.5:9b", words: "Better answers, and slower.", size: 6.6, memory: 16 },
  { model: "qwen3.6:35b", words: "The best of these. It wants a computer with a lot of memory.", size: 24, memory: 36 },
];
/** Whether a model is there, by the name it is fetched under or by that name with more said after it, such as how it was made smaller. */
const has = (models: readonly string[], model: string): boolean => models.some((m) => m === model || m.startsWith(`${model}-`));
const NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,120}(?::[A-Za-z0-9._-]{1,60})?$/;
const LOOK_MS = 2_000;
const QUIET_MS = 120_000;

export type LocalAnswer = { ok: true } | { ok: false; error: string };

export class LocalModels {
  private readonly o: { server: () => ModelSettings | null; choose: (model: string) => void; /** The one that is chosen now. */ chosen?: () => string | null; fetchFn?: typeof fetch; memory?: number };
  private now: { model: string; done: number; control: AbortController } | null = null;
  private wrong: string | null = null;
  constructor(o: LocalModels["o"]) { this.o = o; }

  private get ask(): typeof fetch { return this.o.fetchFn ?? fetch; }
  private get at(): string | null { const s = this.o.server(); return s === null ? null : s.baseUrl.replace(/\/+$/, ""); }

  private async running(at: string): Promise<boolean> {
    try { const r = await this.ask(`${at}/api/version`, { redirect: "error", signal: AbortSignal.timeout(LOOK_MS) }); await r.body?.cancel(); return r.ok; } catch { return false; }
  }

  private async models(): Promise<string[]> {
    const s = this.o.server();
    // One made for finding things by meaning can't answer.
    return s === null ? [] : (await listModels(s, this.ask)).filter((m) => !/embed|rerank/i.test(m));
  }

  async view(): Promise<LocalView> {
    const at = this.at;
    const [own, models] = await Promise.all([at === null ? false : this.running(at), this.models()]);
    const memory = this.o.memory ?? totalmem() / 1024 ** 3;
    return {
      running: own || models.length > 0, program: PROGRAM, page: PAGE, models,
      offers: own ? KNOWN.filter((k) => k.memory <= Math.ceil(memory) && !has(models, k.model)).map(({ model, words, size }) => ({ model, words, size })) : [],
      fetching: this.now === null ? null : { model: this.now.model, done: this.now.done }, wrong: this.wrong,
    };
  }

  async choose(model: string): Promise<LocalAnswer> {
    if (!(await this.models()).includes(model)) return { ok: false, error: "That model is not on this computer." };
    this.o.choose(model);
    return { ok: true };
  }

  /** Begins to fetch one, and chooses it once it is here. How far it is stands in the view. */
  fetch(model: string): LocalAnswer {
    const at = this.at;
    if (at === null) return { ok: false, error: "The address of the model server cannot be used." };
    if (!NAME.test(model) || passedOn(model)) return { ok: false, error: "That name cannot be used." };
    if (this.now !== null) return this.now.model === model ? { ok: true } : { ok: false, error: `${this.now.model} is being fetched. Wait for it, or stop it.` };
    const control = new AbortController();
    const mine = this.now = { model, done: 0, control };
    this.wrong = null;
    // The owner may choose another one while this comes. That choice stands.
    const was = this.o.chosen?.() ?? null;
    void this.pull(at, mine).then(() => { if ((this.o.chosen?.() ?? null) === was) this.o.choose(model); }, (e: unknown) => {
      this.wrong = control.signal.aborted && control.signal.reason === "stopped" ? null : `${model} could not be fetched. ${e instanceof Error && e.message !== "" ? e.message : "Try again."}`;
    }).finally(() => { if (this.now === mine) this.now = null; });
    return { ok: true };
  }
  stop(): void { this.now?.control.abort("stopped"); }

  private async pull(at: string, job: { model: string; done: number; control: AbortController }): Promise<void> {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const heard = (): void => { clearTimeout(quiet); quiet = setTimeout(() => job.control.abort("quiet"), QUIET_MS); };
    heard();
    try {
      const res = await this.ask(`${at}/api/pull`, { method: "POST", redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: job.model, stream: true }), signal: job.control.signal });
      if (!res.ok || res.body === null) throw new Error(res.status === 404 ? "There is no model of that name." : `${PROGRAM} refused it.`);
      const parts = new Map<string, [number, number]>();
      const decoder = new TextDecoder();
      let rest = "", over = false;
      const take = (line: string): void => {
        if (line.trim() === "") return;
        const e = JSON.parse(line) as { status?: unknown; digest?: unknown; total?: unknown; completed?: unknown; error?: unknown };
        if (typeof e.error === "string") throw new Error(/not (?:exist|found)|manifest/i.test(e.error) ? "There is no model of that name." : /space/i.test(e.error) ? "There is not enough room on the disk." : "Check this computer's internet connection, then try again.");
        if (e.status === "success") over = true;
        if (typeof e.digest === "string" && typeof e.total === "number") parts.set(e.digest, [typeof e.completed === "number" ? e.completed : 0, e.total]);
        const all = [...parts.values()].reduce((n, [, t]) => n + t, 0), got = [...parts.values()].reduce((n, [c]) => n + c, 0);
        // It is only whole when the server says so.
        if (all > 0) job.done = Math.max(job.done, Math.min(99, Math.floor((got / all) * 100)));
      };
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        heard();
        rest += decoder.decode(chunk, { stream: true });
        const lines = rest.split("\n");
        rest = lines.pop()!;
        for (const l of lines) take(l);
      }
      take(rest);
      if (!over) throw new Error("It ended before it was whole. Try again: it goes on from where it was.");
    } finally { clearTimeout(quiet); }
  }
}
