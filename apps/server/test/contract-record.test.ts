import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { importPack } from "../src/packs/import.ts";
import { ApiError, api } from "../../web/src/api.ts";
import type { Kind } from "../../web/src/api.ts";
import { getPacks } from "../../web/src/packs-api.ts";
import { onSignedOut } from "../../web/src/signed-out.ts";
import {
  createSearchStore,
  initialSearchState,
  resultView,
  searchReducer,
  searchView,
} from "../../web/src/search-model.ts";
import type { SearchState } from "../../web/src/search-model.ts";
import {
  packLines,
  packSheet,
  packsSurface,
} from "../../web/src/packs-model.ts";
import { plainReason } from "../../web/src/went-wrong.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-contract-record-${label}-`));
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

test("records, search, projects and packs: the web app's calls agree with the server", async () => {
  const t = tmp("happy");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const modelNow = new Date(2026, 11, 17, 12, 0, 0);
    let nowIso = modelNow.toISOString();
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    // The server also serves GET /api/context, but apps/web/src/api.ts has no
    // exported call for it today, so this contract covers what the app calls.

    assert.deepEqual(await api.session(), { signedIn: true, passkey: false });

    // Records: POST /api/records returns { item, undoUntil }. The server also sends
    // projectId, eventDate, validFrom, validUntil, lastChecked, supersededBy and
    // confidential on the item, and id, contentHash, sourceDate and importedAt on
    // its source; the web app does not read those.
    const saved = await api.save("Call the supplier about the oak bench", "note");
    assert.equal(typeof saved.item.id, "number");
    assert.equal(saved.item.kind, "note");
    assert.equal(saved.item.text, "Call the supplier about the oak bench");
    assert.equal(saved.item.origin, "said");
    assert.equal(saved.item.passage, null);
    assert.equal(saved.item.importedAt, nowIso);
    assert.equal(saved.item.retractedAt, null);
    assert.equal(saved.item.source.title, "Said in AGNTI");
    assert.equal(saved.item.source.locator, "app");
    assert.equal(saved.item.source.kind, "conversation");
    assert.equal(typeof saved.undoUntil, "string");
    assert.equal(Date.parse(saved.undoUntil), Date.parse(nowIso) + 5 * 60_000);

    const decision = await api.save("Use cedar cladding for the bench", "decision");
    assert.equal(decision.item.kind, "decision");

    // Search: GET /api/search returns { hits }, each with match and an item.
    // The server sends the same extra item and source fields here; the web app
    // reads only the ones Item declares.
    const found = await api.search("oak bench");
    assert.ok(Array.isArray(found.hits));
    const hit = found.hits.find((entry) => entry.item.id === saved.item.id);
    assert.ok(hit);
    assert.ok(hit.match === "exact" || hit.match === "words");
    assert.equal(hit.item.text, "Call the supplier about the oak bench");
    assert.equal(hit.item.kind, "note");
    assert.equal(hit.item.source.title, "Said in AGNTI");
    assert.equal(hit.item.source.kind, "conversation");

    const view = resultView(hit, modelNow);
    assert.equal(view.id, saved.item.id);
    assert.equal(view.kind, "note");
    assert.equal(view.kindWords, "Note");
    assert.equal(view.text, "Call the supplier about the oak bench");
    assert.equal(view.sourceTitle, "Said in AGNTI");
    assert.equal(view.dateWords, "today");
    assert.equal(view.saidAt, "17th December, 12:00");
    assert.equal(view.label, "Note, Imported today, Call the supplier about the oak bench, Said in AGNTI");

    let state: SearchState = searchReducer(initialSearchState(), { type: "query", value: "oak bench" });
    state = searchReducer(state, { type: "start" });
    state = searchReducer(state, { type: "found", hits: found.hits });
    const foundView = searchView(state, modelNow);
    assert.equal(foundView.kind, "found");
    if (foundView.kind !== "found") throw new Error("expected found");
    assert.ok(foundView.results.some((entry) => entry.id === saved.item.id));

    const remembered = new Map<string, string>();
    const storage = {
      getItem: (key: string) => remembered.get(key) ?? null,
      setItem: (key: string, value: string) => { remembered.set(key, value); },
      removeItem: (key: string) => { remembered.delete(key); },
    };
    createSearchStore(storage).save("oak bench", found.hits);
    const restored = createSearchStore(storage).read();
    assert.ok(restored);
    assert.equal(restored.query, "oak bench");
    assert.equal(restored.hits.length, found.hits.length);
    const restoredView = searchView(initialSearchState(restored), modelNow);
    assert.equal(restoredView.kind, "found");
    if (restoredView.kind !== "found") throw new Error("expected restored found");
    assert.ok(restoredView.results.some((entry) => entry.id === saved.item.id));

    // Undo: POST /api/records/:id/undo returns { undone }.
    assert.deepEqual(await api.undo(saved.item.id), { undone: true });
    const afterUndo = await api.search("oak bench");
    assert.ok(!afterUndo.hits.some((entry) => entry.item.id === saved.item.id));
    assert.ok(afterUndo.hits.some((entry) => entry.item.id === decision.item.id));

    // Projects: POST /api/projects returns { id }; GET /api/projects returns
    // { projects }. The server also sends each project's counts and total; the
    // web app's Project type does not read those.
    const added = await api.addProject("  Garden room  ", "personal");
    assert.equal(typeof added.id, "number");
    const addedWork = await api.addProject("Website");
    assert.equal(typeof addedWork.id, "number");
    const projects = await api.projects();
    const garden = projects.projects.find((entry) => entry.id === added.id);
    assert.ok(garden);
    assert.deepEqual({ id: garden.id, name: garden.name, life: garden.life }, {
      id: added.id,
      name: "Garden room",
      life: "personal",
    });
    const website = projects.projects.find((entry) => entry.id === addedWork.id);
    assert.ok(website);
    assert.equal(website.name, "Website");
    assert.equal(website.life, "work");

    // Packs: GET /api/packs returns { packs }, each with name, files, items and
    // lastImported; the web app reads every field the server sends.
    assert.deepEqual(await getPacks(), []);

    nowIso = new Date(2026, 11, 17, 12, 1, 0).toISOString();
    importPack(server.store, {
      name: "Field Handbook",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "facts.md",
          fingerprint: "facts-v1",
          items: [
            { line: 1, kind: "fact", text: "The workshop opens at nine." },
            { line: 2, kind: "decision", text: "Use the side door for the workshop." },
          ],
        },
        {
          path: "notes.md",
          fingerprint: "notes-v1",
          items: [{ line: 1, kind: "note", text: "Bring a torch to the workshop." }],
        },
      ],
    });
    const fieldImportedAt = nowIso;
    nowIso = new Date(2026, 11, 17, 12, 2, 0).toISOString();
    importPack(server.store, {
      name: "Safety Cards",
      project: "Garden room",
      life: "personal",
      confidential: false,
      files: [
        {
          path: "cards.md",
          fingerprint: "cards-v1",
          items: [{ line: 1, kind: "commitment", text: "Wear gloves at the bench." }],
        },
      ],
    });
    const safetyImportedAt = nowIso;

    const packs = await getPacks();
    assert.equal(packs.length, 2);
    assert.deepEqual(
      packs.map(({ name, files, items }) => ({ name, files, items })),
      [
        { name: "Safety Cards", files: 1, items: 1 },
        { name: "Field Handbook", files: 2, items: 3 },
      ],
    );
    assert.equal(packs[0].lastImported, safetyImportedAt);
    assert.equal(packs[1].lastImported, fieldImportedAt);

    const lines = packLines(packs, modelNow);
    assert.deepEqual(lines.map((line) => line.title), ["Field Handbook", "Safety Cards"]);
    assert.equal(lines[0].key, "Field Handbook");
    assert.equal(lines[0].line, "3 items from 2 files · last loaded the 17th");
    assert.equal(lines[1].line, "1 item from 1 file · last loaded the 17th");

    const sheet = packSheet(packs[1], modelNow);
    assert.equal(sheet.title, "Field Handbook");
    assert.equal(sheet.files, "2 files");
    assert.equal(sheet.notes, "3 notes");
    assert.equal(sheet.loaded, "the 17th");
    assert.match(sheet.use, /Chat/);
    assert.equal(sheet.use, packSheet(packs[1], modelNow).use);

    assert.equal(packsSurface({ online: true, loading: false, error: null, packs, now: modelNow }).kind, "many");
    assert.equal(packsSurface({ online: true, loading: false, error: null, packs: [packs[0]], now: modelNow }).kind, "one");
    assert.equal(packsSurface({ online: true, loading: false, error: null, packs: [], now: modelNow }).kind, "empty");

    // A pack item found by search shows the pack's name as its kind.
    const packSearch = await api.search("workshop");
    const packHit = packSearch.hits.find((entry) => entry.item.source.kind === "pack");
    assert.ok(packHit);
    assert.ok(packHit.item.source.title.startsWith("Field Handbook/"));
    const packView = resultView(packHit, modelNow);
    assert.equal(packView.kindWords, "Field Handbook");
    assert.equal(packView.sourceTitle, packHit.item.source.title.split("/").at(-1), "a row names the file, beside the pack's name");

    const savedSearch = createSearchStore(null);
    assert.equal(savedSearch.read(), null);

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
    assert.ok(web.requests.includes("/api/packs"));
    assert.ok(web.requests.includes("/api/projects"));
    assert.ok(web.requests.some((path) => path.startsWith("/api/search?")));
    assert.ok(web.requests.includes("/api/records"));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("refused input, not found and a wrong state become ApiError or Error", async () => {
  const t = tmp("errors");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    let nowIso = new Date(2026, 11, 17, 12, 0, 0).toISOString();
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    // Records: refused input and not found.
    await rejectsApi(api.save("", "note"), 400, "Text must be 1 to 20,000 characters");
    await rejectsApi(api.save("   ", "note"), 400, "Text must be 1 to 20,000 characters");
    await rejectsApi(
      api.save("Something", "other" as Kind),
      400,
      "kind must be fact, decision, commitment or note",
    );
    await rejectsApi(api.undo(999999), 404, "no such record");

    // Records: the undo window is a wrong state.
    const saved = await api.save("Call the bank", "note");
    nowIso = new Date(2026, 11, 17, 12, 10, 0).toISOString();
    await rejectsApi(api.undo(saved.item.id), 409, "too late to undo; supersede it instead");

    // Search: refused input.
    await rejectsApi(
      api.search("x".repeat(201)),
      400,
      "Search must be 200 characters or fewer",
    );
    assert.ok(Array.isArray((await api.search("x".repeat(200))).hits));
    assert.deepEqual((await api.search("")).hits, []);

    // Projects: refused input and duplicate name.
    await rejectsApi(api.addProject("", "work"), 400, "Name must be 1 to 80 characters");
    await rejectsApi(api.addProject("   ", "work"), 400, "Name must be 1 to 80 characters");
    await rejectsApi(api.addProject("x".repeat(81), "work"), 400, "Name must be 1 to 80 characters");
    await rejectsApi(api.addProject("Shed", "other" as never), 400, "life must be work or personal");
    const shed = await api.addProject("Shed", "work");
    await rejectsApi(
      api.addProject("Shed", "work"),
      409,
      "A project with that name already exists.",
    );
    assert.equal(typeof shed.id, "number");

    // Jobs: refused input, not found. GET /api/jobs also sends projectId and ask
    // on each job, and GET /api/jobs/:id also sends approvals and steps; api.ts
    // reads only the fields its JobRow and job shapes declare.
    await rejectsApi(api.jobs("bogus" as never), 400, "filter must be running, needs-you or finished");
    await rejectsApi(api.job("no-such-job"), 404, "no such job");
    const started = await api.jobs("running");
    assert.ok(Array.isArray(started.jobs));

    // Packs: the route's only error for a signed-in GET is not there, so a
    // failure still becomes a plain Error with the server's words or status.
    const packs = await getPacks();
    assert.deepEqual(packs, []);

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("signed out: every web call becomes its error or signed-out state", async () => {
  const t = tmp("signed-out");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let stop = () => {};
  try {
    const now = new Date(2026, 11, 17, 12, 0, 0).toISOString();
    server = await startServer({ dataDir: t.data, port: 0, now: () => now });
    await signIn(server.url, t.data);
    const web = installWebFetch(server.url, null);
    restore = web.restore;

    assert.deepEqual(await api.session(), { signedIn: false, passkey: false });

    await rejectsApi(api.save("Something", "note"), 401, "sign in first");
    await rejectsApi(api.undo(1), 401, "sign in first");
    await rejectsApi(api.search("something"), 401, "sign in first");
    await rejectsApi(api.projects(), 401, "sign in first");
    await rejectsApi(api.addProject("Shed", "work"), 401, "sign in first");
    await rejectsApi(api.jobs("running"), 401, "sign in first");
    await rejectsApi(api.job("job-1"), 401, "sign in first");

    let signedOutCalls = 0;
    stop = onSignedOut(() => { signedOutCalls += 1; });
    const packError = await getPacks().catch((error: unknown) => error);
    assert.ok(packError instanceof Error);
    assert.equal(packError.message, plainReason("sign in first"));
    assert.equal(signedOutCalls, 1);
    const packSurface = packsSurface({
      online: true,
      loading: false,
      error: packError.message,
      packs: null,
      now: new Date(2026, 11, 17, 12, 0, 0),
    });
    assert.equal(packSurface.kind, "error");
    if (packSurface.kind === "error") assert.equal(packSurface.reason, plainReason("sign in first"));

    // A 401 from the search route also tells the app it is signed out and
    // becomes the search error state rather than an unhandled rejection.
    const searchError = await api.search("something").catch((error: unknown) => error);
    assert.ok(searchError instanceof ApiError);
    assert.equal(searchError.status, 401);
    assert.equal(searchError.message, plainReason("sign in first"));
    assert.equal(signedOutCalls, 2);
    const failedState = searchReducer(
      searchReducer(initialSearchState(), { type: "start" }),
      { type: "failed", error: searchError.message },
    );
    const failedView = searchView(failedState, new Date(2026, 11, 17, 12, 0, 0));
    assert.equal(failedView.kind, "error");
    if (failedView.kind === "error") assert.equal(failedView.reason, plainReason("sign in first"));

    // Signing back in through the web call works, and the list follows.
    assert.deepEqual(await api.signIn(codeIn(t.data)), { signedIn: true });
    assert.deepEqual(await api.session(), { signedIn: true, passkey: false });
    assert.deepEqual(await getPacks(), []);
    assert.deepEqual(await api.projects(), { projects: [] });

    assert.deepEqual(await api.signOut(), { signedIn: false });
    assert.deepEqual(await api.session(), { signedIn: false, passkey: false });
    await rejectsApi(api.projects(), 401, "sign in first");

    const wrong = await api.signIn("WRONG-CODE").catch((error: unknown) => error);
    assert.ok(wrong instanceof ApiError);
    assert.equal(wrong.status, 401);
    assert.notEqual(wrong.message, "");
    assert.notEqual(wrong.message, plainReason("sign in first"));

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    stop();
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});
