import { test } from "node:test";
import assert from "node:assert/strict";
import { PROFILES, profileFor, parseVersion } from "../src/profiles.ts";

test("both engine profiles are described", () => {
  assert.deepEqual(PROFILES.goose, {
    adapter: "goose",
    acp: ["goose", "acp"],
    oneShot: ["goose", "run", "--no-session", "-t"],
    versionArgv: ["goose", "--version"],
  });
  assert.deepEqual(PROFILES.opencode, {
    adapter: "opencode",
    acp: ["opencode", "acp"],
    oneShot: ["opencode", "run"],
    versionArgv: ["opencode", "--version"],
  });
});

test("bin replaces the first word everywhere", () => {
  const bin = "/opt/bin/goose";
  const p = profileFor("goose", bin);
  assert.deepEqual(p.acp, [bin, "acp"]);
  assert.deepEqual(p.oneShot, [bin, "run", "--no-session", "-t"]);
  assert.deepEqual(p.versionArgv, [bin, "--version"]);

  const bin2 = "/opt/bin/opencode";
  const p2 = profileFor("opencode", bin2);
  assert.deepEqual(p2.acp, [bin2, "acp"]);
  assert.deepEqual(p2.oneShot, [bin2, "run"]);
  assert.deepEqual(p2.versionArgv, [bin2, "--version"]);
});

test("unknown adapter and relative bin throw", () => {
  assert.throws(() => profileFor("unknown", "/opt/bin/unknown"));
  assert.throws(() => profileFor("goose", "goose"));
  assert.throws(() => profileFor("goose", "./goose"));
  assert.throws(() => profileFor("goose", ""));
});

test("parseVersion pulls the first version number", () => {
  assert.equal(parseVersion("goose 1.18.0\n"), "1.18.0");
  assert.equal(parseVersion("v0.9.12"), "0.9.12");
  assert.equal(parseVersion("opencode version 1.2.3-beta"), "1.2.3");
  assert.equal(parseVersion("no version"), null);
});
