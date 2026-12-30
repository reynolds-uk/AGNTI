import test from "node:test";
import assert from "node:assert/strict";
import { getFactoryChange } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

const DIFF = {
  files: [
    {
      path: "apps/web/src/factory.tsx",
      oldPath: null,
      change: "changed",
      added: 1,
      removed: 1,
      binary: false,
      cut: false,
      hunks: [
        {
          header: "@@ -1,2 +1,2 @@",
          lines: [
            { kind: "context", text: "one", oldLine: 1, newLine: 1 },
            { kind: "removed", text: "old", oldLine: 2, newLine: null },
            { kind: "added", text: "new", oldLine: null, newLine: 2 },
          ],
        },
      ],
    },
  ],
  added: 1,
  removed: 1,
  cut: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function reply(body: unknown, status = 200): FetchLike {
  return async () => jsonResponse(body, status);
}

test("getFactoryChange asks for one encoded name and returns the change", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ task: "T63-01-a b/c", tooLarge: false, diff: DIFF });
  };
  const result = await getFactoryChange("T63-01-a b/c", fetchFn);
  assert.deepEqual(result, {
    kind: "ok",
    task: "T63-01-a b/c",
    tooLarge: false,
    diff: DIFF,
    mark: null,
    note: "",
    markedAt: null,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/factory/changes/T63-01-a%20b%2Fc");
  assert.equal(calls[0]?.url.includes(" "), false);
  assert.equal(calls[0]?.url.includes("a b"), false);
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[0]?.init.credentials, "same-origin");
});

test("getFactoryChange says when reviewing changes is not set up or the change is gone", async () => {
  assert.deepEqual(
    await getFactoryChange("roof-survey", reply({ error: "Reviewing changes is not set up." }, 409)),
    { kind: "not-set-up" },
  );
  assert.deepEqual(
    await getFactoryChange("roof-survey", reply({ error: "no such change" }, 404)),
    { kind: "not-found" },
  );
});

test("getFactoryChange gives offline when the fetch cannot be made and the server reason on failure", async () => {
  const down: FetchLike = async () => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await getFactoryChange("roof-survey", down), { kind: "offline" });

  assert.deepEqual(
    await getFactoryChange("roof-survey", reply({ error: "The changes folder could not be read." }, 500)),
    { kind: "failed", reason: "The changes folder could not be read." },
  );
  assert.deepEqual(
    await getFactoryChange("roof-survey", reply({}, 503)),
    { kind: "failed", reason: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
  );
});

test("getFactoryChange refuses a reply whose shape is wrong or is not JSON", async () => {
  const bad: unknown[] = [
    null,
    [],
    "reply",
    { task: "roof-survey", tooLarge: false },
    { task: "", tooLarge: false, diff: DIFF },
    { task: "roof-survey", tooLarge: "no", diff: DIFF },
    { task: "roof-survey", tooLarge: false, diff: null },
    { task: "roof-survey", tooLarge: false, diff: { ...DIFF, files: {} } },
    { task: "roof-survey", tooLarge: false, diff: { ...DIFF, files: [null] } },
    {
      task: "roof-survey",
      tooLarge: false,
      diff: {
        ...DIFF,
        files: [{ ...DIFF.files[0], change: "moved" }],
      },
    },
    {
      task: "roof-survey",
      tooLarge: false,
      diff: {
        ...DIFF,
        files: [{ ...DIFF.files[0], hunks: [{ header: "@@", lines: [{ kind: "changed", text: "x", oldLine: 1, newLine: 1 }] }] }],
      },
    },
    {
      task: "roof-survey",
      tooLarge: false,
      diff: {
        ...DIFF,
        files: [{ ...DIFF.files[0], hunks: [{ header: "@@", lines: [{ kind: "added", text: "x", oldLine: "1", newLine: 1 }] }] }],
      },
    },
  ];
  for (const value of bad) {
    assert.deepEqual(
      await getFactoryChange("roof-survey", reply(value)),
      { kind: "failed", reason: UNREADABLE },
      JSON.stringify(value),
    );
  }

  const notJson: FetchLike = async () => new Response("plain words", { status: 200 });
  assert.deepEqual(
    await getFactoryChange("roof-survey", notJson),
    { kind: "failed", reason: UNREADABLE },
  );
});

test("getFactoryChange carries the kept mark, note and time, and an older answer as no mark", async () => {
  const AT = "2031-03-04T05:06:07.000Z";
  const kept = await getFactoryChange("roof-survey", reply({
    task: "roof-survey",
    tooLarge: false,
    diff: DIFF,
    mark: "looks-right",
    note: "fine as it is",
    markedAt: AT,
  }));
  assert.deepEqual(kept, {
    kind: "ok",
    task: "roof-survey",
    tooLarge: false,
    diff: DIFF,
    mark: "looks-right",
    note: "fine as it is",
    markedAt: AT,
  });

  const older = await getFactoryChange("roof-survey", reply({
    task: "roof-survey",
    tooLarge: false,
    diff: DIFF,
  }));
  assert.equal(older.kind, "ok");
  if (older.kind === "ok") {
    assert.deepEqual([older.mark, older.note, older.markedAt], [null, "", null]);
  }

  const noteOnly = await getFactoryChange("roof-survey", reply({
    task: "roof-survey",
    tooLarge: false,
    diff: DIFF,
    mark: null,
    note: "only a note",
    markedAt: AT,
  }));
  assert.equal(noteOnly.kind, "ok");
  if (noteOnly.kind === "ok") {
    assert.deepEqual([noteOnly.mark, noteOnly.note, noteOnly.markedAt], [null, "only a note", AT]);
  }
});

test("getFactoryChange refuses a malformed mark, note or time as failed, never a throw", async () => {
  const base = { task: "roof-survey", tooLarge: false, diff: DIFF };
  const bad: unknown[] = [
    { ...base, mark: "approved" },
    { ...base, mark: 7 },
    { ...base, mark: {} },
    { ...base, note: 7 },
    { ...base, note: null },
    { ...base, note: "x".repeat(501) },
    { ...base, markedAt: 7 },
    { ...base, markedAt: "yesterday" },
    { ...base, markedAt: "x".repeat(41) },
  ];
  for (const value of bad) {
    assert.deepEqual(
      await getFactoryChange("roof-survey", reply(value)),
      { kind: "failed", reason: UNREADABLE },
      JSON.stringify(value).slice(0, 100),
    );
  }
});

test("getFactoryChange on 401 signs out and throws the server words", async () => {
  let count = 0;
  const stop = onSignedOut(() => { count += 1; });
  try {
    await assert.rejects(
      getFactoryChange("roof-survey", reply({ error: "Please sign in again." }, 401)),
      { message: "Please sign in again." },
    );
    assert.equal(count, 1);
  } finally {
    stop();
  }
});
