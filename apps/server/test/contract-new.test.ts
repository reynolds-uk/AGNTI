// Contract tests for the routes added since the first contract tests, run against a
// real server on a temporary record: the web app's own reader is fed the real answer
// in an empty record and in a filled record.
//
// Routes and readers covered here:
//   GET /api/system, PUT and DELETE /api/system/settings/<name>
//     system-api.ts getSystem, putSetting, deleteSetting; system-model.ts systemView
//   GET /api/activity
//     today-api.ts getActivity; activity-model.ts activityRows, activityGroup
//   GET /api/chat/suggestions
//     chat-suggest-model.ts fetchChatSuggestions, chatSuggestionsSurface
//   GET /api/records/<id>
//     item-api.ts getItem, isReadItemReply; item-reader-model.ts itemReaderView, itemReaderSurface
//   GET /api/projects/<id>
//     project-page-model.ts parseProjectPageReply, projectPageSurface
//   POST /api/records/<id>/done and /due
//     today-api.ts markPromiseDone, movePromiseDue; promise-actions-model.ts promiseLaterRequest
//   GET /api/system/diagnostics
//     diagnostics-model.ts readDiagnostics
//   POST /api/notify/test
//     notice-test-model.ts parseNoticeTestReply, noticeTestSurface
//
// There is no /api/models route and no web reader for a models list today, so that
// route is skipped.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { ApiError } from "../../web/src/api.ts";
import { getSystem, putSetting, deleteSetting } from "../../web/src/system-api.ts";
import { systemView } from "../../web/src/system-model.ts";
import { getActivity, getToday, markPromiseDone, movePromiseDue } from "../../web/src/today-api.ts";
import { activityGroup, activityRows } from "../../web/src/activity-model.ts";
import {
  chatSuggestionsSurface,
  fetchChatSuggestions,
} from "../../web/src/chat-suggest-model.ts";
import { getItem, isReadItemReply } from "../../web/src/item-api.ts";
import {
  itemReaderAnnouncement,
  itemReaderSurface,
  itemReaderView,
} from "../../web/src/item-reader-model.ts";
import {
  parseProjectPageReply,
  projectPageSurface,
} from "../../web/src/project-page-model.ts";
import { promiseLaterRequest } from "../../web/src/promise-actions-model.ts";
import { readDiagnostics } from "../../web/src/diagnostics-model.ts";
import {
  noticeTestSurface,
  parseNoticeTestReply,
} from "../../web/src/notice-test-model.ts";
import { plainReason } from "../../web/src/went-wrong.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T09:00:00.000Z";
const SINCE = "2026-12-25T08:00:00.000Z";
const PUSH_URL = "https://push.example/Abc_123-xyz";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-contract-new-${label}-`));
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

function installWebFetch(
  base: string,
  initialCookie: string | null,
  intercept?: (raw: string, init?: RequestInit) => Response | null,
) {
  const real = globalThis.fetch;
  let cookie = initialCookie;
  const requests: string[] = [];
  const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const handled = intercept?.(raw, init);
    if (handled) return handled;
    assert.ok(raw.startsWith("/"), `the web app must call a relative address, got ${raw}`);
    const headers = new Headers(init?.headers ?? undefined);
    if (cookie !== null && cookie.length > 0) headers.set("cookie", cookie);
    requests.push(raw);
    const res = await real(new URL(raw, base), { ...init, headers });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const pair = set.split(";")[0];
      cookie = pair.endsWith("=") ? "" : pair;
    }
    return res;
  };
  globalThis.fetch = wrapped as typeof fetch;
  return { requests, restore: () => { globalThis.fetch = real; } };
}

function withEnv(extra: Record<string, string> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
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

async function rejectsApi(
  promise: Promise<unknown>,
  status: number,
  message: string,
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ApiError, "expected an ApiError");
    assert.equal(error.status, status);
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

async function rejectsWith(promise: Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error, "expected an Error");
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

interface Seeded {
  projectId: number;
  emptyProjectId: number;
  sourceId: number;
  conversationId: number;
  factId: number;
  decisionId: number;
  oldDecisionId: number;
  replacementId: number;
  donePromiseId: number;
  movePromiseId: number;
  hiddenId: number;
}

function seedFilled(server: Running): Seeded {
  const store = server.store;
  const projectId = store.addProject("Garden room", "personal");
  const emptyProjectId = store.addProject("Empty project", "work");
  const sourceId = store.addSource({
    kind: "file",
    title: "Joinery quote",
    locator: "page 2",
    content: "The quote holds for thirty days.",
    sourceDate: "2026-12-20",
  });
  const conversationId = store.addSource({
    kind: "conversation",
    title: "Said in AGNTI",
    locator: "app",
  });
  const fact = store.save({
    kind: "fact",
    text: "The oak bench costs two thousand pounds.\nThe price holds for thirty days.",
    origin: "checked",
    sourceId,
    passage: "The bench is two thousand pounds and the price holds for thirty days.",
    projectId,
    eventDate: "2026-12-19",
  });
  const decision = store.save({
    kind: "decision",
    text: "Use cedar for the fence.",
    origin: "said",
    sourceId: conversationId,
    projectId,
  });
  const donePromise = store.save({
    kind: "commitment",
    text: "Pay the deposit today",
    origin: "said",
    sourceId: conversationId,
    projectId,
  });
  const movePromise = store.save({
    kind: "commitment",
    text: "Order tiles tomorrow",
    origin: "said",
    sourceId: conversationId,
    projectId,
  });
  const hidden = store.save({
    kind: "note",
    text: "Private family note",
    origin: "said",
    sourceId: conversationId,
    projectId,
    confidential: true,
  });
  const oldDecision = store.save({
    kind: "decision",
    text: "Use cedar cladding.",
    origin: "said",
    sourceId: conversationId,
    projectId,
  });
  const replacement = store.supersede(oldDecision.id, {
    kind: "decision",
    text: "Use birch cladding.",
    origin: "said",
    sourceId: conversationId,
  });

  const jobs = new JobStore(store.db, () => NOW);
  const running = jobs.create({
    id: "job-run",
    title: "Check the fence quote",
    lane: "research",
    ask: "Check the quote.",
    budgetPence: 100,
    projectId,
  });
  jobs.start(running.id);
  const waiting = jobs.create({
    id: "job-wait",
    title: "Price the tiles",
    lane: "build",
    ask: "Price the tiles.",
    budgetPence: 200,
    projectId,
  });
  jobs.waitFor(waiting.id, "Waiting for your yes to spend");
  const finished = jobs.create({
    id: "job-finished",
    title: "Old job",
    lane: "research",
    ask: "Old ask.",
    budgetPence: 0,
  });
  jobs.start(finished.id);
  jobs.finish(finished.id, "passed", "Done");
  const approvalJob = jobs.create({
    id: "job-approval",
    title: "Order the tiles",
    lane: "build",
    ask: "Order the tiles.",
    budgetPence: 500,
  });
  const approvals = new ApprovalStore(store.db, () => NOW);
  approvals.create({
    id: "approval-tiles",
    jobId: approvalJob.id,
    amountPence: 500,
    reason: "The deposit holds the order",
    expiresAt: "2026-12-26T09:00:00.000Z",
  });

  return {
    projectId,
    emptyProjectId,
    sourceId,
    conversationId,
    factId: fact.id,
    decisionId: decision.id,
    oldDecisionId: oldDecision.id,
    replacementId: replacement.id,
    donePromiseId: donePromise.id,
    movePromiseId: movePromise.id,
    hiddenId: hidden.id,
  };
}

test("empty record: system, activity, suggestions, diagnostics and a test notice agree with the server", async () => {
  const restoreEnv = withEnv();
  const t = tmp("empty");
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => NOW,
      release: "2026.12.25",
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const system = await getSystem();
    assert.equal(system.status.version, "2026.12.25");
    assert.equal(system.status.record, "ok");
    assert.equal(system.status.recordReason, null);
    assert.equal(system.parts.length, 7);
    assert.ok(system.settings.length > 0);
    const view = systemView(system, new Date(NOW));
    assert.ok(view.rows.some((row) => row.key === "record" && row.value === "sound"));
    const context = system.settings.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS");
    assert.ok(context);
    assert.equal(context.editable, true);
    assert.equal(context.isSet, false);

    const changed = await putSetting("AGNTI_CONTEXT_WORDS", "900");
    assert.equal(changed.name, "AGNTI_CONTEXT_WORDS");
    assert.equal(changed.value, "900");
    assert.equal(changed.isSet, true);
    assert.equal(changed.livesIn, "app");
    const during = await getSystem();
    assert.equal(
      during.settings.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS")?.value,
      "900",
    );
    const reset = await deleteSetting("AGNTI_CONTEXT_WORDS");
    assert.equal(reset.isSet, false);
    assert.equal(reset.value, null);
    const after = await getSystem();
    assert.equal(
      after.settings.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS")?.isSet,
      false,
    );

    const activity = await getActivity();
    assert.deepEqual(activity, { events: [] });
    assert.deepEqual(activityRows(activity), []);
    assert.equal(activityGroup(activity), null);

    const suggestions = await fetchChatSuggestions();
    assert.deepEqual(suggestions, { kind: "ready", suggestions: [] });
    assert.equal(
      chatSuggestionsSurface({ online: true, loading: false, error: null, suggestions: [] }).kind,
      "empty",
    );

    await rejectsApi(getItem(1), 404, "no such record");
    const projectResponse = await fetch("/api/projects/1");
    assert.equal(projectResponse.status, 404);
    assert.deepEqual(await projectResponse.json(), { error: "no such project" });
    await rejectsWith(markPromiseDone(1), "no such record");
    await rejectsWith(movePromiseDue(1, { when: "tomorrow" }), "no such record");

    const diagnostics = await readDiagnostics();
    assert.match(diagnostics, /^AGNTI diagnostics\n/);
    assert.ok(diagnostics.includes("Version: 2026.12.25"));
    assert.ok(diagnostics.includes(`Schema: ${server.store.schemaVersion()}`));
    assert.ok(diagnostics.includes("\nSettings\n"));
    for (const row of view.rows) {
      assert.ok(diagnostics.includes(`${row.label}: ${row.value}`), `${row.label}: ${row.value}`);
    }

    const noticeResponse = await fetch("/api/notify/test", {
      method: "POST",
      headers: H,
      body: "{}",
    });
    assert.equal(noticeResponse.status, 200);
    const noticeReply = parseNoticeTestReply(await noticeResponse.json());
    assert.ok(noticeReply);
    assert.equal(noticeReply.sent, 0);
    assert.equal(noticeReply.failed, 0);
    assert.equal(typeof noticeReply.reason, "string");
    const noticeSurface = noticeTestSurface({
      online: true,
      sending: false,
      reply: noticeReply,
      error: null,
    });
    assert.equal(noticeSurface.kind, "result");
    if (noticeSurface.kind === "result") {
      assert.equal(noticeSurface.line, noticeReply.reason ?? "");
    }

    assert.ok(web.requests.length > 0);
    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("filled record: system, activity, suggestions, one item, a project page and diagnostics agree with the server", async () => {
  const restoreEnv = withEnv();
  const t = tmp("filled");
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => NOW,
      release: "2026.12.25",
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    const seeded = seedFilled(server);

    const system = await getSystem();
    assert.equal(system.status.record, "ok");
    assert.equal(system.status.version, "2026.12.25");
    const view = systemView(system, new Date(NOW));
    assert.ok(view.rows.some((row) => row.key === "record" && row.value === "sound"));
    assert.ok(view.groups.some((group) => group.settings.some((setting) => setting.name === "AGNTI_CONTEXT_WORDS")));

    const beforeChange = await readDiagnostics();
    assert.match(beforeChange, /^AGNTI diagnostics\n/);
    for (const row of view.rows) {
      assert.ok(beforeChange.includes(`${row.label}: ${row.value}`), `${row.label}: ${row.value}`);
    }
    await putSetting("AGNTI_CONTEXT_WORDS", "900");
    const changedDiagnostics = await readDiagnostics();
    assert.ok(changedDiagnostics.includes("AGNTI_CONTEXT_WORDS=900"));
    await deleteSetting("AGNTI_CONTEXT_WORDS");
    const resetDiagnostics = await readDiagnostics();
    assert.equal(resetDiagnostics.includes("AGNTI_CONTEXT_WORDS="), false);

    const activity = await getActivity(fetch, SINCE);
    assert.ok(activity.events.length >= 5);
    const rows = activityRows(activity);
    assert.ok(rows.length >= 5);
    // What came with a file is told by the file's name; what was said, by its own words.
    assert.equal(rows.some((row) => row.title.startsWith("The oak bench costs")), false);
    assert.ok(rows.some((row) => row.title === "Joinery quote" && row.detail.startsWith("Imported") && row.opens === "/projects"));
    assert.ok(rows.some((row) => row.opens === "/projects" && row.detail.startsWith("Added · Garden room · ")));
    const hidden = rows.find((row) => row.title === "A confidential item");
    assert.ok(hidden);
    assert.equal(hidden.opens, null);
    assert.equal(hidden.detail.includes("Garden room"), false);
    assert.ok(rows.some((row) => row.title === "Old job" && row.detail.startsWith("Job finished")));
    assert.ok(rows.some((row) => row.title === "Order the tiles" && row.detail.startsWith("Approval asked")));
    const group = activityGroup(activity);
    assert.ok(group);
    assert.equal(group.total, rows.length);
    assert.ok(group.rows.length <= 5);

    const suggestions = await fetchChatSuggestions();
    assert.equal(suggestions.kind, "ready");
    if (suggestions.kind !== "ready") throw new Error("expected ready suggestions");
    assert.ok(suggestions.suggestions.length > 0);
    assert.ok(suggestions.suggestions.length <= 4);
    for (const suggestion of suggestions.suggestions) {
      assert.ok(suggestion.text.trim().length > 0);
      assert.ok(suggestion.about.trim().length > 0);
    }
    const suggestionSurface = chatSuggestionsSurface({
      online: true,
      loading: false,
      error: null,
      suggestions: suggestions.suggestions,
    });
    assert.ok(suggestionSurface.kind === "one" || suggestionSurface.kind === "many");

    const read = await getItem(seeded.factId);
    assert.equal(isReadItemReply(read), true);
    const itemView = itemReaderView(read, new Date(NOW));
    assert.equal(itemView.id, seeded.factId);
    assert.equal(itemView.kindWords, "Fact");
    assert.equal(itemView.title, "Fact");
    assert.equal(itemView.project?.name, "Garden room");
    assert.equal(itemView.project?.href, `/projects?project=${seeded.projectId}`);
    assert.equal(itemView.source.title, "Joinery quote");
    assert.equal(itemView.source.kindWords, "File");
    assert.equal(
      itemView.source.passage,
      "The bench is two thousand pounds and the price holds for thirty days.",
    );
    assert.equal(itemView.eventDateLine, "Event date 19th December");
    assert.equal(itemView.source.dateLine, "Source dated 20th December");
    const itemSurface = itemReaderSurface({
      online: true,
      loading: false,
      error: null,
      data: read,
      now: new Date(NOW),
    });
    assert.equal(itemSurface.kind, "one");
    assert.equal(itemReaderAnnouncement(itemSurface), "Item loaded.");

    const oldView = itemReaderView(await getItem(seeded.oldDecisionId), new Date(NOW));
    assert.equal(oldView.supersededBy?.id, seeded.replacementId);
    assert.equal(oldView.replacedLine, "Replaced by Decision: Use birch cladding.");
    const newView = itemReaderView(await getItem(seeded.replacementId), new Date(NOW));
    assert.equal(newView.supersedes?.id, seeded.oldDecisionId);
    const hiddenView = itemReaderView(await getItem(seeded.hiddenId), new Date(NOW));
    assert.equal(hiddenView.confidential, true);

    const projectResponse = await fetch(`/api/projects/${seeded.projectId}`);
    assert.equal(projectResponse.status, 200);
    const projectReply = await projectResponse.json();
    const parsed = parseProjectPageReply(projectReply);
    assert.ok(parsed);
    if (!parsed) throw new Error("expected a project page reply");
    assert.equal(parsed.project.id, seeded.projectId);
    assert.equal(parsed.project.name, "Garden room");
    assert.equal(parsed.project.life, "personal");
    assert.equal(parsed.project.total, 5);
    assert.deepEqual(parsed.project.counts, { fact: 1, decision: 2, commitment: 2, note: 0 });
    assert.deepEqual(parsed.due.map((promise) => promise.due), ["2026-12-25", "2026-12-26"]);
    assert.equal(parsed.recent.length, 5);
    assert.equal(parsed.recent.some((item) => item.id === seeded.hiddenId), false);
    assert.equal(parsed.recent.some((item) => item.id === seeded.oldDecisionId), false);
    assert.equal(parsed.jobs.running.length, 1);
    assert.equal(parsed.jobs.waiting.length, 1);
    assert.equal(parsed.jobs.running[0]?.id, "job-run");
    assert.equal(parsed.jobs.waiting[0]?.id, "job-wait");
    assert.equal(parsed.lastChanged, NOW);
    const projectSurface = projectPageSurface({
      online: true,
      loading: false,
      error: null,
      reply: projectReply,
      now: new Date(NOW),
    });
    assert.equal(projectSurface.kind, "many");
    if (projectSurface.kind === "many") {
      assert.ok(projectSurface.groups.some((entry) => entry.key === "due"));
      assert.ok(projectSurface.groups.some((entry) => entry.key === "recent"));
      assert.ok(projectSurface.groups.some((entry) => entry.key === "jobs"));
    }

    const emptyResponse = await fetch(`/api/projects/${seeded.emptyProjectId}`);
    assert.equal(emptyResponse.status, 200);
    const emptyReply = await emptyResponse.json();
    assert.ok(parseProjectPageReply(emptyReply));
    const emptySurface = projectPageSurface({
      online: true,
      loading: false,
      error: null,
      reply: emptyReply,
      now: new Date(NOW),
    });
    assert.equal(emptySurface.kind, "empty");

    assert.ok(web.requests.length > 0);
    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("filled record: promise done and later and a test notice agree with the server", async () => {
  const restoreEnv = withEnv({ AGNTI_PUSH_URL: PUSH_URL });
  const t = tmp("actions");
  let server: Running | null = null;
  let restore: (() => void) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => NOW,
      release: "2026.12.25",
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie, (raw) =>
      raw === PUSH_URL ? new Response("", { status: 200 }) : null);
    restore = web.restore;
    const seeded = seedFilled(server);

    const now = new Date(NOW);
    const tomorrow = promiseLaterRequest("tomorrow", "", now);
    assert.equal(tomorrow.ok, true);
    if (!tomorrow.ok) throw new Error("expected tomorrow request");
    const movedTomorrow = await movePromiseDue(seeded.movePromiseId, tomorrow.body);
    assert.equal(movedTomorrow.item.kind, "fact");
    assert.equal(movedTomorrow.item.text, "Moved the due day: Order tiles tomorrow");
    assert.equal(movedTomorrow.due, "2026-12-26");
    assert.equal(typeof movedTomorrow.undoUntil, "string");

    const chosen = promiseLaterRequest("chosen", "2026-12-30", now);
    assert.equal(chosen.ok, true);
    if (!chosen.ok) throw new Error("expected chosen request");
    const movedChosen = await movePromiseDue(seeded.movePromiseId, chosen.body);
    assert.equal(movedChosen.due, "2026-12-30");
    assert.equal(typeof movedChosen.undoUntil, "string");

    const done = await markPromiseDone(seeded.donePromiseId);
    assert.equal(done.item.kind, "fact");
    assert.equal(done.item.text, "Marked done: Pay the deposit today");
    assert.equal(typeof done.undoUntil, "string");

    const today = await getToday();
    assert.equal(today.commitments.some((entry) => entry.id === seeded.donePromiseId), false);
    assert.equal(
      today.commitments.find((entry) => entry.id === seeded.movePromiseId)?.due,
      "2026-12-30",
    );

    const noticeResponse = await fetch("/api/notify/test", {
      method: "POST",
      headers: H,
      body: "{}",
    });
    assert.equal(noticeResponse.status, 200);
    const noticeReply = parseNoticeTestReply(await noticeResponse.json());
    assert.deepEqual(noticeReply, { sent: 1, failed: 0 });
    const noticeSurface = noticeTestSurface({
      online: true,
      sending: false,
      reply: noticeReply,
      error: null,
    });
    assert.equal(noticeSurface.kind, "result");
    if (noticeSurface.kind === "result") {
      assert.equal(noticeSurface.line, "The test notice was sent.");
    }

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

// No /api/models route or models list reader exists in the app today.
test.skip("models list agrees with the server", () => {});
