import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import type { Manifest } from "../../../packages/shared/src/manifest.ts";
import { checkInputFiles } from "../../../packages/engines/src/files-research.ts";
import type { InputFile } from "../../../packages/engines/src/files-research.ts";

export interface JobRunner {
  start(
    manifest: Manifest,
    prompt: string,
    onStep: (line: string) => void,
    /** Files the owner supplied for the job (order R1); checked here, again by the runner. */
    files?: InputFile[],
    /** The job reads pages the helper finds on the web, in place of files. */
    fromWeb?: boolean,
  ): Promise<{ verdict: "passed" | "failed"; reasons: string[]; output: string; pence: number; usage?: Usage }>;
  stop(jobId: string): Promise<void>;
  redirect?(jobId: string, text: string): Promise<void>;
  /** The Record side asked after a running job: its lease is renewed (order R1, Review's J7). */
  renew?(jobId: string): void;
}

type JobState = "running" | "passed" | "failed" | "stopped";

/** What the job's gateway key was used for, read back when the job ended. */
interface Usage {
  requests: number;
  overshoots: number;
  known: boolean;
}

interface JobResult {
  verdict: "passed" | "failed";
  reasons: string[];
  output: string;
  pence: number;
  usage?: Usage;
}

interface Job {
  jobId: string;
  state: JobState;
  lastStep: string;
  startedAt: string;
  endedAt: string | null;
  result: JobResult | null;
  /** What a stop that was not verified said was left. Kept, so that asking again can never turn it into a clean stop. */
  notStopped?: string;
}

/** Why this job may not be called stopped: an owner's stop, or its own at its end, could not be verified. */
function notStopped(job: Job): string | null {
  return job.notStopped ?? job.result?.reasons.find((r) => r.startsWith("the stop was not verified")) ?? null;
}

const MAX_BODY = 256 * 1024;
const MAX_OUTPUT = 200_000;
const MAX_PROMPT = 50_000;
const MAX_REDIRECT = 2_000;

function send(res: ServerResponse, status: number, body: unknown, log: (status: number) => void): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(text);
  log(status);
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooBig = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(tooBig ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(null));
  });
}

export function startHelperApi(o: {
  host: string;
  port: number;
  tokenHash: Buffer;
  runner: JobRunner;
  now?: () => string;
}): Promise<{ url: string; close(): Promise<void> }> {
  const now = o.now ?? (() => new Date().toISOString());
  const jobs = new Map<string, Job>();

  const authorized = (req: IncomingMessage): boolean => {
    const header = req.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
    const token = header.slice("Bearer ".length);
    if (token.length === 0) return false;
    const digest = createHash("sha256").update(token).digest();
    if (digest.length !== o.tokenHash.length) return false;
    return timingSafeEqual(digest, o.tokenHash);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? "GET";
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const log = (status: number) => console.log(`${method} ${pathname} ${status}`);

    if (!authorized(req)) {
      send(res, 401, { error: "unauthorized" }, log);
      return;
    }

    if (method === "POST" && pathname === "/v1/jobs") {
      const type = req.headers["content-type"] ?? "";
      if (!type.toLowerCase().includes("application/json")) {
        send(res, 415, { error: "json only" }, log);
        return;
      }
      const raw = await readBody(req);
      if (raw === null) {
        send(res, 413, { error: "body too large" }, log);
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        send(res, 400, { error: "invalid json" }, log);
        return;
      }
      const input = (body ?? {}) as { manifest?: unknown; prompt?: unknown; files?: unknown; web?: unknown };
      const checked = checkManifest(input.manifest);
      if (!checked.ok) {
        send(res, 400, { error: "bad manifest", problems: checked.problems }, log);
        return;
      }
      if (typeof input.prompt !== "string" || input.prompt.length < 1 || input.prompt.length > MAX_PROMPT) {
        send(res, 400, { error: "prompt must be 1 to 50000 characters" }, log);
        return;
      }
      let files: InputFile[] | undefined;
      if (input.files !== undefined) {
        const f = checkInputFiles(input.files);
        if (!f.ok) {
          send(res, 400, { error: `files: ${f.problem}` }, log);
          return;
        }
        files = f.files;
      }
      if (input.web !== undefined && input.web !== true) {
        send(res, 400, { error: "web: true, or left out" }, log);
        return;
      }
      if (input.web === true && files !== undefined) {
        send(res, 400, { error: "a job reads supplied files or the web, never both" }, log);
        return;
      }
      const manifest = checked.manifest;
      if (jobs.has(manifest.jobId)) {
        send(res, 409, { error: "job already exists" }, log);
        return;
      }
      const job: Job = {
        jobId: manifest.jobId,
        state: "running",
        lastStep: "",
        startedAt: now(),
        endedAt: null,
        result: null,
      };
      jobs.set(job.jobId, job);
      send(res, 202, { jobId: job.jobId }, log);

      void o.runner
        .start(
          manifest,
          input.prompt,
          (line) => {
            job.lastStep = line;
          },
          files,
          input.web === true,
        )
        .then((result) => {
          // Stopped by the owner: the stop's result stands, but what the job's key spent is the runner's to say.
          if (job.state === "stopped" && job.result && !result.reasons.some((r) => r.startsWith("the stop was not verified"))) {
            job.result.pence = result.pence;
            if (result.usage) job.result.usage = result.usage;
            return;
          }
          if (job.state !== "running" && job.state !== "stopped") return;
          job.result = { ...result, output: result.output.slice(0, MAX_OUTPUT) };
          job.state = result.verdict === "passed" ? "passed" : "failed";
          job.endedAt = now();
        })
        .catch((err: unknown) => {
          if (job.state !== "running") return;
          const message = err instanceof Error ? err.message : String(err);
          job.result = {
            verdict: "failed",
            reasons: [`the helper failed: ${message}`],
            output: "",
            pence: 0,
          };
          job.state = "failed";
          job.endedAt = now();
        });
      return;
    }

    const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
    if (method === "GET" && resultMatch) {
      const job = jobs.get(decodeURIComponent(resultMatch[1]));
      if (!job) {
        send(res, 404, { error: "unknown job" }, log);
        return;
      }
      if (job.state === "running" || !job.result) {
        send(res, 409, { error: "job still running" }, log);
        return;
      }
      send(
        res,
        200,
        {
          verdict: job.result.verdict,
          reasons: job.result.reasons,
          output: job.result.output.slice(0, MAX_OUTPUT),
          pence: job.result.pence,
          ...(job.result.usage ? { usage: job.result.usage } : {}),
        },
        log,
      );
      return;
    }

    const stopMatch = /^\/v1\/jobs\/([^/]+)\/stop$/.exec(pathname);
    if (method === "POST" && stopMatch) {
      const job = jobs.get(decodeURIComponent(stopMatch[1]));
      if (!job) {
        send(res, 404, { error: "unknown job" }, log);
        return;
      }
      // The first answer may have been lost on the way, and this be the second time of asking: it gets the same answer.
      const before = notStopped(job);
      if (before !== null) {
        send(res, 500, { error: `stop failed: ${before}` }, log);
        return;
      }
      if (job.state === "running") {
        try {
          await o.runner.stop(job.jobId);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          job.notStopped = message;
          send(res, 500, { error: `stop failed: ${message}` }, log);
          return;
        }
        // Another asker's stop may have failed while this one waited.
        const since = notStopped(job);
        if (since !== null) {
          send(res, 500, { error: `stop failed: ${since}` }, log);
          return;
        }
        job.state = "stopped";
        job.endedAt = now();
        job.result = {
          verdict: "failed",
          reasons: ["stopped"],
          output: job.result?.output ?? "",
          pence: job.result?.pence ?? 0,
          ...(job.result?.usage ? { usage: job.result.usage } : {}),
        };
      }
      send(res, 202, { jobId: job.jobId, state: job.state }, log);
      return;
    }

    const redirectMatch = /^\/v1\/jobs\/([^/]+)\/redirect$/.exec(pathname);
    if (method === "POST" && redirectMatch) {
      const type = req.headers["content-type"] ?? "";
      if (!type.toLowerCase().includes("application/json")) {
        send(res, 415, { error: "json only" }, log);
        return;
      }
      const raw = await readBody(req);
      if (raw === null) {
        send(res, 413, { error: "body too large" }, log);
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        send(res, 400, { error: "invalid json" }, log);
        return;
      }
      const input = (body ?? {}) as { text?: unknown };
      if (
        typeof input.text !== "string" ||
        input.text.length < 1 ||
        input.text.length > MAX_REDIRECT ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(input.text)
      ) {
        send(
          res,
          400,
          { error: "text must be 1 to 2000 characters with no control characters other than newline and tab" },
          log,
        );
        return;
      }
      const job = jobs.get(decodeURIComponent(redirectMatch[1]));
      if (!job) {
        send(res, 404, { error: "unknown job" }, log);
        return;
      }
      if (job.state !== "running") {
        send(res, 409, { error: "job is not running" }, log);
        return;
      }
      if (!o.runner.redirect) {
        send(res, 501, { error: "this runner cannot take a new instruction" }, log);
        return;
      }
      try {
        await o.runner.redirect(job.jobId, input.text);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        send(res, 500, { error: `redirect failed: ${message}` }, log);
        return;
      }
      send(res, 202, { jobId: job.jobId, state: job.state }, log);
      return;
    }

    const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
    if (method === "GET" && jobMatch) {
      const job = jobs.get(decodeURIComponent(jobMatch[1]));
      if (!job) {
        send(res, 404, { error: "unknown job" }, log);
        return;
      }
      if (job.state === "running") o.runner.renew?.(job.jobId);
      send(
        res,
        200,
        {
          jobId: job.jobId,
          state: job.state,
          lastStep: job.lastStep,
          startedAt: job.startedAt,
          endedAt: job.endedAt,
        },
        log,
      );
      return;
    }

    send(res, 404, { error: "not found" }, log);
  };
  // An address that cannot be read (such as "//") throws above, before the token is looked at: answer it, never fall over.
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else { res.writeHead(400); res.end(); }
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port, o.host, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : o.port;
      const host = o.host.includes(":") ? `[${o.host}]` : o.host;
      resolve({
        url: `http://${host}:${port}`,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}
