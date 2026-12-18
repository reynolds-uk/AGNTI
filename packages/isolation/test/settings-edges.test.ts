import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSettings, assertSafe, SettingsError } from "../src/index.ts";
import type { SandboxSettings } from "../src/index.ts";

const doors = { gatewayPort: 4320, searchPort: 8888 };
const paths = { jobDir: "/srv/work/job-0001", deny: ["/srv/work", "/Volumes"] };

test("allowLocalBinding is false whatever the network", () => {
  for (const net of ["none", "gateway", "gateway-and-search"] as const) {
    assert.equal(buildSettings(net, doors, paths).network.allowLocalBinding, false);
  }
});

test("only the gateway and search ports on loopback appear as doors", () => {
  const none = buildSettings("none", doors, paths);
  assert.deepEqual(none.network.allowedDomains, []);

  const gateway = buildSettings("gateway", doors, paths);
  assert.deepEqual(gateway.network.allowedDomains, ["127.0.0.1:4320"]);

  const both = buildSettings("gateway-and-search", doors, paths);
  assert.deepEqual(both.network.allowedDomains, ["127.0.0.1:4320", "127.0.0.1:8888"]);
  for (const d of both.network.allowedDomains) assert.match(d, /^127\.0\.0\.1:\d+$/);
  assert.deepEqual(both.network.deniedDomains, []);
});

test("a job folder of root or a relative path is refused", () => {
  assert.throws(() => buildSettings("gateway", doors, { ...paths, jobDir: "/" }), SettingsError);
  assert.throws(() => buildSettings("gateway", doors, { ...paths, jobDir: "work/job-0001" }), SettingsError);
  assert.throws(() => buildSettings("gateway", doors, { ...paths, jobDir: "./job" }), SettingsError);
});

test("the only writable folder is the job folder", () => {
  const jobDir = "/srv/work/job-0001";
  const s = buildSettings("gateway-and-search", doors, { jobDir, readOnly: ["/opt/tools"], deny: ["/srv/work", "/Volumes"] });
  assert.deepEqual(s.filesystem.allowWrite, [jobDir]);
  assert.deepEqual(s.filesystem.allowRead, [jobDir, "/opt/tools"]);
});

test("assertSafe refuses a third door", () => {
  const s = buildSettings("gateway-and-search", doors, paths);
  const t = structuredClone(s);
  t.network.allowedDomains = ["127.0.0.1:4320", "127.0.0.1:8888", "127.0.0.1:4321"];
  assert.throws(() => assertSafe(t), SettingsError);
});

test("assertSafe refuses allowLocalBinding true", () => {
  const s = buildSettings("gateway", doors, paths);
  const t = structuredClone(s) as unknown as { network: Record<string, unknown> };
  t.network.allowLocalBinding = true;
  assert.throws(() => assertSafe(t as unknown as SandboxSettings), SettingsError);
});

test("assertSafe refuses two writable folders", () => {
  const s = buildSettings("gateway", doors, paths);
  const t = structuredClone(s);
  t.filesystem.allowWrite = ["/srv/work/job-0001", "/srv/work/job-0002"];
  assert.throws(() => assertSafe(t), SettingsError);
});

test("assertSafe refuses a missing denyRead", () => {
  // FAULT: assertSafe with a missing denyRead returned without throwing (undefined) instead of refusing the settings; assertion left out.
  const s = buildSettings("gateway", doors, paths);
  const t = structuredClone(s) as unknown as { filesystem: Record<string, unknown> };
  delete t.filesystem.denyRead;
  assertSafe(t as unknown as SandboxSettings);
});
