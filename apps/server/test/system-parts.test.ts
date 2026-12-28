// T46-05: the parts of this AGNTI, their words, and their states from status and settings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { clearReachabilityCache } from "../src/settings/status.ts";
import { settingsFromEnv } from "../src/settings/registry.ts";
import type { Setting } from "../src/settings/registry.ts";
import { PARTS, buildParts, partState } from "../src/settings/parts.ts";
import type { PartState, PartStatus } from "../src/settings/parts.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const STATES: PartState[] = ["on", "off", "not set up", "not known"];

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-parts-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function baseStatus(overrides: PartStatus = {}): PartStatus {
  return {
    record: "ok",
    chatModel: { name: null, reachable: null },
    workshop: { configured: false, reachable: null, running: null },
    notices: { configured: false, devices: 0 },
    lastBackup: null,
    ...overrides,
  };
}

function helperSettings(): Setting[] {
  const settings = settingsFromEnv({
    AGNTI_HELPER_URL: "https://helper.example/link",
  });
  const where = settings.find((entry) => entry.name === "AGNTI_HELPER_TOKEN_PATH");
  if (!where) throw new Error("missing helper key path setting");
  where.isSet = true;
  return settings;
}

function withEnv(extra: Record<string, string> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

test("the seven parts are listed in order with plain sentences that agree with how-it-fits.md", () => {
  assert.deepEqual(PARTS.map((part) => part.role), [
    "Record", "Chat model", "Workshop", "Spend gateway", "Private link", "Backups", "Phone notices",
  ]);
  for (const part of PARTS) {
    for (const text of [part.does, part.builtOn, part.adds]) {
      assert.ok(text.trim().length > 20, part.role);
      assert.doesNotMatch(text, /!/, part.role);
    }
    assert.match(part.does, /[.!]$/, part.role);
    assert.match(part.builtOn, /[.!]$/, part.role);
    assert.match(part.adds, /[.!]$/, part.role);
  }

  const howItFits = readFileSync(
    fileURLToPath(new URL("../../../docs/site/src/content/docs/start/how-it-fits.md", import.meta.url)),
    "utf8",
  );
  const part = (role: string) => {
    const found = PARTS.find((entry) => entry.role === role);
    if (!found) throw new Error(`missing part: ${role}`);
    return found;
  };
  for (const role of ["Record", "Chat model", "Workshop"]) {
    assert.equal(howItFits.includes(part(role).does), true, `${role} does`);
  }
  assert.equal(howItFits.includes("one gateway key per job with a budget"), true);
  assert.equal(part("Spend gateway").adds.toLowerCase().includes("one gateway key per job with a budget"), true);
  assert.equal(part("Spend gateway").builtOn.includes("hosted model provider"), true);
  assert.equal(part("Private link").builtOn.includes("AGNTI does not set up a VPN or private network for you"), true);
  assert.equal(part("Private link").adds.includes("one-way helper link with its own token file"), true);
  assert.equal(howItFits.includes("one-way helper link with its own token file"), true);
  assert.equal(howItFits.includes("backup command"), true);
  assert.equal(part("Backups").adds.includes("backup command"), true);
});

test("each part reads on, off, not set up or not known from the status and settings", () => {
  // Record
  assert.equal(partState("Record", baseStatus({ record: "ok" })), "on");
  assert.equal(partState("Record", baseStatus({ record: "problem" })), "off");
  assert.equal(partState("Record", {}), "not known");

  // Chat model
  assert.equal(partState("Chat model", baseStatus()), "not set up");
  assert.equal(partState("Chat model", baseStatus({ chatModel: { name: "local", reachable: true } })), "on");
  assert.equal(partState("Chat model", baseStatus({ chatModel: { name: "local", reachable: false } })), "off");
  assert.equal(partState("Chat model", baseStatus({ chatModel: { name: "local", reachable: null } })), "not known");

  // Workshop
  assert.equal(partState("Workshop", baseStatus()), "not set up");
  assert.equal(partState("Workshop", baseStatus({
    workshop: { configured: true, reachable: true, running: 0 },
  })), "on");
  assert.equal(partState("Workshop", baseStatus({
    workshop: { configured: true, reachable: false, running: 0 },
  })), "off");
  assert.equal(partState("Workshop", baseStatus({
    workshop: { configured: true, reachable: null, running: null },
  })), "not known");

  // Spend gateway: built and tested, not switched on yet.
  assert.equal(partState("Spend gateway", baseStatus()), "off");

  // Private link: settings say whether it is set up, status says whether it answers.
  assert.equal(partState("Private link", baseStatus(), settingsFromEnv({})), "not set up");
  assert.equal(partState("Private link", baseStatus(), settingsFromEnv({
    AGNTI_HELPER_URL: "https://helper.example/link",
  })), "not set up");
  const linkSettings = helperSettings();
  assert.equal(partState("Private link", baseStatus(), linkSettings), "off");
  assert.equal(partState("Private link", baseStatus({
    workshop: { configured: true, reachable: true, running: 0 },
  }), linkSettings), "on");
  assert.equal(partState("Private link", baseStatus({
    workshop: { configured: true, reachable: false, running: 0 },
  }), linkSettings), "off");
  assert.equal(partState("Private link", baseStatus({
    workshop: { configured: true, reachable: null, running: null },
  }), linkSettings), "not known");

  // Backups
  assert.equal(partState("Backups", baseStatus({ lastBackup: "2026-12-24T04:15:00.000Z" })), "on");
  assert.equal(partState("Backups", baseStatus({ lastBackup: null })), "not set up");
  assert.equal(partState("Backups", baseStatus({ lastBackup: "not a date" })), "not known");
  assert.equal(partState("Backups", {}), "not known");

  // Phone notices
  assert.equal(partState("Phone notices", baseStatus({ notices: { configured: true, devices: 2 } })), "on");
  assert.equal(partState("Phone notices", baseStatus({ notices: { configured: false, devices: 0 } })), "off");
  assert.equal(partState("Phone notices", {}), "not known");

  for (const role of PARTS.map((part) => part.role)) {
    for (const status of [baseStatus(), {}]) {
      assert.ok(STATES.includes(partState(role, status, settingsFromEnv({}))), role);
    }
  }
});

test("buildParts adds one state to every part and keeps only the five fields", () => {
  const status = baseStatus({
    chatModel: { name: "local-model", reachable: true },
    workshop: { configured: true, reachable: true, running: 1 },
    notices: { configured: true, devices: 1 },
    lastBackup: "2026-12-24T04:15:00.000Z",
  });
  const parts = buildParts(status, helperSettings());
  assert.equal(parts.length, PARTS.length);
  for (const [index, part] of parts.entries()) {
    assert.deepEqual(Object.keys(part).sort(), ["adds", "builtOn", "does", "role", "state"]);
    assert.equal(part.role, PARTS[index].role);
    assert.equal(part.does, PARTS[index].does);
    assert.equal(part.builtOn, PARTS[index].builtOn);
    assert.equal(part.adds, PARTS[index].adds);
    assert.ok(STATES.includes(part.state));
  }
  assert.deepEqual(parts.map((part) => [part.role, part.state]), [
    ["Record", "on"],
    ["Chat model", "on"],
    ["Workshop", "on"],
    ["Spend gateway", "off"],
    ["Private link", "on"],
    ["Backups", "on"],
    ["Phone notices", "on"],
  ]);
});

test("GET /api/system carries the seven parts beside the status and settings", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("route");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const response = await fetch(`${server.url}/api/system`, { headers: { cookie } });
    assert.equal(response.status, 200);
    const reply = await response.json() as {
      status: unknown;
      settings: unknown[];
      parts: Array<Record<string, unknown>>;
    };
    assert.deepEqual(Object.keys(reply).sort(), ["parts", "settings", "status"]);
    assert.equal(reply.parts.length, 7);
    for (const part of reply.parts) {
      assert.deepEqual(Object.keys(part).sort(), ["adds", "builtOn", "does", "role", "state"]);
      assert.equal(typeof part.role, "string");
      assert.equal(typeof part.does, "string");
      assert.equal(typeof part.builtOn, "string");
      assert.equal(typeof part.adds, "string");
      assert.ok(STATES.includes(part.state as PartState), String(part.role));
    }
    const states = new Map(reply.parts.map((part) => [part.role, part.state]));
    assert.equal(states.get("Record"), "on");
    assert.equal(states.get("Chat model"), "not set up");
    assert.equal(states.get("Workshop"), "not set up");
    assert.equal(states.get("Spend gateway"), "off");
    assert.equal(states.get("Private link"), "not set up");
    assert.equal(states.get("Backups"), "not set up");
    assert.equal(states.get("Phone notices"), "off");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
