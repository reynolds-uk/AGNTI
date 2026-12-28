// T52-02: the factory inbox through a real server on a temporary record and folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T09:00:00.000Z";
const UNSET = "The factory inbox is not set up.";

function makeTemp(t: { after: (fn: () => void) => void }, label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-factory-inbox-${label}-`));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return {
    root,
    data: join(root, "data"),
    inbox: join(root, "inbox"),
  };
}

function withEnv(extra: Record<string, string | undefined>): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

type Reply = { status: number; body: any; text: string };

async function call(
  url: string,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
): Promise<Reply> {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed, text };
}

function taskInput(overrides: Record<string, unknown> = {}) {
  return {
    title: "Queue a task from AGNTI",
    goal: "Write one task file so the factory can pick it up.",
    doneLooksLike: [
      "A task file waits in the inbox.",
      "The list shows its name and title.",
    ],
    mayTouch: [
      "apps/server/src/factory/inbox.ts",
      "apps/server/src/factory/new-file.ts",
    ],
    doneWhen: ["node --test apps/server/test/factory-inbox.test.ts"],
    ...overrides,
  };
}

async function start(
  data: string,
  factoryInbox?: string | null,
): Promise<Running> {
  return await startServer({ dataDir: data, port: 0, now: () => NOW, factoryInbox });
}

test("unset inbox answers 409 with the exact words on every task route", async (t) => {
  const restoreEnv = withEnv({ AGNTI_FACTORY_INBOX: undefined });
  const dir = makeTemp(t, "unset");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: dir.data, port: 0 });
    const cookie = await signIn(server.url, dir.data);
    const name = "TA-20261225-001-a-task.md";
    const replies = [
      await call(server.url, "GET", "/api/factory/tasks", cookie),
      await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput()),
      await call(server.url, "POST", `/api/factory/tasks/${name}/hold`, cookie),
      await call(server.url, "POST", `/api/factory/tasks/${name}/release`, cookie),
    ];
    for (const reply of replies) {
      assert.equal(reply.status, 409);
      assert.equal(reply.body.error, UNSET);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
  }
});

test("the task routes need a signed-in owner", async (t) => {
  const dir = makeTemp(t, "signed-out");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const name = "TA-20261225-001-a-task.md";
    const replies = [
      await call(server.url, "GET", "/api/factory/tasks", null),
      await call(server.url, "POST", "/api/factory/tasks", null, taskInput()),
      await call(server.url, "POST", `/api/factory/tasks/${name}/hold`, null),
      await call(server.url, "POST", `/api/factory/tasks/${name}/release`, null),
    ];
    for (const reply of replies) assert.equal(reply.status, 401);
    assert.equal(readdirSync(dir.inbox).length, 0);
  } finally {
    if (server) await server.close();
  }
});

test("a missing, linked, non-folder or relative inbox answers 409 and puts the reason in the log", async (t) => {
  const dir = makeTemp(t, "bad-folder");
  const filePath = join(dir.root, "not-a-folder");
  writeFileSync(filePath, "plain file\n");
  const linkPath = join(dir.root, "linked-inbox");
  mkdirSync(dir.inbox);
  symlinkSync(dir.inbox, linkPath);
  const missingPath = join(dir.root, "missing-inbox");

  const originalError = console.error;
  const logs: string[] = [];
  console.error = (...args: unknown[]) => {
    logs.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    const missing = await start(join(dir.root, "data-missing"), missingPath);
    try {
      const cookie = await signIn(missing.url, join(dir.root, "data-missing"));
      const name = "TA-20261225-001-a-task.md";
      const replies = [
        await call(missing.url, "GET", "/api/factory/tasks", cookie),
        await call(missing.url, "POST", "/api/factory/tasks", cookie, taskInput()),
        await call(missing.url, "POST", `/api/factory/tasks/${name}/hold`, cookie),
        await call(missing.url, "POST", `/api/factory/tasks/${name}/release`, cookie),
      ];
      for (const reply of replies) {
        assert.equal(reply.status, 409);
        assert.equal(reply.body.error, UNSET);
      }
      assert.match(logs.join("\n"), /does not exist/);
    } finally {
      await missing.close();
    }

    const cases: Array<[string, string, RegExp]> = [
      ["file", filePath, /not a folder/],
      ["link", linkPath, /link/],
      ["relative", relative(process.cwd(), dir.inbox), /absolute/],
    ];
    for (const [label, setting, reason] of cases) {
      logs.length = 0;
      const data = join(dir.root, `data-${label}`);
      const server = await start(data, setting);
      try {
        const cookie = await signIn(server.url, data);
        const reply = await call(server.url, "GET", "/api/factory/tasks", cookie);
        assert.equal(reply.status, 409);
        assert.equal(reply.body.error, UNSET);
        assert.match(logs.join("\n"), reason);
      } finally {
        await server.close();
      }
    }
  } finally {
    console.error = originalError;
  }
});

test("POST writes one task file in the exact shape with mode 644 and GET lists it", async (t) => {
  const dir = makeTemp(t, "exact");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const input = taskInput({
      doneWhen: [
        "node --test apps/server/test/factory-inbox.test.ts",
        "node tools/docs-links.mjs --strict",
        "test -f apps/server/src/factory/inbox.ts",
        'grep -q "The factory inbox" docs/site/src/content/docs/run/factory-file.md',
      ],
    });
    const made = await call(server.url, "POST", "/api/factory/tasks", cookie, input);
    assert.equal(made.status, 201, made.text);
    const name = "TA-20261225-001-queue-a-task-from-agnti.md";
    assert.equal(made.body.task.name, name);
    assert.equal(made.body.task.title, input.title);
    assert.equal(made.body.task.held, false);

    assert.deepEqual(readdirSync(dir.inbox), [name]);
    const full = join(dir.inbox, name);
    assert.equal(lstatSync(full).mode & 0o777, 0o644);
    const expected = [
      "# TA-20261225-001: Queue a task from AGNTI",
      "",
      "Write one task file so the factory can pick it up.",
      "",
      "1. A task file waits in the inbox.",
      "2. The list shows its name and title.",
      "",
      "**May touch:** `apps/server/src/factory/inbox.ts`, `apps/server/src/factory/new-file.ts` (new)",
      "",
      "**Done when:**",
      "```",
      "node --test apps/server/test/factory-inbox.test.ts",
      "node tools/docs-links.mjs --strict",
      "test -f apps/server/src/factory/inbox.ts",
      'grep -q "The factory inbox" docs/site/src/content/docs/run/factory-file.md',
      "```",
      "",
    ].join("\n");
    assert.equal(readFileSync(full, "utf8"), expected);

    writeFileSync(join(dir.inbox, "README.md"), "# Not a task\n");
    writeFileSync(join(dir.inbox, "TA-20261225-001-bad slug.md"), "# Bad\n");
    const listed = await call(server.url, "GET", "/api/factory/tasks", cookie);
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.tasks, [made.body.task]);
    assert.equal(Date.parse(listed.body.tasks[0].writtenAt), Date.parse(NOW));
  } finally {
    if (server) await server.close();
  }
});

test("task names take the next number for the day and never overwrite an existing file", async (t) => {
  const dir = makeTemp(t, "unique");
  mkdirSync(dir.inbox);
  const taken = join(dir.inbox, "TA-20261225-001-first-task.md");
  writeFileSync(taken, "keep this file\n");
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const first = await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput({ title: "First task" }));
    assert.equal(first.status, 201);
    assert.equal(first.body.task.name, "TA-20261225-002-first-task.md");
    const second = await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput({ title: "First task" }));
    assert.equal(second.status, 201);
    assert.equal(second.body.task.name, "TA-20261225-003-first-task.md");
    assert.equal(readFileSync(taken, "utf8"), "keep this file\n");
    assert.deepEqual(readdirSync(dir.inbox).sort(), [
      "TA-20261225-001-first-task.md",
      "TA-20261225-002-first-task.md",
      "TA-20261225-003-first-task.md",
    ]);
    const listed = await call(server.url, "GET", "/api/factory/tasks", cookie);
    assert.deepEqual(listed.body.tasks.map((task: any) => task.name), [
      "TA-20261225-001-first-task.md",
      "TA-20261225-002-first-task.md",
      "TA-20261225-003-first-task.md",
    ]);
  } finally {
    if (server) await server.close();
  }
});

test("refuses bad paths in May touch and writes nothing", async (t) => {
  const dir = makeTemp(t, "paths");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const badPaths = [
      "/etc/passwd",
      "../outside.md",
      "apps/server/src/a`b.ts",
      "apps/server/src/a\nb.ts",
      "apps/server/src/a b.ts",
      "apps/server/src/a\\b.ts",
      "apps/server/src/$(x).ts",
      "",
    ];
    for (const path of badPaths) {
      const reply = await call(
        server.url,
        "POST",
        "/api/factory/tasks",
        cookie,
        taskInput({ mayTouch: [path] }),
      );
      assert.equal(reply.status, 400, JSON.stringify(path));
      assert.equal(typeof reply.body.error, "string");
      assert.ok(reply.body.error.length > 0);
    }
    assert.deepEqual(readdirSync(dir.inbox), []);
  } finally {
    if (server) await server.close();
  }
});

test("refuses closed places, but allows packs inside packs/sample", async (t) => {
  const dir = makeTemp(t, "closed");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const closed = [
      "apps/helper/run.ts",
      "apps/gateway/key.ts",
      "packages/isolation/sandbox.ts",
      "packages/engines/adapter.ts",
      "apps/server/src/jobs/runner.ts",
      "apps/server/src/auth/passkey.ts",
      "apps/server/src/http/sessions.ts",
      "tools/checks/run.mjs",
      "package.json",
      "packs/other/pack.json",
      "apps/web/src/ui.tsx",
      "apps/web/src/overlays.tsx",
      "apps/web/src/tokens.css",
    ];
    for (const path of closed) {
      const reply = await call(
        server.url,
        "POST",
        "/api/factory/tasks",
        cookie,
        taskInput({ mayTouch: [path] }),
      );
      assert.equal(reply.status, 400, path);
      assert.equal(typeof reply.body.error, "string");
    }
    assert.deepEqual(readdirSync(dir.inbox), []);

    const allowed = await call(
      server.url,
      "POST",
      "/api/factory/tasks",
      cookie,
      taskInput({ mayTouch: ["packs/sample/new-pack.json"] }),
    );
    assert.equal(allowed.status, 201, allowed.text);
  } finally {
    if (server) await server.close();
  }
});

test("refuses more than 30 paths, 8 Done-when lines or 6,000 characters in all", async (t) => {
  const dir = makeTemp(t, "limits");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const tooManyPaths = Array.from({ length: 31 }, (_, i) => `apps/server/src/file-${i}.ts`);
    const tooManyLines = Array.from({ length: 9 }, () => "test -f package.json");
    const replies = [
      await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput({ mayTouch: tooManyPaths })),
      await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput({ doneWhen: tooManyLines })),
      await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput({ goal: "x".repeat(6001) })),
    ];
    for (const reply of replies) {
      assert.equal(reply.status, 400);
      assert.equal(typeof reply.body.error, "string");
      assert.ok(reply.body.error.length > 0);
    }
    assert.match(replies[0].body.error, /30 paths/);
    assert.match(replies[1].body.error, /8 Done-when/);
    assert.match(replies[2].body.error, /6,000 characters/);
    assert.deepEqual(readdirSync(dir.inbox), []);
  } finally {
    if (server) await server.close();
  }
});

test("refuses a Done-when line outside the allowed forms or with shell operators", async (t) => {
  const dir = makeTemp(t, "done-when");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const badLines = [
      "rm -rf .",
      "node --test",
      "node tools/run.sh",
      "node tools/../x.mjs",
      "test -d apps/web/src/dates.ts",
      "grep -q notquoted docs/site/src/content/docs/run/factory-file.md",
      "node --test apps/a.ts; node --test apps/b.ts",
      "node --test apps/a.ts | cat",
      "node --test apps/a.ts && node --test apps/b.ts",
      "node --test apps/a.ts > out",
      "node --test apps/a.ts < in",
      "node --test $HOME/x",
      "node --test `id`",
      "node --test apps/a.ts\nnode --test apps/b.ts",
    ];
    for (const line of badLines) {
      const reply = await call(
        server.url,
        "POST",
        "/api/factory/tasks",
        cookie,
        taskInput({ doneWhen: [line] }),
      );
      assert.equal(reply.status, 400, JSON.stringify(line));
      assert.equal(typeof reply.body.error, "string");
    }
    assert.deepEqual(readdirSync(dir.inbox), []);
  } finally {
    if (server) await server.close();
  }
});

test("refuses a new task when 20 files are already waiting, and held files do not count", async (t) => {
  const dir = makeTemp(t, "capacity");
  mkdirSync(dir.inbox);
  for (let i = 1; i <= 20; i += 1) {
    const name = `TA-20261225-${String(i).padStart(3, "0")}-waiting-${i}.md`;
    writeFileSync(join(dir.inbox, name), `# TA-20261225-${String(i).padStart(3, "0")}: Waiting ${i}\n`);
  }
  writeFileSync(
    join(dir.inbox, "HOLD-TA-20261225-021-held-21.md"),
    "# TA-20261225-021: Held 21\n",
  );
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const refused = await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput());
    assert.equal(refused.status, 409);
    assert.equal(typeof refused.body.error, "string");
    assert.equal(readdirSync(dir.inbox).length, 21);

    const holdOne = await call(
      server.url,
      "POST",
      `/api/factory/tasks/${encodeURIComponent("TA-20261225-001-waiting-1.md")}/hold`,
      cookie,
    );
    assert.equal(holdOne.status, 200, holdOne.text);
    const accepted = await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput());
    assert.equal(accepted.status, 201, accepted.text);
    assert.equal(accepted.body.task.name, "TA-20261225-022-queue-a-task-from-agnti.md");
  } finally {
    if (server) await server.close();
  }
});

test("hold renames to HOLD-, release renames back, invalid names are refused and nothing is deleted", async (t) => {
  const dir = makeTemp(t, "hold");
  mkdirSync(dir.inbox);
  let server: Running | null = null;
  try {
    server = await start(dir.data, dir.inbox);
    const cookie = await signIn(server.url, dir.data);
    const made = await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput());
    assert.equal(made.status, 201);
    const name = made.body.task.name as string;
    const full = join(dir.inbox, name);
    const content = readFileSync(full, "utf8");

    const held = await call(server.url, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/hold`, cookie);
    assert.equal(held.status, 200, held.text);
    assert.equal(held.body.task.name, name);
    assert.equal(held.body.task.held, true);
    assert.deepEqual(readdirSync(dir.inbox), [`HOLD-${name}`]);
    const listedHeld = await call(server.url, "GET", "/api/factory/tasks", cookie);
    assert.equal(listedHeld.body.tasks.length, 1);
    assert.equal(listedHeld.body.tasks[0].name, name);
    assert.equal(listedHeld.body.tasks[0].held, true);

    const heldAgain = await call(server.url, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/hold`, cookie);
    assert.equal(heldAgain.status, 409);

    const released = await call(server.url, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/release`, cookie);
    assert.equal(released.status, 200, released.text);
    assert.equal(released.body.task.name, name);
    assert.equal(released.body.task.held, false);
    assert.deepEqual(readdirSync(dir.inbox), [name]);
    assert.equal(readFileSync(full, "utf8"), content);

    const releasedAgain = await call(server.url, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/release`, cookie);
    assert.equal(releasedAgain.status, 409);

    const badNames = [
      `HOLD-${name}`,
      "TA-20261225-1-a.md",
      "TA-20261225-001-Upper.md",
      "TA-20261225-001-a.txt",
      "TA-20269999-001-a.md",
      "TA-20261225-001-.md",
      "TA-20261225-001-a.md.bak",
    ];
    for (const bad of badNames) {
      for (const action of ["hold", "release"]) {
        const reply = await call(
          server.url,
          "POST",
          `/api/factory/tasks/${encodeURIComponent(bad)}/${action}`,
          cookie,
        );
        assert.equal(reply.status, 400, `${bad} ${action}`);
        assert.equal(typeof reply.body.error, "string");
      }
    }
    const missing = await call(
      server.url,
      "POST",
      `/api/factory/tasks/${encodeURIComponent("TA-20261225-099-missing.md")}/hold`,
      cookie,
    );
    assert.equal(missing.status, 404);
    assert.deepEqual(readdirSync(dir.inbox), [name]);
  } finally {
    if (server) await server.close();
  }
});
