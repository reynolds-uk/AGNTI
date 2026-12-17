import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfiles } from "../src/jobs/profiles.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

function goodProfile(overrides: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    profileVersion: 1,
    id: "alpha-worker",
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

test("profiles are read from a folder with clear errors", () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-profiles-"));
  const folder = join(root, "profiles");
  try {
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
    writeFileSync(join(folder, "bad-json.json"), "{ not json");
    writeFileSync(
      join(folder, "bad-profile.json"),
      JSON.stringify(goodProfile({ id: "bad-profile", budgetPence: -1 })),
    );
    writeFileSync(
      join(folder, "duplicate.json"),
      JSON.stringify(goodProfile({ role: "Second builder" })),
    );
    writeFileSync(join(folder, "notes.txt"), JSON.stringify(alpha));
    writeFileSync(join(folder, "too-big.json"), " ".repeat(70 * 1024));
    symlinkSync(join(folder, "alpha-worker.json"), join(folder, "linked.json"));

    const result = loadProfiles(folder);

    assert.deepEqual(result.profiles, [alpha, zeta]);
    assert.equal(result.errors.length, 5);

    const findError = (name: string): string => {
      const line = result.errors.find((message) =>
        message.startsWith(`${name}: `),
      );
      assert.ok(line, `expected an error for ${name}`);
      return line;
    };

    assert.match(findError("bad-json.json"), /JSON/);
    assert.match(findError("bad-profile.json"), /budgetPence/);
    assert.match(findError("duplicate.json"), /duplicate/);
    assert.match(findError("linked.json"), /regular file/);
    assert.match(findError("too-big.json"), /64 KB/);
    assert.ok(!result.errors.some((message) => message.includes("notes.txt")));
    for (const message of result.errors) {
      assert.ok(!message.includes(root));
      assert.ok(!message.includes(folder));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing folder gives one error and no profiles", () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-profiles-"));
  try {
    const result = loadProfiles(join(root, "missing"));
    assert.deepEqual(result, {
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
