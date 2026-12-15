import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSettings, assertSafe, settingsFile, doorsFor, SettingsError, wrappedCommand, shellWord, jobEnvironment, maskCredentials } from "../src/index.ts";
import type { SandboxSettings } from "../src/index.ts";

const doors = { gatewayPort: 4320, searchPort: 8888 };
const paths = { jobDir: "/srv/work/job-0001", deny: ["/Users", "/srv/work", "/Volumes"] };

test("R1.5: the only doors are the gateway and search ports on loopback", () => {
  assert.deepEqual(doorsFor("none", doors), []);
  assert.deepEqual(doorsFor("gateway", doors), ["127.0.0.1:4320"]);
  assert.deepEqual(doorsFor("gateway-and-search", doors), ["127.0.0.1:4320", "127.0.0.1:8888"]);
  assert.throws(() => doorsFor("everything" as never, doors), SettingsError);
  assert.throws(() => doorsFor("gateway", { gatewayPort: 0, searchPort: 1 }), SettingsError);
});

test("R2.2: allowLocalBinding is off in every settings object the code builds", () => {
  for (const net of ["none", "gateway", "gateway-and-search"] as const) {
    const s = buildSettings(net, doors, paths);
    assert.equal(s.network.allowLocalBinding, false);
    assert.equal(JSON.parse(settingsFile(s)).network.allowLocalBinding, false);
  }
});

test("R2.2: settings with allowLocalBinding on, or missing, are refused", () => {
  const s = buildSettings("gateway", doors, paths);
  const on = structuredClone(s) as unknown as { network: Record<string, unknown> };
  on.network.allowLocalBinding = true;
  assert.throws(() => assertSafe(on as unknown as SandboxSettings), /allowLocalBinding/);
  assert.throws(() => settingsFile(on as unknown as SandboxSettings), /allowLocalBinding/);
  const missing = structuredClone(s) as unknown as { network: Record<string, unknown> };
  delete missing.network.allowLocalBinding;
  assert.throws(() => assertSafe(missing as unknown as SandboxSettings), /allowLocalBinding/);
});

test("R1.5: a door that is not a loopback port, or a third door, is refused", () => {
  const s = buildSettings("gateway-and-search", doors, paths);
  for (const d of ["example.com", "*", "localhost:22", [10, 0, 0, 1].join(".") + ":443", "127.0.0.1"]) {
    const t = structuredClone(s);
    t.network.allowedDomains = [d];
    assert.throws(() => assertSafe(t), SettingsError, d);
  }
  const three = structuredClone(s);
  three.network.allowedDomains.push("127.0.0.1:22");
  assert.throws(() => assertSafe(three), /two doors/);
});

test("the job writes only its own folder; read-only folders cannot be written", () => {
  const s = buildSettings("none", doors, { ...paths, readOnly: ["/opt/engine"] });
  assert.deepEqual(s.filesystem.allowWrite, ["/srv/work/job-0001"]);
  assert.deepEqual(s.filesystem.denyWrite, ["/opt/engine"]);
  assert.deepEqual(s.filesystem.denyRead, paths.deny);
  assert.throws(() => buildSettings("none", doors, { ...paths, jobDir: "/" }), SettingsError);
  assert.throws(() => buildSettings("none", doors, { ...paths, jobDir: "/srv/work/../etc" }), SettingsError);
  assert.throws(() => buildSettings("none", doors, { ...paths, jobDir: "relative" }), SettingsError);
  assert.throws(() => buildSettings("none", doors, { ...paths, deny: [] }), SettingsError);
});

test("R2.1: the job's command clears NO_PROXY so loopback goes through the sandbox's proxy", () => {
  const cmd = wrappedCommand(["/opt/engine/bin/run", "--brief", "it's here; rm -rf /"]);
  assert.ok(cmd.startsWith("NO_PROXY= no_proxy= exec "));
  assert.ok(cmd.includes(`'it'\\''s here; rm -rf /'`), cmd);
  assert.equal(shellWord("a b"), "'a b'");
  assert.throws(() => wrappedCommand([]));
});

test("the job inherits only a short list of variables", () => {
  const env = jobEnvironment({ PATH: "/usr/bin", SSH_AUTH_SOCK: "/tmp/x", AWS_SECRET: "s", LANG: "en_GB.UTF-8" }, "/srv/work/j/home");
  assert.deepEqual(Object.keys(env).sort(), ["HOME", "LANG", "PATH", "TMPDIR"]);
});

test("R2.3: credentials are masked before evidence is written", () => {
  const user = "srt-user-4f2a";
  const pass = "pa55-w0rd-9c1e7d";
  const key = `agk_${"A1b2C3d4".repeat(5)}`;
  const text = [
    `HTTP_PROXY=${"http"}://${user}:${pass}@localhost:64446`,
    `ALL_PROXY=${"socks5h"}://${user}:${pass}@localhost:64447`,
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
    `key ${key}`,
    "api_key=abcd1234efgh",
    'token: "z9y8x7w6"',
    `opaque ${"f".repeat(48)}`,
    "results: 26, first: https://example.org/page",
  ].join("\n");
  const out = maskCredentials(text);
  for (const secret of [user, pass, key, "eyJhbGciOiJIUzI1NiJ9", "abcd1234efgh", "z9y8x7w6", "f".repeat(48)]) {
    assert.ok(!out.includes(secret), `left in: ${secret}`);
  }
  assert.ok(out.includes("https://example.org/page"), "ordinary text is kept");
  assert.ok(out.includes("localhost:64446"), "where the proxy was is kept");
  assert.equal(maskCredentials("short ab12 and secret-value", ["secret-value"]), "short ab12 and ***");
});
