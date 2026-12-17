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

test("workersBody", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "profiles-routes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const bodies: object[] = [];
  function call(dir: string | null): { status: number; body: object } {
    const result = workersBody(dir);
    bodies.push(result.body);
    return result;
  }

  await t.test("no folder set", () => {
    const result = call(null);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: false,
      profiles: [],
      errors: [],
    });
  });

  await t.test("missing folder", () => {
    const result = call(join(root, "missing"));
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: true,
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    });
  });

  await t.test("two good profiles", () => {
    const folder = join(root, "good");
    mkdirSync(folder);
    const alpha = goodProfile();
    const zeta = goodProfile({
      id: "zeta-worker",
      role: "Researcher",
      lane: "research",
      model: null,
    });
    writeFileSync(join(folder, "alpha-worker.json"), JSON.stringify(alpha));
    writeFileSync(join(folder, "zeta-worker.json"), JSON.stringify(zeta));

    const result = call(folder);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      set: true,
      profiles: [alpha, zeta],
      errors: [],
    });
  });

  await t.test("one bad file", () => {
    const folder = join(root, "bad");
    mkdirSync(folder);
    writeFileSync(join(folder, "bad.json"), "{ not json");

    const result = call(folder);
    assert.equal(result.status, 200);
    const body = result.body as {
      set: boolean;
      profiles: unknown[];
      errors: string[];
    };
    assert.equal(body.set, true);
    assert.deepEqual(body.profiles, []);
    assert.equal(body.errors.length, 1);
    assert.match(body.errors[0], /^bad\.json: /);
  });

  await t.test("no body contains the folder path", () => {
    for (const body of bodies) {
      assert.equal(JSON.stringify(body).includes(root), false);
    }
  });
});
