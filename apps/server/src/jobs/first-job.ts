// Stage 1's pass mark, from the Record machine (order R1): stage 0's check 2 again, now through AGNTI.
// A research brief from supplied files, sent over the helper link to the workshop, run there by the real
// runner (an engine over ACP in the sandbox, on a capped gateway key), and returned with a verdict.
//
//   node apps/server/src/jobs/first-job.ts <folder of files> "<question>"
//
// Reads the helper link from the same settings as the server: AGNTI_HELPER_URL, AGNTI_HELPER_TOKEN_PATH,
// AGNTI_ENGINE_RESEARCH, AGNTI_ENGINE_BUILD, AGNTI_ENGINE_VERSION, AGNTI_JOB_MODELS, AGNTI_JOB_TIME_LIMIT_S.
// Budget 0 pence. The gateway door only: no web. Prints each new step, then the verdict, the answer and the spend.
// Reads only the named folder's files and the token file. Writes nothing.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkManifest } from "../../../../packages/shared/src/manifest.ts";
import type { Manifest } from "../../../../packages/shared/src/manifest.ts";
import { checkInputFiles } from "../../../../packages/engines/src/files-research.ts";
import type { InputFile } from "../../../../packages/engines/src/files-research.ts";
import { Dispatch } from "./dispatch.ts";
import type { DispatchResult, DispatchStatus } from "./dispatch.ts";
import { linkSettings, readToken } from "./link.ts";

export interface FirstJobDispatch {
  start(manifest: object, prompt: string, files?: InputFile[]): Promise<void>;
  status(jobId: string): Promise<DispatchStatus>;
  result(jobId: string): Promise<DispatchResult | null>;
  stop(jobId: string): Promise<void>;
}

/** check2-YYYYMMDD-HHMM in UTC: a job id the helper and the gateway both accept. */
export function firstJobId(now: Date): string {
  const t = now.toISOString();
  return `check2-${t.slice(0, 4)}${t.slice(5, 7)}${t.slice(8, 10)}-${t.slice(11, 13)}${t.slice(14, 16)}`;
}

export function firstJobManifest(o: {
  jobId: string;
  adapter: string;
  version: string;
  models: string[];
  timeLimitSeconds: number;
  now: Date;
}): Manifest {
  const manifest: Manifest = {
    manifestVersion: 1,
    jobId: o.jobId,
    engine: { adapter: o.adapter, version: o.version },
    modelRoute: { allowedModels: o.models },
    environment: { network: "gateway", timeLimitSeconds: o.timeLimitSeconds },
    authority: { read: [], write: [], tools: [], mayAskFor: [] },
    budget: { currency: "GBP", limitMinor: 0 },
    deadline: new Date(o.now.getTime() + (o.timeLimitSeconds + 300) * 1000).toISOString(),
  };
  const checked = checkManifest(manifest);
  if (!checked.ok) throw new Error(`the manifest is not valid: ${checked.problems.map((p) => `${p.path} ${p.message}`).join("; ")}`);
  return checked.manifest;
}

/** The folder's plain files (not hidden, not links, not folders), by name. Checked as the helper will check them. */
export function readInputFolder(dir: string): InputFile[] {
  const files: InputFile[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const path = join(dir, name);
    const info = lstatSync(path);
    if (info.isSymbolicLink()) throw new Error(`${name}: links are not read`);
    if (!info.isFile()) continue;
    files.push({ name, text: readFileSync(path, "utf8") });
  }
  const checked = checkInputFiles(files);
  if (!checked.ok) throw new Error(checked.problem);
  return checked.files;
}

export async function runFirstJob(o: {
  dispatch: FirstJobDispatch;
  manifest: Manifest;
  question: string;
  files: InputFile[];
  everyMs: number;
  /** Give up and stop the job after this long, in ms. */
  waitMs: number;
  print: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<{ code: number; result: DispatchResult | null }> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const jobId = o.manifest.jobId;
  await o.dispatch.start(o.manifest, o.question, o.files);
  o.print(`started ${jobId}: ${o.files.length} file(s), budget 0p, gateway door only`);
  const until = now() + o.waitMs;
  let last = "";
  for (;;) {
    const s = await o.dispatch.status(jobId);
    if (s.lastStep && s.lastStep !== last) {
      last = s.lastStep;
      o.print(`step: ${last}`);
    }
    if (s.state !== "running") break;
    if (now() > until) {
      o.print("taking too long: asking the helper to stop it");
      await o.dispatch.stop(jobId);
      break;
    }
    await sleep(o.everyMs);
  }
  let result: DispatchResult | null = null;
  for (let i = 0; i < 10 && result === null; i++) {
    result = await o.dispatch.result(jobId);
    if (result === null) await sleep(o.everyMs);
  }
  if (result === null) {
    o.print("no result came back");
    return { code: 1, result };
  }
  o.print(`verdict: ${result.verdict}`);
  for (const r of result.reasons) o.print(`reason: ${r}`);
  o.print(`spent: ${result.pence}p${result.usage ? `, ${result.usage.requests} model request(s)${result.usage.known ? "" : " (not read back)"}` : ""}`);
  if (result.output) o.print(`--- answer\n${result.output}`);
  return { code: result.verdict === "passed" ? 0 : 1, result };
}

async function main(args: string[]): Promise<number> {
  if (args.length !== 2) {
    console.error('usage: node apps/server/src/jobs/first-job.ts <folder of files> "<question>"');
    return 1;
  }
  try {
    const link = linkSettings(process.env);
    if (link === null) throw new Error("set AGNTI_HELPER_URL: the helper link is off");
    const files = readInputFolder(args[0]);
    const now = new Date();
    const manifest = firstJobManifest({
      jobId: firstJobId(now),
      adapter: link.adapter.research,
      version: link.adapterVersion,
      models: link.models,
      timeLimitSeconds: link.timeLimitSeconds,
      now,
    });
    const dispatch = new Dispatch({ baseUrl: link.baseUrl, token: readToken(link.helperTokenPath) });
    const { code } = await runFirstJob({
      dispatch,
      manifest,
      question: args[1],
      files,
      everyMs: 2000,
      waitMs: (link.timeLimitSeconds + 120) * 1000,
      print: (line) => console.log(line),
    });
    return code;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
