// The AI on the owner's own computer: which models its model server has, choosing one, and fetching one without a Terminal.
// Fetching is a thing of Ollama's own; everything else goes by the common list of models, so another server works too.
import { totalmem } from "node:os";
import { clearModelListCache, listModels } from "../../model/list.ts";
import { passedOn } from "../../model/passed-on.ts";
import type { ModelSettings } from "../../model/client.ts";
import type { ModelProgramHere } from "../door-client.ts";

export interface Offer { model: string; words: string; /** What is fetched, in GB. */ size: number }
export interface LocalView {
  /** Whether a model server answers, and the name and page of the program to get where none does. */
  running: boolean; program: string; page: string;
  models: string[]; offers: Offer[]; /** Which of the offers suits this computer best. */ best: string | null;
  /** Where nothing answers: whether the program is on this computer all the same, and whether AGNTI can get or open it. */
  found: boolean; can: boolean;
  /** What goes on: the program is got, it is opened, or a model is fetched. The model is null where only the program is wanted. */
  fetching: { model: string | null; done: number; step: Step } | null; wrong: string | null;
}
export type Step = "get" | "open" | "fetch";
/** What the first look finds, for the list of AIs. */
export type LocalFound = "nothing" | "closed" | "no-model" | "models";

export const PROGRAM = "Ollama";
const PAGE = "https://ollama.com/download";
/** The address its own installer sets it up at. Of a server anywhere else AGNTI knows nothing, and gets nothing for it. */
const ITS_OWN = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):11434$/;
/** From the smallest up, with the memory a computer should have for each. */
const KNOWN: (Offer & { memory: number })[] = [
  { model: "qwen3.5:4b", words: "Small and quick. Good for simple questions about your notes.", size: 3.4, memory: 8 },
  { model: "qwen3.5:9b", words: "Better answers, and slower.", size: 6.6, memory: 16 },
  { model: "qwen3.6:35b", words: "The best of these. It wants a computer with a lot of memory.", size: 24, memory: 36 },
];
/** The best that comes in minutes. A bigger one is an hour's fetching that nobody should begin without having chosen it. */
const SOON_GB = 10;
/** Whether a model is there, by the name it is fetched under or by that name with more said after it, such as how it was made smaller. */
const has = (models: readonly string[], model: string): boolean => models.some((m) => m === model || m.startsWith(`${model}-`));
const NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,120}(?::[A-Za-z0-9._-]{1,60})?$/;
const LOOK_MS = 2_000;
const QUIET_MS = 120_000;

export type LocalAnswer = { ok: true } | { ok: false; error: string };

interface Job { model: string | null; done: number; step: Step; control: AbortController }

export class LocalModels {
  private readonly o: { server: () => ModelSettings | null; choose: (model: string) => void; /** The one that is chosen now. */ chosen?: () => string | null; fetchFn?: typeof fetch; memory?: number; /** The program itself, which the AI door gets and opens. */ program?: (what: "look" | "ready" | "stop") => Promise<ModelProgramHere | null>; lookMs?: number };
  private now: Job | null = null;
  private wrong: string | null = null;
  constructor(o: LocalModels["o"]) { this.o = o; }

  /** Whether something is being got, opened or fetched. */
  get busy(): boolean { return this.now !== null; }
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

  /** The program on this computer, where it is the one that would answer at the address in the settings. */
  private async program(at: string | null): Promise<ModelProgramHere | null> {
    return at === null || !ITS_OWN.test(at) || this.o.program === undefined ? null : this.o.program("look");
  }

  async view(): Promise<LocalView> {
    const at = this.at;
    const [own, models] = await Promise.all([at === null ? false : this.running(at), this.models()]);
    const running = own || models.length > 0, here = running ? null : await this.program(at);
    const memory = Math.ceil(this.o.memory ?? totalmem() / 1024 ** 3), can = here !== null && (here.installed || here.gets);
    const fit = own || can ? KNOWN.filter((k) => k.memory <= memory && !has(models, k.model)) : [];
    return {
      running, program: PROGRAM, page: PAGE, models, found: here?.installed === true, can,
      offers: fit.map(({ model, words, size }) => ({ model, words, size })), best: fit.filter((k) => k.size <= SOON_GB).at(-1)?.model ?? null,
      fetching: this.now === null ? null : { model: this.now.model, done: this.now.done, step: this.now.step }, wrong: this.wrong,
    };
  }

  /** What there is, for the list of AIs, where the local one can't answer yet. */
  async look(): Promise<LocalFound> {
    const at = this.at;
    const [own, models] = await Promise.all([at === null ? false : this.running(at), this.models()]);
    return models.length > 0 ? "models" : own ? "no-model" : (await this.program(at))?.installed === true ? "closed" : "nothing";
  }

  async choose(model: string): Promise<LocalAnswer> {
    if (!(await this.models()).includes(model)) return { ok: false, error: "That model is not on this computer." };
    this.o.choose(model);
    return { ok: true };
  }

  /**
   * Begins to fetch one, and chooses it once it is here. Where the program that runs it is missing or closed, that is seen to
   * first; without a model, only that. How far it is stands in the view.
   */
  fetch(model: string | null): LocalAnswer {
    const at = this.at;
    if (at === null) return { ok: false, error: "The address of the model server cannot be used." };
    if (model !== null && (!NAME.test(model) || passedOn(model))) return { ok: false, error: "That name cannot be used." };
    if (this.now !== null) return this.now.model === model ? { ok: true } : { ok: false, error: `${this.now.model ?? PROGRAM} is being fetched. Wait for it, or stop it.` };
    const control = new AbortController();
    const mine: Job = this.now = { model, done: 0, step: "fetch", control };
    this.wrong = null;
    // The owner may choose another one while this comes. That choice stands.
    const was = this.o.chosen?.() ?? null;
    void this.see(at, mine).then((got) => { if (got !== null && (this.o.chosen?.() ?? null) === was) this.o.choose(got); }, (e: unknown) => {
      const why = e instanceof Error && e.message !== "" ? e.message : "Try again.";
      this.wrong = control.signal.aborted && control.signal.reason === "stopped" ? null : mine.step === "fetch" ? `${model} could not be fetched. ${why}` : `${PROGRAM} could not be ${mine.step === "get" ? "set up" : "opened"}: ${why}`;
    }).finally(() => { if (this.now === mine) this.now = null; });
    return { ok: true };
  }
  stop(): void {
    if (this.now === null) return;
    if (this.now.step !== "fetch") void this.o.program?.("stop").catch(() => null);
    this.now.control.abort("stopped");
  }

  /** Gives the model to choose, or null where there is a choice to be made. */
  private async see(at: string, job: Job): Promise<string | null> {
    if (!(await this.running(at))) await this.open(at, job);
    job.control.signal.throwIfAborted();
    clearModelListCache();
    const there = await this.models();
    if (job.model === null) return there.length === 1 ? there[0]! : null;
    if (there.includes(job.model)) return job.model;
    job.step = "fetch";
    job.done = 0;
    await this.pull(at, job as Job & { model: string });
    return job.model;
  }

  /** Has the program got and opened by the AI door, and waits until it answers. */
  private async open(at: string, job: Job): Promise<void> {
    const ask = async (what: "look" | "ready"): Promise<ModelProgramHere> => {
      const now = ITS_OWN.test(at) ? await this.o.program?.(what) ?? null : null;
      if (now === null) throw new Error(`Get it at ${new URL(PAGE).host}, open it once, and try again.`);
      return now;
    };
    let now = await ask("ready"), lost = 0;
    for (;;) {
      job.step = now.doing ?? job.step;
      job.done = now.doing === "get" ? now.done : 0;
      if (now.doing === null) {
        if (now.wrong !== null) throw new Error(`${now.wrong}.`);
        if (await this.running(at)) return;
        throw new Error("It does not answer. Try again.");
      }
      await new Promise((ok) => setTimeout(ok, this.o.lookMs ?? 1_000));
      job.control.signal.throwIfAborted();
      // One look that goes wrong is a busy computer. The getting goes on all the same.
      const next = await ask("look").catch(() => null);
      if (next !== null) { now = next; lost = 0; } else if (++lost > 20) throw new Error("The part of AGNTI that sees to it is not answering. Look back in a minute.");
    }
  }

  private async pull(at: string, job: Job & { model: string }): Promise<void> {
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
