// T53-13: the factory watch between readings, and its notices on a phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFactoryWatch } from "../src/factory/watch-run.ts";
import type { WatchGate } from "../src/factory/watch-run.ts";
import type { FactoryBody, FactoryStatus } from "../src/factory/status.ts";
import { noticeDecision } from "../src/notify/notice-rules.ts";
import { pushNotice } from "../src/notify/push.ts";
import { settingByName } from "../src/settings/registry.ts";
import { startServer } from "../src/index.ts";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: "2026-12-24T10:00:00Z",
    loop: "running",
    today: { passed: 2, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function needs(count: number): FactoryStatus["needsYou"] {
  return Array.from({ length: count }, (_, i) => ({
    task: `T90-0${i + 1}-made-up-name`,
    reason: "failed-every-try" as const,
    at: "2026-12-24T09:00:00Z",
  }));
}

function watch(first: FactoryBody) {
  const box: { body: FactoryBody; gate: WatchGate; sent: string[]; fail: boolean } = {
    body: first,
    gate: "send",
    sent: [],
    fail: false,
  };
  const made = createFactoryWatch({
    read: () => box.body,
    gate: () => box.gate,
    send: (kind) => {
      if (box.fail) throw new Error("push failed");
      box.sent.push(kind);
    },
  });
  return { box, made };
}

const on = (s: FactoryStatus): FactoryBody => ({ on: true, status: s });

test("the first reading is the starting point: nothing is sent, whatever it shows", () => {
  const { box, made } = watch(on(status({ idleSince: "2026-12-24T09:30:00Z", needsYou: needs(3) })));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.sent, []);
  assert.deepEqual(made.lastTold(), { idleSince: "2026-12-24T09:30:00Z", needs: 3 });
});

test("running out of work is told once", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.body = on(status({ idleSince: "2026-12-24T11:00:00Z" }));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.sent, ["factory-idle"]);
});

test("a task that needs a person is told when the count rises, not when it falls", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.body = on(status({ needsYou: needs(2) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  box.body = on(status({ needsYou: needs(1) }));
  assert.deepEqual(made.tick(), []);
  box.body = on(status({ needsYou: needs(2) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.equal(box.sent.length, 2);
});

test("in quiet hours a notice waits and is sent once they end", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.gate = "wait";
  box.body = on(status({ idleSince: "2026-12-24T02:00:00Z", needsYou: needs(1) }));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  box.gate = "send";
  assert.deepEqual(made.tick(), ["factory-idle", "factory-needs-you"]);
  assert.deepEqual(made.tick(), []);
});

test("a notice that waited is not sent if its cause has gone", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.gate = "wait";
  box.body = on(status({ idleSince: "2026-12-24T02:00:00Z" }));
  made.tick();
  box.body = on(status());
  box.gate = "send";
  assert.deepEqual(made.tick(), []);
});

test("switched off: nothing is sent, and nothing is saved up for later", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.gate = "drop";
  box.body = on(status({ idleSince: "2026-12-24T11:00:00Z", needsYou: needs(2) }));
  assert.deepEqual(made.tick(), []);
  box.gate = "send";
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.sent, []);
});

test("no status, a bad file or a read that throws changes nothing", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  const before = made.lastTold();
  box.body = { on: false };
  assert.deepEqual(made.tick(), []);
  box.body = { on: true, problem: "not readable" };
  assert.deepEqual(made.tick(), []);
  const broken = createFactoryWatch({
    read: () => { throw new Error("gone"); },
    gate: () => "send",
    send: () => {},
  });
  assert.deepEqual(broken.tick(), []);
  assert.deepEqual(made.lastTold(), before);
});

test("a push that fails never stops the watch", () => {
  const { box, made } = watch(on(status()));
  made.tick();
  box.fail = true;
  box.body = on(status({ idleSince: "2026-12-24T11:00:00Z" }));
  assert.deepEqual(made.tick(), []);
  box.fail = false;
  box.body = on(status({ idleSince: "2026-12-24T11:00:00Z", needsYou: needs(1) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
});

test("the setting exists, is on by default and can be changed in the app", () => {
  const setting = settingByName("AGNTI_NOTICE_FACTORY");
  assert.ok(setting);
  assert.equal(setting.type, "boolean");
  assert.equal(setting.default, "true");
  assert.equal(setting.editable, true);
  assert.equal(setting.group, "notices");
});

test("both factory notices obey the one switch and quiet hours", () => {
  const noon = new Date(2026, 11, 24, 12, 0, 0);
  const night = new Date(2026, 11, 24, 23, 30, 0);
  for (const kind of ["factory-idle", "factory-needs-you"] as const) {
    assert.deepEqual(noticeDecision(kind, noon, { env: {} }), { action: "send" });
    assert.deepEqual(
      noticeDecision(kind, noon, { env: { AGNTI_NOTICE_FACTORY: "false" } }),
      { action: "skip", reason: "off" },
    );
    assert.deepEqual(
      noticeDecision(kind, night, { env: { AGNTI_NOTICE_QUIET_HOURS: "22:00-07:00" } }),
      { action: "skip", reason: "quiet-hours" },
    );
  }
});

test("a factory notice on a phone is a fixed title and nothing about any task", async () => {
  const seen: { url: string; title: string; body: string; click: string | undefined }[] = [];
  const fakeFetch = (async (url: unknown, init?: { headers?: Record<string, string>; body?: unknown }) => {
    seen.push({
      url: String(url),
      title: init?.headers?.Title ?? "",
      body: String(init?.body ?? ""),
      click: init?.headers?.Click,
    });
    return { ok: true } as Response;
  }) as typeof fetch;
  const target = { url: "https://push.example/" + "t".repeat(12) };
  const options = { env: {}, now: new Date(2026, 11, 24, 12, 0, 0) };
  assert.equal(await pushNotice(target, "factory-idle", fakeFetch, options), true);
  assert.equal(await pushNotice(target, "factory-needs-you", fakeFetch, options), true);
  assert.deepEqual(seen.map((s) => s.title), ["The factory has run out of work", "The factory needs you"]);
  for (const s of seen) {
    assert.equal(s.body, "Open AGNTI to see it.");
    assert.equal(s.click, undefined);
    assert.doesNotMatch(s.title + s.body, /T\d\d-|\d/);
  }
});

test("the server reads the factory file and sends the notice through its own push", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-watch-"));
  const file = join(dir, "factory.json");
  const sent: string[] = [];
  const opens: (string | undefined)[] = [];
  writeFileSync(file, JSON.stringify(status()));
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      factoryFile: file,
      factoryWatchEveryMs: 3_600_000,
      now: () => "2031-03-04T12:00:00.000Z",
      push: { send: (what, open) => { sent.push(what); opens.push(open); } },
    });
    assert.deepEqual(server.factoryTick(), []);
    writeFileSync(file, JSON.stringify(status({ idleSince: "2026-12-24T11:00:00Z", needsYou: needs(2) })));
    assert.deepEqual(server.factoryTick(), ["factory-idle", "factory-needs-you"]);
    assert.deepEqual(server.factoryTick(), []);
    assert.deepEqual(sent, ["factory-idle", "factory-needs-you"]);
    assert.deepEqual(opens, ["/factory", "/factory"]);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a factory notice may open the Factory's own address and nothing near it", async () => {
  const clicks: (string | undefined)[] = [];
  const fakeFetch = (async (_url: unknown, init?: { headers?: Record<string, string> }) => {
    clicks.push(init?.headers?.Click);
    return { ok: true } as Response;
  }) as typeof fetch;
  const target = { url: "https://push.example/" + "t".repeat(12) };
  const at = { env: {}, now: new Date(2026, 11, 24, 12, 0, 0) };
  for (const open of ["/factory", "/factory/", "/factory?task=T90-01", "/factoryx", "//factory", "/Factory", " /factory"]) {
    assert.equal(await pushNotice(target, "factory-idle", fakeFetch, { ...at, open }), true);
  }
  assert.deepEqual(clicks, ["/factory", undefined, undefined, undefined, undefined, undefined, undefined]);
});

test("with no factory file, or no push set up, the watch is off", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-watch-off-"));
  const sent: string[] = [];
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      push: { send: (what) => { sent.push(what); } },
    });
    assert.deepEqual(server.factoryTick(), []);
    assert.deepEqual(sent, []);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
