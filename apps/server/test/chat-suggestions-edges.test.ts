// T83-11: edges of the questions Chat offers from the record, in and out of a project.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { quotedWords, suggestionTitle } from "../src/chat/suggestions.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const BASE = "2026-12-24T08:00:00.000Z";

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(res.status, 200);
  await res.text();
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function ask(url: string, query: string, cookie?: string): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${url}/api/chat/suggestions${query}`, { headers });
  const text = await res.text();
  return { status: res.status, body: text === "" ? null : JSON.parse(text) };
}

async function call(
  url: string,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { ...H };
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text === "" ? null : JSON.parse(text) };
}

/** Only a project with something in it is asked about. */
const keepOne = (store: Running["store"], projectId: number): void => { store.save({ kind: "note", text: "The key is on the hook.", origin: "said", sourceId: store.addSource({ kind: "conversation", title: "Said in AGNTI" }), projectId }); };

async function withServer(
  run: (ctx: { server: Running; cookie: string; at: (iso: string) => void }) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-suggest-edges-"));
  let clock = BASE;
  let server: Running | null = null;
  try {
    server = await startServer({
      dataDir: join(root, "data"),
      port: 0,
      now: () => clock,
      undoSeconds: 600,
    });
    const cookie = await signIn(server.url, join(root, "data"));
    await run({ server, cookie, at: (iso) => { clock = iso; } });
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

test("quotedWords returns empty or one pair of straight quotes for every awkward edge", () => {
  const inputs = [
    '"', '""', "''", "“”", "''''",
    "Really?!", "Wait...", "Wait…", "Done (by Friday).", "(by Friday).",
    "line\nbreak", "tab\there", "null\0char",
    "a", "x".repeat(500), "😀", "مرحبا", "  \n\t  ",
  ];
  for (const input of inputs) {
    const got = quotedWords(input);
    if (got === "") continue;
    assert.ok(got.startsWith('"') && got.endsWith('"'), `${JSON.stringify(input)} -> ${JSON.stringify(got)}`);
    assert.equal(got.slice(1, -1).includes('"'), false, `${JSON.stringify(input)} -> ${JSON.stringify(got)}`);
    assert.ok(got.length >= 2);
  }
  assert.equal(quotedWords("Really?!"), '"Really"');
  assert.equal(quotedWords("Wait..."), '"Wait"');
  assert.equal(quotedWords("Wait…"), '"Wait…"');
  assert.equal(quotedWords("Done (by Friday)."), '"Done (by Friday)"');
  assert.equal(quotedWords("(by Friday)."), '"(by Friday)"');
  assert.equal(quotedWords("a"), '"a"');
  assert.equal(quotedWords("line\nbreak"), '"line break"');
  assert.equal(quotedWords("tab\there"), '"tab here"');
  assert.equal(quotedWords("  \n\t  "), "");
});

// Fault: quotedWords turns two quotation marks in a row into two single quotation marks in a row.
test("no offered question holds two quotation marks in a row", () => {
  for (const title of ['""', "''", "“”", 'Use "" here']) {
    const got = quotedWords(title);
    if (got === "") continue;
    assert.equal(/["'“”‘’]{2}/u.test(got.slice(1, -1)), false, `${JSON.stringify(title)} -> ${JSON.stringify(got)}`);
  }
});

test("every offered question is one of at most four, has words, and names a title in the record", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at(BASE);
    const kitchen = store.addProject("Kitchen refit", "personal");
    const kitchenSource = store.addSource({ kind: "file", title: "Kitchen plan" });
    store.save({ kind: "commitment", text: "Ring the plumber on Friday.", origin: "said", sourceId: kitchenSource, projectId: kitchen });
    store.save({ kind: "decision", text: "Use a quartz worktop.", origin: "said", sourceId: kitchenSource, projectId: kitchen });
    at("2026-12-24T09:00:00.000Z");
    const garden = store.addProject("Garden room", "personal");
    const gardenSource = store.addSource({ kind: "file", title: "Garden room quotes" });
    store.save({ kind: "commitment", text: "Pay the deposit today", origin: "said", sourceId: gardenSource, projectId: garden });
    store.save({ kind: "decision", text: "Build it in oak", origin: "said", sourceId: gardenSource, projectId: garden });

    const allTitles = new Set([
      "Ring the plumber on Friday.", "Kitchen refit", "Use a quartz worktop.", "Kitchen plan",
      "Pay the deposit today", "Garden room", "Build it in oak", "Garden room quotes",
    ]);
    const kitchenTitles = new Set([
      "Ring the plumber on Friday.", "Kitchen refit", "Use a quartz worktop.", "Kitchen plan",
    ]);
    const gardenTitles = new Set([
      "Pay the deposit today", "Garden room", "Build it in oak", "Garden room quotes",
    ]);

    for (const [query, allowed] of [
      ["", allTitles],
      [`?project=${kitchen}`, kitchenTitles],
      [`?project=${garden}`, gardenTitles],
    ] as const) {
      const reply = await ask(server.url, query, cookie);
      assert.equal(reply.status, 200, query);
      const suggestions = reply.body.suggestions as { text: string; about: string }[];
      assert.ok(suggestions.length <= 4, query);
      assert.ok(suggestions.length > 0, query);
      for (const suggestion of suggestions) {
        assert.equal(typeof suggestion.text, "string");
        assert.ok(suggestion.text.trim().length > 0, query);
        assert.ok(allowed.has(suggestion.about), `${query}: ${suggestion.about}`);
      }
    }
  });
});

// Fault: a project name ending in a full stop leaves the full stop just before the question mark.
test("no offered question has a full stop just before its closing mark", async () => {
  await withServer(async ({ server, cookie, at }) => {
    at(BASE);
    const project = server.store.addProject("Kitchen.", "work");
    keepOne(server.store, project);
    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const line = (reply.body.suggestions as { text: string }[])
      .find((suggestion) => suggestion.text.startsWith("Where did we get to on"));
    assert.ok(line);
    assert.equal(/\.\?$/.test(line.text), false, line.text);
  });
});

test("odd project queries never answer with another project's questions", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at(BASE);
    const first = store.addProject("First", "work");
    const firstSource = store.addSource({ kind: "file", title: "First notes" });
    store.save({ kind: "decision", text: "First decision", origin: "said", sourceId: firstSource, projectId: first });
    at("2026-12-24T09:00:00.000Z");
    const second = store.addProject("Second", "work");
    const secondSource = store.addSource({ kind: "file", title: "Second notes" });
    store.save({ kind: "decision", text: "Second decision", origin: "said", sourceId: secondSource, projectId: second });

    let reply = await ask(server.url, `?project=${first}&project=${second}`, cookie);
    assert.equal(reply.status, 200);
    assert.match(JSON.stringify(reply.body), /First decision/);
    assert.doesNotMatch(JSON.stringify(reply.body), /Second/);

    reply = await ask(server.url, `?project=999999&project=${second}`, cookie);
    assert.equal(reply.status, 404);
    assert.deepEqual(reply.body, { error: "no such project" });

    for (const query of [
      `?project=+${first}`,
      `?project=%2B${first}`,
      `?project=${first}+`,
      `?project=%20${first}%20`,
      `?project=${first}%20`,
      `?project=${"9".repeat(30)}`,
      "?project=9007199254740992",
    ]) {
      reply = await ask(server.url, query, cookie);
      assert.equal(reply.status, 400, query);
      assert.deepEqual(reply.body, { error: "project must be a project number" });
    }

    reply = await ask(server.url, "?project=9007199254740991", cookie);
    assert.equal(reply.status, 404);
    assert.deepEqual(reply.body, { error: "no such project" });
  });
});

// Fault: a promise marked done is still offered as still to do.
test("a project whose only promise is marked done no longer offers it as still to do", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at(BASE);
    const project = store.addProject("Kitchen", "personal");
    const source = store.addSource({ kind: "conversation", title: "Kitchen notes" });
    const promise = store.save({
      kind: "commitment",
      text: "Pay the deposit today",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const done = await call(server.url, "POST", `/api/records/${promise.id}/done`, cookie, {});
    assert.equal(done.status, 201);

    const inProject = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(inProject.status, 200);
    assert.doesNotMatch(JSON.stringify(inProject.body), /What is still to do|Pay the deposit/);

    const whole = await ask(server.url, "", cookie);
    assert.equal(whole.status, 200);
    assert.doesNotMatch(JSON.stringify(whole.body), /What is still to do/);
  });
});

test("a promise due years ago is still offered as still to do", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at("2019-01-03T08:00:00.000Z");
    const project = store.addProject("Old kitchen", "personal");
    const source = store.addSource({ kind: "file", title: "Old plan" });
    store.save({
      kind: "commitment",
      text: "Ring the plumber by Friday.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    at("2026-12-27T08:00:00.000Z");

    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const promiseSuggestion = (reply.body.suggestions as { text: string; about: string }[])
      .find((suggestion) => suggestion.text.startsWith("What is still to do on"));
    assert.ok(promiseSuggestion);
    assert.equal(promiseSuggestion.about, "Ring the plumber by Friday.");
    assert.equal(promiseSuggestion.text, 'What is still to do on "Ring the plumber by Friday"?');
  });
});

test("a 200-character project name is cut cleanly and still gives one question", async () => {
  await withServer(async ({ server, cookie, at }) => {
    at(BASE);
    const project = server.store.addProject("x".repeat(200), "work");
    keepOne(server.store, project);
    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const suggestions = reply.body.suggestions as { text: string; about: string }[];
    assert.equal(suggestions.length, 1);
    const line = suggestions[0];
    assert.ok([...line.about].length <= 60);
    assert.ok(line.about.endsWith("…"));
    assert.ok(line.text.startsWith("Where did we get to on "));
    assert.ok(line.text.endsWith("?"));
    assert.equal((line.text.match(/\?/g) ?? []).length, 1);
  });
});

test("a project name holding a quotation mark still gives one question", async () => {
  await withServer(async ({ server, cookie, at }) => {
    at(BASE);
    const project = server.store.addProject('The "snug" room', "work");
    keepOne(server.store, project);
    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const suggestions = reply.body.suggestions as { text: string; about: string }[];
    assert.equal(suggestions.length, 1);
    const line = suggestions[0];
    assert.equal(line.about, 'The "snug" room');
    assert.equal(line.text, 'Where did we get to on The "snug" room?');
    assert.equal((line.text.match(/\?/g) ?? []).length, 1);
  });
});

// Fault: a project name holding a question mark leaves two question marks at the end of the Where did we get to on line.
test("a project name holding a question mark still gives one question", async () => {
  await withServer(async ({ server, cookie, at }) => {
    at(BASE);
    const project = server.store.addProject("Is the snug done?", "work");
    keepOne(server.store, project);
    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const line = (reply.body.suggestions as { text: string; about: string }[])
      .find((suggestion) => suggestion.text.startsWith("Where did we get to on"));
    assert.ok(line);
    assert.equal((line.text.match(/\?/g) ?? []).length, 1, line.text);
  });
});

test("a source whose only items in the project are confidential, taken back or replaced is not offered there", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at(BASE);
    const project = store.addProject("Shed", "personal");
    const visibleSource = store.addSource({ kind: "file", title: "Visible notes" });
    store.save({ kind: "note", text: "Keep this note", origin: "said", sourceId: visibleSource, projectId: project });

    const hiddenSource = store.addSource({ kind: "file", title: "Private costs" });
    store.save({
      kind: "note",
      text: "Hidden note",
      origin: "said",
      sourceId: hiddenSource,
      projectId: project,
      confidential: true,
    });

    const goneSource = store.addSource({ kind: "file", title: "Gone notes" });
    const gone = store.save({ kind: "note", text: "Gone note", origin: "said", sourceId: goneSource, projectId: project });
    assert.equal(store.retract(gone.id, 600), true);

    at("2026-12-24T08:05:00.000Z");
    const other = store.addProject("Garden", "personal");
    const replacedSource = store.addSource({ kind: "file", title: "Replaced notes" });
    const old = store.save({ kind: "note", text: "Old note", origin: "said", sourceId: replacedSource, projectId: project });
    store.supersede(old.id, {
      kind: "note",
      text: "New note elsewhere",
      origin: "said",
      sourceId: replacedSource,
      projectId: other,
    });

    const reply = await ask(server.url, `?project=${project}`, cookie);
    assert.equal(reply.status, 200);
    const said = JSON.stringify(reply.body);
    for (const title of ["Private costs", "Gone notes", "Replaced notes"]) {
      assert.equal(said.includes(title), false, title);
    }
    assert.match(said, /Visible notes/);
  });
});

test("two projects with the same displayed name each offer only their own questions", async () => {
  await withServer(async ({ server, cookie, at }) => {
    const store = server.store;
    at(BASE);
    const first = store.addProject("Kitchen refit", "personal");
    const firstSource = store.addSource({ kind: "file", title: "First notes" });
    store.save({ kind: "decision", text: "First decision", origin: "said", sourceId: firstSource, projectId: first });
    at("2026-12-24T09:00:00.000Z");
    const second = store.addProject("Kitchen  refit", "personal");
    const secondSource = store.addSource({ kind: "file", title: "Second notes" });
    store.save({ kind: "decision", text: "Second decision", origin: "said", sourceId: secondSource, projectId: second });
    assert.equal(suggestionTitle("Kitchen  refit"), suggestionTitle("Kitchen refit"));

    const inFirst = await ask(server.url, `?project=${first}`, cookie);
    assert.equal(inFirst.status, 200);
    const firstText = JSON.stringify(inFirst.body);
    assert.match(firstText, /First decision/);
    assert.match(firstText, /First notes/);
    assert.match(firstText, /Where did we get to on Kitchen refit\?/);
    assert.doesNotMatch(firstText, /Second/);

    const inSecond = await ask(server.url, `?project=${second}`, cookie);
    assert.equal(inSecond.status, 200);
    const secondText = JSON.stringify(inSecond.body);
    assert.match(secondText, /Second decision/);
    assert.match(secondText, /Second notes/);
    assert.match(secondText, /Where did we get to on Kitchen refit\?/);
    assert.doesNotMatch(secondText, /First/);
  });
});

test("no sign-in gives 401 for every form of the suggestions address", async () => {
  await withServer(async ({ server, at }) => {
    at(BASE);
    const project = server.store.addProject("Kitchen", "personal");
    for (const query of [
      "",
      "?project=",
      `?project=${project}`,
      `?project=${project}&project=${project}`,
      `?project=+${project}`,
      `?project=%20${project}%20`,
      `?project=${"9".repeat(30)}`,
      "?project=abc",
    ]) {
      const reply = await ask(server.url, query);
      assert.equal(reply.status, 401, query);
      assert.deepEqual(reply.body, { error: "sign in first" });
    }
  });
});
