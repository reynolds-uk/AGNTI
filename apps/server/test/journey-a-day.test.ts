// One whole day through the server: first sign-in, notes, search, a cited answer,
// a spend approval, a dry workshop job, activity, the next morning's brief, the
// whole-record export and a check that confidential material stays out of every
// model, brief and notice.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { startHelperApi } from "../../helper/src/api.ts";
import type { JobRunner } from "../../helper/src/api.ts";
import { dryRunner } from "../../helper/src/dry-runner.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { exportAll } from "../src/record/export-all.ts";
import type { Item } from "../src/record/record.ts";
import { newMorningBriefState, runMorningBrief } from "../src/http/stage4-routes.ts";
import type { Brief } from "../src/brief/morning.ts";
import type { BriefNotice, BriefPush } from "../src/notify/brief-push.ts";
import { firstDayRows } from "../../web/src/first-day-model.ts";
import { TODAY_EMPTY_TITLE, todayLines, todaySurface } from "../../web/src/today-model.ts";
import { workSurface } from "../../web/src/work-model.ts";
import type { JobRow } from "../../web/src/work-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const START = "2026-12-25T07:00:00.000Z";
const NEXT_MORNING = "2026-12-26T07:00:00.000Z";
const SINCE = "2026-12-25T00:00:00.000Z";
const PROJECT_NAME = "Garden studio";
const NOTE_ROOF = "The garden studio roof uses larch cladding.";
const NOTE_BENCH = "The garden studio bench is made of oak.";
const NOTE_DOOR = "The garden studio door has a brass handle.";
const DECISION = "Use larch cladding on the garden studio walls.";
const PROMISE = "Send the studio drawings today.";
const MARKER = "QUILLZEBRA";
const CONFIDENTIAL_NOTE = `The confidential garden studio bench invoice code is ${MARKER}.`;
const QUESTION = "Which wood is the bench made of?";
const ANSWER = "The bench is made of oak [1].";
const JOB_TITLE = "Research the studio cladding";
const JOB_ASK = "Find three suppliers for the studio cladding.";
const BUDGET_PENCE = 120;
const JOB_SPEND = 37;
const JOB_RESULT = "Found three larch cladding suppliers";
const HELPER_STEPS = ["read the brief", "worked", "checked"];
const ENV_KEYS = [
  "AGNTI_MODEL",
  "AGNTI_MODEL_URL",
  "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS",
  "AGNTI_CONTEXT_WORDS",
] as const;
// Built at run time so no secret-looking value sits in the file.
const helperWord = "agk_" + "x".repeat(32);
const helperHash = createHash("sha256").update(helperWord).digest();

type Job = {
  id: string;
  title: string;
  lane: string;
  status: string;
  model: string | null;
  budgetPence: number;
  spentPence: number;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
};

type Approval = {
  id: string;
  jobId: string;
  jobTitle?: string;
  amountPence: number;
  reason: string;
  state: string;
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: string | null;
};

type Started = { job: Job; approvalId: string | null };
type Detail = { job: Job; approvals: Approval[]; steps: { at: string; line: string }[] };
type Today = {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string; endedAt: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string; minutes: number }[];
  commitments: { id: number; text: string; due: string | null }[];
};
type ActivityEvent = {
  at: string;
  kind: string;
  title: string;
  project: string | null;
  opens: string | null;
};
type ModelRequest = {
  model: string;
  messages: { role: string; content: string }[];
  stream: boolean;
  max_tokens: number;
};

let root = "";
let dataDir = "";
let helper: Awaited<ReturnType<typeof openHelper>>;
let model: Awaited<ReturnType<typeof listenModel>>;
let server: Running;
let cookie = "";
let restoreEnv: (() => void) | undefined;
let nowMs = Date.parse(START);
const modelRequests: ModelRequest[] = [];
const briefModelInputs: Brief[] = [];
let projectId = 0;
let noteRoofId = 0;
let noteBenchId = 0;
let noteDoorId = 0;
let decisionId = 0;
let promiseId = 0;
let privateId = 0;
let jobId = "";
let approvalId = "";
let finishedJob: Job | null = null;
let morningBrief: Brief | null = null;
let morningNotice: BriefNotice | null = null;

const nowIso = () => new Date(nowMs).toISOString();
const at = (iso: string) => {
  nowMs = Date.parse(iso);
};
const advance = (minutes: number) => {
  nowMs += minutes * 60_000;
};

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-journey-a-day-"));
}

const codeIn = (dir: string) => readFileSync(join(dir, "sign-in-code.txt"), "utf8").trim();

async function signIn(): Promise<string> {
  const response = await fetch(`${server.url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(dataDir) }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function get<T>(path: string): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`${server.url}${path}`, { headers: { cookie } });
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) as T, text };
}

async function post<T>(path: string, body: unknown): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`${server.url}${path}`, {
    method: "POST",
    headers: { ...H, Origin: server.url, cookie },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) as T, text };
}

function linkFor(url: string, place: string): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath: place,
    everyMs: 20,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

async function openHelper(options: {
  stepMs: number;
  steps?: string[];
  reasons?: string[];
  pence?: number;
}) {
  const dry = dryRunner({ stepMs: options.stepMs, steps: options.steps });
  const started: string[] = [];
  const runner: JobRunner = {
    async start(manifest, prompt, onStep) {
      started.push(manifest.jobId);
      const result = await dry.start(manifest, prompt, onStep);
      if (result.verdict !== "passed") return result;
      return {
        ...result,
        reasons: options.reasons ?? result.reasons,
        pence: options.pence ?? result.pence,
      };
    },
    stop: dry.stop,
    redirect: dry.redirect,
  };
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash: helperHash, runner });
  return { url: api.url, started, close: () => api.close() };
}

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

async function listenModel(requests: ModelRequest[]) {
  const modelServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ModelRequest;
      requests.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(modelLine(ANSWER));
      res.end("data: [DONE]\n\n");
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    modelServer.once("error", reject);
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  const address = modelServer.address();
  if (!address || typeof address === "string") throw new Error("model stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => {
      modelServer.close(() => resolve());
      modelServer.closeAllConnections();
    }),
  };
}

function setModelEnv(url: string): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = url;
  return () => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function collapsedSteps(steps: { line: string }[]): string[] {
  const out: string[] = [];
  for (const step of steps) {
    if (out.at(-1) !== step.line) out.push(step.line);
  }
  return out;
}

function readTree(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...readTree(full));
    else if (entry.isFile()) out.push(readFileSync(full, "utf8"));
  }
  return out;
}

async function waitFor<T>(read: () => Promise<T | null>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

before(async () => {
  root = tempRoot();
  dataDir = join(root, "data");
  const place = join(root, "helper-token");
  writeFileSync(place, `${helperWord}\n`, { mode: 0o600 });
  chmodSync(place, 0o600);
  nowMs = Date.parse(START);
  helper = await openHelper({
    stepMs: 80,
    steps: HELPER_STEPS,
    reasons: [JOB_RESULT],
    pence: JOB_SPEND,
  });
  model = await listenModel(modelRequests);
  restoreEnv = setModelEnv(model.url);
  server = await startServer({
    dataDir,
    port: 0,
    now: nowIso,
    link: linkFor(helper.url, place),
  });
});

after(async () => {
  if (server) await server.close();
  if (helper) await helper.close();
  if (model) await model.close();
  if (restoreEnv) restoreEnv();
  if (root) rmSync(root, { recursive: true, force: true });
});

test("(1) at 07:00 a first sign-in on an empty record opens Today on the welcome", async () => {
  assert.equal(nowIso(), START);
  const signedOut = await fetch(`${server.url}/api/today`);
  assert.equal(signedOut.status, 401);
  await signedOut.text();
  cookie = await signIn();

  const session = await get<{ signedIn: boolean }>("/api/session");
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, { signedIn: true, passkey: false });

  const today = await get<Today>("/api/today");
  assert.equal(today.status, 200);
  assert.deepEqual(today.body, {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [],
    commitments: [],
    zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  });

  const brief = await get<Brief & { madeAt: string }>("/api/brief");
  assert.equal(brief.status, 200);
  assert.equal(brief.body.headline, "Nothing needs you this morning.");
  assert.deepEqual(brief.body.sections, []);
  assert.equal(brief.body.madeAt, START);

  const packs = await get<{ packs: unknown[] }>("/api/packs");
  assert.equal(packs.status, 200);
  assert.deepEqual(packs.body.packs, []);

  const startHere = firstDayRows({});
  assert.equal(startHere[0]?.title, "Bring in notes you already have");
  assert.equal(startHere.some((row) => row.done), false);
  const lines = todayLines({
    approvals: today.body.approvals,
    jobs: [],
    stuck: today.body.stuck,
    commitments: today.body.commitments,
  }, new Date(nowMs));
  assert.deepEqual(lines, []);

  const surface = todaySurface({
    online: true,
    loading: false,
    error: null,
    lines,
    startHereRows: startHere,
    brief: brief.body,
    briefLoading: false,
    briefError: null,
  });
  assert.equal(surface.kind, "empty");
  if (surface.kind === "empty") {
    assert.equal(surface.title, TODAY_EMPTY_TITLE);
    assert.equal(surface.startHereRows[0]?.title, "Bring in notes you already have");
    assert.equal(surface.brief.kind, "ready");
  }
});

test("(2) three notes, a decision and a promise due today are saved into a project, with one confidential note", async () => {
  at("2026-12-25T07:10:00.000Z");
  const made = await post<{ id: number }>("/api/projects", {
    name: PROJECT_NAME,
    life: "personal",
  });
  assert.equal(made.status, 201);
  projectId = made.body.id;

  const save = async (kind: Item["kind"], text: string): Promise<Item> => {
    const saved = await post<{ item: Item }>("/api/records", { kind, text, projectId });
    assert.equal(saved.status, 201, `${kind}: ${text}`);
    assert.equal(saved.body.item.projectId, projectId);
    assert.equal(saved.body.item.kind, kind);
    assert.equal(saved.body.item.text, text);
    return saved.body.item;
  };

  const roof = await save("note", NOTE_ROOF);
  advance(1);
  const bench = await save("note", NOTE_BENCH);
  advance(1);
  const door = await save("note", NOTE_DOOR);
  advance(1);
  const decision = await save("decision", DECISION);
  advance(1);
  const promise = await save("commitment", PROMISE);
  assert.equal(promise.origin, "said");
  assert.equal(promise.source.kind, "conversation");
  assert.equal(promise.source.title, "Said in AGNTI");
  noteRoofId = roof.id;
  noteBenchId = bench.id;
  noteDoorId = door.id;
  decisionId = decision.id;
  promiseId = promise.id;

  advance(1);
  const privateItem = server.store.save({
    kind: "note",
    text: CONFIDENTIAL_NOTE,
    origin: "said",
    sourceId: bench.source.id,
    projectId,
    confidential: true,
  });
  privateId = privateItem.id;
  const readPrivate = await get<{ item: Item }>(`/api/records/${privateId}`);
  assert.equal(readPrivate.status, 200);
  assert.equal(readPrivate.body.item.confidential, true);
  assert.equal(readPrivate.body.item.text, CONFIDENTIAL_NOTE);

  const project = await get<{ project: { id: number; name: string; total: number; counts: Record<string, number> }; items: Item[] }>(
    `/api/projects/${projectId}/items`,
  );
  assert.equal(project.status, 200);
  assert.equal(project.body.project.name, PROJECT_NAME);
  assert.equal(project.body.project.total, 5);
  assert.deepEqual(project.body.project.counts, { fact: 0, decision: 1, commitment: 1, note: 3 });
  assert.deepEqual(
    new Set(project.body.items.map((item) => item.text)),
    new Set([NOTE_ROOF, NOTE_BENCH, NOTE_DOOR, DECISION, PROMISE]),
  );
  assert.equal(project.body.items.some((item) => item.id === privateId), false);
});

test("(3) Today lists the promise due today and search finds a note by a word in it", async () => {
  const today = await get<Today>("/api/today");
  assert.equal(today.status, 200);
  const promise = today.body.commitments.find((entry) => entry.id === promiseId);
  assert.ok(promise);
  assert.equal(promise.text, PROMISE);
  assert.equal(promise.due, "2026-12-25");

  const lines = todayLines({
    approvals: today.body.approvals,
    jobs: [],
    stuck: today.body.stuck,
    commitments: today.body.commitments,
  }, new Date(nowMs));
  const line = lines.find((entry) => entry.key === `commitment-${promiseId}`);
  assert.ok(line);
  assert.equal(line.group, "due");
  assert.equal(line.title, PROMISE);
  assert.equal(line.detail, "Due today");

  const found = await get<{ hits: { item: Item; match: string }[] }>(
    `/api/search?q=${encodeURIComponent("brass")}`,
  );
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.hits.map((hit) => hit.item.id), [noteDoorId]);
  const hit = found.body.hits[0];
  assert.equal(hit.match, "exact");
  assert.equal(hit.item.text, NOTE_DOOR);
  assert.equal(hit.item.kind, "note");
  assert.equal(hit.item.projectId, projectId);
  assert.equal(hit.item.source.title, "Said in AGNTI");
});

test("(4) a question is asked and the answer cites the right note", async () => {
  const response = await fetch(`${server.url}/api/chat`, {
    method: "POST",
    headers: { ...H, Origin: server.url, cookie },
    body: JSON.stringify({ question: QUESTION, conversationId: "journey-a-day" }),
  });
  assert.equal(response.status, 200);
  const raw = await response.text();
  const events = raw.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)).filter((e) => e.type !== "turn");

  assert.equal(events[0]?.type, "sources");
  const sources = events[0].sources as { id: number; kind: string; text: string; n: number }[];
  assert.deepEqual(sources.map((source) => source.id), [noteBenchId]);
  assert.equal(sources[0].n, 1);
  assert.equal(sources[0].kind, "note");
  assert.equal(sources[0].text, NOTE_BENCH);

  const answer = events.filter((event) => event.type === "delta").map((event) => event.text).join("");
  assert.equal(answer, ANSWER);
  assert.equal(events.at(-1)?.type, "done");
  assert.deepEqual(events.at(-1)?.used, [1]);
  assert.equal(events.some((event) => event.type === "error"), false);

  const cited = await get<{ item: Item }>(`/api/records/${noteBenchId}`);
  assert.equal(cited.status, 200);
  assert.equal(cited.body.item.text, NOTE_BENCH);
  assert.equal(cited.body.item.projectId, projectId);

  assert.equal(modelRequests.length, 1);
  assert.equal(modelRequests[0].model, "stand-in-model");
  const prompt = JSON.stringify(modelRequests[0]);
  assert.equal(prompt.includes(NOTE_BENCH), true);
});

test("(5) a job started with a spend cap asks for a yes, and Today and Work show it needing you", async () => {
  at("2026-12-25T09:00:00.000Z");
  const started = await post<Started>("/api/jobs", {
    title: JOB_TITLE,
    lane: "research",
    ask: JOB_ASK,
    budgetPence: BUDGET_PENCE,
  });
  assert.equal(started.status, 201);
  jobId = started.body.job.id;
  approvalId = started.body.approvalId ?? "";
  assert.ok(approvalId.length > 0);
  assert.equal(started.body.job.status, "needs-you");
  assert.equal(started.body.job.budgetPence, BUDGET_PENCE);
  assert.equal(started.body.job.spentPence, 0);
  assert.equal(helper.started.includes(jobId), false, "a waiting job has not reached the workshop");

  const approvals = await get<{ approvals: Approval[] }>("/api/approvals");
  assert.equal(approvals.status, 200);
  assert.equal(approvals.body.approvals.length, 1);
  const approval = approvals.body.approvals[0];
  assert.equal(approval.id, approvalId);
  assert.equal(approval.jobId, jobId);
  assert.equal(approval.jobTitle, JOB_TITLE);
  assert.equal(approval.amountPence, BUDGET_PENCE);
  assert.equal(approval.state, "waiting");
  assert.equal(approval.answeredAt, null);
  assert.equal(approval.reason, "Spend up to £1.20 on: Research the studio cladding");

  const today = await get<Today>("/api/today");
  assert.equal(today.status, 200);
  assert.ok(today.body.approvals.some((entry) => entry.id === approvalId && entry.jobTitle === JOB_TITLE));
  assert.ok(today.body.needsYou.some((entry) => entry.id === jobId && entry.title === JOB_TITLE));
  const lines = todayLines({
    approvals: today.body.approvals,
    jobs: [],
    stuck: today.body.stuck,
    commitments: today.body.commitments,
  }, new Date(nowMs));
  assert.ok(lines.some((line) => line.key === `approval:${approvalId}`));

  const needs = await get<{ jobs: JobRow[] }>("/api/jobs?filter=needs-you");
  assert.equal(needs.status, 200);
  assert.deepEqual(needs.body.jobs.map((entry) => entry.id), [jobId]);
  assert.equal(needs.body.jobs[0].status, "needs-you");
  const work = workSurface({
    online: true,
    loading: false,
    error: null,
    jobs: [needs.body.jobs[0]],
    approvals: approvals.body.approvals,
    filter: "needs-you",
  });
  assert.ok(work.kind === "one" || work.kind === "many");
  if (work.kind === "one" || work.kind === "many") {
    assert.equal(work.approvals.length, 1);
    assert.equal(work.approvals[0].jobTitle, JOB_TITLE);
    assert.equal(work.approvals[0].amountPence, BUDGET_PENCE);
    assert.equal(work.approvals[0].jobId, jobId);
    assert.equal(work.rows.some((row) => row.id === jobId), false, "the job is shown once, as its approval");
  }
  assert.equal(decisionId > 0, true);
  assert.equal(noteRoofId > 0, true);
});

test("(6) the approval is given and the job finishes with a result", async () => {
  at("2026-12-25T09:05:00.000Z");
  const answered = await post<{ approval: Approval; job: Job }>(
    `/api/approvals/${encodeURIComponent(approvalId)}`,
    { answer: "approve" },
  );
  assert.equal(answered.status, 200);
  assert.equal(answered.body.approval.state, "approved");
  assert.equal(answered.body.approval.answeredHow, "session");
  assert.equal(answered.body.approval.amountPence, BUDGET_PENCE);
  assert.ok(answered.body.approval.answeredAt);
  assert.equal(answered.body.job.status, "queued");

  const detail = await waitFor(async () => {
    const reply = await get<Detail>(`/api/jobs/${encodeURIComponent(jobId)}`);
    return reply.status === 200 && reply.body.job.status === "passed" ? reply.body : null;
  }, 6000, "the approved job to finish");

  finishedJob = detail.job;
  assert.equal(detail.job.status, "passed");
  assert.equal(detail.job.verdict, JOB_RESULT);
  assert.equal(detail.job.budgetPence, BUDGET_PENCE);
  assert.equal(detail.job.spentPence, JOB_SPEND);
  assert.ok(detail.job.spentPence <= detail.job.budgetPence);
  assert.ok(detail.job.startedAt);
  assert.ok(detail.job.endedAt);
  assert.equal(detail.approvals.length, 1);
  assert.equal(detail.approvals[0].id, approvalId);
  assert.equal(detail.approvals[0].state, "approved");
  assert.deepEqual(collapsedSteps(detail.steps), HELPER_STEPS);
  assert.equal(helper.started.includes(jobId), true);

  const finished = await get<{ jobs: Job[] }>("/api/jobs?filter=finished");
  assert.equal(finished.status, 200);
  assert.ok(finished.body.jobs.some((job) => job.id === jobId && job.verdict === JOB_RESULT));

  const waiting = await get<Today>("/api/today");
  assert.equal(waiting.body.approvals.some((entry) => entry.id === approvalId), false);
  assert.equal(waiting.body.needsYou.some((entry) => entry.id === jobId), false);
});

test("(7) since you last looked lists the job and the notes, newest first", async () => {
  at("2026-12-25T09:30:00.000Z");
  const reply = await get<{ events: ActivityEvent[] }>(
    `/api/activity?since=${encodeURIComponent(SINCE)}`,
  );
  assert.equal(reply.status, 200);
  const events = reply.body.events;
  const times = events.map((event) => Date.parse(event.at));
  assert.ok(times.every((time) => Number.isFinite(time)));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));

  assert.deepEqual(
    events.map((event) => [event.kind, event.title]),
    [
      ["job-finished", JOB_TITLE],
      ["approval-asked", JOB_TITLE],
      ["added", "A confidential item"],
      ["added", PROMISE],
      ["added", DECISION],
      ["added", NOTE_DOOR],
      ["added", NOTE_BENCH],
      ["added", NOTE_ROOF],
    ],
  );
  assert.equal(JSON.stringify(events).includes(MARKER), false);
  assert.ok(finishedJob);
  assert.equal(events[0].at, finishedJob.endedAt);
});

test("(8) the next morning's brief names the finished job and the promise that is due", async () => {
  at(NEXT_MORNING);
  const notices: BriefNotice[] = [];
  const push: BriefPush = async (notice) => {
    notices.push({ ...notice });
  };
  const modelForBrief = (brief: Brief, context: { now: string }): string => {
    briefModelInputs.push({
      headline: brief.headline,
      sections: brief.sections.map((section) => ({
        title: section.title,
        lines: [...section.lines],
      })),
    });
    assert.equal(context.now, NEXT_MORNING);
    return `Your morning at a glance: ${brief.headline}`;
  };

  const run = await runMorningBrief({
    db: server.store.db,
    now: nowIso,
    model: modelForBrief,
    push,
    state: newMorningBriefState(),
  });
  assert.equal(run.due, true);
  assert.equal(run.sent, true);
  assert.equal(run.usedModel, true);
  assert.equal(run.madeAt, NEXT_MORNING);
  assert.ok(run.brief);
  morningBrief = run.brief;

  const finishedSection = run.brief.sections.find((section) => section.title === "Finished since yesterday");
  assert.ok(finishedSection);
  assert.deepEqual(finishedSection.lines, [`${JOB_TITLE}: passed`]);
  const dueSection = run.brief.sections.find((section) => section.title === "Overdue");
  assert.ok(dueSection);
  assert.deepEqual(dueSection.lines, [PROMISE]);
  assert.equal(briefModelInputs.length, 1);
  assert.equal(JSON.stringify(run.brief).includes(MARKER), false);

  const routeBrief = await get<Brief & { madeAt: string }>("/api/brief");
  assert.equal(routeBrief.status, 200);
  assert.equal(routeBrief.body.madeAt, NEXT_MORNING);
  assert.deepEqual(
    routeBrief.body.sections.find((section) => section.title === "Finished since yesterday")?.lines,
    [`${JOB_TITLE}: passed`],
  );
  assert.deepEqual(
    routeBrief.body.sections.find((section) => section.title === "Overdue")?.lines,
    [PROMISE],
  );

  assert.equal(notices.length, 1);
  morningNotice = notices[0];
  assert.equal(notices[0].title, "Your morning brief");
  assert.equal(notices[0].body, "1 finished · 1 overdue");
});

test("(9) the whole record is exported and holds every item made, and no secret", async () => {
  const out = join(root, "export");
  const result = exportAll(server.store, out, { includeConfidential: true });
  assert.equal(result.format, 1);
  assert.equal(result.schema, server.store.schemaVersion());
  assert.equal(result.confidentialLeftOut, 0);

  const json = JSON.parse(readFileSync(join(out, "record.json"), "utf8")) as {
    format: number;
    schema: number;
    items: { id: number; kind: string; text: string; projectId: number | null; confidential: boolean }[];
  };
  assert.equal(json.format, 1);
  assert.equal(json.schema, server.store.schemaVersion());
  const allIds = (server.store.db.prepare("SELECT id FROM records ORDER BY id").all() as { id: number }[])
    .map((row) => Number(row.id));
  assert.deepEqual(json.items.map((item) => item.id), allIds);
  const texts = json.items.map((item) => item.text);
  for (const text of [NOTE_ROOF, NOTE_BENCH, NOTE_DOOR, DECISION, PROMISE, CONFIDENTIAL_NOTE]) {
    assert.ok(texts.includes(text), `the export is missing ${text}`);
  }
  const privateRow = json.items.find((item) => item.id === privateId);
  assert.ok(privateRow);
  assert.equal(privateRow.confidential, true);
  assert.equal(privateRow.projectId, projectId);

  const markdown = readFileSync(join(out, `${PROJECT_NAME}.md`), "utf8");
  for (const text of [NOTE_ROOF, NOTE_BENCH, NOTE_DOOR, DECISION, PROMISE, CONFIDENTIAL_NOTE]) {
    assert.ok(markdown.includes(text), `the exported page is missing ${text}`);
  }

  const whole = readTree(out).join("\n");
  const code = codeIn(dataDir);
  const compact = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  assert.equal(whole.includes(helperWord), false, "the helper token is not in the export");
  assert.equal(whole.includes(code), false, "the sign-in code is not in the export");
  assert.equal(whole.toLowerCase().includes(compact.toLowerCase()), false, "the compact sign-in code is not in the export");
  const sessionValue = cookie.split("=")[1] ?? "";
  assert.ok(sessionValue.length > 0);
  assert.equal(whole.includes(sessionValue), false, "the session value is not in the export");
});

test("(10) nothing confidential made in step 2 appears in the brief, the notice words or the model's prompt", async () => {
  assert.ok(morningBrief);
  assert.ok(morningNotice);
  assert.equal(modelRequests.length, 1);
  assert.equal(briefModelInputs.length, 1);

  const routeBrief = await get<Brief>("/api/brief");
  assert.equal(routeBrief.status, 200);

  const places: [string, string][] = [
    ["the brief", JSON.stringify(morningBrief)],
    ["the brief route", JSON.stringify(routeBrief.body)],
    ["the brief model prompt", JSON.stringify(briefModelInputs)],
    ["the notice words", JSON.stringify(morningNotice)],
    ["the chat model's prompt", JSON.stringify(modelRequests)],
  ];
  for (const [where, text] of places) {
    assert.equal(text.includes(MARKER), false, `${where} leaked the confidential marker`);
    assert.equal(text.includes(CONFIDENTIAL_NOTE), false, `${where} leaked the confidential note`);
  }

  // The ordinary material really was in the model prompt and the notice stayed fixed words.
  assert.equal(JSON.stringify(modelRequests).includes(NOTE_BENCH), true);
  assert.equal(JSON.stringify(morningNotice).includes(JOB_TITLE), false);
  assert.equal(JSON.stringify(morningNotice).includes(PROMISE), false);
});
