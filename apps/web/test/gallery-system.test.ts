import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allStates as states, appsStates, searchQueries } from "../src/gallery/system-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getMcpStatus, getSystem } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { mcpStatusView, parseMcpStatus } from "../src/system-apps-model.ts";
import { clock, recentDay } from "../src/dates.ts";
import {
  SYSTEM_EMPTY_SEARCH,
  SYSTEM_ERROR_TITLE,
  SYSTEM_LOADING_LABEL,
  SYSTEM_OFFLINE_BODY,
  SYSTEM_OFFLINE_TITLE,
  SYSTEM_OFFLINE_WHY,
  changeSettingEdit,
  filterSystemGroups,
  isSetting,
  isSystemReply,
  refusedSettingEdit,
  restingSettingEdit,
  savedSettingEdit,
  settingSaveStart,
  startSettingEdit,
  systemSurface,
} from "../src/system-model.ts";
import type {
  Setting,
  SettingEditState,
  SystemReply,
  SystemSurfaceState,
} from "../src/system-model.ts";
import {
  SETTING_FILE_RESTART_NOTE,
  settingRowLines,
} from "../src/system-settings-model.ts";
import { systemHub } from "../src/system-hub-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const NOW = new Date("2026-12-20T10:00:00.000Z");
const EDIT_SETTING = "AGNTI_CONTEXT_WORDS";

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
  "One worker": "ready",
  "Many workers": "ready",
  "Long names": "ready",
  "Workshop not set up": "ready",
  "Chat model unreachable": "ready",
  "No chat model": "ready",
  "Not checked yet": "ready",
  "Record problem": "ready",
  "Overview, needs a look": "ready",
  "Many things to look at": "ready",
  "Large numbers": "ready",
  "Set-up checklist": "ready",
  Settings: "ready",
  "Nothing found": "ready",
  Status: "ready",
  Workers: "ready",
  "How this is put together": "ready",
  "Other AI apps, off": "ready",
  "Other AI apps, off: no key file": "ready",
  "Other AI apps, off: a long reason": "ready",
  "Other AI apps, on": "ready",
  "Other AI apps, on, nothing read yet": "ready",
  "Other AI apps, large counts": "ready",
  "Other AI apps, could not load": "ready",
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
    now: NOW,
  });
}

function previewFor(
  state: GalleryState,
): { name: string; state: SettingEditState; howOpen?: boolean } | undefined {
  const get = state.replies["GET /api/system"];
  if (!get || "wait" in get || "fail" in get || get.status >= 400) return undefined;
  const body = get.body as SystemReply;
  const named = state.settingName === undefined
    ? undefined
    : body.settings.find((setting) => setting.name === state.settingName);
  if (state.state === "Settings") {
    const fileSetting = named?.livesIn === "file"
      ? named
      : body.settings.find((setting) => setting.livesIn === "file");
    if (fileSetting) {
      return { name: fileSetting.name, state: restingSettingEdit(fileSetting), howOpen: true };
    }
  }
  const source = named
    ?? body.settings.find((setting) => setting.editable && setting.type === "number")
    ?? body.settings.find((setting) => setting.editable);
  if (!source) return undefined;
  const putKey = Object.keys(state.replies)
    .find((key) => key.startsWith("PUT /api/system/settings/"));
  const put = putKey ? state.replies[putKey] : undefined;
  const draft = (value: string) => changeSettingEdit(startSettingEdit(source), value);

  if (state.state === "Editing a number") {
    return { name: source.name, state: startSettingEdit(source) };
  }
  if (state.state === "Value out of range") {
    const out = source.max !== null ? String(source.max + 1) : "99999";
    return { name: source.name, state: draft(out) };
  }
  if (state.state === "Saving") {
    const started = settingSaveStart(draft("1200"));
    if (started) return { name: source.name, state: started };
  }
  if (state.state === "Saved") {
    const started = settingSaveStart(draft("1200"));
    if (started && put && !("wait" in put) && !("fail" in put) && put.status < 400) {
      return { name: source.name, state: savedSettingEdit(started, put.body as Setting) };
    }
  }
  if (state.state === "Refused by the server") {
    const started = settingSaveStart(draft("1200"));
    if (started) {
      const reason = put && !("wait" in put) && !("fail" in put)
        ? (put.body as { error?: string }).error ?? ""
        : "";
      return { name: source.name, state: refusedSettingEdit(started, reason) };
    }
  }
  return undefined;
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
      assert.match(
        key,
        /^(?:GET \/api\/system|GET \/api\/mcp\/status|(?:PUT|DELETE) \/api\/system\/settings\/[A-Za-z0-9_]+)$/,
        state.state,
      );
    }
  }
});

test("every made-up reply that succeeds passes the strict shape check", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      if (key === "GET /api/mcp/status") {
        assert.notEqual(parseMcpStatus(reply.body), null, state.state);
        assert.equal(Object.keys(reply.body as object).sort().join(","),
          "lastReadAt,offers,on,path,readsToday,reason", state.state);
        continue;
      }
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
  assert.equal(rows.get("record")?.value, "in order");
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
    `${recentDay(backupDate, NOW)} at ${clock(backupDate)}`,
  );
  assert.equal(rows.get("last-backup")?.tone, "good");

  assert.deepEqual(
    surface.view.groups.map((group) => group.group),
    ["record", "chat", "jobs", "workshop", "notices", "sign-in", "limits", "other"],
  );
  const workshop = surface.view.groups.find((group) => group.group === "workshop");
  const secret = workshop?.settings.find((entry) => entry.name === "AGNTI_HELPER_TOKEN_PATH");
  assert.equal(secret?.value, "kept secret: set");
  assert.equal(settingRowLines(secret!.setting).note, SETTING_FILE_RESTART_NOTE);
  assert.equal(
    settingRowLines(secret!.setting).note,
    "Set in the configuration file. Restart to apply.",
  );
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
  const state = stateNamed("No workers connected");
  assert.equal(state.section, "workers");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.deepEqual(surface.view.workers, []);
  const workshop = surface.view.rows.find((row) => row.key === "workshop");
  assert.equal(workshop?.value, "on, nothing running");
});

test("the Workshop not set up reply reaches ready with the workshop off", async () => {
  const surface = await surfaceFor(stateNamed("Workshop not set up"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const rows = new Map(surface.view.rows.map((row) => [row.key, row]));
  assert.equal(rows.get("workshop")?.value, "not set up");
  assert.equal(rows.get("workshop")?.tone, "off");
  assert.equal(rows.get("notices")?.value, "off");
  assert.equal(rows.has("factory"), false, "a factory is only listed for those who have one");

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

test("the no-chat-model reply says not set and asks for one in the checklist", async () => {
  const surface = await surfaceFor(stateNamed("No chat model"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const row = surface.view.rows.find((item) => item.key === "chat-model");
  assert.equal(row?.value, "not set");
  assert.equal(row?.tone, "off");
  const step = surface.view.checklist.find((item) => item.key === "chat");
  assert.equal(step?.state, "todo");
});

test("the not-checked reply shows unknown rows and checklist steps", async () => {
  const surface = await surfaceFor(stateNamed("Not checked yet"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const rows = new Map(surface.view.rows.map((row) => [row.key, row]));
  assert.equal(rows.get("chat-model")?.tone, "unknown");
  assert.equal(rows.get("workshop")?.value, "not checked");
  assert.equal(rows.get("workshop")?.tone, "unknown");
  assert.equal(surface.view.workers[0]?.value, "not checked");
  assert.equal(surface.view.workers[0]?.tone, "unknown");
  const unknown = surface.view.checklist.filter((item) => item.state === "unknown");
  assert.ok(unknown.some((item) => item.key === "chat"));
  assert.ok(unknown.some((item) => item.key === "worker"));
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
  assert.equal(hub.needs.some((need) => need.title === "Chat model"), true);
  assert.equal(hub.needs.some((need) => need.title === "build-2"), true);
  assert.equal(hub.doors[0].key, "setup");
});

test("the many-things-to-look-at state cuts the hub list at four and says one more", async () => {
  const surface = await surfaceFor(stateNamed("Many things to look at"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const hub = systemHub(surface.view);
  assert.equal(hub.needs.length, 4);
  assert.equal(hub.moreNeeds, 1);
  assert.equal(hub.sentence, "5 things need a look.");
});

test("the long-names state wraps a long worker name and kinds", async () => {
  const surface = await surfaceFor(stateNamed("Long names"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.ok(surface.view.workers.some((worker) => worker.name.length > 60));
  assert.ok(surface.view.workers.some((worker) => worker.kinds.join(", ").length > 40));
});

test("the large-numbers state shows very large notice and running counts", async () => {
  const surface = await surfaceFor(stateNamed("Large numbers"));
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const rows = new Map(surface.view.rows.map((row) => [row.key, row]));
  assert.equal(rows.get("notices")?.value, "1250 devices");
  assert.equal(rows.get("workshop")?.value, "on, 120 running");
});

test("the nothing-found state searches for words that match no setting", async () => {
  const state = stateNamed("Nothing found");
  assert.equal(state.section, "settings");
  const query = searchQueries[state.state] ?? "";
  assert.ok(query.trim().length > 0);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  assert.deepEqual(filterSystemGroups(surface.view.groups, query), []);
  assert.match(SYSTEM_EMPTY_SEARCH, /^No settings match/);
});

// Signed out and something waiting for a yes cannot happen on the System screen: signing out leaves for the Sign in surface, and System has no approvals.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", async () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);
  assert.equal(states.every((state) => state.surface === "System"), true);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "All well");

  for (const state of states) {
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const keys = Object.keys(state.replies).sort();
    if (state.state === "Saving" || state.state === "Saved" || state.state === "Refused by the server") {
      assert.deepEqual(
        keys,
        ["GET /api/system", `PUT /api/system/settings/${EDIT_SETTING}`].sort(),
        state.state,
      );
    } else if (state.section === "apps" || state.state === "All well") {
      assert.deepEqual(keys, ["GET /api/mcp/status", "GET /api/system"].sort(), state.state);
    } else {
      assert.deepEqual(keys, ["GET /api/system"], state.state);
    }
  }

  const kinds = new Set(Object.values(EXPECTED));
  for (const kind of ["loading", "error", "offline", "ready"]) {
    assert.ok(kinds.has(kind), kind);
  }

  const empty = await surfaceFor(stateNamed("No workers connected"));
  assert.equal(empty.kind, "ready");
  if (empty.kind === "ready") assert.equal(empty.view.workers.length, 0);
  assert.equal(stateNamed("No workers connected").section, "workers");

  const one = await surfaceFor(stateNamed("One worker"));
  assert.equal(one.kind, "ready");
  if (one.kind === "ready") assert.equal(one.view.workers.length, 1);
  assert.equal(stateNamed("One worker").section, "workers");

  const many = await surfaceFor(stateNamed("Many workers"));
  assert.equal(many.kind, "ready");
  if (many.kind === "ready") {
    assert.ok(many.view.workers.length >= 8, "many workers must be enough to scroll on a phone");
  }
  assert.equal(stateNamed("Many workers").section, "workers");

  const failure = await surfaceFor(stateNamed("Error"));
  assert.equal(failure.kind, "error");
  const systemSource = readFileSync(new URL("../src/system.tsx", import.meta.url), "utf8");
  assert.match(systemSource, /<ErrorState\b[\s\S]*?onRetry=\{onRetry\}/);

  for (const special of [
    "No chat model",
    "Not checked yet",
    "Long names",
    "Large numbers",
    "Nothing found",
    "Overview, needs a look",
    "Many things to look at",
    "Checklist half done",
    "Editing a number",
    "Value out of range",
    "Saving",
    "Saved",
    "Refused by the server",
    "Workshop not set up",
    "Chat model unreachable",
    "Record problem",
    "Set-up checklist",
    "Settings",
    "Status",
    "Workers",
    "How this is put together",
    "Other AI apps, off",
    "Other AI apps, off: no key file",
    "Other AI apps, off: a long reason",
    "Other AI apps, on",
    "Other AI apps, on, nothing read yet",
    "Other AI apps, large counts",
    "Other AI apps, could not load",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const pictures = states.map((state) => JSON.stringify({
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    section: state.section ?? null,
    settingName: state.settingName ?? null,
    query: searchQueries[state.state] ?? null,
    preview: previewFor(state) ?? null,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the notes are plain", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const checkIso = (value: unknown, label: string) => {
    assert.equal(typeof value, "string", label);
    assert.match(value as string, iso, label);
    const time = Date.parse(value as string);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, label);
  };

  for (const state of states) {
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const label = `${state.state}: ${key}`;
      if (key.startsWith("PUT ")) {
        assert.doesNotMatch(JSON.stringify(reply.body), /[$€]/, `${label}: money in pounds`);
        continue;
      }
      if (key === "GET /api/mcp/status") {
        const body = reply.body as { lastReadAt: string | null };
        if (body.lastReadAt !== null) checkIso(body.lastReadAt, `${label}: lastReadAt`);
        assert.doesNotMatch(JSON.stringify(body), /[$€]/, `${label}: money in pounds`);
        continue;
      }
      const body = reply.body as SystemReply;
      checkIso(body.status.startedAt, `${label}: startedAt`);
      if (body.status.lastBackup !== null) checkIso(body.status.lastBackup, `${label}: lastBackup`);
      for (const worker of body.status.workers) {
        if (worker.checkedAt !== null) checkIso(worker.checkedAt, `${label}: ${worker.name} checkedAt`);
      }
      for (const setting of body.settings) {
        assert.doesNotMatch(setting.name, /!/, label);
        assert.doesNotMatch(setting.what, /!/, label);
      }
      assert.doesNotMatch(JSON.stringify(body), /[$€]/, `${label}: money in pounds`);
    }
  }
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

test("the Other AI apps states open the apps page and their replies are read by the apps model", async () => {
  const expected = [
    {
      name: "Other AI apps, off",
      stateLine: "Off: switched off",
      doorLine: "Off",
      attention: false,
      offers: "Work projects only",
      reads: "No reads today",
      last: "Nothing has read it yet",
    },
    {
      name: "Other AI apps, off: no key file",
      stateLine: "Off: no key file is set",
      doorLine: "Off: no key file is set",
      attention: true,
      offers: "Work projects only",
      reads: "No reads today",
      last: "Nothing has read it yet",
    },
    {
      name: "Other AI apps, off: a long reason",
      stateLine: "Off: the key file must be readable only by its owner, with mode 600 or stricter",
      doorLine: "Off: the key file must be readable only by its owner, with mode 600 or stricter",
      attention: true,
      offers: "Work projects only",
      reads: "No reads today",
      last: "Nothing has read it yet",
    },
    {
      name: "Other AI apps, on",
      stateLine: "On",
      doorLine: "On · Work projects · 3 reads today",
      attention: false,
      offers: "Work projects only",
      reads: "3 reads today",
      last: "today",
    },
    {
      name: "Other AI apps, on, nothing read yet",
      stateLine: "On",
      doorLine: "On · All projects · No reads today",
      attention: false,
      offers: "All projects, and items in no project",
      reads: "No reads today",
      last: "Nothing has read it yet",
    },
    {
      name: "Other AI apps, large counts",
      stateLine: "On",
      doorLine: "On · Personal projects · 12480 reads today",
      attention: false,
      offers: "Personal projects only",
      reads: "12480 reads today",
      last: "today",
    },
  ];
  for (const item of expected) {
    const state = appsStates.find((entry) => entry.state === item.name);
    assert.ok(state, item.name);
    assert.equal(state.section, "apps", item.name);
    const reply = state.replies["GET /api/mcp/status"];
    assert.ok(reply && !("wait" in reply) && !("fail" in reply) && reply.status < 400, item.name);
    const loaded = await getMcpStatus(standIn(state.replies));
    assert.deepEqual(loaded, parseMcpStatus(reply.body), item.name);
    const view = mcpStatusView(loaded, NOW);
    assert.ok(view, item.name);
    assert.equal(view.stateLine, item.stateLine, item.name);
    assert.equal(view.doorLine, item.doorLine, item.name);
    assert.equal(view.attention, item.attention, item.name);
    assert.equal(view.offersWords, item.offers, item.name);
    assert.equal(view.readsTodayWords, item.reads, item.name);
    if (item.last === "today") {
      assert.ok(loaded.lastReadAt !== null, item.name);
      assert.equal(
        view.lastReadWords,
        `Last read today at ${clock(new Date(Date.parse(loaded.lastReadAt)))}`,
        item.name,
      );
    } else {
      assert.equal(view.lastReadWords, item.last, item.name);
    }
  }

  const longReason = stateNamed("Other AI apps, off: a long reason");
  const longView = mcpStatusView(
    (longReason.replies["GET /api/mcp/status"] as { body: unknown }).body,
    NOW,
  );
  assert.ok(longView && longView.stateLine.length > 60);
  assert.equal(longView.reason, "the key file must be readable only by its owner, with mode 600 or stricter");

  const failed = stateNamed("Other AI apps, could not load");
  assert.equal(failed.section, "apps");
  const failedReply = failed.replies["GET /api/mcp/status"];
  assert.ok(failedReply && !("wait" in failedReply) && !("fail" in failedReply) && failedReply.status >= 400);
  await assert.rejects(
    getMcpStatus(standIn(failed.replies)),
    /The other AI apps status could not be loaded\./,
  );
  assert.equal(mcpStatusView(failedReply.body, NOW), null);

  const noKey = stateNamed("Other AI apps, off: no key file");
  const surface = await surfaceFor(noKey);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const noKeyReply = noKey.replies["GET /api/mcp/status"];
  assert.ok(noKeyReply && !("wait" in noKeyReply) && !("fail" in noKeyReply));
  const noKeyDoor = systemHub(surface.view, noKeyReply.body, NOW).doors.find((door) => door.key === "apps");
  assert.equal(noKeyDoor?.line, "Off: no key file is set");
  assert.equal(noKeyDoor?.attention, true);
});

test("the All well overview shows the last door with its Other AI apps line", async () => {
  const state = stateNamed("All well");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "ready");
  if (surface.kind !== "ready") throw new Error("expected ready");
  const reply = state.replies["GET /api/mcp/status"];
  assert.ok(reply && !("wait" in reply) && !("fail" in reply) && reply.status < 400);
  const hub = systemHub(surface.view, reply.body, NOW);
  assert.equal(hub.doors.length, 9);
  assert.equal(hub.doors[8]?.key, "apps");
  const apps = hub.doors.find((door) => door.key === "apps");
  assert.equal(apps?.title, "Other AI apps");
  assert.equal(apps?.line, "On · Work projects · 3 reads today");
  assert.equal(apps?.attention, false);
});

test("the Settings gallery state opens how to change one configuration-file setting", () => {
  const state = stateNamed("Settings");
  const preview = previewFor(state);
  assert.ok(preview);
  assert.equal(preview.howOpen, true);
  assert.equal(preview.state.kind, "resting");
  const get = state.replies["GET /api/system"];
  assert.ok(get && !("wait" in get) && !("fail" in get) && get.status < 400);
  const settings = (get.body as SystemReply).settings;
  const chosen = settings.find((setting) => setting.name === preview.name);
  assert.equal(chosen?.livesIn, "file");
});
