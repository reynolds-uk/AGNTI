import test from "node:test";
import assert from "node:assert/strict";
import { api, ApiError, API_TIMEOUT_MS } from "../src/api.ts";
import type { Item, Kind, Project } from "../src/api.ts";
import type { JobRow } from "../src/work-model.ts";
import { onSignedOut } from "../src/signed-out.ts";

const realFetch = globalThis.fetch;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const OFFLINE_WORDS = "You're offline. Try again when you're back online.";
const TIMEOUT_WORDS = "AGNTI took too long to answer. Try again.";
const UNREACHABLE_WORDS = "Can't reach AGNTI. Check you're on your private network and try again.";

type Call = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function withFetch(fetchFn: typeof fetch, run: () => Promise<void>): Promise<void> {
  globalThis.fetch = fetchFn;
  return run().finally(() => {
    globalThis.fetch = realFetch;
  });
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The floor is oak.",
    origin: "said",
    passage: null,
    importedAt: "2026-12-20T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function job(overrides: Partial<JobRow> = {}): JobRow {
  return {
    id: "job-1",
    title: "Draft",
    lane: "research",
    status: "running",
    spentPence: 10,
    budgetPence: 250,
    model: "a-model",
    lastStep: "Reading",
    verdict: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    startedAt: "2026-12-20T10:01:00.000Z",
    endedAt: null,
    ...overrides,
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return { id: 1, name: "Kitchen", life: "work", ...overrides };
}

test("GET calls carry the app header, same-origin credentials and encoded addresses", async () => {
  const calls: Call[] = [];
  const query = 'a b/c?d="日本🙂"';
  const id = 'job/1 2?x="é🙂"';
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (url === "/api/session") return jsonResponse({ signedIn: true });
    if (url.startsWith("/api/search")) return jsonResponse({ hits: [] });
    if (url.startsWith("/api/jobs?filter=")) return jsonResponse({ jobs: [] });
    if (url.startsWith("/api/jobs/")) return jsonResponse({ job: job() });
    return jsonResponse({ projects: [] });
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    await api.session();
    await api.search(query);
    await api.search("roof", 7, ["decision", "note"]);
    await api.jobs("needs-you");
    await api.job(id);
    await api.projects();
  });

  assert.deepEqual(calls.map((call) => call.url), [
    "/api/session",
    `/api/search?q=${encodeURIComponent(query)}`,
    "/api/search?q=roof&project=7&kinds=decision,note",
    "/api/jobs?filter=needs-you",
    `/api/jobs/${encodeURIComponent(id)}`,
    "/api/projects",
  ]);
  for (const call of calls) {
    assert.equal(call.init.method, "GET");
    assert.equal(call.init.credentials, "same-origin");
    assert.deepEqual(call.init.headers, { "X-AGNTI": "1" });
    assert.equal(call.init.body, undefined);
    assert.ok(call.init.signal instanceof AbortSignal);
  }
});

test("POST and DELETE calls send JSON only when there is a body and encode ids", async () => {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (url === "/api/session" && init?.method === "POST") return jsonResponse({ signedIn: true });
    if (url === "/api/session" && init?.method === "DELETE") return jsonResponse({ signedIn: false });
    if (url === "/api/records") return jsonResponse({ item: item(), undoUntil: "2026-12-20T10:05:00.000Z" }, 201);
    if (url.endsWith("/undo")) return jsonResponse({ undone: true });
    return jsonResponse({ id: 7 }, 201);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    await api.signIn("ABCDE12345FGHIJ67890");
    await api.save("The floor is oak.", "decision");
    await api.undo(42);
    await api.addProject("Kitchen");
    await api.signOut();
  });

  assert.deepEqual(calls.map((call) => `${call.init.method} ${call.url}`), [
    "POST /api/session",
    "POST /api/records",
    "POST /api/records/42/undo",
    "POST /api/projects",
    "DELETE /api/session",
  ]);
  const postJson = { "X-AGNTI": "1", "Content-Type": "application/json" };
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { code: "ABCDE12345FGHIJ67890" });
  assert.deepEqual(calls[0]?.init.headers, postJson);
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), { text: "The floor is oak.", kind: "decision" });
  // A save carries its number, so that it can be sent again without making a second note.
  assert.deepEqual(calls[1]?.init.headers, { ...postJson, "X-AGNTI-Save": new Headers(calls[1]?.init.headers).get("X-AGNTI-Save") });
  assert.match(new Headers(calls[1]?.init.headers).get("X-AGNTI-Save")!, /^[0-9a-f-]{36}$/);
  assert.equal(calls[2]?.init.body, undefined);
  assert.deepEqual(calls[2]?.init.headers, { "X-AGNTI": "1" });
  assert.deepEqual(JSON.parse(String(calls[3]?.init.body)), { name: "Kitchen", life: "work" });
  assert.equal(calls[4]?.init.body, undefined);
  for (const call of calls) assert.equal(call.init.credentials, "same-origin");
});

test("an empty or blank save text is sent and the server's refusal becomes an ApiError", async () => {
  const bodies: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { text: string };
    bodies.push(body.text);
    return jsonResponse({ error: "Text must be 1 to 20,000 characters" }, 400);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    for (const bad of ["", "   ", "\n\t"]) {
      await assert.rejects(api.save(bad, "note"), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "Text must be 1 to 20,000 characters");
        return true;
      });
    }
  });
  assert.deepEqual(bodies, ["", "   ", "\n\t"]);
});

test("a save of exactly 20,000 characters is allowed and one past it is refused by the server", async () => {
  const longest = "é".repeat(20_000);
  const sentTexts: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { text: string };
    sentTexts.push(body.text);
    if ([...body.text.trim()].length > 20_000) {
      return jsonResponse({ error: "Text must be 1 to 20,000 characters" }, 400);
    }
    return jsonResponse({ item: item({ text: body.text }), undoUntil: "2026-12-20T10:05:00.000Z" }, 201);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    const result = await api.save(longest, "note");
    assert.equal(result.item.text.length, 20_000);
    for (const onePast of [`${longest}a`, "🙂".repeat(20_001)]) {
      await assert.rejects(api.save(onePast, "note"), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "Text must be 1 to 20,000 characters");
        return true;
      });
    }
  });
  assert.equal(sentTexts[0], longest);
  assert.equal(sentTexts[1], `${longest}a`);
  assert.equal(sentTexts[2], "🙂".repeat(20_001));
});

test("an empty search is allowed, 200 characters are allowed and 201 is refused by the server", async () => {
  const longest = "🙂".repeat(200);
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    const address = String(url);
    urls.push(address);
    const q = decodeURIComponent(address.slice("/api/search?q=".length));
    if ([...q].length > 200) {
      return jsonResponse({ error: "Search must be 200 characters or fewer" }, 400);
    }
    return jsonResponse({ hits: [] });
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    assert.deepEqual(await api.search(""), { hits: [] });
    assert.deepEqual(await api.search(longest), { hits: [] });
    await assert.rejects(api.search("🙂".repeat(201)), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 400);
      assert.equal(error.message, "Search must be 200 characters or fewer");
      return true;
    });
  });
  assert.deepEqual(urls, [
    "/api/search?q=",
    `/api/search?q=${encodeURIComponent(longest)}`,
    `/api/search?q=${encodeURIComponent("🙂".repeat(201))}`,
  ]);
});

test("a project name of 80 characters is allowed and blank, 81 or a wrong life are refused by the server", async () => {
  const longest = "é".repeat(80);
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const body = JSON.parse(String(init?.body)) as { name: string; life: string };
    if ([...body.name.trim()].length < 1 || [...body.name.trim()].length > 80) {
      return jsonResponse({ error: "Name must be 1 to 80 characters" }, 400);
    }
    if (body.life !== "work" && body.life !== "personal") {
      return jsonResponse({ error: "life must be work or personal" }, 400);
    }
    return jsonResponse({ id: 7 }, 201);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    assert.deepEqual(await api.addProject(longest, "personal"), { id: 7 });
    for (const bad of ["", "   ", "é".repeat(81)]) {
      await assert.rejects(api.addProject(bad), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "Name must be 1 to 80 characters");
        return true;
      });
    }
    await assert.rejects(api.addProject("Valid", "other" as unknown as Project["life"]), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 400);
      assert.equal(error.message, "life must be work or personal");
      return true;
    });
  });
  assert.equal(calls.length, 5);
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
    name: longest,
    life: "personal",
  });
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), { name: "", life: "work" });
  assert.deepEqual(JSON.parse(String(calls[2]?.init.body)), { name: "   ", life: "work" });
  assert.deepEqual(JSON.parse(String(calls[3]?.init.body)), { name: "é".repeat(81), life: "work" });
});

test("a sign-in code that is not text is refused with plain words and never calls fetch", async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return jsonResponse({ signedIn: true });
  }) as typeof fetch;
  await withFetch(fetchFn, async () => {
    for (const bad of [42, null, undefined, {}, []]) {
      await assert.rejects(api.signIn(bad as unknown as string), {
        message: "code must be text",
      });
    }
  });
  assert.equal(calls, 0);
});

test("quotes, emoji and non-English letters are kept in requests and replies", async () => {
  const text = '  "Quote" O\'Brien — café, 日本語, 🚀  ';
  const sourceTitle = 'Café "Source" — 日本 🙂';
  let sent: unknown = null;
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (url === "/api/projects") return jsonResponse({ id: 7 }, 201);
    sent = JSON.parse(String(init?.body));
    return jsonResponse({
      item: item({ text, source: { title: sourceTitle, locator: null, kind: "conversation" } }),
      undoUntil: "2026-12-20T10:05:00.000Z",
    }, 201);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    const result = await api.save(text, "decision");
    assert.deepEqual(sent, { text, kind: "decision" });
    assert.equal(result.item.text, text);
    assert.equal(result.item.source.title, sourceTitle);

    let sentName = "";
    const projectFetch = (async (_url: string, init?: RequestInit) => {
      sentName = String(JSON.parse(String(init?.body)).name);
      return jsonResponse({ id: 7 }, 201);
    }) as typeof fetch;
    await withFetch(projectFetch, async () => {
      await api.addProject('Café "Garden" — 日本 🚀');
    });
    assert.equal(sentName, 'Café "Garden" — 日本 🚀');
  });
});

test("empty lists and extra server fields are returned unchanged", async () => {
  const withCounts = {
    ...project({ id: 4, name: "Café", life: "personal" }),
    counts: { fact: 1, decision: 0, commitment: 0, note: 1 },
    total: 2,
  };
  const fetchFn = (async (url: string) => {
    if (url === "/api/session") return jsonResponse({ signedIn: false });
    if (url.startsWith("/api/search")) return jsonResponse({ hits: [] });
    if (url.startsWith("/api/jobs")) return jsonResponse({ jobs: [] });
    return jsonResponse({ projects: [withCounts] });
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    assert.deepEqual(await api.session(), { signedIn: false });
    assert.deepEqual(await api.search("roof"), { hits: [] });
    assert.deepEqual(await api.jobs("finished"), { jobs: [] });
    assert.deepEqual(await api.projects(), { projects: [withCounts] });
  });
});

test("a reply that is not JSON or has no body is refused with plain words", async () => {
  const cases: Array<{ name: string; run: () => Promise<unknown> }> = [
    { name: "session", run: () => api.session() },
    { name: "signIn", run: () => api.signIn("ABCDE") },
    { name: "signOut", run: () => api.signOut() },
    { name: "save", run: () => api.save("word", "note") },
    { name: "undo", run: () => api.undo(1) },
    { name: "search", run: () => api.search("roof") },
    { name: "jobs", run: () => api.jobs("running") },
    { name: "job", run: () => api.job("job-1") },
    { name: "projects", run: () => api.projects() },
    { name: "addProject", run: () => api.addProject("Kitchen") },
  ];

  for (const entry of cases) {
    for (const response of [
      () => new Response("plain text", { status: 200, headers: { "Content-Type": "text/plain" } }),
      () => new Response(null, { status: 204 }),
    ]) {
      const fetchFn = (async () => response()) as typeof fetch;
      await withFetch(fetchFn, async () => {
        await assert.rejects(entry.run(), { message: UNREADABLE }, entry.name);
      });
    }
  }
});

test("a reply that is JSON of the wrong shape is refused with plain words", async () => {
  const cases: Array<{ name: string; body: unknown; run: () => Promise<unknown> }> = [
    { name: "session array", body: [], run: () => api.session() },
    { name: "session wrong field", body: { signedIn: "yes" }, run: () => api.session() },
    { name: "signIn missing field", body: {}, run: () => api.signIn("ABCDE") },
    { name: "signOut null", body: null, run: () => api.signOut() },
    { name: "save empty item", body: { item: {}, undoUntil: "2026-12-20T10:05:00.000Z" }, run: () => api.save("word", "note") },
    { name: "save missing undoUntil", body: { item: item() }, run: () => api.save("word", "note") },
    { name: "undo wrong field", body: { undone: "yes" }, run: () => api.undo(1) },
    { name: "search wrong shape", body: { hits: {} }, run: () => api.search("roof") },
    { name: "search bad hit", body: { hits: [{}] }, run: () => api.search("roof") },
    { name: "jobs wrong shape", body: { jobs: "none" }, run: () => api.jobs("running") },
    { name: "job wrong shape", body: { job: [] }, run: () => api.job("job-1") },
    { name: "projects missing life", body: { projects: [{ id: 1, name: "Kitchen" }] }, run: () => api.projects() },
    { name: "addProject wrong id", body: { id: "7" }, run: () => api.addProject("Kitchen") },
  ];

  for (const entry of cases) {
    const fetchFn = (async () => jsonResponse(entry.body)) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(entry.run(), { message: UNREADABLE }, entry.name);
    });
  }
});

test("malformed items and search hits with missing fields or wrong types are refused", async () => {
  const missingText = item();
  delete (missingText as unknown as Record<string, unknown>).text;
  const missingSource = item();
  delete (missingSource as unknown as Record<string, unknown>).source;
  const badItems: Array<{ name: string; value: unknown }> = [
    { name: "missing text", value: missingText },
    { name: "missing source", value: missingSource },
    { name: "text number", value: item({ text: 42 as unknown as string }) },
    { name: "id text", value: item({ id: "1" as unknown as number }) },
    { name: "kind toString", value: item({ kind: "toString" as unknown as Kind }) },
    { name: "kind __proto__", value: item({ kind: "__proto__" as unknown as Kind }) },
    { name: "origin toString", value: item({ origin: "toString" as unknown as Item["origin"] }) },
    { name: "passage number", value: item({ passage: 5 as unknown as string }) },
    { name: "importedAt null", value: item({ importedAt: null as unknown as string }) },
    { name: "retractedAt number", value: item({ retractedAt: 0 as unknown as string }) },
    { name: "source null", value: item({ source: null as unknown as Item["source"] }) },
    { name: "source missing kind", value: item({ source: { title: "x", locator: null } as unknown as Item["source"] }) },
    { name: "source locator number", value: item({ source: { title: "x", locator: 1, kind: "file" } as unknown as Item["source"] }) },
  ];

  for (const entry of badItems) {
    const fetchFn = (async () => jsonResponse({ item: entry.value, undoUntil: "2026-12-20T10:05:00.000Z" }, 201)) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.save("word", "note"), { message: UNREADABLE }, entry.name);
    });
  }

  const badHits: Array<{ name: string; value: unknown }> = [
    { name: "missing item", value: { match: "exact" } },
    { name: "match toString", value: { item: item(), match: "toString" } },
    { name: "match __proto__", value: { item: item(), match: "__proto__" } },
    { name: "bad item", value: { item: item({ kind: "toString" as unknown as Kind }), match: "exact" } },
  ];
  for (const entry of badHits) {
    const fetchFn = (async () => jsonResponse({ hits: [entry.value] })) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.search("roof"), { message: UNREADABLE }, entry.name);
    });
  }
});

test("malformed jobs and projects with missing fields or wrong types are refused", async () => {
  const missingTitle = job();
  delete (missingTitle as unknown as Record<string, unknown>).title;
  const missingName = project();
  delete (missingName as unknown as Record<string, unknown>).name;
  const badJobs: unknown[] = [
    null,
    42,
    "job",
    missingTitle,
    job({ id: 7 as unknown as string }),
    job({ title: 7 as unknown as string }),
    job({ lane: "toString" as unknown as JobRow["lane"] }),
    job({ lane: "__proto__" as unknown as JobRow["lane"] }),
    job({ status: "toString" as unknown as JobRow["status"] }),
    job({ spentPence: "10" as unknown as number }),
    job({ budgetPence: Number.NaN }),
    job({ model: 7 as unknown as string }),
    job({ endedAt: [] as unknown as string }),
  ];
  for (const value of badJobs) {
    const fetchFn = (async () => jsonResponse({ jobs: [value] })) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.jobs("running"), { message: UNREADABLE });
    });
  }

  const badProjects: unknown[] = [
    null,
    42,
    "project",
    missingName,
    project({ id: "1" as unknown as number }),
    project({ name: 42 as unknown as string }),
    project({ life: "toString" as unknown as Project["life"] }),
    project({ life: "__proto__" as unknown as Project["life"] }),
  ];
  for (const value of badProjects) {
    const fetchFn = (async () => jsonResponse({ projects: [value] })) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.projects(), { message: UNREADABLE });
    });
  }
});

// Fault: a JSON null error reply used to throw a TypeError while reading data.error; it now uses the plain status words.
test("a failed reply with null, blank, non-text or non-JSON body uses plain fallback words", async () => {
  const cases: Array<{ name: string; response: () => Response }> = [
    { name: "JSON null", response: () => new Response("null", { status: 400, headers: { "Content-Type": "application/json" } }) },
    { name: "empty object", response: () => jsonResponse({}, 400) },
    { name: "empty error text", response: () => jsonResponse({ error: "" }, 400) },
    { name: "blank error text", response: () => jsonResponse({ error: "   " }, 400) },
    { name: "number error", response: () => jsonResponse({ error: 42 }, 400) },
    { name: "object error", response: () => jsonResponse({ error: {} }, 400) },
    { name: "array error", response: () => jsonResponse({ error: ["no"] }, 400) },
    { name: "not JSON", response: () => new Response("plain text", { status: 400 }) },
    { name: "empty body", response: () => new Response(null, { status: 400 }) },
  ];

  for (const entry of cases) {
    const fetchFn = (async () => entry.response()) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.projects(), (error: unknown) => {
        assert.ok(error instanceof ApiError, entry.name);
        assert.equal(error.status, 400, entry.name);
        assert.equal(error.message, "Something went wrong in AGNTI. Try again in a moment.", entry.name);
        return true;
      });
    });
  }
});

test("the server's own error words are kept exactly when they are readable text", async () => {
  const words = 'The "roof" notice — café 日本語 🙂';
  const fetchFn = (async () => jsonResponse({ error: words }, 409)) as typeof fetch;
  await withFetch(fetchFn, async () => {
    await assert.rejects(api.addProject("Kitchen"), { message: words });
  });
});

// Fault: a 413, 429 or 500 without readable error words used to say "error <status>" instead of plain words a person can act on.
test("a 413, a 429 and a 500 each give plain words a person can act on", async () => {
  const cases = [
    {
      status: 413,
      responses: [
        () => jsonResponse({}, 413),
        () => jsonResponse({ error: "too large" }, 413),
        () => new Response("payload", { status: 413 }),
      ],
      words: "That was too large to send. Make it smaller and try again.",
    },
    {
      status: 429,
      responses: [
        () => jsonResponse({}, 429),
        () => new Response("slow down", { status: 429 }),
      ],
      words: "Too many tries. Wait a minute, then try again.",
    },
    {
      status: 500,
      responses: [
        () => jsonResponse({}, 500),
        () => jsonResponse({ error: "" }, 500),
        () => new Response("broken", { status: 500 }),
      ],
      words: "Something went wrong in AGNTI. Try again in a moment.",
    },
  ];

  for (const entry of cases) {
    for (const response of entry.responses) {
      const fetchFn = (async () => response()) as typeof fetch;
      await withFetch(fetchFn, async () => {
        await assert.rejects(api.projects(), (error: unknown) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.status, entry.status);
          assert.equal(error.message, entry.words);
          assert.doesNotMatch(error.message, /^\s*error\s+\d/);
          return true;
        });
      });
    }
  }
});

// Fault: several 401 replies at once called every signed-out listener once per call; the app now goes to signed out once for the burst.
test("a 401 signs out once when several calls fail together and still rejects each call", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (url === "/api/session" && init?.method === "POST") {
      return jsonResponse({ error: "that code is not right" }, 401);
    }
    if (url === "/api/projects") {
      return new Response("signed out", { status: 401 });
    }
    return jsonResponse({ error: "sign in first" }, 401);
  }) as typeof fetch;

  try {
    await withFetch(fetchFn, async () => {
      const results = await Promise.allSettled([
        api.projects(),
        api.jobs("running"),
        api.search("roof"),
        api.save("word", "note"),
      ]);
      assert.equal(results.length, 4);
      for (const result of results) {
        assert.equal(result.status, "rejected");
        if (result.status === "rejected") {
          assert.ok(result.reason instanceof ApiError);
          assert.equal(result.reason.status, 401);
        }
      }
      const first = results[0];
      if (first?.status === "rejected") {
        assert.equal(first.reason.message, "You're signed out. Sign in again to continue.");
      }
      const second = results[1];
      if (second?.status === "rejected") {
        assert.equal(second.reason.message, "You're signed out. Sign in again to continue.");
      }
      assert.equal(signedOutCalls, 1);

      await assert.rejects(api.signIn("ABCDE"), { message: "that code is not right" });
      assert.equal(signedOutCalls, 1);
    });
  } finally {
    off();
  }
});

// Fault: a failed fetch used to surface the browser's raw "Failed to fetch" text; it now gives plain words a person can act on.
test("the network failing gives plain words and does not sign out", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  const fetchFn = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  try {
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.projects(), { message: UNREACHABLE_WORDS });
    });
    assert.equal(signedOutCalls, 0);
  } finally {
    off();
  }
});

// Fault: a reply that never arrived left the screen waiting forever; it now stops at the time limit with plain words.
test("a reply that never comes stops at the time limit with plain words", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const never = new Promise<Response>(() => {});
  const hangingBody = new Response(new ReadableStream({ start() {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  globalThis.fetch = (async () => {
    calls += 1;
    return calls === 1 ? never : hangingBody;
  }) as typeof fetch;
  try {
    const first = api.projects();
    const firstReject = assert.rejects(first, { message: TIMEOUT_WORDS });
    t.mock.timers.tick(API_TIMEOUT_MS);
    await firstReject;

    const second = api.projects();
    const secondReject = assert.rejects(second, { message: TIMEOUT_WORDS });
    t.mock.timers.tick(API_TIMEOUT_MS);
    await secondReject;
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = realFetch;
    t.mock.timers.reset();
  }
});

// Fault: a call made while offline still tried fetch and surfaced its raw failure; it is now refused with plain offline words.
test("a call made while offline is refused without calling fetch", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let calls = 0;
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: false },
    configurable: true,
  });
  try {
    const fetchFn = (async () => {
      calls += 1;
      return jsonResponse({ signedIn: true });
    }) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(api.session(), { message: OFFLINE_WORDS });
      await assert.rejects(api.projects(), { message: OFFLINE_WORDS });
      await assert.rejects(api.save("word", "note"), { message: OFFLINE_WORDS });
    });
    assert.equal(calls, 0);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
});

// Fault: encodeURIComponent threw on a lone surrogate in an id or search query from the record; the broken half is now replaced with the plain replacement character.
test("a lone surrogate in an id or query is encoded without throwing", async () => {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (url.startsWith("/api/search")) return jsonResponse({ hits: [] });
    if (url.startsWith("/api/jobs/")) return jsonResponse({ job: job() });
    if (url.endsWith("/undo")) return jsonResponse({ undone: true });
    return jsonResponse({ id: 1 }, 201);
  }) as typeof fetch;
  const broken = "a\uD800b";
  const safe = "a\uFFFDb";

  await withFetch(fetchFn, async () => {
    await api.search(broken);
    await api.job(broken);
    await api.undo(1);
    assert.deepEqual(await api.addProject(`Café ${broken} 🚀`), { id: 1 });
  });

  assert.equal(calls[0]?.url, `/api/search?q=${encodeURIComponent(safe)}`);
  assert.equal(calls[1]?.url, `/api/jobs/${encodeURIComponent(safe)}`);
  assert.equal(calls.length, 4);
});

// Fault: reply fields read through the prototype chain, and JSON keys such as __proto__ or toString, could act as real fields; only the reply's own fields now count.
test("names such as toString and __proto__ are plain text and never read as keys", async () => {
  const names = ["toString", "__proto__", "constructor"];
  for (const name of names) {
    await withFetch((async () => jsonResponse({ projects: [project({ name })] })) as typeof fetch, async () => {
      const result = await api.projects();
      assert.equal(result.projects[0]?.name, name);
    });
    let sentName = "";
    await withFetch((async (_url: string, init?: RequestInit) => {
      sentName = String(JSON.parse(String(init?.body)).name);
      return jsonResponse({ id: 1 }, 201);
    }) as typeof fetch, async () => {
      await api.addProject(name);
    });
    assert.equal(sentName, name);
  }

  const fake = (body: unknown, status: number, ok: boolean) => (async () => ({
    ok,
    status,
    json: async () => body,
  } as unknown as Response)) as typeof fetch;

  const inheritedSession = Object.create({ signedIn: true });
  await withFetch(fake(inheritedSession, 200, true), async () => {
    await assert.rejects(api.session(), { message: UNREADABLE });
  });

  const inheritedError = Object.create({ error: "polluted" });
  await withFetch(fake(inheritedError, 400, false), async () => {
    await assert.rejects(api.projects(), { message: "Something went wrong in AGNTI. Try again in a moment." });
  });

  const raw = '{"__proto__":{"error":"polluted"},"toString":"polluted"}';
  await withFetch(
    (async () => new Response(raw, { status: 400, headers: { "Content-Type": "application/json" } })) as typeof fetch,
    async () => {
      await assert.rejects(api.projects(), { message: "Something went wrong in AGNTI. Try again in a moment." });
    },
  );
});

test("repeated calls fetch again and give the same answer without changing the reply", async () => {
  const projects = [
    project({ id: 1, name: "Kitchen" }),
    project({ id: 2, name: "Garden", life: "personal" }),
  ];
  const body = { projects };
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return jsonResponse(body);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    const first = await api.projects();
    const second = await api.projects();
    assert.deepEqual(first, body);
    assert.deepEqual(second, body);
    assert.deepEqual(first, second);
  });
  assert.equal(calls, 2);
  assert.deepEqual(body.projects, projects);
});
