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
  const clock = () => at;
  const jobs = new JobStore(store.db, clock);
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

type Env = ReturnType<typeof memoryRecord>;

function addStartedJob(
  env: Env,
  input: {
    id: string;
    title?: string;
    startedAt: string;
    endedAt?: string;
    spent?: number;
  },
) {
  const spent = input.spent ?? 0;
  env.setClock(input.startedAt);
  env.jobs.create({
    id: input.id,
    title: input.title ?? "Job",
    lane: "research",
    budgetPence: Math.max(spent, 100),
  });
  env.jobs.start(input.id);
  if (spent > 0) env.jobs.spend(input.id, spent);
  if (input.endedAt !== undefined) {
    env.setClock(input.endedAt);
    env.jobs.finish(input.id, "passed", null);
  }
}

function tmpDir(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-spend-edges-${label}-`));
  return {
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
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

test("an empty month gives zeros and its first day", () => {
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

test("a job that finished one millisecond before the month began is left out", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-before",
      title: "Before",
      startedAt: "2026-11-30T23:59:59.999Z",
      endedAt: "2026-11-30T23:59:59.999Z",
      spent: 500,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 0,
      jobs: 0,
      from: "2026-12-01",
      top: [],
    });
  } finally {
    env.done();
  }
});

test("a job that finished in the month's first millisecond is counted", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-first",
      title: "First",
      startedAt: "2026-12-01T00:00:00.000Z",
      endedAt: "2026-12-01T00:00:00.000Z",
      spent: 120,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 120,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-first", title: "First", spentPence: 120 }],
    });
  } finally {
    env.done();
  }
});

test("a job started in the last millisecond of the month counts only in that month", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-last",
      title: "Last",
      startedAt: "2026-12-31T23:59:59.999Z",
      endedAt: "2026-12-31T23:59:59.999Z",
      spent: 300,
    });
    const december = monthSpend(env.db, new Date("2026-12-31T23:59:59.999Z"));
    assert.equal(december.monthPence, 300);
    assert.equal(december.jobs, 1);
    assert.equal(december.from, "2026-12-01");
    assert.deepEqual(december.top.map((job) => job.id), ["job-last"]);

    const january = monthSpend(env.db, new Date("2027-01-01T00:00:00.000Z"));
    assert.deepEqual(january, {
      monthPence: 0,
      jobs: 0,
      from: "2027-01-01",
      top: [],
    });
  } finally {
    env.done();
  }
});

test("February in a leap year includes its 29th", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-leap",
      title: "Leap day",
      startedAt: "2024-02-29T23:59:59.999Z",
      spent: 40,
    });
    addStartedJob(env, {
      id: "job-march",
      title: "March",
      startedAt: "2024-03-01T00:00:00.000Z",
      spent: 999,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2024-02-15T12:00:00.000Z")), {
      monthPence: 40,
      jobs: 1,
      from: "2024-02-01",
      top: [{ id: "job-leap", title: "Leap day", spentPence: 40 }],
    });
  } finally {
    env.done();
  }
});

test("February in a common year stops on its 28th", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-feb",
      title: "Last of February",
      startedAt: "2025-02-28T23:59:59.999Z",
      spent: 50,
    });
    addStartedJob(env, {
      id: "job-march",
      title: "March",
      startedAt: "2025-03-01T00:00:00.000Z",
      spent: 999,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2025-02-10T12:00:00.000Z")), {
      monthPence: 50,
      jobs: 1,
      from: "2025-02-01",
      top: [{ id: "job-feb", title: "Last of February", spentPence: 50 }],
    });
  } finally {
    env.done();
  }
});

test("December's total ends when January begins", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-dec",
      title: "December",
      startedAt: "2026-12-31T23:59:59.999Z",
      spent: 200,
    });
    addStartedJob(env, {
      id: "job-jan",
      title: "January",
      startedAt: "2027-01-01T00:00:00.000Z",
      spent: 400,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-31T12:00:00.000Z")), {
      monthPence: 200,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-dec", title: "December", spentPence: 200 }],
    });
    assert.deepEqual(monthSpend(env.db, new Date("2027-01-01T00:00:00.000Z")), {
      monthPence: 400,
      jobs: 1,
      from: "2027-01-01",
      top: [{ id: "job-jan", title: "January", spentPence: 400 }],
    });
  } finally {
    env.done();
  }
});

test("a queued job with no cost or start time is left out", () => {
  const env = memoryRecord();
  try {
    env.setClock("2026-12-10T09:00:00.000Z");
    env.jobs.create({
      id: "job-queued",
      title: "Queued",
      lane: "research",
      budgetPence: 0,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 0,
      jobs: 0,
      from: "2026-12-01",
      top: [],
    });
  } finally {
    env.done();
  }
});

test("a started job with no cost and one that spent nought add nothing", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-none",
      title: "No cost",
      startedAt: "2026-12-03T09:00:00.000Z",
    });
    addStartedJob(env, {
      id: "job-zero",
      title: "Zero cost",
      startedAt: "2026-12-04T09:00:00.000Z",
    });
    env.setClock("2026-12-04T09:05:00.000Z");
    env.jobs.spend("job-zero", 0);
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 0,
      jobs: 0,
      from: "2026-12-01",
      top: [],
    });
  } finally {
    env.done();
  }
});

test("a cost that is not a number is refused and changes nothing", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-cost",
      title: "Counted",
      startedAt: "2026-12-05T09:00:00.000Z",
      spent: 80,
    });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, "12" as never]) {
      assert.throws(() => env.jobs.spend("job-cost", bad), /cannot be negative/);
    }
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 80,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-cost", title: "Counted", spentPence: 80 }],
    });
  } finally {
    env.done();
  }
});

test("a job that has not finished still counts its spend", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-running",
      title: "Still running",
      startedAt: "2026-12-06T09:00:00.000Z",
      spent: 75,
    });
    assert.equal(env.jobs.get("job-running")?.status, "running");
    assert.deepEqual(monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z")), {
      monthPence: 75,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-running", title: "Still running", spentPence: 75 }],
    });
  } finally {
    env.done();
  }
});

test("one thousand jobs sum in pence with no drift", () => {
  const env = memoryRecord();
  try {
    let expected = 0;
    for (let i = 0; i < 1000; i += 1) {
      const spent = (i % 13) + 1;
      expected += spent;
      addStartedJob(env, {
        id: `job-${String(i).padStart(4, "0")}`,
        title: `Job ${i}`,
        startedAt: "2026-12-10T09:00:00.000Z",
        spent,
      });
    }
    const spend = monthSpend(env.db, new Date("2026-12-15T12:00:00.000Z"));
    assert.equal(spend.monthPence, expected);
    assert.equal(spend.jobs, 1000);
    assert.equal(spend.from, "2026-12-01");
    assert.deepEqual(spend.top, [
      { id: "job-0012", title: "Job 12", spentPence: 13 },
      { id: "job-0025", title: "Job 25", spentPence: 13 },
      { id: "job-0038", title: "Job 38", spentPence: 13 },
    ]);
  } finally {
    env.done();
  }
});

test("a month far in the future counts only its own jobs", () => {
  const env = memoryRecord();
  try {
    addStartedJob(env, {
      id: "job-now",
      title: "Now",
      startedAt: "2026-12-10T09:00:00.000Z",
      spent: 300,
    });
    addStartedJob(env, {
      id: "job-future",
      title: "Future",
      startedAt: "2031-03-10T09:00:00.000Z",
      spent: 90,
    });
    assert.deepEqual(monthSpend(env.db, new Date("2031-03-15T08:00:00.000Z")), {
      monthPence: 90,
      jobs: 1,
      from: "2031-03-01",
      top: [{ id: "job-future", title: "Future", spentPence: 90 }],
    });
  } finally {
    env.done();
  }
});

test("the spend route answers a plain error when the record cannot be read", async () => {
  const dir = tmpDir("unreadable");
  const server = await startServer({
    dataDir: dir.data,
    port: 0,
    now: () => "2026-12-26T08:00:00.000Z",
  });
  const originalError = console.error;
  try {
    const cookie = await signIn(server.url, dir.data);
    server.store.db.exec("DROP TABLE jobs");
    console.error = () => {};
    const response = await fetch(`${server.url}/api/spend`, { headers: { cookie } });
    assert.equal(response.status, 500);
    const body = (await response.json()) as Record<string, unknown>;
    assert.deepEqual(body, { error: "something went wrong" });
    assert.equal(JSON.stringify(body).includes("no such table"), false);
  } finally {
    console.error = originalError;
    await server.close();
    dir.done();
  }
});
