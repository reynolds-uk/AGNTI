// T80-01: every factory is watched, and a phone notice still names a kind and nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFactoriesWatch } from "../src/factory/watch-all.ts";
import type { WatchGate } from "../src/factory/watch-run.ts";
import type { FactoryBody, FactoryStatus } from "../src/factory/status.ts";
import { startServer } from "../src/index.ts";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: "2026-12-27T10:00:00Z",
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
    at: "2026-12-27T09:00:00Z",
  }));
}

const on = (s: FactoryStatus): FactoryBody => ({ on: true, status: s });
const IDLE = { idleSince: "2026-12-27T11:00:00Z" };

function many(first: Record<string, FactoryBody>) {
  const box: {
    bodies: Record<string, FactoryBody | "throws">;
    gate: WatchGate;
    calls: unknown[][];
    listFails: boolean;
  } = { bodies: { ...first }, gate: "send", calls: [], listFails: false };
  const made = createFactoriesWatch({
    list: () => {
      if (box.listFails) throw new Error("the folder cannot be read");
      return Object.keys(box.bodies).map((name) => ({
        name,
        read: () => {
          const body = box.bodies[name];
          if (body === "throws") throw new Error("this file cannot be read");
          return body;
        },
      }));
    },
    gate: () => box.gate,
    send: (...args: unknown[]) => { box.calls.push(args); },
  });
  const sent = () => box.calls.map((args) => args[0]);
  return { box, made, sent };
}

test("the first reading of every factory is a starting point: nothing is sent", () => {
  const { made, sent } = many({
    factory: on(status({ ...IDLE, needsYou: needs(2) })),
    "desk-two": on(status()),
  });
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(sent(), []);
  assert.deepEqual(made.watched(), ["factory", "desk-two"]);
});

test("news from the second factory is told, though the first has none", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(1) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(sent(), ["factory-idle", "factory-needs-you"]);
});

test("the same news from two factories in one reading makes one notice, and neither repeats it", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()), "cloud-runner": on(status()) });
  made.tick();
  box.bodies.factory = on(status(IDLE));
  box.bodies["desk-two"] = on(status(IDLE));
  box.bodies["cloud-runner"] = on(status({ needsYou: needs(1) }));
  assert.deepEqual(made.tick().sort(), ["factory-idle", "factory-needs-you"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(sent().sort(), ["factory-idle", "factory-needs-you"]);
});

test("a notice is given its kind and nothing else: never a factory's name, a task or a count", () => {
  const { box, made } = many({ factory: on(status()), "garden-room": on(status()) });
  made.tick();
  box.bodies["garden-room"] = on(status({ ...IDLE, needsYou: needs(3) }));
  made.tick();
  assert.equal(box.calls.length, 2);
  for (const args of box.calls) {
    assert.equal(args.length, 1);
    assert.match(String(args[0]), /^factory-(idle|needs-you)$/);
    assert.doesNotMatch(JSON.stringify(args), /garden-room|T90-|made-up|\d/);
  }
});

test("a factory added later starts from what it shows, and is told about after that", () => {
  const { box, made, sent } = many({ factory: on(status()) });
  made.tick();
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(2) }));
  assert.deepEqual(made.tick(), [], "its first reading is not news");
  assert.deepEqual(made.watched(), ["factory", "desk-two"]);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(3) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(sent(), ["factory-needs-you"]);
});

test("a factory that goes away is forgotten, and coming back is a starting point again", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  const kept = box.bodies["desk-two"];
  delete box.bodies["desk-two"];
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.watched(), ["factory"]);
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(1) }));
  assert.deepEqual(made.tick(), [], "old news is not repeated when it returns");
  assert.notEqual(kept, undefined);
  assert.deepEqual(sent(), []);
});

test("in quiet hours every factory waits, and afterwards the same news is told once", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.gate = "wait";
  box.bodies.factory = on(status(IDLE));
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  box.gate = "send";
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(sent(), ["factory-idle"]);
});

test("switched off, nothing is sent and nothing is kept for later", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.gate = "drop";
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), []);
  box.gate = "send";
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(sent(), []);
});

test("one factory that cannot be read does not stop the others, and a list that cannot be read stops nothing for good", () => {
  const { box, made, sent } = many({ factory: on(status()), "desk-two": on(status()) });
  made.tick();
  box.bodies.factory = "throws";
  box.bodies["desk-two"] = on(status(IDLE));
  assert.deepEqual(made.tick(), ["factory-idle"]);
  box.listFails = true;
  assert.deepEqual(made.tick(), []);
  box.listFails = false;
  box.bodies["desk-two"] = on(status({ ...IDLE, needsYou: needs(1) }));
  assert.deepEqual(made.tick(), ["factory-needs-you"]);
  assert.deepEqual(sent(), ["factory-idle", "factory-needs-you"]);
});

test("the server watches the first factory and every factory in the factories folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-watch-all-"));
  const first = join(dir, "factory.json");
  const root = join(dir, "factories");
  const second = join(root, "desk-two");
  mkdirSync(second, { recursive: true });
  writeFileSync(first, JSON.stringify(status()));
  writeFileSync(join(second, "factory-status.json"), JSON.stringify(status()));
  const sent: string[] = [];
  const opens: (string | undefined)[] = [];
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      factoryFile: first,
      factories: root,
      factoryWatchEveryMs: 3_600_000,
      now: () => "2031-03-04T12:00:00.000Z",
      push: { send: (what, open) => { sent.push(what); opens.push(open); } },
    });
    assert.deepEqual(server.factoryTick(), []);

    // News from the second factory only.
    writeFileSync(join(second, "factory-status.json"), JSON.stringify(status({ ...IDLE, needsYou: needs(2) })));
    assert.deepEqual(server.factoryTick().sort(), ["factory-idle", "factory-needs-you"]);
    assert.deepEqual(server.factoryTick(), []);

    // A third factory appears while the server runs: watched from its next reading on.
    const third = join(root, "cloud-runner");
    mkdirSync(join(dir, "making"), { recursive: true });
    writeFileSync(join(dir, "making", "factory-status.json"), JSON.stringify(status()));
    renameSync(join(dir, "making"), third);
    assert.deepEqual(server.factoryTick(), []);
    writeFileSync(join(third, "factory-status.json"), JSON.stringify(status({ needsYou: needs(1) })));
    assert.deepEqual(server.factoryTick(), ["factory-needs-you"]);

    assert.deepEqual(sent.slice().sort(), ["factory-idle", "factory-needs-you", "factory-needs-you"]);
    assert.deepEqual([...new Set(opens)], ["/factory"]);
    assert.doesNotMatch(JSON.stringify([sent, opens]), /desk-two|cloud-runner/);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with only a factories folder and no first factory, its factories are still watched", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-watch-only-"));
  const root = join(dir, "factories");
  const one = join(root, "desk-two");
  mkdirSync(one, { recursive: true });
  writeFileSync(join(one, "factory-status.json"), JSON.stringify(status()));
  const sent: string[] = [];
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      factories: root,
      factoryWatchEveryMs: 3_600_000,
      now: () => "2031-03-04T12:00:00.000Z",
      push: { send: (what) => { sent.push(what); } },
    });
    assert.deepEqual(server.factoryTick(), []);
    writeFileSync(join(one, "factory-status.json"), JSON.stringify(status(IDLE)));
    assert.deepEqual(server.factoryTick(), ["factory-idle"]);
    assert.deepEqual(sent, ["factory-idle"]);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
