// Contract tests for the rest of the web app's calls, run against a real server on a
// temporary record. Every exported function in apps/web/src/*-api.ts and
// apps/web/src/api.ts, and which of the three existing contract tests already calls:
//
// api.ts
//   api.session        contract-today-work, contract-record
//   api.signIn         contract-today-work, contract-record
//   api.signOut        contract-today-work, contract-record
//   api.save           contract-today-work, contract-record
//   api.undo           contract-today-work, contract-record
//   api.search         contract-today-work, contract-record
//   api.jobs           contract-today-work, contract-record
//   api.job            contract-today-work, contract-record
//   api.projects       contract-today-work, contract-record
//   api.addProject     contract-today-work, contract-record
// about-api.ts
//   getAbout           contract-settings
// factory-api.ts
//   getFactory         contract-settings, this file
//   getFactoryTasks    this file
//   sendFactoryTask    this file
//   holdFactoryTask    this file
//   releaseFactoryTask this file
// feedback-api.ts
//   sendFeedback       contract-settings
// packs-api.ts
//   getPacks           contract-record
// passkey-api.ts
//   addPasskey         not called before this file
//   approveWithPasskey not called before this file
// profiles-api.ts
//   getWorkers         contract-settings
// rules-api.ts
//   getRules           contract-settings
// schedules-api.ts
//   listSchedules      contract-settings
//   addSchedule        contract-settings
//   pauseSchedule      contract-settings
//   endSchedule        contract-settings
// today-api.ts
//   getToday           contract-today-work
//   getBrief           contract-today-work
//   markPromiseDone    contract-today-work
//   movePromiseDue     contract-today-work
// work-api.ts
//   startJob           contract-today-work
//   listApprovals      contract-today-work
//   answerApproval     contract-today-work
//   stopJob            contract-today-work
//   redirectJob        contract-today-work
//   getJob             contract-today-work
//
// There is no exported passkey listing call in the web app today; addPasskey and
// approveWithPasskey are called here without any real device through their PasskeyDeps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { importPack } from "../src/packs/import.ts";
import { ApiError, api } from "../../web/src/api.ts";
import { getAbout } from "../../web/src/about-api.ts";
import { aboutLine, isAboutReply } from "../../web/src/about-model.ts";
import { getBrief, getToday } from "../../web/src/today-api.ts";
import { briefAnnouncement, briefSurface, briefView } from "../../web/src/brief-model.ts";
import { todayLines, todaySurface } from "../../web/src/today-model.ts";
import { getPacks } from "../../web/src/packs-api.ts";
import {
  packLines,
  packSheet,
  packsAnnouncement,
  packsSurface,
} from "../../web/src/packs-model.ts";
import {
  getFactory,
  getFactoryTasks,
  holdFactoryTask,
  releaseFactoryTask,
  sendFactoryTask,
} from "../../web/src/factory-api.ts";
import {
  factoryDisplay,
  factoryEntryLine,
  factorySurface,
  factoryView,
  freshness,
  loopWords,
  surfaceAnnouncement,
  taskGroups,
  todayWords,
  updatedWords,
} from "../../web/src/factory-model.ts";
import { getRules } from "../../web/src/rules-api.ts";
import { rulesSurface } from "../../web/src/rules-model.ts";
import { getWorkers } from "../../web/src/profiles-api.ts";
import { workersSurface } from "../../web/src/profiles-model.ts";
import { addSchedule, endSchedule, listSchedules, pauseSchedule } from "../../web/src/schedules-api.ts";
import { scheduleSurface } from "../../web/src/schedule-model.ts";
import { sendFeedback } from "../../web/src/feedback-api.ts";
import {
  createSearchStore,
  initialSearchState,
  resultView,
  searchReducer,
  searchSurface,
  searchView,
} from "../../web/src/search-model.ts";
import { addPasskey, approveWithPasskey } from "../../web/src/passkey-api.ts";
import type { PasskeyDeps } from "../../web/src/passkey-api.ts";
import {
  answerApproval,
  getJob,
  listApprovals,
  redirectJob,
  startJob,
  stopJob,
} from "../../web/src/work-api.ts";
import { onSignedOut } from "../../web/src/signed-out.ts";
import { plainReason } from "../../web/src/went-wrong.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ORIGIN = "https://record.example.test";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-contract-rest-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

function installWebFetch(base: string, initialCookie: string | null) {
  const real = globalThis.fetch;
  let cookie = initialCookie;
  const requests: string[] = [];
  const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(raw.startsWith("/"), `the web app must call a relative address, got ${raw}`);
    const headers = new Headers(init?.headers ?? undefined);
    if (cookie !== null && cookie.length > 0) headers.set("cookie", cookie);
    requests.push(raw);
    const res = await real(new URL(raw, base), { ...init, headers });
    if (initialCookie !== null) {
      const set = res.headers.get("set-cookie");
      if (set !== null) {
        const pair = set.split(";")[0];
        cookie = pair.endsWith("=") ? "" : pair;
      }
    }
    return res;
  };
  globalThis.fetch = wrapped as typeof fetch;
  return { requests, restore: () => { globalThis.fetch = real; } };
}

async function rejectsWith(promise: Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error, "expected an Error");
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

async function rejectsApi(promise: Promise<unknown>, status: number, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ApiError, "expected an ApiError");
    assert.equal(error.status, status);
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

function goodFactoryStatus() {
  return {
    updatedAt: "2026-12-23T08:57:00.000Z",
    loop: "running",
    today: { passed: 4, failed: 1 },
    tasks: [
      { id: "T38-01", title: "List the calls", state: "passed" },
      { id: "T38-02", title: "Check the rest", state: "running" },
      { id: "T38-03", title: "Wait for review", state: "waiting" },
      { id: "T38-04", title: "Hold the shape", state: "held" },
      { id: "T38-05", title: "Fail the check", state: "failed" },
    ],
  };
}

function scheduleInput(title = "Research the garden room") {
  return {
    title,
    lane: "research" as const,
    ask: "Find the latest garden room research.",
    budgetPence: 150,
    rule: "every 2h",
  };
}

// ---- Passkey test helpers: a fake browser credential that speaks the server's CBOR/JSON ----

function concat(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function cborHead(major: number, n: number): Uint8Array {
  if (n < 24) return new Uint8Array([(major << 5) | n]);
  if (n < 0x100) return new Uint8Array([(major << 5) | 24, n]);
  if (n < 0x10000) return new Uint8Array([(major << 5) | 25, n >> 8, n & 0xff]);
  return new Uint8Array([
    (major << 5) | 26,
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
  ]);
}

function cbor(value: unknown): Uint8Array {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    return concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    return concat([cborHead(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts: Uint8Array[] = [cborHead(5, value.size)];
    for (const [key, item] of value) {
      parts.push(cbor(key), cbor(item));
    }
    return concat(parts);
  }
  throw new Error("unsupported CBOR test value");
}

function u16(n: number): Uint8Array {
  return new Uint8Array([(n >> 8) & 0xff, n & 0xff]);
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function coseKey(x: Uint8Array, y: Uint8Array): Uint8Array {
  return cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, x],
      [-3, y],
    ]),
  );
}

function challengeBytes(source: BufferSource): Uint8Array {
  return new Uint8Array(source as ArrayBuffer);
}

function makePasskeyDeps() {
  const state: { credentialId: string | null; privateKey: KeyObject | null } = {
    credentialId: null,
    privateKey: null,
  };
  const deps = {
    fetchFn: globalThis.fetch,
    credentials: {
      async create(options?: CredentialCreationOptions) {
        const publicKey = options?.publicKey;
        if (!publicKey) return null;
        const challenge = Buffer.from(challengeBytes(publicKey.challenge)).toString("base64url");
        const rpId = publicKey.rp?.id ?? "";
        const { privateKey, publicKey: exported } = generateKeyPairSync("ec", { namedCurve: "P-256" });
        const jwk = exported.export({ format: "jwk" }) as { x: string; y: string };
        const credentialId = randomBytes(16);
        const authData = concat([
          createHash("sha256").update(rpId).digest(),
          new Uint8Array([0x45]),
          u32(0),
          new Uint8Array(16),
          u16(credentialId.length),
          credentialId,
          coseKey(Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")),
        ]);
        const attestationObject = cbor(
          new Map<string, unknown>([
            ["fmt", "none"],
            ["attStmt", new Map()],
            ["authData", authData],
          ]),
        );
        const clientDataJSON = new TextEncoder().encode(
          JSON.stringify({
            type: "webauthn.create",
            challenge,
            origin: ORIGIN,
            crossOrigin: false,
          }),
        );
        state.credentialId = credentialId.toString("base64url");
        state.privateKey = privateKey;
        return {
          id: state.credentialId,
          response: { clientDataJSON, attestationObject },
        } as unknown as Credential;
      },
      async get(options?: CredentialRequestOptions) {
        const publicKey = options?.publicKey;
        if (!publicKey || !state.credentialId || !state.privateKey) return null;
        const challenge = Buffer.from(challengeBytes(publicKey.challenge)).toString("base64url");
        const rpId = publicKey.rpId ?? "";
        const clientDataJSON = new TextEncoder().encode(
          JSON.stringify({
            type: "webauthn.get",
            challenge,
            origin: ORIGIN,
            crossOrigin: false,
          }),
        );
        const authenticatorData = concat([
          createHash("sha256").update(rpId).digest(),
          new Uint8Array([0x05]),
          u32(0),
        ]);
        const signed = concat([
          authenticatorData,
          createHash("sha256").update(clientDataJSON).digest(),
        ]);
        const signature = sign("sha256", signed, { key: state.privateKey, dsaEncoding: "der" });
        return {
          id: state.credentialId,
          response: { clientDataJSON, authenticatorData, signature },
        } as unknown as Credential;
      },
    },
  };
  return { deps: deps as unknown as PasskeyDeps, state };
}

async function withServer(
  label: string,
  options: Parameters<typeof startServer>[0],
  run: (ctx: { server: Running; t: ReturnType<typeof tmp> }) => Promise<void>,
): Promise<void> {
  const t = tmp(label);
  let server: Running | null = null;
  try {
    server = await startServer({ ...options, dataDir: t.data, port: 0 });
    await run({ server, t });
  } finally {
    if (server) await server.close();
    t.done();
  }
}

test("empty record: packs, today, brief, search, about and the factory pass through their models as real states", async () => {
  await withServer("empty", { now: () => "2026-12-23T09:00:00.000Z", release: null, factoryFile: null }, async ({ server, t }) => {
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    const now = new Date("2026-12-23T12:00:00.000Z");
    try {
      assert.deepEqual(await api.session(), { signedIn: true, passkey: false });

      const packs = await getPacks();
      assert.deepEqual(packs, []);
      const packsState = packsSurface({ online: true, loading: false, error: null, packs, now });
      assert.equal(packsState.kind, "empty");
      assert.equal(packsAnnouncement(packsState), "Packs loaded.");
      assert.deepEqual(packLines(packs, now), []);

      const today = await getToday();
      const lines = todayLines({
        approvals: today.approvals,
        jobs: [],
        stuck: today.stuck,
        commitments: today.commitments,
      }, now);
      assert.deepEqual(lines, []);
      const todayState = todaySurface({
        online: true,
        loading: false,
        error: null,
        lines,
        brief: null,
        briefLoading: false,
        briefError: null,
      });
      assert.equal(todayState.kind, "empty");

      const brief = await getBrief();
      assert.equal(typeof brief.madeAt, "string");
      const briefState = briefSurface({ online: true, brief, now, loading: false, error: null });
      assert.equal(briefState.kind, "empty");
      assert.equal(briefAnnouncement(briefState), "Nothing in the brief yet.");
      const view = briefView(brief, now);
      assert.deepEqual(view.sections, []);
      assert.equal(view.stale, false);

      const found = await api.search("");
      assert.deepEqual(found.hits, []);
      const searchState = searchReducer(initialSearchState(), { type: "found", hits: found.hits });
      assert.equal(searchView(searchState, now).kind, "empty");
      assert.equal(searchSurface({ online: true, state: searchState, now }).kind, "empty");

      const about = await getAbout();
      assert.equal(isAboutReply(about), true);
      assert.equal(about.release, null);
      assert.equal(aboutLine(about), `Version not set, record schema ${about.schema}`);

      const factory = await getFactory();
      assert.deepEqual(factory, { on: false });
      assert.equal(factoryDisplay(factory, now).kind, "off");
      assert.equal(factoryEntryLine(factory), null);
      const factoryState = factorySurface({ online: true, loading: false, error: null, reply: factory, now });
      assert.equal(factoryState.kind, "off");
      assert.equal(surfaceAnnouncement(factoryState), "The factory is off.");

      assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    } finally {
      web.restore();
    }
  });
});

test("factory and about with data: status, freshness, tasks, problem and release all show real states", async () => {
  const t = tmp("factory");
  const factoryFile = join(t.root, "factory.json");
  writeFileSync(factoryFile, JSON.stringify(goodFactoryStatus()));
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    const now = "2026-12-23T09:00:00.000Z";
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => now,
      release: "2026.12.23",
      factoryFile,
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    const at = new Date(now);

    const about = await getAbout();
    assert.equal(isAboutReply(about), true);
    assert.equal(aboutLine(about), `Version 2026.12.23, record schema ${about.schema}`);

    let factory = await getFactory();
    assert.equal(factory.on, true);
    if (!factory.on || !("status" in factory)) throw new Error("expected factory status");
    assert.equal(factory.status.tasks.length, 5);
    assert.equal(factoryEntryLine(factory), "The loop is running");
    assert.equal(loopWords("paused"), "The loop is paused");
    assert.equal(todayWords(factory.status.today), "Today: 4 passed, 1 failed");
    assert.deepEqual(
      taskGroups(factory.status.tasks).map((group) => group.state),
      ["running", "waiting", "failed", "held", "passed"],
    );
    const view = factoryView(factory.status, at);
    assert.deepEqual(view.today, { passed: 4, failed: 1, words: "Today: 4 passed, 1 failed" });
    assert.equal(view.old, false);
    assert.equal(view.fresh.warning, false);
    assert.equal(view.fresh.words, "Updated 3 minutes ago");
    assert.equal(freshness("2026-12-23T07:59:00.000Z", at).words, "Updated 1 hour ago. This may be out of date.");
    assert.equal(freshness("2026-12-23T08:00:00.000Z", at).words, "Updated 1 hour ago");
    const localUpdatedAt = new Date(2026, 11, 23, 8, 59, 0).toISOString();
    const localNow = new Date(2026, 11, 23, 9, 0, 0);
    assert.equal(updatedWords(localUpdatedAt, localNow), "Last updated 23rd December, 08:59");
    assert.equal(factoryDisplay(factory, at).kind, "status");
    let surface = factorySurface({ online: true, loading: false, error: null, reply: factory, now: at });
    assert.equal(surface.kind, "many");
    assert.equal(surfaceAnnouncement(surface), "What's being built loaded.");

    const oneStatus = { ...goodFactoryStatus(), tasks: [goodFactoryStatus().tasks[0]] };
    writeFileSync(factoryFile, JSON.stringify(oneStatus));
    factory = await getFactory();
    surface = factorySurface({ online: true, loading: false, error: null, reply: factory, now: at });
    assert.equal(surface.kind, "one");

    const emptyStatus = { ...goodFactoryStatus(), tasks: [] };
    writeFileSync(factoryFile, JSON.stringify(emptyStatus));
    factory = await getFactory();
    surface = factorySurface({ online: true, loading: false, error: null, reply: factory, now: at });
    assert.equal(surface.kind, "empty");

    const oldStatus = { ...goodFactoryStatus(), updatedAt: "2026-12-21T08:00:00.000Z" };
    writeFileSync(factoryFile, JSON.stringify(oldStatus));
    factory = await getFactory();
    assert.equal(factory.on, true);
    if (!factory.on || !("status" in factory)) throw new Error("expected factory status");
    assert.equal(factoryView(factory.status, at).old, true);
    assert.equal(freshness(oldStatus.updatedAt, at).warning, true);
    assert.ok(freshness(oldStatus.updatedAt, at).words.includes("This may be out of date."));
    assert.equal(freshness("2026-12-23T09:06:00.000Z", at).words, "Updated time unknown");
    assert.equal(freshness("not a date", at).words, "Updated time unknown");

    writeFileSync(factoryFile, '{"broken":');
    factory = await getFactory();
    assert.equal(factory.on, true);
    if (!factory.on || !("problem" in factory)) throw new Error("expected factory problem");
    assert.equal(factory.problem, "the factory file is not valid JSON");
    assert.equal(factoryDisplay(factory, at).kind, "problem");
    assert.equal(factoryEntryLine(factory), "There is a problem with the factory file");
    surface = factorySurface({ online: true, loading: false, error: null, reply: factory, now: at });
    assert.equal(surface.kind, "problem");

    rmSync(factoryFile);
    factory = await getFactory();
    assert.equal(factory.on, true);
    if (!factory.on || !("problem" in factory)) throw new Error("expected factory problem");
    assert.equal(factory.problem, "the factory file cannot be read");

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("factory task routes list, send, hold and release through the web api on a real inbox", async () => {
  const t = tmp("factory-inbox");
  const inbox = join(t.root, "inbox");
  mkdirSync(inbox);
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    const now = "2026-12-25T09:00:00.000Z";
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => now,
      factoryInbox: inbox,
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    assert.deepEqual(await getFactoryTasks(), { kind: "ok", tasks: [] });

    const body = {
      title: "Queue a task from AGNTI",
      goal: "Write one task file so the factory can pick it up.",
      doneLooksLike: ["A task file waits in the inbox.", "The list shows its name and title."],
      mayTouch: ["apps/server/src/factory/inbox.ts", "apps/server/src/factory/new-file.ts"],
      doneWhen: ["node --test apps/server/test/factory-inbox.test.ts"],
    };
    const sent = await sendFactoryTask(body);
    assert.equal(sent.name, "TA-20261225-001-queue-a-task-from-agnti.md");
    assert.equal(sent.title, body.title);
    assert.equal(sent.held, false);
    assert.equal(sent.writtenAt, now);

    const listed = await getFactoryTasks();
    assert.deepEqual(listed, { kind: "ok", tasks: [sent] });

    const held = await holdFactoryTask(sent.name);
    assert.deepEqual(held, { ...sent, held: true });
    assert.deepEqual(await getFactoryTasks(), { kind: "ok", tasks: [held] });
    await rejectsWith(holdFactoryTask(sent.name), "That task is already held.");

    const released = await releaseFactoryTask(sent.name);
    assert.deepEqual(released, sent);
    assert.deepEqual(await getFactoryTasks(), { kind: "ok", tasks: [sent] });

    const text = readFileSync(join(inbox, sent.name), "utf8");
    assert.match(text, /^# TA-20261225-001: Queue a task from AGNTI\n/);
    assert.match(text, /`apps\/server\/src\/factory\/new-file\.ts` \(new\)/);

    await rejectsWith(
      sendFactoryTask({ ...body, mayTouch: ["apps/helper/run.ts"] }),
      "A path may not touch a closed place.",
    );
    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("factory task routes answer unset when no inbox is set up", async () => {
  await withServer("factory-inbox-unset", {
    now: () => "2026-12-25T09:00:00.000Z",
    factoryInbox: null,
  }, async ({ server, t }) => {
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    try {
      assert.deepEqual(await getFactoryTasks(), { kind: "unset" });
      await rejectsWith(
        sendFactoryTask({
          title: "Queue a task",
          goal: "Write one task file.",
          doneLooksLike: ["One line."],
          mayTouch: ["apps/web/src/factory.tsx"],
          doneWhen: ["node tools/words-check.mjs"],
        }),
        "The factory inbox is not set up.",
      );
      await rejectsWith(holdFactoryTask("TA-20261225-001-queue-a-task.md"), "The factory inbox is not set up.");
      await rejectsWith(releaseFactoryTask("TA-20261225-001-queue-a-task.md"), "The factory inbox is not set up.");
      assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    } finally {
      web.restore();
    }
  });
});

// Fault: a pack name containing a slash was cut at the first slash in a search result's kind, so the row showed part of the pack's name instead of the whole name.
test("a pack whose name contains a slash shows its whole name in search results", async () => {
  await withServer("pack-slash", { now: () => "2026-12-23T09:00:00.000Z" }, async ({ server, t }) => {
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    const now = new Date("2026-12-23T12:00:00.000Z");
    try {
      importPack(server.store, {
        name: "Q1/2026 Plan",
        project: null,
        life: "work",
        confidential: false,
        files: [
          {
            path: "notes.md",
            fingerprint: "plan-notes-v1",
            items: [{ line: 1, kind: "note", text: "Plan note about the shelter." }],
          },
          {
            path: "facts/day.md",
            fingerprint: "plan-facts-v1",
            items: [{ line: 2, kind: "fact", text: "Shelter facts for the plan." }],
          },
        ],
      });
      const found = await api.search("shelter");
      const packHits = found.hits.filter((hit) => hit.item.source.kind === "pack");
      assert.equal(packHits.length, 2);
      for (const hit of packHits) {
        const view = resultView(hit, now);
        assert.equal(view.kindWords, "Q1/2026 Plan");
        assert.equal(view.sourceTitle, hit.item.source.title.split("/").at(-1));
      }
    } finally {
      web.restore();
    }
  });
});

test("packs with data: one and many summaries, singular words, sheet, lines and search stay in step", async () => {
  await withServer("packs", { now: () => "2026-12-23T09:00:00.000Z" }, async ({ server, t }) => {
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    const now = new Date("2026-12-23T12:00:00.000Z");
    try {
      assert.deepEqual(await getPacks(), []);

      importPack(server.store, {
        name: "Field Handbook",
        project: null,
        life: "work",
        confidential: false,
        files: [
          {
            path: "facts.md",
            fingerprint: "facts-v1",
            items: [{ line: 1, kind: "fact", text: "The workshop opens at nine." }],
          },
        ],
      });
      let packs = await getPacks();
      assert.equal(packs.length, 1);
      assert.deepEqual(
        { name: packs[0].name, files: packs[0].files, items: packs[0].items },
        { name: "Field Handbook", files: 1, items: 1 },
      );
      const oneSheet = packSheet(packs[0], now);
      assert.equal(oneSheet.files, "1 file");
      assert.equal(oneSheet.notes, "1 note");
      assert.equal(packLines(packs, now)[0].line, "1 item from 1 file · last loaded the 23rd");
      const oneState = packsSurface({ online: true, loading: false, error: null, packs, now });
      assert.equal(oneState.kind, "one");
      assert.equal(packsAnnouncement(oneState), "Packs loaded.");

      importPack(server.store, {
        name: "Safety Cards",
        project: null,
        life: "work",
        confidential: false,
        files: [
          {
            path: "cards.md",
            fingerprint: "cards-v1",
            items: [
              { line: 1, kind: "commitment", text: "Wear gloves at the bench." },
              { line: 2, kind: "note", text: "Bring a torch to the workshop." },
            ],
          },
          {
            path: "rules.md",
            fingerprint: "rules-v1",
            items: [{ line: 1, kind: "decision", text: "Use the side door for the workshop." }],
          },
        ],
      });
      packs = await getPacks();
      assert.equal(packs.length, 2);
      const manyState = packsSurface({ online: true, loading: false, error: null, packs, now });
      assert.equal(manyState.kind, "many");
      assert.deepEqual(packLines(packs, now).map((line) => line.title), ["Field Handbook", "Safety Cards"]);
      const cardsSheet = packSheet(packs.find((pack) => pack.name === "Safety Cards")!, now);
      assert.equal(cardsSheet.files, "2 files");
      assert.equal(cardsSheet.notes, "3 notes");

      const found = await api.search("workshop");
      assert.ok(found.hits.length >= 1);
      const hitView = resultView(found.hits[0], now);
      assert.ok(hitView.kindWords.length > 0);
      assert.ok(hitView.sourceTitle.length > 0);
      const state = searchReducer(
        searchReducer(initialSearchState(), { type: "query", value: "workshop" }),
        { type: "found", hits: found.hits },
      );
      const foundView = searchView(state, now);
      assert.equal(foundView.kind, "found");
      const surface = searchSurface({ online: true, state, now });
      assert.ok(surface.kind === "one" || surface.kind === "many");

      const storage = new Map<string, string>();
      const store = createSearchStore({
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => { storage.set(key, value); },
        removeItem: (key) => { storage.delete(key); },
      });
      store.save("workshop", found.hits);
      assert.equal(store.read()?.hits.length, found.hits.length);
      store.clear();
      assert.equal(store.read(), null);

      assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    } finally {
      web.restore();
    }
  });
});

test("today, brief and search with data: lines, sections, truncation and search results pass through their models", async () => {
  const t = tmp("today");
  let nowIso = "2026-12-23T07:00:00.000Z";
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const todayCommitment = await api.save("Send the invoice today", "commitment");
    await api.save("Book the venue tomorrow", "commitment");
    await api.save("Call the bank", "commitment");

    const jobs = new JobStore(server.store.db, () => nowIso);
    const stuck = jobs.create({
      id: "job-rest-stuck",
      title: "Slow research",
      lane: "research",
      ask: "Take a while.",
      budgetPence: 0,
    });
    jobs.start(stuck.id);

    nowIso = "2026-12-23T09:00:00.000Z";
    const approvals: string[] = [];
    for (let i = 0; i < 6; i++) {
      const started = await startJob({
        title: `Waiting check ${i}`,
        lane: "research",
        ask: "Check it.",
        budgetPence: 150,
      });
      if (typeof started.approvalId !== "string") throw new Error("expected a waiting approval");
      approvals.push(started.approvalId);
    }
    const queued = await startJob({
      title: "Queued check",
      lane: "build",
      ask: "Build the shelf.",
      budgetPence: 0,
    });
    assert.equal(queued.approvalId, null);

    const failed = jobs.create({
      id: "job-rest-failed",
      title: "Failed check",
      lane: "research",
      ask: "Try it.",
      budgetPence: 0,
    });
    jobs.start(failed.id);
    jobs.finish(failed.id, "failed", "No source found");

    const at = new Date(nowIso);
    const today = await getToday();
    assert.equal(today.approvals.length, 6);
    assert.equal(today.stuck.some((job) => job.id === stuck.id && job.minutes === 120), true);
    assert.equal(today.failed.some((job) => job.id === failed.id), true);
    assert.equal(today.running.some((job) => job.id === queued.job.id), true);
    assert.equal(today.commitments.some((entry) => entry.id === todayCommitment.item.id), true);

    const allJobs = [
      ...(await api.jobs("running")).jobs,
      ...(await api.jobs("needs-you")).jobs,
      ...(await api.jobs("finished")).jobs,
    ];
    const lines = todayLines({
      approvals: today.approvals,
      jobs: allJobs,
      stuck: today.stuck,
      commitments: today.commitments,
    }, at);
    assert.equal(lines.length, 10, "Today shows every line and keeps true group counts");
    assert.ok(lines[0].words.startsWith("Waiting check 0 · £1.50"));
    assert.deepEqual(lines.map((line) => line.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const todayState = todaySurface({
      online: true,
      loading: false,
      error: null,
      lines,
      brief: null,
      briefLoading: false,
      briefError: null,
    });
    assert.equal(todayState.kind, "many");

    const brief = await getBrief();
    const view = briefView(brief, at);
    assert.equal(view.stale, false);
    assert.ok(["Good morning", "Good afternoon", "Good evening"].includes(view.title));
    assert.ok(view.headline.length > 0);
    const approvalsSection = view.sections.find((section) => section.title === "Needs your yes");
    assert.ok(approvalsSection);
    assert.equal(approvalsSection.lines.length, 5);
    assert.equal(approvalsSection.more, 1);
    assert.ok(view.sections.some((section) => section.title === "Due today"));
    const briefState = briefSurface({ online: true, brief, now: at, loading: false, error: null });
    assert.ok(briefState.kind === "one" || briefState.kind === "many");
    assert.equal(briefAnnouncement(briefState), "Brief loaded.");

    const found = await api.search("invoice");
    assert.ok(found.hits.some((hit) => hit.item.id === todayCommitment.item.id));
    const viewState = searchReducer(
      searchReducer(initialSearchState(), { type: "query", value: "invoice" }),
      { type: "found", hits: found.hits },
    );
    const foundView = searchView(viewState, at);
    assert.equal(foundView.kind, "found");
    const hit = found.hits.find((entry) => entry.item.id === todayCommitment.item.id)!;
    const result = resultView(hit, at);
    assert.equal(result.id, todayCommitment.item.id);
    assert.equal(result.kindWords, "Promise");
    assert.equal(result.dateWords, "today");

    const briefLate = briefSurface({
      online: true,
      brief,
      now: new Date(at.getTime() + 13 * 60 * 60 * 1000),
      loading: false,
      error: null,
    });
    assert.ok(briefLate.kind === "one" || briefLate.kind === "many");
    if (briefLate.kind === "one" || briefLate.kind === "many") assert.equal(briefLate.view.stale, true);

    const answered = await listApprovals();
    assert.ok(answered.length >= 1);
    await answerApproval(approvals[0], "approve");
    const after = await getToday();
    assert.equal(after.approvals.length, 5);
    assert.equal(await listApprovals().then((list) => list.some((a) => a.id === approvals[0])), false);

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("passkeys without a device: addPasskey registers and approveWithPasskey answers a waiting approval", async () => {
  const t = tmp("passkeys");
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => "2030-01-01T09:00:00.000Z",
      allowedOrigins: [ORIGIN],
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    const { deps } = makePasskeyDeps();

    const credentialId = await addPasskey("This phone", deps);
    assert.equal(typeof credentialId, "string");
    assert.ok(credentialId.length > 0);
    const stored = server.store.db
      .prepare("SELECT credential_id, name, retired_at FROM passkeys")
      .all() as { credential_id: string; name: string; retired_at: string | null }[];
    assert.equal(stored.length, 1);
    assert.equal(stored[0].credential_id, credentialId);
    assert.equal(stored[0].name, "This phone");
    assert.equal(stored[0].retired_at, null);

    const started = await startJob({
      title: "Face ID check",
      lane: "research",
      ask: "Check the prices.",
      budgetPence: 250,
    });
    if (typeof started.approvalId !== "string") throw new Error("expected a waiting approval");
    await approveWithPasskey(started.approvalId, "approve", deps);
    const detail = await getJob(String(started.job.id));
    assert.equal(detail.approvals.length, 1);
    assert.equal(detail.approvals[0].state, "approved");
    assert.equal(detail.approvals[0].answeredHow, "passkey");
    assert.equal(detail.job.status, "queued");

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    assert.ok(web.requests.includes("/api/passkeys/options"));
    assert.ok(web.requests.includes("/api/passkeys"));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("passkey refusals arrive as plain errors from the server", async () => {
  await withServer("refusals", { now: () => "2030-01-01T09:00:00.000Z", allowedOrigins: [ORIGIN] }, async ({ server, t }) => {
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    try {
      const { deps } = makePasskeyDeps();
      await rejectsWith(approveWithPasskey("no-such-approval", "approve", deps), "Approval not found");

      const started = await startJob({
        title: "Needs Face ID",
        lane: "research",
        ask: "Check it.",
        budgetPence: 100,
      });
      if (typeof started.approvalId !== "string") throw new Error("expected a waiting approval");
      await rejectsWith(approveWithPasskey(started.approvalId, "approve", deps), "No Face ID set up yet");

      await rejectsWith(addPasskey("", deps), "Name must be 1 to 40 characters");
    } finally {
      web.restore();
    }
  });
});

test("schedules, rules, workers and feedback pass through their models in empty and saved cases", async () => {
  const t = tmp("settings");
  const rulesFile = join(t.root, "rules.txt");
  const workersDir = join(t.root, "workers");
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    writeFileSync(rulesFile, "research jobs under £2 use quick/research\n");
    mkdirSync(workersDir);
    writeFileSync(join(workersDir, "worker.json"), JSON.stringify({
      profileVersion: 1,
      id: "worker-1",
      role: "Researcher",
      lane: "research",
      adapter: "local-worker",
      model: "model-1.fast",
      budgetPence: 150,
      timeLimitSeconds: 900,
      mayAskFor: ["more-time", "a-decision"],
    }));
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => "2026-12-23T09:00:00.000Z",
      scheduleEveryMs: 3_600_000,
      rulesFile,
      workersDir,
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    const at = new Date("2026-12-23T09:00:00.000Z");

    const emptySchedules = await listSchedules();
    assert.deepEqual(emptySchedules, []);
    assert.equal(
      scheduleSurface({ online: true, loading: false, error: null, schedules: emptySchedules, now: at }).kind,
      "empty",
    );

    const made = await addSchedule(scheduleInput());
    assert.equal(made.title, "Research the garden room");
    let schedules = await listSchedules();
    assert.equal(schedules.length, 1);
    let scheduleState = scheduleSurface({ online: true, loading: false, error: null, schedules, now: at });
    assert.equal(scheduleState.kind, "one");
    assert.equal(await pauseSchedule(made.id, true), undefined);
    schedules = await listSchedules();
    assert.equal(schedules[0].paused, true);
    assert.equal(await pauseSchedule(made.id, false), undefined);
    assert.equal(await endSchedule(made.id), undefined);
    schedules = await listSchedules();
    assert.equal(typeof schedules[0].endedAt, "string");
    scheduleState = scheduleSurface({ online: true, loading: false, error: null, schedules, now: at });
    assert.ok(scheduleState.kind === "one" || scheduleState.kind === "many");

    const rules = await getRules();
    assert.equal(rules.set, true);
    assert.equal(rules.rules.length, 1);
    const rulesState = rulesSurface({ online: true, loading: false, error: null, rules });
    assert.equal(rulesState.kind, "many");

    const workers = await getWorkers();
    assert.equal(workers.profiles.length, 1);
    assert.deepEqual(workers.errors, []);
    const workersState = workersSurface({ online: true, loading: false, error: null, reply: workers });
    assert.equal(workersState.kind, "one");

    assert.equal(await sendFeedback({ kind: "screen", about: "Settings", note: "The settings sheet worked." }), undefined);

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("signed out: every remaining web call turns a 401 into the app's signed-out path", async () => {
  await withServer("signed-out", { now: () => "2026-12-23T09:00:00.000Z", allowedOrigins: [ORIGIN] }, async ({ server, t }) => {
    await signIn(server.url, t.data);
    const web = installWebFetch(server.url, null);
    let stop = () => {};
    try {
      assert.deepEqual(await api.session(), { signedIn: false, passkey: false });

      let told = 0;
      stop = onSignedOut(() => { told += 1; });
      const { deps } = makePasskeyDeps();
      const calls: { name: string; run: () => Promise<unknown>; message: string; status?: number }[] = [
        { name: "getPacks", run: () => getPacks(), message: "sign in first" },
        { name: "getFactory", run: () => getFactory(), message: "sign in first" },
        { name: "getAbout", run: () => getAbout(), message: "sign in first" },
        { name: "getToday", run: () => getToday(), message: "sign in first" },
        { name: "getBrief", run: () => getBrief(), message: "sign in first" },
        { name: "getRules", run: () => getRules(), message: "sign in first" },
        { name: "getWorkers", run: () => getWorkers(), message: "sign in first" },
        { name: "listSchedules", run: () => listSchedules(), message: "sign in first" },
        { name: "addSchedule", run: () => addSchedule(scheduleInput()), message: "sign in first" },
        { name: "pauseSchedule", run: () => pauseSchedule(1, true), message: "sign in first" },
        { name: "endSchedule", run: () => endSchedule(1), message: "sign in first" },
        { name: "sendFeedback", run: () => sendFeedback({ kind: "screen", note: "Wrong." }), message: "You are signed out." },
        { name: "addPasskey", run: () => addPasskey("This phone", deps), message: "sign in first" },
        { name: "approveWithPasskey", run: () => approveWithPasskey("approval-1", "approve", deps), message: "sign in first" },
        { name: "api.search", run: () => api.search("anything"), message: "sign in first", status: 401 },
        { name: "api.jobs", run: () => api.jobs("running"), message: "sign in first", status: 401 },
        { name: "api.job", run: () => api.job("job-1"), message: "sign in first", status: 401 },
        { name: "api.save", run: () => api.save("Something", "note"), message: "sign in first", status: 401 },
        { name: "api.undo", run: () => api.undo(1), message: "sign in first", status: 401 },
        { name: "api.projects", run: () => api.projects(), message: "sign in first", status: 401 },
        { name: "api.addProject", run: () => api.addProject("Shed", "work"), message: "sign in first", status: 401 },
        {
          name: "startJob",
          run: () => startJob({ title: "Check", lane: "research", ask: "Check it.", budgetPence: 0 }),
          message: "sign in first",
        },
        { name: "listApprovals", run: () => listApprovals(), message: "sign in first" },
        { name: "answerApproval", run: () => answerApproval("approval-1", "approve"), message: "sign in first" },
        { name: "stopJob", run: () => stopJob("job-1"), message: "sign in first" },
        { name: "redirectJob", run: () => redirectJob("job-1", "Check it."), message: "sign in first" },
        { name: "getJob", run: () => getJob("job-1"), message: "sign in first" },
      ];
      for (const call of calls) {
        const before = told;
        if (call.status !== undefined) {
          await rejectsApi(call.run(), call.status, call.message);
        } else {
          // The calls for Face ID keep the server's words as they are: signing in says them in its own way.
          if (/passkey/i.test(call.name)) await assert.rejects(call.run(), { message: call.message });
          else await rejectsWith(call.run(), call.message);
        }
        assert.equal(told, before + 1, `${call.name} tells the app it is signed out`);
      }

      const wrong = await api.signIn("WRONG-CODE").catch((error: unknown) => error);
      assert.ok(wrong instanceof ApiError);
      assert.equal(wrong.status, 401);
      assert.notEqual(wrong.message, plainReason("sign in first"));
      assert.equal(told, calls.length, "a wrong sign-in code is not the signed-out path");

      assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    } finally {
      stop();
      web.restore();
    }
  });
});
