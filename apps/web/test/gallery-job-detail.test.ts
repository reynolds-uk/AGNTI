import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/job-detail-data.ts";
import { getJob } from "../src/work-api.ts";
import type { FetchLike, JobDetail as ApiDetail } from "../src/work-api.ts";
import {
  JOB_DETAIL_EMPTY_TITLE,
  JOB_DETAIL_ERROR_TITLE,
  JOB_DETAIL_LOADING_LABEL,
  JOB_DETAIL_OFFLINE_BODY,
  JOB_DETAIL_OFFLINE_TITLE,
  JOB_DETAIL_OFFLINE_WHY,
  jobDetailSurface,
  verdictCard,
} from "../src/job-detail-model.ts";
import type {
  JobApproval as ModelApproval,
  JobDetailInput,
  JobDetailSurfaceInput,
} from "../src/job-detail-model.ts";
import { NOTE_GONE, NOTE_NOT_CURRENT } from "../src/job-notes-model.ts";
import type { GivenNote } from "../src/job-notes-model.ts";
import { RESULT_ANSWER_GONE, resultCard, resultView } from "../src/result-model.ts";
import type { ResultJob, ResultViewJob } from "../src/result-model.ts";

type State = (typeof states)[number];
type Reply = State["replies"][string];

interface SuccessBody {
  job: ApiDetail["job"];
  approvals: ApiDetail["approvals"];
  steps: NonNullable<ApiDetail["steps"]>;
  sources?: unknown[];
}

interface ReadResult {
  id: string;
  reply: Reply;
  job: ApiDetail["job"];
  approvals: ApiDetail["approvals"];
  steps: { at: string; line: string }[];
  pending: boolean;
  error: string | null;
}

const STATE_NAMES = [
  "Loading",
  "Just started",
  "One step",
  "Running with eight steps",
  "Stopping",
  "Waiting for approval",
  "Approvals answered",
  "Finished with a good verdict",
  "Finished, long result",
  "Kept in your notes",
  "Finished with a poor verdict",
  "Stopped by the person",
  "Failed with a plain reason",
  "Failed, with what it wrote",
  "Long titles",
  "Large amounts",
  "Error",
  "Offline",
  "Reading your notes",
  "Answer kept in the record",
  "Answer taken back",
  "Notes changed before it was sent",
];

const NOW = new Date("2026-12-20T09:10:00.000Z");

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "Just started": "empty",
  "One step": "one",
  "Running with eight steps": "many",
  Stopping: "many",
  "Waiting for approval": "many",
  "Approvals answered": "many",
  "Finished with a good verdict": "many",
  "Finished, long result": "many",
  "Kept in your notes": "many",
  "Finished with a poor verdict": "many",
  "Stopped by the person": "many",
  "Failed with a plain reason": "one",
  "Failed, with what it wrote": "many",
  "Long titles": "many",
  "Large amounts": "many",
  Error: "error",
  Offline: "offline",
  "Reading your notes": "many",
  "Answer kept in the record": "many",
  "Answer taken back": "many",
  "Notes changed before it was sent": "one",
};

const JOB_KEYS = [
  "id",
  "title",
  "lane",
  "status",
  "model",
  "budgetPence",
  "spentPence",
  "lastStep",
  "verdict",
  "createdAt",
  "startedAt",
  "endedAt",
];

const OPTIONAL_JOB_KEYS = [
  "ask",
  "projectId",
  "projectName",
  "result",
  "output",
  "answer",
  "sources",
];

const APPROVAL_KEYS = [
  "id",
  "jobId",
  "kind",
  "amountPence",
  "reason",
  "state",
  "createdAt",
  "expiresAt",
  "answeredAt",
  "answeredHow",
];

const STEP_KEYS = ["at", "line"];

function successBody(reply: Reply): SuccessBody | null {
  if ("wait" in reply || "fail" in reply || reply.status >= 400) return null;
  return reply.body as SuccessBody;
}

function standInFetch(replies: State["replies"]): FetchLike {
  return async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.split("?")[0];
    let best: { prefix: string; reply: Reply } | null = null;
    for (const [key, reply] of Object.entries(replies)) {
      const space = key.indexOf(" ");
      if (space < 0) continue;
      const keyMethod = key.slice(0, space).trim().toUpperCase();
      const prefix = key.slice(space + 1).trim();
      if (keyMethod !== method) continue;
      const matches = prefix.includes("?")
        ? url.startsWith(prefix)
        : path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
      if (!matches) continue;
      if (!best || prefix.length > best.prefix.length) best = { prefix, reply };
    }
    if (!best) {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const reply = best.reply;
    if ("fail" in reply) throw new TypeError("Failed to fetch");
    if ("wait" in reply) return new Promise<Response>(() => {});
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "Content-Type": "application/json" },
    });
  };
}

function jobReply(state: State): { id: string; reply: Reply } {
  const entries = Object.entries(state.replies).filter(([key]) => key.startsWith("GET /api/jobs/"));
  assert.equal(entries.length, 1, state.state);
  const [key, reply] = entries[0];
  const match = /^GET \/api\/jobs\/(.+)$/.exec(key);
  if (!match) throw new Error(`${state.state}: unexpected reply key ${key}`);
  return { id: match[1], reply };
}

function stateNamed(name: string): State {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing job detail gallery state: ${name}`);
  return found;
}

function knownJob(state: State): ApiDetail["job"] {
  const { id } = jobReply(state);
  for (const item of states) {
    for (const reply of Object.values(item.replies)) {
      const body = successBody(reply);
      if (body && body.job.id === id) return body.job;
    }
  }
  throw new Error(`no job data for ${id}`);
}

async function readViaApi(state: State): Promise<ReadResult> {
  const { id, reply } = jobReply(state);
  const fetchFn = standInFetch(state.replies);
  if ("wait" in reply) {
    const call = getJob(id, fetchFn);
    const outcome = await Promise.race([
      call.then(() => "settled", () => "settled"),
      Promise.resolve("pending"),
    ]);
    assert.equal(outcome, "pending", `${state.state}: expected a pending call`);
    return { id, reply, job: knownJob(state), approvals: [], steps: [], pending: true, error: null };
  }
  if ("fail" in reply) {
    await assert.rejects(getJob(id, fetchFn), { name: "TypeError", message: "Failed to fetch" });
    return { id, reply, job: knownJob(state), approvals: [], steps: [], pending: false, error: null };
  }
  if (reply.status >= 400) {
    const body = reply.body as { error: string };
    await assert.rejects(getJob(id, fetchFn), { message: body.error });
    return {
      id,
      reply,
      job: knownJob(state),
      approvals: [],
      steps: [],
      pending: false,
      error: body.error,
    };
  }
  const detail = await getJob(id, fetchFn);
  return {
    id,
    reply,
    job: detail.job,
    approvals: detail.approvals,
    steps: detail.steps ?? [],
    pending: false,
    error: null,
  };
}

function surfaceInput(read: ReadResult): JobDetailSurfaceInput {
  const online = !("fail" in read.reply);
  const job = {
    id: read.job.id,
    title: read.job.title,
    status: read.job.status as JobDetailInput["status"],
    lastStep: read.job.lastStep,
    spentPence: read.job.spentPence,
    budgetPence: read.job.budgetPence,
    startedAt: read.job.startedAt,
    endedAt: read.job.endedAt,
    model: read.job.model,
    verdict: read.job.verdict,
  } as JobDetailInput & { id: string };
  const readable = successBody(read.reply) !== null;
  return {
    online,
    loading: read.pending,
    error: read.error,
    job,
    approvals: online && readable && !read.pending && read.error === null
      ? (read.approvals as unknown as ModelApproval[])
      : null,
    steps: online && readable && !read.pending && read.error === null ? read.steps : null,
    now: NOW,
  };
}

function resultFor(read: ReadResult) {
  const reasons = read.job.verdict
    ? read.job.verdict.split("; ").filter((reason) => reason.length > 0)
    : [];
  return resultCard({
    title: read.job.title,
    lane: read.job.lane as ResultJob["lane"],
    status: read.job.status as ResultJob["status"],
    spentPence: read.job.spentPence,
    budgetPence: read.job.budgetPence,
    startedAt: read.job.startedAt,
    endedAt: read.job.endedAt,
    reasons,
  }, NOW);
}

test("the job detail surface lists all twenty-two made-up states", () => {
  assert.equal(states.every((item) => item.surface === "Job detail"), true);
  assert.deepEqual(states.map((item) => item.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.ok(state.note && state.note.length > 0, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
  }
});

test("every job detail state carries one GET job reply key and only the kept state adds save replies", () => {
  for (const state of states) {
    const keys = Object.keys(state.replies);
    const gets = keys.filter((key) => key.startsWith("GET "));
    assert.equal(gets.length, 1, state.state);
    assert.match(gets[0], /^GET \/api\/jobs\/[a-z0-9-]+$/, state.state);
    const others = keys.filter((key) => !key.startsWith("GET "));
    if (state.state === "Kept in your notes") {
      assert.deepEqual(others.sort(), ["POST /api/records", "POST /api/records/77/undo"]);
    } else {
      assert.deepEqual(others, [], state.state);
    }
  }
});

test("every reply has exactly the fields work-api reads and the result fields this screen reads", () => {
  let successes = 0;
  for (const state of states) {
    const { id, reply } = jobReply(state);
    if ("wait" in reply || "fail" in reply) continue;
    if (reply.status >= 400) {
      assert.deepEqual(Object.keys(reply.body as Record<string, unknown>), ["error"], state.state);
      assert.equal(typeof (reply.body as { error: unknown }).error, "string", state.state);
      continue;
    }
    successes += 1;
    const body = reply.body as Record<string, unknown>;
    const topKeys = Object.keys(body).sort();
    assert.ok(topKeys.includes("approvals"), state.state);
    assert.ok(topKeys.includes("job"), state.state);
    assert.ok(topKeys.includes("steps"), state.state);
    for (const key of topKeys) {
      assert.ok(["approvals", "job", "steps", "sources", "given", "answerItemId", "unpassed", "web"].includes(key), `${state.state}: ${key}`);
    }

    const job = body.job as Record<string, unknown>;
    const jobKeys = Object.keys(job);
    for (const key of JOB_KEYS) assert.ok(jobKeys.includes(key), `${state.state}: ${key}`);
    for (const key of jobKeys) {
      assert.ok([...JOB_KEYS, ...OPTIONAL_JOB_KEYS].includes(key), `${state.state}: ${key}`);
    }
    assert.equal(job.id, id, state.state);
    assert.ok(job.lane === "research" || job.lane === "build", state.state);
    assert.ok(
      ["queued", "running", "needs-you", "stopping", "passed", "failed", "stopped"].includes(
        job.status as string,
      ),
      state.state,
    );
    assert.equal(Number.isFinite(Date.parse(job.createdAt as string)), true, state.state);

    assert.equal(Array.isArray(body.approvals), true, state.state);
    for (const value of body.approvals as Record<string, unknown>[]) {
      assert.deepEqual(Object.keys(value).sort(), [...APPROVAL_KEYS].sort(), state.state);
      assert.equal(value.jobId, job.id, state.state);
      assert.equal(value.kind, "spend", state.state);
      assert.ok(
        ["waiting", "approved", "declined", "expired"].includes(value.state as string),
        state.state,
      );
      assert.equal(Number.isFinite(Date.parse(value.createdAt as string)), true, state.state);
      assert.equal(Number.isFinite(Date.parse(value.expiresAt as string)), true, state.state);
    }

    assert.equal(Array.isArray(body.steps), true, state.state);
    for (const value of body.steps as Record<string, unknown>[]) {
      assert.deepEqual(Object.keys(value).sort(), [...STEP_KEYS].sort(), state.state);
      assert.equal(Number.isFinite(Date.parse(value.at as string)), true, state.state);
      assert.equal(typeof value.line, "string", state.state);
      assert.ok((value.line as string).trim().length > 0, state.state);
    }
  }
  assert.equal(successes, 19);
});

test("every made-up date is an ISO string near the 20th of December 2026", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const checkIso = (stamp: string, label: string) => {
    assert.match(stamp, iso, label);
    const time = Date.parse(stamp);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${stamp} is not near the 20th of December 2026`);
  };
  for (const state of states) {
    const { reply } = jobReply(state);
    const body = successBody(reply);
    if (!body) continue;
    const stamps: Array<[string | null, string]> = [
      [body.job.createdAt, `${state.state}: job created`],
      [body.job.startedAt, `${state.state}: job started`],
      [body.job.endedAt, `${state.state}: job ended`],
    ];
    for (const approval of body.approvals) {
      stamps.push([approval.createdAt, `${state.state}: approval created`]);
      stamps.push([approval.expiresAt, `${state.state}: approval expires`]);
      stamps.push([approval.answeredAt, `${state.state}: approval answered`]);
    }
    for (const step of body.steps) stamps.push([step.at, `${state.state}: step`]);
    for (const source of (body.sources ?? []) as { at?: string | null }[]) {
      if (typeof source.at === "string") stamps.push([source.at, `${state.state}: source`]);
    }
    for (const [stamp, label] of stamps) {
      if (stamp === null) continue;
      checkIso(stamp, label);
    }
  }
});

test("each state's replies pass through getJob and the model to its named state", async () => {
  for (const state of states) {
    const read = await readViaApi(state);
    const surface = jobDetailSurface(surfaceInput(read));
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }
});

test("every job detail state still draws one verdict card with its new shape", async () => {
  for (const state of states) {
    const read = await readViaApi(state);
    const input = surfaceInput(read);
    const card = verdictCard(input.job, input.now);
    assert.ok(card.heading.length > 0, state.state);
    assert.match(card.sentence, /^[A-Z][^!?]*\.$/, state.state);
    assert.ok(["ok", "danger", "attention", "accent", "neutral"].includes(card.tone), state.state);
    assert.ok(Array.isArray(card.facts), state.state);
    assert.equal(card.facts.some((fact) => /NaN|undefined/.test(fact)), false, state.state);
  }

  const running = await readViaApi(stateNamed("Running with eight steps"));
  const runningCard = verdictCard(surfaceInput(running).job, NOW);
  assert.equal(runningCard.heading, "Running");
  assert.ok(runningCard.facts.includes("Running for 48 minutes"));
  assert.ok(runningCard.facts.includes("Spent £6.20 of £45.00"));
  assert.ok(runningCard.facts.includes("local model"));

  const plainFailure = await readViaApi(stateNamed("Failed with a plain reason"));
  const failedCard = verdictCard(surfaceInput(plainFailure).job, NOW);
  assert.equal(failedCard.heading, "Failed");
  assert.equal(failedCard.sentence, "The workshop could not be reached.");
  assert.deepEqual(failedCard.facts, [
    "Spent £0.00 of £8.00",
    "Took 5 minutes",
  ]);
});

test("a job given notes lists them, shows its kept answer and never offers to keep it again", () => {
  const body = (name: string) => successBody(jobReply(stateNamed(name)).reply) as unknown as {
    job: ResultViewJob; given: GivenNote[]; answerItemId: number | null;
  };
  const viewOf = (name: string) => {
    const { job, given, answerItemId } = body(name);
    return resultView({ ...job, given, answerItemId }, NOW);
  };
  assert.equal(viewOf("Reading your notes"), null);
  const kept = viewOf("Answer kept in the record");
  assert.equal(kept?.canKeep, false);
  assert.equal(kept?.keptItemId, 430);
  assert.deepEqual(kept?.quotes.map((quote) => [quote.n, quote.itemId]), [[1, 412], [2, 398], [3, 371]]);
  assert.doesNotMatch(kept?.resultText ?? "", /Sources:/);
  const gone = viewOf("Answer taken back");
  assert.equal(gone?.canKeep, false);
  assert.equal(gone?.keptItemId, null);
  assert.equal(gone?.emptyLine, RESULT_ANSWER_GONE);
  const notSent = viewOf("Notes changed before it was sent");
  assert.equal(notSent?.leadLine, "Not sent: item 398 has been replaced by a newer version: choose the current one.");
  assert.deepEqual(notSent?.restart?.notes?.map((note) => note.problem), [null, NOTE_NOT_CURRENT, NOTE_GONE]);
});

test("the loading reply stays pending in getJob and gives the loading state", async () => {
  const read = await readViaApi(stateNamed("Loading"));
  assert.equal(read.pending, true);
  assert.equal("wait" in read.reply, true);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, JOB_DETAIL_LOADING_LABEL);
});

test("the just started reply reads no steps and gives the empty state", async () => {
  const read = await readViaApi(stateNamed("Just started"));
  assert.equal(read.steps.length, 0);
  assert.equal(read.approvals.length, 0);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.title, JOB_DETAIL_EMPTY_TITLE);
  assert.equal(surface.detail.state, "Waiting to start");
  assert.deepEqual(surface.detail.lines, ["Spent £0.00 of £4.00"]);
});

test("the running reply reads eight steps and gives the many state newest first", async () => {
  const read = await readViaApi(stateNamed("Running with eight steps"));
  assert.equal(read.job.status, "running");
  assert.equal(read.steps.length, 8);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.steps.length, 8);
  assert.equal(surface.steps[0].line, "Checking the worktop prices");
  assert.equal(surface.steps[7].line, "Started on the kitchen refit");
  assert.equal(surface.detail.state, "Working");
  assert.equal(surface.detail.canRedirect, true);
  assert.equal(surface.detail.nowLine, null);
  assert.equal(surface.detail.timeLine, "Running for 48 minutes");
});

test("the waiting reply shows one waiting approval and needs you", async () => {
  const read = await readViaApi(stateNamed("Waiting for approval"));
  assert.equal(read.approvals.length, 1);
  const approval = read.approvals[0];
  assert.equal(approval.state, "waiting");
  assert.equal(approval.amountPence, 3500);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.detail.state, "Needs you");
  assert.equal(surface.detail.canStop, true);
  assert.equal(surface.detail.canRedirect, false);
  assert.equal(surface.approvals.length, 1);
  assert.match(surface.approvals[0], /^£35\.00 asked at \d{2}:\d{2} · waiting until \d{2}:\d{2} tomorrow$/);
});

test("the good verdict reads as a passed result with its result and reasons", async () => {
  const read = await readViaApi(stateNamed("Finished with a good verdict"));
  assert.equal(read.job.status, "passed");
  assert.equal(read.job.verdict !== null, true);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.detail.state, "Passed");
  assert.equal(surface.detail.canStop, false);
  const result = resultFor(read);
  assert.equal(result.badge, "Passed");
  assert.equal(result.needsYou, false);
  assert.equal(result.reasons.length, 2);
  assert.match(result.reasons[0], /floor fitters/);
  assert.equal(result.lines[0], "Research");
  assert.ok(result.lines.some((line) => line.startsWith("Finished ")));
});

test("the poor verdict reads as a failed result that needs you", async () => {
  const read = await readViaApi(stateNamed("Finished with a poor verdict"));
  assert.equal(read.job.status, "failed");
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.detail.state, "Failed");
  const result = resultFor(read);
  assert.equal(result.badge, "Failed");
  assert.equal(result.needsYou, true);
  assert.equal(result.reasons.length, 2);
  assert.match(result.reasons[0], /paint match/);
});

test("the stopped job reads as stopped with no verdict reasons", async () => {
  const read = await readViaApi(stateNamed("Stopped by the person"));
  assert.equal(read.job.status, "stopped");
  assert.equal(read.job.verdict, null);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.detail.state, "Stopped");
  assert.equal(surface.detail.canStop, false);
  const result = resultFor(read);
  assert.equal(result.badge, "Stopped");
  assert.equal(result.needsYou, false);
  assert.deepEqual(result.reasons, []);
});

test("the plain failure reads as failed with one plain reason", async () => {
  const read = await readViaApi(stateNamed("Failed with a plain reason"));
  assert.equal(read.job.status, "failed");
  const reason = read.job.verdict;
  if (reason === null) throw new Error("expected a verdict");
  assert.match(reason, /^[A-Z][^.!?]*\.$/);
  assert.equal(reason.includes(";"), false);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.detail.state, "Failed");
  const result = resultFor(read);
  assert.equal(result.badge, "Failed");
  assert.equal(result.needsYou, true);
  assert.deepEqual(result.reasons, [reason]);
});

test("the error reply is refused by getJob with its reason and gives the error state", async () => {
  const read = await readViaApi(stateNamed("Error"));
  assert.equal(read.error, "The job's steps could not be loaded.");
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, JOB_DETAIL_ERROR_TITLE);
  assert.equal(surface.reason, "The job's steps could not be loaded.");
});

test("the offline reply rejects getJob and gives the offline state", async () => {
  const read = await readViaApi(stateNamed("Offline"));
  assert.equal("fail" in read.reply, true);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, JOB_DETAIL_OFFLINE_TITLE);
  assert.equal(surface.body, JOB_DETAIL_OFFLINE_BODY);
  assert.equal(surface.why, JOB_DETAIL_OFFLINE_WHY);
});

test("the gallery covers every kind of state, one lead, unique names and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Finished, long result");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(kinds.has(kind), kind);
  }

  // Signed out and nothing found cannot happen on a job's detail: signing out leaves for the Sign in screen, and a job's detail has no search or not-found state.
  for (const special of ["Stopping", "Waiting for approval", "Approvals answered", "Long titles", "Large amounts"]) {
    assert.ok(names.includes(special), special);
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies).sort(([a], [b]) => a.localeCompare(b)),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("the stopping state shows the Stopping label and no stop or redirect control", async () => {
  const read = await readViaApi(stateNamed("Stopping"));
  assert.equal(read.job.status, "stopping");
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.detail.state, "Stopping");
  assert.equal(surface.detail.canStop, false);
  assert.equal(surface.detail.canRedirect, false);
});

test("the answered approvals show approved with Face ID, declined and ran out of time", async () => {
  const read = await readViaApi(stateNamed("Approvals answered"));
  assert.deepEqual(read.approvals.map((approval) => approval.state).sort(), [
    "approved",
    "declined",
    "expired",
  ]);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.approvals.length, 3);
  assert.ok(surface.approvals.some((line) => /^£9\.50 approved with Face ID at \d{2}:\d{2}$/.test(line)));
  assert.ok(surface.approvals.some((line) => /^£4\.20 declined at \d{2}:\d{2}$/.test(line)));
  assert.ok(surface.approvals.some((line) => /^£3\.00 ran out of time at \d{2}:\d{2}$/.test(line)));
});

test("the large amounts state shows a very large budget and spend in pounds", async () => {
  const read = await readViaApi(stateNamed("Large amounts"));
  assert.ok(read.job.budgetPence >= 20_000_000);
  assert.ok(read.job.spentPence >= 10_000_000);
  const surface = jobDetailSurface(surfaceInput(read));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.ok(surface.detail.lines.includes("Spent £123456.78 of £250000.00"));
});

test("the gallery has a long-titles state and a single-item state", async () => {
  const long = stateNamed("Long titles");
  const longRead = await readViaApi(long);
  assert.ok(longRead.job.title.length > 60);
  assert.ok(longRead.steps.some((step) => step.line.length > 60));
  const longSurface = jobDetailSurface(surfaceInput(longRead));
  assert.equal(longSurface.kind, "many");
  if (longSurface.kind !== "many") throw new Error("expected many");
  assert.equal(longSurface.detail.title, longRead.job.title);
  assert.ok(longSurface.detail.timeLine?.startsWith("Running for "));

  const one = stateNamed("One step");
  const oneRead = await readViaApi(one);
  assert.equal(oneRead.steps.length, 1);
  assert.equal(oneRead.approvals.length, 0);
  const oneSurface = jobDetailSurface(surfaceInput(oneRead));
  assert.equal(oneSurface.kind, "one");
  if (oneSurface.kind !== "one") throw new Error("expected one");
  assert.equal(oneSurface.steps.length, 1);
  assert.deepEqual(oneSurface.detail.resultLines, ["The meter reading matches the last bill."]);
});
