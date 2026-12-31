// The newest code of a project, for a question about it. It is fetched when it is asked for, and the last one stays in memory for
// the question after it: whether it is still the newest is looked up each time.
import { HostError, hostWords } from "./adapters/code-host.ts";
import type { CodeHost } from "./adapters/code-host.ts";
import type { BuildStore } from "./store.ts";

/** Why it could not be fetched, in words for the owner. */
export class NoCode extends Error {}

export interface CodeToRead { repo: string; branch: string; packed: () => Promise<Buffer> }

/** A larger one is fetched anew each time. */
const KEEP = 20 * 1024 * 1024;
const KEEP_MS = 15 * 60_000;

export class CodeReader {
  private readonly builds: Pick<BuildStore, "codeOf">;
  private readonly host: Pick<CodeHost, "head" | "code">;
  private last: { of: string; code: Buffer; drop: ReturnType<typeof setTimeout> } | null = null;
  constructor(builds: Pick<BuildStore, "codeOf">, host: Pick<CodeHost, "head" | "code">) { this.builds = builds; this.host = host; }

  /** Where the code of this project is, or null when AGNTI has not been told. */
  of(projectId: number): CodeToRead | null {
    const its = this.builds.codeOf(projectId);
    return its === null ? null : { repo: its.repo, branch: its.branch, packed: () => this.fetch(its.repo, its.branch) };
  }

  private async fetch(repo: string, branch: string): Promise<Buffer> {
    try {
      const commit = await this.host.head(repo, branch), of = `${repo}@${commit}`;
      const code = this.last?.of === of ? this.last.code : await this.host.code(repo, commit);
      if (this.last !== null) { clearTimeout(this.last.drop); this.last = null; }
      if (code.length <= KEEP) {
        const drop = setTimeout(() => { this.last = null; }, KEEP_MS);
        drop.unref();
        this.last = { of, code, drop };
      }
      return code;
    } catch (e) { throw e instanceof HostError ? new NoCode(hostWords(e, repo)) : e; }
  }
}
