// Where a project's code is kept: GitHub, reached with a key the owner made there for this alone. It is read for a commit and its
// files, and written to only when the owner puts a change in. The key goes to the one address below and nowhere else.
import { sameName } from "../../../../../packages/shared/src/change-rules.ts";
import type { ChangedFile } from "../../../../../packages/shared/src/change-rules.ts";

export const HOST = {
  name: "GitHub",
  site: "https://github.com",
  api: "https://api.github.com",
  /** Where a key for a few projects only is made, filled in already: its name, a year, and the one permission it needs. */
  keyPage: "https://github.com/settings/personal-access-tokens/new?name=AGNTI&description=Lets+AGNTI+change+the+projects+you+choose&expires_in=365&contents=write",
  keySteps: [
    "On the page that opens, the name, the end date and the permission are filled in.",
    "Under Repository access, press Only select repositories, and pick the ones AGNTI may work on.",
    "Press Generate token, copy it, and paste it here.",
  ],  keyStart: "github_pat_",
  keyShape: /^(github_pat_|ghp_)[A-Za-z0-9_]{20,250}$/,
} as const;

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const BRANCH = /^(?!\/|.*(?:\/\/|\.\.|@\{|\.lock$|\/$))[A-Za-z0-9._/-]{1,200}$/;
const SHA = /^[0-9a-f]{40}$/;
const MAX_CODE = 60 * 1024 * 1024;

export class HostError extends Error {
  readonly why: "no-key" | "key" | "not-found" | "may-not" | "moved" | "hidden" | "renamed" | "empty" | "protected" | "no-branch" | "limit" | "too-large" | "away" | "failed";
  constructor(why: HostError["why"]) { super(`the code host said: ${why}`); this.why = why; }
}

export function hostWords(e: unknown, repo: string): string {
  switch (e instanceof HostError ? e.why : "failed") {
    case "no-key": return "AGNTI has no key for GitHub yet. Put one in first.";
    case "key": return "GitHub refused the key. It may have run out. Make a new one. The box for it is under New change, and under Your code on Work.";
    case "not-found": return `GitHub shows no ${repo} to this key. Check the name, and that the key may see it.`;
    case "may-not": return `The key may read ${repo} but not change it. On GitHub, open the key's own page and set Contents to Read and write. The key stays the same.`;
    case "moved": return "The code has changed on GitHub since this change was made. Nothing was put in. Ask again, and it starts from the newest code. Or put it on a branch.";
    case "protected": return "On GitHub, this branch takes no changes directly, so nothing was put in. Put it on a branch, and let it in from there.";
    case "no-branch": return `GitHub takes no new branch in ${repo}, so nothing was put in. The project's own rules on GitHub may say which branches may be made.`;
    case "renamed": return `${repo} has another name on GitHub now. Open it there and copy its new address. For a project that has its code here already, the address is on Work, under Your code.`;
    case "empty": return `${repo} has no code in it on GitHub yet, so there is nothing to change. Put a first version there.`;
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
/** As many as the place gives at once. */
const MOST_LISTED = 100;
export interface ChangeFor { repo: string; branch: string; commit: string; title: string; words: string; files: (ChangedFile & { mode: "100644" | "100755" })[] }

export class CodeHost {
  private readonly key: () => string | null;
  private readonly api: string;
  private readonly fetchFn: typeof fetch;
  /** The key that was refused last. A key that has run out is as good as none, and the owner is asked for another. */
  private refused: string | null = null;
  constructor(key: () => string | null, o: { api?: string; fetchFn?: typeof fetch } = {}) { this.key = key; this.api = o.api ?? HOST.api; this.fetchFn = o.fetchFn ?? fetch; }

  get hasKey(): boolean { const key = this.key(); return key !== null && key !== this.refused; }

  private async call(method: string, path: string, body?: unknown, signal: AbortSignal = AbortSignal.timeout(30_000), key = this.key()): Promise<Response> {
    if (key === null) throw new HostError("no-key");
    try {
      const res = await this.fetchFn(`${this.api}${path}`, {
        method, signal, redirect: "manual",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${key}`, "User-Agent": "AGNTI", "X-GitHub-Api-Version": "2022-11-28", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      // A new one that is only tried says nothing about the one that is kept.
      if (key === this.key()) { if (res.status === 401) this.refused = key; else if (this.refused === key) this.refused = null; }
      return res;
    } catch { throw new HostError("away"); }
  }

  private async json(method: string, path: string, body?: unknown): Promise<Obj> { return obj(await this.read(method, path, body)); }
  private async read(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await this.call(method, path, body);
    if (res.status >= 200 && res.status < 300) return res.json().catch(() => null);
    void res.body?.cancel().catch(() => {});
    if (res.status === 401) throw new HostError("key");
    if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) throw new HostError("limit");
    if (res.status === 403) throw new HostError("may-not");
    if (res.status === 404) throw new HostError("not-found");
    // A project that was given another name answers with where it is now. The owner says whether that is the one.
    if (res.status === 301 || res.status === 307 || res.status === 308) throw new HostError("renamed");
    if (res.status === 409 && method === "GET") throw new HostError("empty");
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

  /** The projects that the key's owner may change, the one worked on last first. Whether the key may change one is tried when it is added. */
  async mine(): Promise<{ repo: string; private: boolean; at: string | null }[]> {
    const all = await this.read("GET", `/user/repos?per_page=${MOST_LISTED}&sort=pushed`);
    if (!Array.isArray(all)) throw new HostError("failed");
    return all.map(obj).flatMap((r) => {
      const repo = readRepo(r.full_name);
      return repo === null || r.archived === true || r.disabled === true || obj(r.permissions).push !== true ? [] : [{ repo, private: r.private !== false, at: typeof r.pushed_at === "string" && !Number.isNaN(Date.parse(r.pushed_at)) ? r.pushed_at : null }];
    });
  }

  /** Whether this is a key at all. One that could not be tried is taken as it is. */
  async keyWorks(key: string): Promise<boolean> { try { const res = await this.call("GET", "/rate_limit", undefined, undefined, key); void res.body?.cancel().catch(() => {}); return res.status !== 401; } catch { return true; } }

  /**
   * Whether the key may change this project. What `look` is told is what the owner may do, and not the key. So the place is asked
   * for a branch at a commit that cannot be there: it says no to the key, or no to the commit, and nothing is ever made.
   */
  async mayWrite(repo: string): Promise<void> {
    try { await this.json("POST", `/repos/${repo}/git/refs`, { ref: "refs/heads/agnti/may-it-write", sha: "0".repeat(40) }); } catch (e) {
      const why = e instanceof HostError ? e.why : "failed";
      // It was seen a moment ago, so a key that finds nothing now is one that may not write.
      if (why === "not-found") throw new HostError("may-not");
      if (["may-not", "key", "renamed", "limit", "away"].includes(why)) throw e;
    }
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
    if (res.status !== 302 || to === null) throw new HostError(res.status === 401 ? "key" : res.status === 404 ? "not-found" : "failed");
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
    } catch (e) {
      if (await this.landed(c, to).catch(() => null) !== null) return this.placed(c, to);
      // All of it was written, and the last step refused. Where the branch is as it was, nobody was quicker: the branch itself is closed.
      const refused = e instanceof HostError && (e.why === "moved" || e.why === "may-not");
      if (as !== null) throw e instanceof HostError && e.why === "moved" ? new HostError("no-branch") : e;
      throw refused && await this.head(c.repo, c.branch).catch(() => null) === c.commit ? new HostError("protected") : e;
    }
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
