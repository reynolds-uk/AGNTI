// T94-16: second reader on the factory routes over HTTP: names, bodies, marks and paths.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { MARK_WORDS, NOTE_WORDS } from "../src/factory/marks.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const AT = "2031-03-04T05:06:07.000Z";
const DIFF = [
  "diff --git a/docs/notes.md b/docs/notes.md",
  "--- a/docs/notes.md",
  "+++ b/docs/notes.md",
  "@@ -1 +1 @@",
  "-old",
  "+new",
  "",
].join("\n");

type T = { after: (fn: () => void | Promise<void>) => void };
type Reply = { status: number; body: any; text: string };

function tempRoot(t: T): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-factory-http-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function status(passed: number) {
  return {
    updatedAt: "2031-03-04T05:00:00Z",
    loop: "running",
    today: { passed, failed: 0 },
    tasks: [],
  };
}

function makeFactory(root: string, name: string, passed = 1): string {
  const folder = join(root, name);
  mkdirSync(folder);
  mkdirSync(join(folder, "inbox"));
  mkdirSync(join(folder, "changes"));
  writeFileSync(join(folder, "factory-status.json"), JSON.stringify(status(passed)));
  return folder;
}

function taskInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Queue a task for review",
    goal: "Write one task file so the factory can pick it up.",
    doneLooksLike: ["One task file waits in the inbox."],
    mayTouch: ["docs/notes.md"],
    doneWhen: ["test -f docs/notes.md"],
    ...overrides,
  };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function parseResponse(response: Response): Promise<Reply> {
  const text = await response.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: response.status, body, text };
}

async function call(
  server: Running,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const merged: Record<string, string> = { ...H, ...headers };
  if (cookie !== null) merged.cookie = cookie;
  const response = await fetch(`${server.url}${path}`, {
    method,
    headers: merged,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return await parseResponse(response);
}

async function raw(
  server: Running,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<Reply> {
  const response = await fetch(`${server.url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return await parseResponse(response);
}

function assertNoPaths(reply: Reply, paths: string[]): void {
  for (const path of paths) {
    assert.equal(reply.text.includes(path), false, `reply must not carry ${path}: ${reply.text}`);
  }
  assert.equal(reply.text.includes("sqlite"), false, reply.text);
}

async function withFactory(t: T, passed = 1) {
  const root = tempRoot(t);
  const factories = join(root, "factories");
  mkdirSync(factories);
  const alpha = makeFactory(factories, "alpha", passed);
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, factories, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);
  const paths = [
    root,
    data,
    factories,
    alpha,
    join(alpha, "inbox"),
    join(alpha, "changes"),
  ];
  return { root, factories, alpha, data, server, cookie, paths };
}

test("every factory route refuses a caller who is not signed in and writes nothing", async (t) => {
  const root = tempRoot(t);
  const factories = join(root, "factories");
  mkdirSync(factories);
  const alpha = makeFactory(factories, "alpha");
  writeFileSync(join(alpha, "changes", "T1-a.diff"), DIFF);
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, factories, now: () => AT });
  t.after(async () => { await server.close(); });
  const paths = [root, data, factories, alpha, join(alpha, "inbox"), join(alpha, "changes")];
  const task = "TA-20310304-001-a.md";
  const routes: Array<[string, string, unknown?]> = [
    ["GET", "/api/factories"],
    ["GET", "/api/factory"],
    ["GET", "/api/factory?factory=alpha"],
    ["GET", "/api/factory/changes"],
    ["GET", "/api/factory/changes/T1-a"],
    ["PUT", "/api/factory/changes/T1-a/mark", { mark: "looks-right" }],
    ["GET", "/api/factory/tasks"],
    ["POST", "/api/factory/tasks", taskInput()],
    ["POST", `/api/factory/tasks/${task}/hold`, {}],
    ["POST", `/api/factory/tasks/${task}/release`, {}],
  ];
  for (const [method, path, body] of routes) {
    const reply = await call(server, method, path, null, body);
    assert.equal(reply.status, 401, `${method} ${path}`);
    assert.deepEqual(reply.body, { error: "sign in first" }, `${method} ${path}`);
    assertNoPaths(reply, paths);
  }
  assert.deepEqual(readdirSync(join(alpha, "inbox")), []);
  assert.deepEqual(readdirSync(join(alpha, "changes")), ["T1-a.diff"]);
});

test("factory routes that change something refuse another origin and the missing app header", async (t) => {
  const { alpha, server, cookie, root, data, factories } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const changes = join(alpha, "changes");
  writeFileSync(join(changes, "T1-a.diff"), DIFF);
  const paths = [root, data, factories, alpha, inbox, changes];
  const foreign = { ...H, cookie, Origin: "https://elsewhere.example" };
  const noHeader = { "Content-Type": "application/json", cookie };

  for (const [method, path, body, headers] of [
    ["POST", "/api/factory/tasks", taskInput(), foreign],
    ["POST", "/api/factory/tasks", taskInput(), noHeader],
  ] as const) {
    const reply = await raw(server, method, path, headers, body);
    assert.equal(reply.status, 403, path);
    assert.deepEqual(reply.body, { error: "not from this app" }, path);
    assertNoPaths(reply, paths);
  }
  assert.deepEqual(readdirSync(inbox), []);

  const made = await call(server, "POST", "/api/factory/tasks", cookie, taskInput());
  assert.equal(made.status, 201, made.text);
  const name = made.body.task.name as string;

  for (const headers of [foreign, noHeader]) {
    const refused = await raw(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/hold`, headers, {});
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, { error: "not from this app" });
    assertNoPaths(refused, paths);
  }
  assert.deepEqual(readdirSync(inbox), [name]);

  const held = await call(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/hold`, cookie, {});
  assert.equal(held.status, 200, held.text);
  assert.deepEqual(readdirSync(inbox), [`HOLD-${name}`]);

  for (const headers of [foreign, noHeader]) {
    const refused = await raw(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/release`, headers, {});
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, { error: "not from this app" });
    assertNoPaths(refused, paths);
  }
  assert.deepEqual(readdirSync(inbox), [`HOLD-${name}`]);

  const released = await call(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/release`, cookie, {});
  assert.equal(released.status, 200, released.text);
  assert.deepEqual(readdirSync(inbox), [name]);

  for (const headers of [foreign, noHeader]) {
    const refused = await raw(server, "PUT", "/api/factory/changes/T1-a/mark", headers, { mark: "looks-right" });
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, { error: "not from this app" });
    assertNoPaths(refused, paths);
  }
  assert.deepEqual(readdirSync(inbox), [name]);
  assert.equal(readdirSync(changes).includes("review-marks.json"), false);
});

test("?factory= is handled plainly when empty, repeated, dotted, slashed, null or too long, and never a path", async (t) => {
  const root = tempRoot(t);
  const factories = join(root, "factories");
  mkdirSync(factories);
  const alpha = makeFactory(factories, "alpha", 3);
  const beta = makeFactory(factories, "beta", 7);
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, factories, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);
  const paths = [root, data, factories, alpha, beta, join(alpha, "inbox"), join(beta, "inbox")];

  const bad = [
    "",
    "..",
    "../alpha",
    "../../data",
    "alpha/beta",
    "alpha%2Fbeta",
    `alpha${String.fromCharCode(0)}`,
    "alpha beta",
    "Alpha",
    "a".repeat(300),
  ];
  for (const value of bad) {
    const query = encodeURIComponent(value);
    for (const path of [
      `/api/factory?factory=${query}`,
      `/api/factory/tasks?factory=${query}`,
      `/api/factory/changes?factory=${query}`,
    ]) {
      const reply = await call(server, "GET", path, cookie);
      assert.equal(reply.status, 404, path);
      assert.deepEqual(reply.body, { error: "no such factory" }, path);
      assertNoPaths(reply, paths);
    }
    const posted = await call(server, "POST", `/api/factory/tasks?factory=${query}`, cookie, taskInput());
    assert.equal(posted.status, 404, value);
    assert.deepEqual(posted.body, { error: "no such factory" }, value);
    assertNoPaths(posted, paths);
  }

  const bare = await call(server, "GET", "/api/factory?factory", cookie);
  assert.equal(bare.status, 404);
  assert.deepEqual(bare.body, { error: "no such factory" });
  assertNoPaths(bare, paths);

  assert.deepEqual(readdirSync(join(alpha, "inbox")), []);
  assert.deepEqual(readdirSync(join(beta, "inbox")), []);

  const twice = await call(server, "GET", "/api/factory?factory=alpha&factory=beta", cookie);
  assert.equal(twice.status, 200, twice.text);
  assert.equal(twice.body.status.today.passed, 3);
  assertNoPaths(twice, paths);

  const first = await call(server, "GET", "/api/factory", cookie);
  assert.equal(first.status, 200);
  assert.equal(first.body.status.today.passed, 3);
  assertNoPaths(first, paths);
});

test("a task body of the wrong type, malformed JSON, extra keys or 5 MB is refused with fixed words and writes nothing", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const huge = JSON.stringify({ ...taskInput(), padding: "x".repeat(5 * 1024 * 1024) });
  const cases: Array<{ body: unknown; headers?: Record<string, string>; expected: string; large?: boolean }> = [
    { body: JSON.stringify([]), expected: "send a JSON object" },
    { body: JSON.stringify("hello"), expected: "send a JSON object" },
    { body: "null", expected: "send a JSON object" },
    { body: "42", expected: "send a JSON object" },
    { body: "{not json", expected: "send JSON" },
    { body: JSON.stringify(taskInput()), headers: { "Content-Type": "text/plain" }, expected: "send JSON" },
    { body: JSON.stringify(taskInput({ extra: true })), expected: "Unexpected field: extra" },
    {
      body: '{"title":"x","goal":"y","doneLooksLike":["z"],"mayTouch":["docs/notes.md"],"doneWhen":["test -f docs/notes.md"],"__proto__":{"x":1}}',
      expected: "Unexpected field: __proto__",
    },
    { body: JSON.stringify(taskInput({ title: 7 })), expected: "Title must be text." },
    { body: huge, expected: "too large", large: true },
  ];

  for (const entry of cases) {
    const reply = await call(server, "POST", "/api/factory/tasks", cookie, entry.body, entry.headers ?? {});
    if (entry.large) assert.ok([400, 413].includes(reply.status), `got ${reply.status}`);
    else assert.equal(reply.status, 400, entry.expected);
    assert.deepEqual(reply.body, { error: entry.expected }, entry.expected);
    assertNoPaths(reply, paths);
  }
  assert.deepEqual(readdirSync(inbox), []);
  const after = await call(server, "GET", "/api/factory/tasks", cookie);
  assert.equal(after.status, 200);
  assert.deepEqual(after.body, { tasks: [] });
});

test("a title or files list with control characters, path marks or a closed place is refused and writes nothing", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const pathMarkError = "A path may use only letters, digits, dots, dashes, underscores, slashes and stars.";
  const closedError = "A path may not touch a closed place.";
  const cases: Array<{ over: Record<string, unknown>; expected: string }> = [
    { over: { title: `before${String.fromCharCode(0)}after` }, expected: "Title must be one line of plain text." },
    { over: { title: `bell${String.fromCharCode(7)}here` }, expected: "Title must be one line of plain text." },
    { over: { title: "line\nbreak" }, expected: "Title must be one line of plain text." },
    { over: { title: "two **stars**" }, expected: "Title must be plain words, without two stars together or a backtick." },
    { over: { title: "a `tick` here" }, expected: "Title must be plain words, without two stars together or a backtick." },
    { over: { mayTouch: "../outside.md" }, expected: "May touch must be a list of paths." },
    { over: { mayTouch: ["../outside.md"] }, expected: "A path must not contain .." },
    { over: { mayTouch: ["/etc/passwd"] }, expected: "A path must be relative, not absolute." },
    { over: { mayTouch: ["apps/server/src/a\\b.ts"] }, expected: pathMarkError },
    { over: { mayTouch: ["apps/server/src/a`b.ts"] }, expected: "A path must not contain a backtick or a newline." },
    { over: { mayTouch: ["apps/server/src/a\nb.ts"] }, expected: "A path must not contain a backtick or a newline." },
    { over: { mayTouch: [`apps/server/src/a${String.fromCharCode(0)}b.ts`] }, expected: pathMarkError },
    { over: { mayTouch: [`apps/server/src/a${String.fromCharCode(7)}b.ts`] }, expected: pathMarkError },
    { over: { mayTouch: [" apps/server/src/a.ts"] }, expected: "A path must not start or end with spaces." },
    { over: { mayTouch: [""] }, expected: "A path must not be empty." },
    { over: { mayTouch: ["apps/server/src/jobs/runner.ts"] }, expected: closedError },
    { over: { mayTouch: ["apps/server/src/auth/passkey.ts"] }, expected: closedError },
    { over: { mayTouch: ["apps/server/src/http/sessions.ts"] }, expected: closedError },
    { over: { mayTouch: ["tools/checks/run.mjs"] }, expected: closedError },
    { over: { mayTouch: ["apps/helper/run.ts"] }, expected: closedError },
    { over: { mayTouch: ["apps/gateway/key.ts"] }, expected: closedError },
    { over: { mayTouch: ["packages/isolation/sandbox.ts"] }, expected: closedError },
    { over: { mayTouch: ["packages/engines/adapter.ts"] }, expected: closedError },
    { over: { mayTouch: ["packs/other/pack.json"] }, expected: closedError },
    { over: { mayTouch: ["package.json"] }, expected: closedError },
    { over: { mayTouch: ["apps/web/src/ui.tsx"] }, expected: closedError },
    { over: { mayTouch: ["apps/web/src/tokens.css"] }, expected: closedError },
    { over: { mayTouch: ["./apps/server/src/jobs/x.ts"] }, expected: closedError },
    { over: { mayTouch: ["apps/server/src/jobs//x.ts"] }, expected: closedError },
    { over: { mayTouch: ["apps/server/src/jobs/"] }, expected: closedError },
  ];
  for (const entry of cases) {
    const reply = await call(server, "POST", "/api/factory/tasks", cookie, taskInput(entry.over));
    assert.equal(reply.status, 400, JSON.stringify(entry.over));
    assert.deepEqual(reply.body, { error: entry.expected }, JSON.stringify(entry.over));
    assertNoPaths(reply, paths);
  }
  assert.deepEqual(readdirSync(inbox), []);
});

test("the 21st waiting task is refused in plain words and no file is written", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  for (let i = 1; i <= 20; i += 1) {
    const digits = String(i).padStart(3, "0");
    writeFileSync(
      join(inbox, `TA-20310304-${digits}-waiting-${i}.md`),
      `# TA-20310304-${digits}: Waiting ${i}\n`,
    );
  }
  const refused = await call(server, "POST", "/api/factory/tasks", cookie, taskInput());
  assert.equal(refused.status, 409);
  assert.deepEqual(refused.body, { error: "The factory inbox already has 20 tasks waiting." });
  assertNoPaths(refused, paths);
  assert.equal(readdirSync(inbox).length, 20);
  assert.equal(readdirSync(inbox).includes("TA-20310304-021-queue-a-task-for-review.md"), false);
});

test("holding or releasing a name with path marks, an encoded slash or a control character is refused and changes nothing", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const made = await call(server, "POST", "/api/factory/tasks", cookie, taskInput());
  assert.equal(made.status, 201, made.text);
  const name = made.body.task.name as string;
  const content = readFileSync(join(inbox, name), "utf8");
  const expectedError = "A task name must match TA-<yyyymmdd>-<3 digits>-<slug>.md.";

  const badNames = [
    "../escape.md",
    "..\\escape.md",
    "dir/TA-20310304-001-a.md",
    `TA-20310304-001-a${String.fromCharCode(0)}b.md`,
    `TA-20310304-001-a${String.fromCharCode(7)}b.md`,
    "TA-20310304-001-a b.md",
    "TA-20310304-001-Upper.md",
    `HOLD-${name}`,
    "TA-20310304-001-a.txt",
  ];
  for (const bad of badNames) {
    for (const action of ["hold", "release"]) {
      const reply = await call(
        server,
        "POST",
        `/api/factory/tasks/${encodeURIComponent(bad)}/${action}`,
        cookie,
        {},
      );
      assert.equal(reply.status, 400, `${bad} ${action}`);
      assert.deepEqual(reply.body, { error: expectedError }, `${bad} ${action}`);
      assertNoPaths(reply, paths);
    }
  }
  for (const action of ["hold", "release"]) {
    const badEscape = await call(server, "POST", `/api/factory/tasks/%E0/${action}`, cookie, {});
    assert.equal(badEscape.status, 400);
    assert.deepEqual(badEscape.body, { error: expectedError });
    assertNoPaths(badEscape, paths);
  }

  const extra = await call(
    server,
    "POST",
    `/api/factory/tasks/${encodeURIComponent(name)}/hold`,
    cookie,
    { extra: true },
  );
  assert.equal(extra.status, 400);
  assert.deepEqual(extra.body, { error: "unexpected field" });
  assertNoPaths(extra, paths);

  assert.deepEqual(readdirSync(inbox), [name]);
  assert.equal(readFileSync(join(inbox, name), "utf8"), content);
});

test("a change name with path marks, an encoded slash, a bad escape or a null character is refused on read and mark and writes no mark", async (t) => {
  const { alpha, server, cookie, paths, root } = await withFactory(t);
  const changes = join(alpha, "changes");
  const inbox = join(alpha, "inbox");
  writeFileSync(join(changes, "T1-a.diff"), DIFF);
  writeFileSync(join(root, "outside.diff"), DIFF);
  const marker = "OUTSIDE-CHANGE-MARKER";
  writeFileSync(join(root, "outside.diff"), `diff --git a/${marker} b/${marker}\n`);

  const badNames = [
    "../outside",
    "..\\outside",
    "T1-a/../outside",
    "T1-a\\..",
    `T1-a${String.fromCharCode(0)}`,
    `T1-a${String.fromCharCode(7)}`,
    "T1-a.diff",
    "has space",
    "T" + "9".repeat(300),
  ];
  for (const bad of badNames) {
    const encoded = encodeURIComponent(bad);
    const read = await call(server, "GET", `/api/factory/changes/${encoded}`, cookie);
    assert.equal(read.status, 404, bad);
    assert.deepEqual(read.body, { error: "no such change" }, bad);
    assertNoPaths(read, paths);
    assert.equal(read.text.includes(marker), false, bad);

    const marked = await call(server, "PUT", `/api/factory/changes/${encoded}/mark`, cookie, { mark: "looks-right" });
    assert.equal(marked.status, 404, bad);
    assert.deepEqual(marked.body, { error: "no such change" }, bad);
    assertNoPaths(marked, paths);
    assert.equal(marked.text.includes(marker), false, bad);
  }

  for (const route of ["/api/factory/changes/%E0", "/api/factory/changes/%E0/mark"]) {
    const reply = route.endsWith("/mark")
      ? await call(server, "PUT", route, cookie, { mark: "looks-right" })
      : await call(server, "GET", route, cookie);
    assert.equal(reply.status, 404, route);
    assert.deepEqual(reply.body, { error: "no such change" }, route);
    assertNoPaths(reply, paths);
  }

  assert.equal(existsSync(join(inbox, "review-marks.json")), false);
  assert.deepEqual(readdirSync(inbox), []);
  assert.deepEqual(readdirSync(changes), ["T1-a.diff"]);

  const good = await call(server, "GET", "/api/factory/changes/T1-a", cookie);
  assert.equal(good.status, 200, good.text);
  assert.equal(good.body.task, "T1-a");
  assertNoPaths(good, paths);
});

test("a mark that is not one of the three is refused with fixed words, and the three accepted marks are kept", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const changes = join(alpha, "changes");
  const inbox = join(alpha, "inbox");
  writeFileSync(join(changes, "T1-a.diff"), DIFF);

  const badBodies: Array<[Record<string, unknown>, string]> = [
    [{ mark: "approved" }, MARK_WORDS],
    [{ mark: "looks-right " }, MARK_WORDS],
    [{ mark: "LOOKS-RIGHT" }, MARK_WORDS],
    [{ mark: "" }, MARK_WORDS],
    [{ mark: 7 }, MARK_WORDS],
    [{ mark: true }, MARK_WORDS],
    [{ mark: ["looks-right"] }, MARK_WORDS],
    [{ mark: { value: "looks-right" } }, MARK_WORDS],
    [{}, MARK_WORDS],
    [{ mark: "looks-right", extra: 1 }, "unexpected field"],
    [{ mark: "looks-right", note: "x".repeat(501) }, NOTE_WORDS],
    [{ mark: "looks-right", note: `bad${String.fromCharCode(0)}note` }, NOTE_WORDS],
  ];
  for (const [body, error] of badBodies) {
    const reply = await call(server, "PUT", "/api/factory/changes/T1-a/mark", cookie, body);
    assert.equal(reply.status, 400, JSON.stringify(body));
    assert.deepEqual(reply.body, { error }, JSON.stringify(body));
    assertNoPaths(reply, paths);
  }
  assert.deepEqual(readdirSync(inbox), []);
  assert.deepEqual(readdirSync(changes), ["T1-a.diff"]);

  for (const mark of ["looks-right", "set-aside", "needs-a-reader"] as const) {
    const kept = await call(server, "PUT", "/api/factory/changes/T1-a/mark", cookie, { mark });
    assert.equal(kept.status, 200, mark);
    assert.deepEqual(kept.body, { task: "T1-a", mark, note: "", markedAt: AT });
    assertNoPaths(kept, paths);
    const read = await call(server, "GET", "/api/factory/changes/T1-a", cookie);
    assert.equal(read.status, 200, mark);
    assert.equal(read.body.mark, mark);
    assertNoPaths(read, paths);
  }
  const cleared = await call(server, "PUT", "/api/factory/changes/T1-a/mark", cookie, { mark: null, note: "" });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body, { task: "T1-a", mark: null, note: "", markedAt: null });
  assertNoPaths(cleared, paths);
});

test("two tasks sent at once get two separate files and neither overwrites the other", async (t) => {
  const { alpha, server, cookie, paths } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const post = () => call(server, "POST", "/api/factory/tasks", cookie, taskInput({ title: "Two at once" }));
  const replies = await Promise.all([post(), post()]);
  for (const reply of replies) {
    assert.equal(reply.status, 201, reply.text);
    assertNoPaths(reply, paths);
  }
  const names = replies.map((reply) => reply.body.task.name as string).sort();
  assert.deepEqual(names, [
    "TA-20310304-001-two-at-once.md",
    "TA-20310304-002-two-at-once.md",
  ]);
  assert.deepEqual(readdirSync(inbox).sort(), names);
  for (const name of names) {
    const id = name.split("-").slice(0, 3).join("-");
    const text = readFileSync(join(inbox, name), "utf8");
    assert.ok(text.startsWith(`# ${id}: Two at once\n`), name);
  }
});

test("each factory route uses the factory it names and keeps its task and marks apart from the other", async (t) => {
  const root = tempRoot(t);
  const factories = join(root, "factories");
  mkdirSync(factories);
  const alpha = makeFactory(factories, "alpha", 1);
  const beta = makeFactory(factories, "beta", 2);
  writeFileSync(join(beta, "changes", "T1-a.diff"), DIFF);
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, factories, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);
  const paths = [
    root, data, factories, alpha, beta,
    join(alpha, "inbox"), join(alpha, "changes"), join(beta, "inbox"), join(beta, "changes"),
  ];

  const madeAlpha = await call(server, "POST", "/api/factory/tasks?factory=alpha", cookie, taskInput({ title: "Alpha task" }));
  assert.equal(madeAlpha.status, 201, madeAlpha.text);
  assertNoPaths(madeAlpha, paths);
  assert.equal(readdirSync(join(alpha, "inbox")).length, 1);
  assert.deepEqual(readdirSync(join(beta, "inbox")), []);

  const madeBeta = await call(server, "POST", "/api/factory/tasks?factory=beta", cookie, taskInput({ title: "Beta task" }));
  assert.equal(madeBeta.status, 201, madeBeta.text);
  assertNoPaths(madeBeta, paths);
  assert.equal(readdirSync(join(alpha, "inbox")).length, 1);
  assert.equal(readdirSync(join(beta, "inbox")).length, 1);

  const alphaChange = await call(server, "GET", "/api/factory/changes/T1-a?factory=alpha", cookie);
  assert.equal(alphaChange.status, 404);
  assert.deepEqual(alphaChange.body, { error: "no such change" });
  assertNoPaths(alphaChange, paths);

  const betaChange = await call(server, "GET", "/api/factory/changes/T1-a?factory=beta", cookie);
  assert.equal(betaChange.status, 200, betaChange.text);
  assert.equal(betaChange.body.task, "T1-a");
  assertNoPaths(betaChange, paths);

  const marked = await call(server, "PUT", "/api/factory/changes/T1-a/mark?factory=beta", cookie, { mark: "looks-right" });
  assert.equal(marked.status, 200, marked.text);
  assertNoPaths(marked, paths);
  assert.equal(existsSync(join(beta, "inbox", "review-marks.json")), true);
  assert.equal(existsSync(join(alpha, "inbox", "review-marks.json")), false);

  const alphaMarks = await call(server, "GET", "/api/factory/changes?factory=alpha", cookie);
  assert.equal(alphaMarks.status, 200);
  assert.deepEqual(alphaMarks.body, { kept: true, marks: [] });
  assertNoPaths(alphaMarks, paths);

  const betaMarks = await call(server, "GET", "/api/factory/changes?factory=beta", cookie);
  assert.equal(betaMarks.status, 200);
  assert.equal(betaMarks.body.marks.length, 1);
  assert.equal(betaMarks.body.marks[0].task, "T1-a");
  assertNoPaths(betaMarks, paths);
});

test("no factory reply carries a path on the machine, on success or on refusal", async (t) => {
  const { alpha, server, cookie, root, data, factories } = await withFactory(t);
  const inbox = join(alpha, "inbox");
  const changes = join(alpha, "changes");
  writeFileSync(join(changes, "T1-a.diff"), DIFF);
  const forbidden = [
    root,
    data,
    factories,
    alpha,
    inbox,
    changes,
    process.cwd(),
  ];

  const made = await call(server, "POST", "/api/factory/tasks", cookie, taskInput());
  assert.equal(made.status, 201, made.text);
  const name = made.body.task.name as string;
  const marked = await call(server, "PUT", "/api/factory/changes/T1-a/mark", cookie, { mark: "needs-a-reader" });
  assert.equal(marked.status, 200, marked.text);

  const replies: Reply[] = [
    made,
    marked,
    await call(server, "GET", "/api/factories", cookie),
    await call(server, "GET", "/api/factory", cookie),
    await call(server, "GET", "/api/factory?factory=alpha", cookie),
    await call(server, "GET", "/api/factory?factory=../alpha", cookie),
    await call(server, "GET", "/api/factory/tasks", cookie),
    await call(server, "GET", "/api/factory/tasks?factory=alpha", cookie),
    await call(server, "POST", "/api/factory/tasks", cookie, taskInput({ title: `bad${String.fromCharCode(0)}title` })),
    await call(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/hold`, cookie, {}),
    await call(server, "POST", `/api/factory/tasks/${encodeURIComponent(name)}/release`, cookie, {}),
    await call(server, "POST", `/api/factory/tasks/${encodeURIComponent("../bad.md")}/hold`, cookie, {}),
    await call(server, "GET", "/api/factory/changes", cookie),
    await call(server, "GET", "/api/factory/changes/T1-a", cookie),
    await call(server, "GET", "/api/factory/changes/missing", cookie),
    await call(server, "PUT", "/api/factory/changes/T1-a/mark", cookie, { mark: "approved" }),
  ];
  for (const reply of replies) assertNoPaths(reply, forbidden);
  assert.equal(replies[0].status, 201);
});
