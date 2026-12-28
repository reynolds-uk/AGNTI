import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/system-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getSystem } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { clock, recentDay } from "../src/dates.ts";
import {
  SYSTEM_ERROR_TITLE,
  SYSTEM_LOADING_LABEL,
  SYSTEM_OFFLINE_BODY,
  SYSTEM_OFFLINE_TITLE,
  SYSTEM_OFFLINE_WHY,
  isSetting,
  isSystemReply,
  systemSurface,
} from "../src/system-model.ts";
import type { SystemReply, SystemSurfaceState } from "../src/system-model.ts";
import { systemHub } from "../src/system-hub-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const EXPECTED: Record<string, SystemSurfaceState["kind"]> = {
  Loading: "loading",
  "All well": "ready",
  "Two problems": "ready",
  "Checklist half done": "ready",
  "Editing a number": "ready",
  "Value out of range": "ready",
  Saving: "ready",
  Saved: "ready",
  "Refused by the server": "ready",
  "No workers connected": "ready",
  "Workshop not set up": "ready",
  "Chat model unreachable": "ready",
  "Record problem": "ready",
  "Overview, needs a look": "ready",
  "Set-up checklist": "ready",
  Settings: "ready",
  Status: "ready",
  Workers: "ready",
  "How this is put together": "ready",
  Error: "error",
  Offline: "offline",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing system gallery state: ${name}`);
  return found;
}

function standIn(replies: GalleryState["replies"]): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

interface Read {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: SystemReply | null;
  pending: boolean;
}

async function read(state: GalleryState): Promise<Read> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const only = replies["GET /api/system"];
  if (only && "wait" in only) {
    assert.equal(
      await outcome(getSystem(standIn(replies))),
      "pending",
      `${state.state}: expected a pending call`,
    );
    return { online, loading: true, error: null, reply: null, pending: true };
  }
  try {
    const reply = await getSystem(standIn(replies));
    return { online, loading: false, error: null, reply, pending: false };
  } catch (error) {
    return {
      online,
      loading: false,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
      reply: null,
      pending: false,
    };
  }
}

async function surfaceFor(state: GalleryState): Promise<SystemSurfaceState> {
  const loaded = await read(state);
  return systemSurface({
    online: loaded.online,
    loading: loaded.loading,
    error: loaded.error,
    reply: loaded.reply,
    now: new Date(),
  });
}

test("the System gallery lists every named state with plain notes and a GET reply", () => {
  assert.deepEqual(states.map((item) => item.state), Object.keys(EXPECTED));
  assert.equal(states.every((item) => item.surface === "System"), true);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.ok("GET /api/system" in state.replies, state.state);
    for (const key of Object.keys(state.replies)) {
      assert.match(key, /^(?:GET \/api\/system|(?:PUT|DELETE) \/api\/system\/settings\/[A-Za-z0-9_]+)$/, state.state);
    }
  }
});

test("every made-up reply that succeeds passes the strict shape check", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      if (key.startsWith("GET ")) {
        assert.equal(isSystemReply(reply.body), true, state.state);
        const body = reply.body as SystemReply;
        assert.equal(Object.keys(body).sort().join(","), "parts,settings,status", state.state);
        assert.equal(body.parts.length, 7, state.state);
        for (const setting of body.settings) {
          assert.equal(setting.secret ? setting.value === null : true, true, setting.name);
        }
      } else {
        assert.equal(isSetting(reply.body), true, `${state.state}: ${key}`);
        const setting = reply.body as { secret: boolean; value: string | null };
        assert.equal(setting.secret ? setting.value === null : true, true, `${state.state}: ${key}`);
      }
    }
  }
});

test("the loading reply leaves the reader pending and reaches the loading state", async () => {
  const state = stateNamed("Loading");
  const loaded = await read(state);
  assert.equal(loaded.loading, true);
  assert.equal(loaded.reply, null);
  assert.equal(loaded.error, null);
  assert.equal(loaded.pending, true);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, SYSTEM_LOADING_LABEL);
});

test("all well reaches ready with every status row and the grouped settings", async () => {
  const state = stateNamed("All well");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");

  const rows = new Map(surface.view.rows.map((row) => [row.key, row]));
  assert.equal(rows.get("record")?.value, "sound");
  assert.equal(rows.get("record")?.tone, "good");
  assert.equal(rows.get("chat-model")?.value, "qwen-local answering");
  assert.equal(rows.get("chat-model")?.tone, "good");
  assert.equal(rows.get("workshop")?.tone, "good");
  assert.equal(rows.get("notices")?.value, "2 devices");
  assert.equal(rows.get("factory")?.value, "on");
  assert.deepEqual(
    surface.view.workers.map((worker) => [worker.name, worker.value, worker.tone]),
    [["research-1", "reachable", "good"], ["build-2", "reachable", "good"]],
  );

  const status = (state.replies["GET /api/system"] as { body: { status: { lastBackup: string } } }).body.status;
  const backupDate = new Date(Date.parse(status.lastBackup));
  assert.equal(
    rows.get("last-backup")?.value,
    `${recentDay(backupDate, new Date())} at ${clock(backupDate)}`,
  );
  assert.equal(rows.get("last-backup")?.tone, "good");

  assert.deepEqual(
    surface.view.groups.map((group) => group.group),
    ["record", "chat", "jobs", "workshop", "notices", "sign-in", "limits", "other"],
  );
  const workshop = surface.view.groups.find((group) => group.group === "workshop");
  const secret = workshop?.settings.find((entry) => entry.name === "AGNTI_HELPER_TOKEN_PATH");
  assert.equal(secret?.value, "kept secret: set");
  assert.equal(secret?.livesInWords, "in the configuration file");
});

test("the two-problem reply sums the machine up in one sentence", async () => {
  const surface = await surfaceFor(stateNamed("Two problems"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.equal(
    surface.view.summary.sentence,
    "Two things need a look: the chat model is not reachable; no backup yet.",
  );
  assert.equal(surface.view.summary.needsLook, 2);
});

test("the half-done checklist shows three done, two not done and one not known", async () => {
  const surface = await surfaceFor(stateNamed("Checklist half done"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const states = surface.view.checklist.map((item) => item.state);
  assert.equal(states.filter((state) => state === "done").length, 3);
  assert.equal(states.filter((state) => state === "todo").length, 2);
  assert.equal(states.filter((state) => state === "unknown").length, 1);
  const passkey = surface.view.checklist.find((item) => item.key === "passkey");
  assert.equal(passkey?.stateWords, "Not known");
});

test("the no-workers reply reaches ready with the empty workers line", async () => {
  const surface = await surfaceFor(stateNamed("No workers connected"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.deepEqual(surface.view.workers, []);
});

test("the Workshop not set up reply reaches ready with the workshop off", async () => {
  const surface = await surfaceFor(stateNamed("Workshop not set up"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const rows = new Map(surface.view.rows.map((row) => [row.key, row]));
  assert.equal(rows.get("workshop")?.value, "not set up");
  assert.equal(rows.get("workshop")?.tone, "off");
  assert.equal(rows.get("notices")?.value, "off");
  assert.equal(rows.get("factory")?.value, "not set up");

  const workshop = surface.view.groups.find((group) => group.group === "workshop");
  const secret = workshop?.settings.find((entry) => entry.name === "AGNTI_HELPER_TOKEN_PATH");
  assert.equal(secret?.value, "kept secret: not set");
});

test("the chat model unreachable reply reaches ready with the chat row asking for attention", async () => {
  const surface = await surfaceFor(stateNamed("Chat model unreachable"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const row = surface.view.rows.find((item) => item.key === "chat-model");
  assert.equal(row?.value, "not reachable");
  assert.equal(row?.tone, "attention");
});

test("the record problem reply reaches ready with the reason in the record row", async () => {
  const surface = await surfaceFor(stateNamed("Record problem"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const row = surface.view.rows.find((item) => item.key === "record");
  assert.equal(row?.value, "has a problem");
  assert.equal(row?.tone, "attention");
  assert.equal(row?.detail, "The record's tables are missing.");
});

test("the error reply reaches the error state with the server's plain words", async () => {
  const state = stateNamed("Error");
  const loaded = await read(state);
  assert.equal(loaded.reply, null);
  assert.equal(loaded.error, "The system status could not be loaded.");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, SYSTEM_ERROR_TITLE);
  assert.equal(surface.reason, "The system status could not be loaded.");
});

test("the offline reply fails the reader and reaches the offline state", async () => {
  const state = stateNamed("Offline");
  const only: Reply | undefined = state.replies["GET /api/system"];
  if (!only) throw new Error("expected a reply");
  assert.equal("fail" in only, true);
  await assert.rejects(getSystem(standIn(state.replies)), TypeError);

  const loaded = await read(state);
  assert.equal(loaded.online, false);
  assert.equal(loaded.reply, null);
  assert.equal(loaded.pending, false);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, SYSTEM_OFFLINE_TITLE);
  assert.equal(surface.body, SYSTEM_OFFLINE_BODY);
  assert.equal(surface.why, SYSTEM_OFFLINE_WHY);
});

test("every state through the model ends at the kind its name says", async () => {
  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED[state.state], state.state);
  }
});

test("the overview needs-a-look state shows a chat model and a worker to look at with two steps left", async () => {
  const state = stateNamed("Overview, needs a look");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const chat = surface.view.rows.find((row) => row.key === "chat-model");
  assert.equal(chat?.value, "not reachable");
  assert.equal(chat?.tone, "attention");
  assert.deepEqual(
    surface.view.workers.map((worker) => [worker.name, worker.tone]),
    [["research-1", "good"], ["build-2", "attention"]],
  );
  const checklist = surface.view.checklist;
  assert.deepEqual(
    checklist.filter((step) => step.state === "todo").map((step) => step.key),
    ["chat", "notices"],
  );
  const hub = systemHub(surface.view);
  assert.equal(hub.needs.some((need) => need.title === "Chat model"), false);
  assert.equal(hub.needs.some((need) => need.title === "build-2"), true);
  assert.equal(hub.doors[0].key, "setup");
});

test("each detail state passes its own section and has the reply its page needs", async () => {
  const details: Record<string, string> = {
    "Set-up checklist": "setup",
    Settings: "settings",
    Status: "health",
    Workers: "workers",
    "How this is put together": "parts",
  };
  const seen = new Set<string>();
  for (const [name, section] of Object.entries(details)) {
    const state = stateNamed(name);
    assert.equal(state.section, section, name);
    assert.equal(seen.has(state.section ?? ""), false, `${name}: repeated section`);
    seen.add(state.section ?? "");
    assert.ok("GET /api/system" in state.replies, name);
    const reply = state.replies["GET /api/system"];
    assert.ok(reply && !("fail" in reply) && !("wait" in reply) && reply.status < 400, name);
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, "ready", name);
  }
  assert.equal(seen.size, Object.keys(details).length);
});

test("the workers detail state has two workers and one not reachable", async () => {
  const state = stateNamed("Workers");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.deepEqual(
    surface.view.workers.map((worker) => [worker.name, worker.value, worker.tone]),
    [
      ["research-1", "reachable", "good"],
      ["build-2", "not reachable", "attention"],
    ],
  );
});
