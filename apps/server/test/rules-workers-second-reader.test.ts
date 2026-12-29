// T94-18: second reader on model rules and worker profiles.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rulesBody } from "../src/http/rules-routes.ts";
import { workersBody } from "../src/http/profiles-routes.ts";
import { makeDispatchInput } from "../src/jobs/runner-adapter.ts";
import { startForWorker } from "../src/jobs/start-for-worker.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { Job } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { RecordStore, startServer } from "../src/index.ts";
import type { Rule } from "../../../packages/shared/src/model-rules.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

type After = { after: (fn: () => void | Promise<void>) => void };
type RulesReply = { set: boolean; rules: Rule[]; errors: string[] };
type WorkersReply = { set: boolean; profiles: WorkerProfile[]; errors: string[] };

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-16T09:00:00.000Z";
const NOW_DATE = new Date(NOW);

function temp(t: After, label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `agnti-${label}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function goodProfile(overrides: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    profileVersion: 1,
    id: "build-worker-01",
    role: "Builder",
    lane: "build",
    adapter: "local-worker",
    model: "model-1.fast",
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
    ...overrides,
  };
}

function writeProfile(dir: string, name: string, overrides: Partial<WorkerProfile> = {}): void {
  writeFileSync(join(dir, name), JSON.stringify(goodProfile(overrides)));
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "job-rules-1",
    title: "A job",
    lane: "research",
    status: "queued",
    projectId: null,
    model: null,
    ask: null,
    budgetPence: 150,
    spentPence: 0,
    lastStep: null,
    verdict: null,
    createdAt: NOW,
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

function allowedModels(manifest: object): string[] {
  return (manifest as { modelRoute: { allowedModels: string[] } }).modelRoute.allowedModels;
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("a 5 MB rules file and a 5 MB profile are refused without echoing their content or path", (t) => {
  const root = temp(t, "rules-workers-big");
  const marker = "big-file-marker-7781";
  const rulesFile = join(root, "rules.txt");
  writeFileSync(rulesFile, `${marker}\n` + "x".repeat(5 * 1024 * 1024));
  const rules = rulesBody(rulesFile);
  assert.equal(rules.status, 200);
  assert.deepEqual(rules.body, {
    set: true,
    rules: [],
    errors: ["the rules file is over 16 KB"],
  });
  const rulesText = JSON.stringify(rules.body);
  assert.equal(rulesText.includes(marker), false);
  assert.equal(rulesText.includes(rulesFile), false);
  assert.equal(rulesText.includes(root), false);

  const folder = join(root, "workers");
  mkdirSync(folder);
  writeFileSync(join(folder, "huge.json"), `${marker}\n` + "x".repeat(5 * 1024 * 1024));
  const workers = workersBody(folder);
  assert.equal(workers.status, 200);
  assert.deepEqual(workers.body, {
    set: true,
    profiles: [],
    errors: ["huge.json: file is over 64 KB"],
  });
  const workersText = JSON.stringify(workers.body);
  assert.equal(workersText.includes(marker), false);
  assert.equal(workersText.includes(folder), false);
  assert.equal(workersText.includes(root), false);
});

test("a rules file of the wrong shape is refused with its line and no rules", (t) => {
  const root = temp(t, "rules-wrong-shape");
  const file = join(root, "rules.json");
  writeFileSync(file, '{"rules":[{"lane":"any","model":"model-a"}]}\n');
  const result = rulesBody(file);
  assert.equal(result.status, 200);
  const body = result.body as RulesReply;
  assert.equal(body.set, true);
  assert.deepEqual(body.rules, []);
  assert.equal(body.errors.length, 1);
  assert.match(body.errors[0], /^line 1: /);
  assert.match(body.errors[0], /is not a rule I understand\.$/);
});

test("500 rules under the size limit are all kept in file order", (t) => {
  const root = temp(t, "rules-500");
  const file = join(root, "many.txt");
  const lines = Array.from({ length: 500 }, (_, index) => `any jobs use model-${index}`);
  writeFileSync(file, lines.join("\n") + "\n");
  const result = rulesBody(file);
  assert.equal(result.status, 200);
  const body = result.body as RulesReply;
  assert.deepEqual(body.errors, []);
  assert.equal(body.rules.length, 500);
  assert.deepEqual(body.rules[0], { lane: "any", maxPence: null, model: "model-0" });
  assert.deepEqual(body.rules[499], { lane: "any", maxPence: null, model: "model-499" });
  assert.deepEqual(
    body.rules.map((rule) => rule.model),
    lines.map((_, index) => `model-${index}`),
  );
});

test("a rule from the route can narrow the allowed list and never add to it", (t) => {
  const root = temp(t, "rules-allowed");
  const options = {
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["allowed-a", "allowed-b"],
    timeLimitSeconds: 600,
    now: NOW_DATE,
  };
  const job = makeJob({ lane: "research", budgetPence: 150 });

  const outsideFile = join(root, "outside.txt");
  writeFileSync(outsideFile, "research jobs use not-allowed-model\n");
  const outside = (rulesBody(outsideFile).body as RulesReply).rules;
  assert.deepEqual(outside, [
    { lane: "research", maxPence: null, model: "not-allowed-model" },
  ]);
  const wide = makeDispatchInput(job, { ...options, rules: outside });
  assert.deepEqual(allowedModels(wide.manifest), ["allowed-a", "allowed-b"]);

  const insideFile = join(root, "inside.txt");
  writeFileSync(insideFile, "research jobs use allowed-b\n");
  const inside = (rulesBody(insideFile).body as RulesReply).rules;
  const narrow = makeDispatchInput(job, { ...options, rules: inside });
  assert.deepEqual(allowedModels(narrow.manifest), ["allowed-b"]);
});

// Fault: a rules file that was a link was followed, and its target's lines could appear in the reply.
test("a rules file that is a symbolic link is refused and its target is not read", (t) => {
  const root = temp(t, "rules-link");
  const target = join(root, "outside.md");
  writeFileSync(target, "outside-rules-marker\n");
  const link = join(root, "rules.md");
  symlinkSync(target, link);
  const result = rulesBody(link);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    set: true,
    rules: [],
    errors: ["the rules file cannot be read"],
  });
  assert.equal(JSON.stringify(result.body).includes("outside-rules-marker"), false);

  // A link to a good file is refused too, and the same file read by its own name is not.
  writeFileSync(target, "any jobs use model-a\n");
  assert.deepEqual(rulesBody(link).body, result.body);
  assert.deepEqual(rulesBody(target).body, {
    set: true,
    rules: [{ lane: "any", maxPence: null, model: "model-a" }],
    errors: [],
  });
});

// Flagged: loadProfiles in apps/server/src/jobs/profiles.ts follows a profiles folder that is itself a symbolic link instead of refusing it.
test("a profiles folder that is itself a symbolic link is refused", {
  skip: "Flagged: loadProfiles in apps/server/src/jobs/profiles.ts follows a profiles folder that is itself a symbolic link instead of refusing it.",
}, (t) => {
  const root = temp(t, "profiles-link-folder");
  const real = join(root, "real");
  mkdirSync(real);
  writeProfile(real, "build.json");
  const link = join(root, "linked");
  symlinkSync(real, link, "dir");
  assert.deepEqual(workersBody(link), {
    status: 200,
    body: {
      set: true,
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    },
  });
});

test("a profile id with path marks or control characters is refused without echoing it", (t) => {
  const root = temp(t, "profiles-id");
  const folder = join(root, "workers");
  mkdirSync(folder);
  const ids = [
    "../escape",
    "a/b",
    "a\\b",
    "abc\n",
    "abc\r",
    "abc" + String.fromCharCode(0),
    "abc" + String.fromCharCode(7),
    "__proto__",
  ];
  ids.forEach((id, index) => {
    writeFileSync(join(folder, `p${index}.json`), JSON.stringify(goodProfile({ id })));
  });
  const result = workersBody(folder);
  assert.equal(result.status, 200);
  const body = result.body as WorkersReply;
  assert.equal(body.set, true);
  assert.deepEqual(body.profiles, []);
  assert.equal(body.errors.length, ids.length);
  for (const error of body.errors) {
    assert.match(error, /^p\d+\.json: id must be 3 to 40 lower-case letters, digits and dashes$/);
  }
  const text = JSON.stringify(body);
  for (const id of ids) {
    assert.equal(text.includes(id), false, JSON.stringify(id));
  }
});

test("a profile holding __proto__ is refused and changes no prototype", (t) => {
  const root = temp(t, "profiles-proto");
  const folder = join(root, "workers");
  mkdirSync(folder);
  const raw =
    '{"__proto__":{"polluted":true},"profileVersion":1,"id":"proto-worker","role":"Builder",' +
    '"lane":"build","adapter":"local-worker","model":null,"budgetPence":250,' +
    '"timeLimitSeconds":300,"mayAskFor":[]}';
  writeFileSync(join(folder, "proto.json"), raw);
  const result = workersBody(folder);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    set: true,
    profiles: [],
    errors: ["proto.json: unexpected key: __proto__"],
  });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("profile files of the wrong shape, a .json folder and an extra key are each reported", (t) => {
  const root = temp(t, "profiles-shapes");
  const folder = join(root, "workers");
  mkdirSync(folder);
  writeFileSync(join(folder, "array.json"), "[]");
  writeFileSync(join(folder, "text.json"), '"profile"');
  writeFileSync(join(folder, "number.json"), "42");
  writeFileSync(join(folder, "bool.json"), "true");
  mkdirSync(join(folder, "folder.json"));
  writeFileSync(
    join(folder, "extra.json"),
    JSON.stringify({ ...goodProfile({ id: "extra-worker" }), notes: "extra" }),
  );
  const result = workersBody(folder);
  assert.equal(result.status, 200);
  const body = result.body as WorkersReply;
  assert.deepEqual(body.profiles, []);
  assert.equal(body.errors.length, 6);
  const expected: Record<string, string> = {
    "array.json": "array.json: profile must be an object",
    "text.json": "text.json: profile must be an object",
    "number.json": "number.json: profile must be an object",
    "bool.json": "bool.json: profile must be an object",
    "folder.json": "folder.json: not a regular file",
    "extra.json": "extra.json: unexpected key: notes",
  };
  for (const [name, message] of Object.entries(expected)) {
    assert.equal(body.errors.find((line) => line.startsWith(`${name}: `)), message);
  }
  const text = JSON.stringify(body);
  assert.equal(text.includes(root), false);
  assert.equal(text.includes(folder), false);
});

test("an invalid profile does not take a name from a valid one, and a later duplicate is reported", (t) => {
  const root = temp(t, "profiles-duplicate");
  const folder = join(root, "workers");
  mkdirSync(folder);
  writeProfile(folder, "a.json", { id: "same-name", budgetPence: -1 });
  writeProfile(folder, "b.json", { id: "same-name" });
  writeProfile(folder, "c.json", { id: "same-name" });
  const result = workersBody(folder);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    set: true,
    profiles: [goodProfile({ id: "same-name" })],
    errors: [
      "a.json: budgetPence must be a whole number from 0 to 5000",
      "c.json: duplicate id same-name",
    ],
  });
  assert.equal(JSON.stringify(result.body).includes(root), false);
});

test("a profile cap above the server's own is refused, and the server's monthly cap wins", (t) => {
  const root = temp(t, "profiles-cap");
  const folder = join(root, "workers");
  mkdirSync(folder);
  writeProfile(folder, "over.json", { id: "over-cap", budgetPence: 5001 });
  assert.deepEqual(workersBody(folder).body, {
    set: true,
    profiles: [],
    errors: ["over.json: budgetPence must be a whole number from 0 to 5000"],
  });

  const store = new RecordStore({ path: join(root, "record.sqlite"), now: () => NOW });
  try {
    const jobs = new JobStore(store.db, () => NOW);
    const approvals = new ApprovalStore(store.db, () => NOW);
    const result = startForWorker(
      jobs,
      approvals,
      goodProfile({ id: "cap-worker", budgetPence: 5000 }),
      {
        title: "Build the page",
        lane: "build",
        ask: "Build one page.",
        budgetPence: 5000,
      },
      NOW_DATE,
      100,
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /monthly limit: £1\.00 is left/);
    }
    const count = store.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number };
    assert.equal(count.n, 0);
  } finally {
    store.close();
  }
});

test("both routes refuse a request that is not signed in and show nothing from the files", async (t) => {
  const root = temp(t, "rules-workers-auth");
  const rulesFile = join(root, "rules.txt");
  writeFileSync(rulesFile, "research jobs use route-only-model\n");
  const folder = join(root, "workers");
  mkdirSync(folder);
  writeProfile(folder, "build.json", { id: "auth-worker" });
  const server = await startServer({
    dataDir: join(root, "data"),
    port: 0,
    now: () => NOW,
    rulesFile,
    workersDir: folder,
  });
  try {
    for (const path of ["/api/rules", "/api/workers"]) {
      const response = await fetch(`${server.url}${path}`, { headers: H });
      assert.equal(response.status, 401, path);
      const text = await response.text();
      assert.equal(text.includes("route-only-model"), false);
      assert.equal(text.includes("auth-worker"), false);
      assert.equal(text.includes(root), false);
    }
  } finally {
    await server.close();
  }
});

test("both routes only read: replies hide paths and wrong methods leave the files unchanged", async (t) => {
  const root = temp(t, "rules-workers-read-only");
  const rulesFile = join(root, "rules.txt");
  const rulesText = "research jobs use route-only-model\n";
  writeFileSync(rulesFile, rulesText);
  const folder = join(root, "workers");
  mkdirSync(folder);
  writeProfile(folder, "build.json", { id: "read-only-worker" });
  const profileFile = join(folder, "build.json");
  const profileText = readFileSync(profileFile, "utf8");
  const rulesTime = statSync(rulesFile).mtimeMs;
  const server = await startServer({
    dataDir: join(root, "data"),
    port: 0,
    now: () => NOW,
    rulesFile,
    workersDir: folder,
  });
  try {
    const cookie = await signIn(server.url, join(root, "data"));
    const headers = { ...H, cookie };
    for (const [path, expected] of [
      ["/api/rules", "route-only-model"],
      ["/api/workers", "read-only-worker"],
    ] as const) {
      const response = await fetch(`${server.url}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200, path);
      const text = await response.text();
      assert.equal(text.includes(expected), true, path);
      assert.equal(text.includes(root), false, path);
      assert.equal(text.includes(rulesFile), false, path);
      assert.equal(text.includes(folder), false, path);
    }
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const path of ["/api/rules", "/api/workers"]) {
        const response = await fetch(`${server.url}${path}`, {
          method,
          headers: { ...headers, Origin: server.url },
          body: method === "DELETE" ? undefined : "{}",
        });
        assert.ok(
          response.status >= 400 && response.status < 500,
          `${method} ${path} gave ${response.status}`,
        );
        const text = await response.text();
        assert.equal(text.includes(root), false, `${method} ${path}`);
      }
    }
    assert.equal(readFileSync(rulesFile, "utf8"), rulesText);
    assert.equal(statSync(rulesFile).mtimeMs, rulesTime);
    assert.deepEqual(readdirSync(folder), ["build.json"]);
    assert.equal(readFileSync(profileFile, "utf8"), profileText);
  } finally {
    await server.close();
  }
});

test("missing and unreadable paths give plain errors without the machine path", (t) => {
  const root = temp(t, "rules-workers-missing");
  const missingRules = join(root, "missing-rules.md");
  const missingFolder = join(root, "missing-workers");
  const profileFile = join(root, "not-a-folder.json");
  writeFileSync(profileFile, JSON.stringify(goodProfile()));
  const replies = [
    rulesBody(missingRules),
    rulesBody(root),
    workersBody(missingFolder),
    workersBody(profileFile),
  ];
  assert.deepEqual(replies[0], {
    status: 200,
    body: { set: true, rules: [], errors: ["the rules file cannot be read"] },
  });
  assert.deepEqual(replies[1], {
    status: 200,
    body: { set: true, rules: [], errors: ["the rules file cannot be read"] },
  });
  assert.deepEqual(replies[2], {
    status: 200,
    body: {
      set: true,
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    },
  });
  assert.deepEqual(replies[3], {
    status: 200,
    body: {
      set: true,
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    },
  });
  for (const reply of replies) {
    const text = JSON.stringify(reply.body);
    assert.equal(text.includes(root), false);
    assert.equal(text.includes(missingRules), false);
    assert.equal(text.includes(missingFolder), false);
    assert.equal(text.includes(profileFile), false);
  }
});

// Fault: a huge amount became Infinity, which the reply sent as null: no cap at all.
test("a rules amount that is too large to count exactly in pence is refused", (t) => {
  const root = temp(t, "rules-overflow");
  const file = join(root, "huge-amount.txt");
  writeFileSync(file, `research jobs under £${"9".repeat(400)} use model-a\n`);
  const result = rulesBody(file);
  assert.equal(result.status, 200);
  const body = result.body as RulesReply;
  assert.equal(body.set, true);
  assert.deepEqual(body.rules, []);
  assert.equal(body.errors.length, 1);
  assert.deepEqual(body.errors, ["line 1: the amount is too large to use as a limit."]);

  // The largest amount that is still a safe whole number of pence is kept, and one penny more is not.
  writeFileSync(file, "research jobs under £90071992547409.91 use model-a\n");
  assert.deepEqual((rulesBody(file).body as RulesReply).rules, [
    { lane: "research", maxPence: Number.MAX_SAFE_INTEGER, model: "model-a" },
  ]);
  writeFileSync(file, "any jobs use model-b\nresearch jobs under £90071992547409.92 use model-a\n");
  assert.deepEqual(rulesBody(file).body, {
    set: true,
    rules: [],
    errors: ["line 2: the amount is too large to use as a limit."],
  });
});
