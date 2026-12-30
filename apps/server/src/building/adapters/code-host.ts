// Where a project's code is kept: GitHub, reached with a key the owner made there for this alone. It is read for a commit and its
// files, and written to only when the owner puts a change in. The key goes to the one address below and nowhere else.
import { sameName } from "../../../../../packages/shared/src/change-rules.ts";
import type { ChangedFile } from "../../../../../packages/shared/src/change-rules.ts";

export const HOST = {
  name: "GitHub",
  site: "https://github.com",
  api: "https://api.github.com",
  /** Where a key for a few projects only is made. */
  keyPage: "https://github.com/settings/personal-access-tokens/new",
  keySteps: [
    "Give it a name such as AGNTI, and an end date.",
    "Under Repository access, choose Only select repositories, and pick the ones AGNTI may work on.",
    "Under Permissions, add Contents and set it to Read and write. Nothing else is needed.",
  ],
  keyStart: "github_pat_",
  keyShape: /^(github_pat_|ghp_)[A-Za-z0-9_]{20,250}$/,
} as const;

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const BRANCH = /^(?!\/|.*(?:\/\/|\.\.|@\{|\.lock$|\/$))[A-Za-z0-9._/-]{1,200}$/;
const SHA = /^[0-9a-f]{40}$/;
const MAX_CODE = 60 * 1024 * 1024;

export class HostError extends Error {
  readonly why: "no-key" | "key" | "not-found" | "may-not" | "moved" | "hidden" | "limit" | "too-large" | "away" | "failed";
  constructor(why: HostError["why"]) { super(`the code host said: ${why}`); this.why = why; }
}

export function hostWords(e: unknown, repo: string): string {
  switch (e instanceof HostError ? e.why : "failed") {
    case "no-key": return "AGNTI has no key for GitHub yet. Put one in first.";
    case "key": return "GitHub refused the key. It may have run out. Make a new one and put it in.";
    case "not-found": return `GitHub shows no ${repo} to this key. Check the name, and that the key may see it.`;
    case "may-not": return `The key may read ${repo} but not change it. Give it Contents: Read and write.`;
    case "moved": return "The code has changed on GitHub since this change was made. Put it in as a branch, or ask again and it starts from the newest code.";
    case "hidden": return "One of these files is on GitHub already but left out of the code it hands over, so AGNTI could not show what would be written over. Nothing was put in.";
    case "limit": return "GitHub says there were too many requests. Try again in an hour.";
    case "too-large": return `${repo} is too large to work on from here.`;
    case "away": return "GitHub could not be reached. Try again in a moment.";
    default: return "GitHub refused that, and gave no reason AGNTI understands.";
  }
}

/** The project's name there, from what was typed or pasted. */
export function readRepo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "").replace(/^git@github\.com:/i, "").replace(/[?#].*$/, "").replace(/\/$/, "").replace(/\.git$/i, "").split("/").slice(0, 2).join("/");
  return REPO.test(name) && !/\/\.{1,2}$/.test(name) ? name : null;
}
export const isBranch = (v: unknown): v is string => typeof v === "string" && BRANCH.test(v);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Obj : {});

export interface Placed { sha: string; url: string }
/** A commit that was about to be put on a branch. Whether it got there may not be known: the answer can be lost on the way. */
export interface Tried { sha: string; branch: string }
const AT_ONCE = 6;
export interface ChangeFor { repo: string; branch: string; commit: string; title: string; words: string; files: (ChangedFile & { mode: "100644" | "100755" })[] }

export class CodeHost {
  private readonly key: () => string | null;
  private readonly api: string;
  private readonly fetchFn: typeof fetch;
  constructor(key: () => string | null, o: { api?: string; fetchFn?: typeof fetch } = {}) { this.key = key; this.api = o.api ?? HOST.api; this.fetchFn = o.fetchFn ?? fetch; }

  private async call(method: string, path: string, body?: unknown, signal: AbortSignal = AbortSignal.timeout(30_000)): Promise<Response> {
    const key = this.key();
    if (key === null) throw new HostError("no-key");
    try {
      return await this.fetchFn(`${this.api}${path}`, {
        method, signal, redirect: "manual",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${key}`, "User-Agent": "AGNTI", "X-GitHub-Api-Version": "2022-11-28", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new HostError("away"); }
  }

  private async json(method: string, path: string, body?: unknown): Promise<Obj> {
    const res = await this.call(method, path, body);
    if (res.status >= 200 && res.status < 300) return obj(await res.json().catch(() => null));
    void res.body?.cancel().catch(() => {});
    if (res.status === 401) throw new HostError("key");
    if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) throw new HostError("limit");
    if (res.status === 403) throw new HostError("may-not");
    // A project that was given another name answers with where it is now.
    if (res.status === 404 || res.status === 301) throw new HostError("not-found");
    if (res.status === 409 || res.status === 422) throw new HostError("moved");
    throw new HostError(res.status >= 500 ? "away" : "failed");
  }

  /** The project as the key sees it. */
  async look(repo: string): Promise<{ repo: string; branch: string; private: boolean; canWrite: boolean }> {
    const r = await this.json("GET", `/repos/${repo}`);
    const name = readRepo(r.full_name) ?? repo;
    if (!isBranch(r.default_branch)) throw new HostError("failed");
    return { repo: name, branch: r.default_branch, private: r.private !== false, canWrite: obj(r.permissions).push === true };
  }

  async head(repo: string, branch: string): Promise<string> {
    const sha = obj((await this.json("GET", `/repos/${repo}/git/ref/heads/${branch}`)).object).sha;
    if (typeof sha !== "string" || !SHA.test(sha)) throw new HostError("failed");
    return sha;
  }

  /** The code at one commit, packed. */
  async code(repo: string, commit: string): Promise<Buffer> {
    const res = await this.call("GET", `/repos/${repo}/tarball/${commit}`);
    void res.body?.cancel().catch(() => {});
    const to = res.headers.get("location");
    if (res.status !== 302 || to === null) throw new HostError(res.status === 404 ? "not-found" : "failed");
    const url = new URL(to);
    // The address it hands over is good for a few minutes and needs no key, so none is sent.
    const own = new URL(this.api);
    if (!(url.protocol === "https:" && url.hostname === "codeload.github.com") && url.origin !== own.origin) throw new HostError("failed");
    let got: Response;
    try { got = await this.fetchFn(url, { redirect: "error", signal: AbortSignal.timeout(180_000), headers: { "User-Agent": "AGNTI" } }); } catch { throw new HostError("away"); }
    if (!got.ok || !got.body) throw new HostError("failed");
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for await (const p of got.body as unknown as AsyncIterable<Uint8Array>) {
        size += p.length;
        if (size > MAX_CODE) throw new HostError("too-large");
        parts.push(p);
      }
    } catch (e) { throw e instanceof HostError ? e : new HostError("away"); }
    return Buffer.concat(parts);
  }

  /** Puts the files in as one commit, on the branch itself or on a new one. Nothing that is there is ever overwritten: a branch that has moved on is left as it is. */
  async put(c: ChangeFor, as: { newBranch: string } | null, trying: (t: Tried) => void = () => {}): Promise<Placed> {
    if (as === null && await this.head(c.repo, c.branch) !== c.commit) throw new HostError("moved");
    const was = obj((await this.json("GET", `/repos/${c.repo}/git/commits/${c.commit}`)).tree).sha;
    if (typeof was !== "string" || !SHA.test(was)) throw new HostError("failed");
    // Files may be left out of the packed code on purpose. One of those, shown here as new, would be written over unseen.
    const all = await this.json("GET", `/repos/${c.repo}/git/trees/${was}?recursive=1`);
    if (all.truncated === true || !Array.isArray(all.tree)) throw new HostError("too-large");
    const there = new Map(all.tree.map((t: unknown) => [String(obj(t).path), String(obj(t).mode)]));
    const names = new Set([...there.keys()].map(sameName));
    if (c.files.some((f) => (f.change === "added" ? names.has(sameName(f.path)) : there.get(f.path) !== f.mode)
      // Nor may a link, or another project inside this one, be where one of its folders goes.
      || f.path.split("/").slice(0, -1).some((_, i, all) => { const mode = there.get(all.slice(0, i + 1).join("/")); return mode !== undefined && mode !== "040000"; }))) throw new HostError("hidden");
    const tree: Obj[] = [];
    for (let i = 0; i < c.files.length; i += AT_ONCE) {
      tree.push(...await Promise.all(c.files.slice(i, i + AT_ONCE).map(async (f) => {
        const sha = f.text === null ? null : (await this.json("POST", `/repos/${c.repo}/git/blobs`, { content: Buffer.from(f.text, "utf8").toString("base64"), encoding: "base64" })).sha;
        if (sha !== null && (typeof sha !== "string" || !SHA.test(sha))) throw new HostError("failed");
        return { path: f.path, mode: f.mode, type: "blob", sha };
      })));
    }
    const made = (await this.json("POST", `/repos/${c.repo}/git/trees`, { base_tree: was, tree })).sha;
    const sha = (await this.json("POST", `/repos/${c.repo}/git/commits`, { message: `${c.title}\n\n${c.words}`.trim(), tree: made, parents: [c.commit] })).sha;
    if (typeof sha !== "string" || !SHA.test(sha)) throw new HostError("failed");
    const to = { sha, branch: as?.newBranch ?? c.branch };
    trying(to);
    try {
      if (as === null) await this.json("PATCH", `/repos/${c.repo}/git/refs/heads/${c.branch}`, { sha, force: false });
      else await this.json("POST", `/repos/${c.repo}/git/refs`, { ref: `refs/heads/${as.newBranch}`, sha });
    } catch (e) { if (await this.landed(c, to).catch(() => null) === null) throw e; }
    return this.placed(c, to);
  }

  private placed(c: { repo: string; branch: string }, { sha, branch }: Tried): Placed {
    return { sha, url: branch === c.branch ? `${HOST.site}/${c.repo}/commit/${sha}` : `${HOST.site}/${c.repo}/compare/${c.branch}...${branch}` };
  }

  /** Where it is when a commit got to its branch after all, by itself or with others on top of it. */
  async landed(c: { repo: string; branch: string }, tried: Tried): Promise<Placed | null> {
    let head: string;
    try { head = await this.head(c.repo, tried.branch); } catch (e) { if (e instanceof HostError && e.why === "not-found") return null; throw e; }
    if (head === tried.sha) return this.placed(c, tried);
    const { status } = await this.json("GET", `/repos/${c.repo}/compare/${tried.sha}...${head}`);
    return status === "ahead" ? this.placed(c, tried) : null;
  }
}
