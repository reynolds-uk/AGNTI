import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { monthSpend } from "../src/record/spend.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function memoryRecord() {
  const store = new RecordStore({ path: ":memory:" });
  let at = "2026-12-15T12:00:00.000Z";
  const jobs = new JobStore(store.db, () => at);
  return {
    db: store.db,
    jobs,
    setClock(iso: string) {
      at = iso;
    },
    done() {
      store.close();
    },
  };
}

function addStartedJob(
  env: ReturnType<typeof memoryRecord>,
  input: { id: string; title: string; at: string; spent: number },
) {
  env.setClock(input.at);
  env.jobs.create({
    id: input.id,
    title: input.title,
    lane: "research",
    budgetPence: Math.max(input.spent, 100),
  });
  env.jobs.start(input.id);
  if (input.spent > 0) env.jobs.spend(input.id, input.spent);
}

function tmpDir(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-spend-${label}-`));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("no jobs gives zeros for the month", () => {
  const env = memoryRecord();
  try {
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-26T08:00:00.000Z")), {
      monthPence: 0,
      jobs: 0,
      from: "2026-12-01",
      top: [],
    });
  } finally {
    env.done();
  }
});

test("jobs started in the month are summed", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, { id: "job-a", title: "Survey", at: "2026-12-02T09:00:00.000Z", spent: 125 });
    addStartedJob(env, { id: "job-b", title: "Draft", at: "2026-12-20T18:30:00.000Z", spent: 375 });
    const spend = monthSpend(env.db, new Date("2026-12-26T08:00:00.000Z"));
    assert.equal(spend.monthPence, 500);
    assert.equal(spend.jobs, 2);
    assert.equal(spend.from, "2026-12-01");
  } finally {
    env.done();
  }
});

test("a job on the last second of the month before is left out", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-before",
      title: "Before",
      at: "2026-11-30T23:59:59.999Z",
      spent: 999,
    });
    addStartedJob(env, {
      id: "job-now",
      title: "Now",
      at: "2026-12-01T00:00:00.000Z",
      spent: 100,
    });
    const spend = monthSpend(env.db, new Date("2026-12-26T08:00:00.000Z"));
    assert.equal(spend.monthPence, 100);
    assert.equal(spend.jobs, 1);
    assert.deepEqual(spend.top.map((job) => job.id), ["job-now"]);
  } finally {
    env.done();
  }
});

test("a job started this month with nothing spent is not counted in jobs", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, { id: "job-zero", title: "Free", at: "2026-12-03T09:00:00.000Z", spent: 0 });
    addStartedJob(env, { id: "job-paid", title: "Paid", at: "2026-12-04T09:00:00.000Z", spent: 250 });
    const spend = monthSpend(env.db, new Date("2026-12-26T08:00:00.000Z"));
    assert.equal(spend.monthPence, 250);
    assert.equal(spend.jobs, 1);
    assert.deepEqual(spend.top.map((job) => job.id), ["job-paid"]);
  } finally {
    env.done();
  }
});

test("the top three are in order of what they spent", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, { id: "job-1", title: "One", at: "2026-12-01T09:00:00.000Z", spent: 100 });
    addStartedJob(env, { id: "job-2", title: "Two", at: "2026-12-02T09:00:00.000Z", spent: 700 });
    addStartedJob(env, { id: "job-3", title: "Three", at: "2026-12-03T09:00:00.000Z", spent: 300 });
    addStartedJob(env, { id: "job-4", title: "Four", at: "2026-12-04T09:00:00.000Z", spent: 500 });
    addStartedJob(env, { id: "job-5", title: "Five", at: "2026-12-05T09:00:00.000Z", spent: 400 });
    const spend = monthSpend(env.db, new Date("2026-12-26T08:00:00.000Z"));
    assert.deepEqual(spend.top, [
      { id: "job-2", title: "Two", spentPence: 700 },
      { id: "job-4", title: "Four", spentPence: 500 },
      { id: "job-5", title: "Five", spentPence: 400 },
    ]);
  } finally {
    env.done();
  }
});

test("the spend route is behind sign-in", async () => {
  const dir = tmpDir("signed-out");
  const server = await startServer({
    dataDir: dir.data,
    port: 0,
    now: () => "2026-12-26T08:00:00.000Z",
  });
  try {
    const response = await fetch(`${server.url}/api/spend`);
    assert.equal(response.status, 401);
    await response.text();
  } finally {
    await server.close();
    dir.done();
  }
});

test("the spend route uses the server clock and has exactly six keys", async () => {
  const dir = tmpDir("keys");
  const server = await startServer({
    dataDir: dir.data,
    port: 0,
    now: () => "2031-03-15T08:00:00.000Z",
  });
  try {
    const cookie = await signIn(server.url, dir.data);
    const jobs = new JobStore(server.store.db, () => "2031-03-10T09:00:00.000Z");
    jobs.create({ id: "job-far", title: "Far month", lane: "research", budgetPence: 600 });
    jobs.start("job-far");
    jobs.spend("job-far", 420);
    const response = await fetch(`${server.url}/api/spend`, { headers: { cookie } });
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), [
      "ais",
      "ceilingPence",
      "from",
      "jobs",
      "monthPence",
      "top",
    ]);
    assert.deepEqual(body, {
      monthPence: 420,
      jobs: 1,
      from: "2031-03-01",
      top: [{ id: "job-far", title: "Far month", spentPence: 420 }],
      ceilingPence: 1000,
      ais: [],
    });
  } finally {
    await server.close();
    dir.done();
  }
});

test("a month years away works the same", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-prev",
      title: "Previous",
      at: "2039-06-30T23:59:59.999Z",
      spent: 800,
    });
    addStartedJob(env, { id: "job-1", title: "First", at: "2039-07-01T00:00:00.000Z", spent: 50 });
    addStartedJob(env, { id: "job-2", title: "Second", at: "2039-07-20T12:00:00.000Z", spent: 70 });
    const spend = monthSpend(env.db, new Date("2039-07-21T12:00:00.000Z"));
    assert.deepEqual(spend, {
      monthPence: 120,
      jobs: 2,
      from: "2039-07-01",
      top: [
        { id: "job-2", title: "Second", spentPence: 70 },
        { id: "job-1", title: "First", spentPence: 50 },
      ],
    });
  } finally {
    env.done();
  }
});
