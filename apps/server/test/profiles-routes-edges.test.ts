import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { workersBody } from "../src/http/profiles-routes.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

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

test("missing folder reports an unreadable profiles folder", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(workersBody(join(root, "missing")), {
    status: 200,
    body: { set: true, profiles: [], errors: ["the profiles folder cannot be read"] },
  });
});

test("empty folder returns no profiles and no errors", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(workersBody(root), {
    status: 200,
    body: { set: true, profiles: [], errors: [] },
  });
});

test("malformed JSON file reports an error", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "broken.json"), "{not json");

  assert.deepEqual(workersBody(root), {
    status: 200,
    body: { set: true, profiles: [], errors: ["broken.json: not valid JSON"] },
  });
});

test("non-JSON files are ignored", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "notes.txt"), "plain text");

  assert.deepEqual(workersBody(root).body, { set: true, profiles: [], errors: [] });
});

test("id of 2 characters is rejected", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { id: "ab" });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: id must be 3 to 40 lower-case letters, digits and dashes"],
  });
});

test("id of 3 characters is accepted", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { id: "abc" });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [goodProfile({ id: "abc" })],
    errors: [],
  });
});

test("id of 41 characters is rejected", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { id: "a".repeat(41) });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: id must be 3 to 40 lower-case letters, digits and dashes"],
  });
});

test("timeLimitSeconds of 59 is rejected", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { timeLimitSeconds: 59 });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: timeLimitSeconds must be a whole number from 60 to 7200"],
  });
});

test("timeLimitSeconds of 60 is accepted", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { timeLimitSeconds: 60 });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [goodProfile({ timeLimitSeconds: 60 })],
    errors: [],
  });
});

test("timeLimitSeconds of 7200 is accepted", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { timeLimitSeconds: 7200 });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [goodProfile({ timeLimitSeconds: 7200 })],
    errors: [],
  });
});

test("timeLimitSeconds of 7201 is rejected", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { timeLimitSeconds: 7201 });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: timeLimitSeconds must be a whole number from 60 to 7200"],
  });
});

test("duplicate id keeps the first profile and reports the second file", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "a.json", { id: "same" });
  writeProfile(root, "b.json", { id: "same" });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [goodProfile({ id: "same" })],
    errors: ["b.json: duplicate id same"],
  });
});

test("profiles are returned in file-name order", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "c.json", { id: "ccc" });
  writeProfile(root, "a.json", { id: "aaa" });
  writeProfile(root, "b.json", { id: "bbb" });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [
      goodProfile({ id: "aaa" }),
      goodProfile({ id: "bbb" }),
      goodProfile({ id: "ccc" }),
    ],
    errors: [],
  });
});

test("non-English letters and emoji in role are preserved", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const role = "Buildér 🛠️ 日本";
  writeProfile(root, "p.json", { role });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [goodProfile({ role })],
    errors: [],
  });
});

test("the same call twice gives the same answer", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json");

  assert.deepEqual(workersBody(root), workersBody(root));
});

test("a null JSON profile is rejected as not an object", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "p.json"), "null");

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: profile must be an object"],
  });
});

test("a very long model name is rejected", (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeProfile(root, "p.json", { model: "m".repeat(5000) });

  assert.deepEqual(workersBody(root).body, {
    set: true,
    profiles: [],
    errors: ["p.json: model must be null or 1 to 80 letters, digits and . _ : / -"],
  });
});
