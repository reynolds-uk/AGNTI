import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { feedback, longFeedbackNote, states } from "../src/gallery/small-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import {
  SHORTCUTS,
  SHORTCUTS_EMPTY_ACTION,
  SHORTCUTS_EMPTY_BODY,
  SHORTCUTS_EMPTY_TITLE,
  SHORTCUTS_ERROR_TITLE,
  SHORTCUTS_LOADING_LABEL,
  SHORTCUTS_OFFLINE_BODY,
  SHORTCUTS_OFFLINE_TITLE,
  SHORTCUTS_OFFLINE_WHY,
  shortcutsSurface,
} from "../src/keys.ts";
import type { ShortcutsSurfaceInput, ShortcutsSurfaceState } from "../src/keys.ts";
import {
  FEEDBACK_EMPTY_HINT,
  FEEDBACK_ERROR_TITLE,
  FEEDBACK_OFFLINE_BODY,
  FEEDBACK_OFFLINE_TITLE,
  FEEDBACK_OFFLINE_WHY,
  FEEDBACK_SENDING_LABEL,
  FEEDBACK_SENT_STATUS,
  checkFeedback,
  feedbackSurface,
} from "../src/feedback-model.ts";
import type { FeedbackSurfaceInput, FeedbackSurfaceState } from "../src/feedback-model.ts";
import { sendFeedback } from "../src/feedback-api.ts";
import { aboutLine, isAboutReply } from "../src/about-model.ts";
import { getAbout } from "../src/about-api.ts";
import type { FetchLike } from "../src/about-api.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const SHORTCUT_IDS = ["search", "today", "chat", "projects", "work", "beside", "side", "shortcuts"];
const SHORTCUT_KEYS = ["id", "steps", "description", "deskOnly"];
const SHORTCUT_REQUIRED = ["id", "steps", "description"];
const STEP_KEYS = ["key", "mod"];

const EXPECTED_SHORTCUTS: Record<string, ShortcutsSurfaceState["kind"]> = {
  Loading: "loading",
  Empty: "empty",
  One: "one",
  Many: "many",
  "Long descriptions": "many",
  Error: "error",
  Offline: "offline",
};

const EXPECTED_FEEDBACK: Record<string, FeedbackSurfaceState["kind"]> = {
  Closed: "empty",
  Empty: "empty",
  Ready: "one",
  "Long note": "one",
  Sending: "loading",
  Sent: "sent",
  Refused: "error",
  Offline: "offline",
};

const EXPECTED_ACCOUNT: Record<string, "loading" | "one" | "error" | "offline"> = {
  Loading: "loading",
  "With version": "one",
  "No version set": "one",
  "Long release": "one",
  "Large schema": "one",
  "Without version": "error",
  Offline: "offline",
  "Everything set up": "one",
  "Factory not set up": "one",
};

function stateNamed(surface: string, name: string): GalleryState {
  const found = states.find((item) => item.surface === surface && item.state === name);
  if (!found) throw new Error(`missing small gallery state: ${surface} / ${name}`);
  return found;
}

function statesFor(surface: string): GalleryState[] {
  return states.filter((item) => item.surface === surface);
}

function standIn(replies: Replies): FetchLike {
  return (url: string, init: RequestInit) => fetchFromGallery(replies, url, init);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<"fulfilled" | "rejected" | "pending"> {
  return Promise.race([
    promise.then(() => "fulfilled" as const, () => "rejected" as const),
    Promise.resolve("pending" as const),
  ]);
}

function checkShortcut(value: unknown, where: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), where);
  const shortcut = value as Record<string, unknown>;
  const keys = Object.keys(shortcut);
  assert.ok(keys.every((key) => SHORTCUT_KEYS.includes(key)), where);
  for (const required of SHORTCUT_REQUIRED) assert.ok(keys.includes(required), `${where}: ${required}`);
  assert.ok(typeof shortcut.id === "string" && SHORTCUT_IDS.includes(shortcut.id), where);
  assert.ok(typeof shortcut.description === "string" && shortcut.description.trim().length > 0, where);
  assert.doesNotMatch(shortcut.description, /!/, where);
  if (shortcut.deskOnly !== undefined) assert.equal(typeof shortcut.deskOnly, "boolean", where);
  assert.ok(Array.isArray(shortcut.steps) && shortcut.steps.length > 0, where);
  for (const stepValue of shortcut.steps) {
    assert.ok(typeof stepValue === "object" && stepValue !== null && !Array.isArray(stepValue), where);
    const step = stepValue as Record<string, unknown>;
    const stepKeys = Object.keys(step);
    assert.ok(stepKeys.every((key) => STEP_KEYS.includes(key)), where);
    assert.ok(stepKeys.includes("key"), where);
    assert.ok(typeof step.key === "string" && step.key.length > 0, where);
    if (step.mod !== undefined) assert.equal(typeof step.mod, "boolean", where);
    assert.equal(Object.keys(step).length <= STEP_KEYS.length, true, where);
  }
}

async function readShortcuts(state: GalleryState): Promise<ShortcutsSurfaceState> {
  const reply = state.replies["GET /api/shortcuts"];
  if (!reply) throw new Error(`missing shortcuts reply: ${state.state}`);
  const fetchFn = standIn(state.replies);
  if ("wait" in reply) {
    assert.equal(
      await outcome(fetchFromGallery(state.replies, "/api/shortcuts", { method: "GET" })),
      "pending",
      state.state,
    );
    return shortcutsSurface({ online: true, loading: true, error: null, shortcuts: null });
  }
  if ("fail" in reply) {
    await assert.rejects(fetchFn("/api/shortcuts", { method: "GET" }), (error: unknown) =>
      error instanceof TypeError && error.message === "Failed to fetch");
    return shortcutsSurface({ online: false, loading: false, error: null, shortcuts: null });
  }
  const res = await fetchFn("/api/shortcuts", { method: "GET" });
  const body: unknown = await res.json();
  if (reply.status >= 400) {
    exactKeys(body, ["error"], state.state);
    const reason = (body as { error: string }).error;
    assert.equal(res.status, reply.status, state.state);
    return shortcutsSurface({ online: true, loading: false, error: reason, shortcuts: null });
  }
  assert.equal(res.status, 200, state.state);
  exactKeys(body, ["shortcuts"], state.state);
  const shortcuts = (body as { shortcuts: unknown }).shortcuts;
  assert.ok(Array.isArray(shortcuts), state.state);
  for (const value of shortcuts) checkShortcut(value, state.state);
  const input: ShortcutsSurfaceInput = {
    online: true,
    loading: false,
    error: null,
    shortcuts: shortcuts as NonNullable<ShortcutsSurfaceInput["shortcuts"]>,
  };
  return shortcutsSurface(input);
}

function feedbackBody(): { kind: "answer"; about: string; note: string } {
  const checked = checkFeedback(feedback);
  assert.equal(checked.ok, true, "the made-up feedback draft must be valid");
  if (!checked.ok) throw new Error("expected a valid made-up feedback draft");
  return checked.body as { kind: "answer"; about: string; note: string };
}

async function readFeedback(state: GalleryState): Promise<FeedbackSurfaceState> {
  const reply = state.replies["POST /api/feedback"];
  if (!reply) throw new Error(`missing feedback reply: ${state.state}`);
  const body = feedbackBody();
  const fetchFn = (url: string, init: RequestInit) => fetchFromGallery(state.replies, url, init);
  if ("wait" in reply) {
    assert.equal(state.state, "Sending", state.state);
    assert.equal(await outcome(sendFeedback(body, fetchFn)), "pending", state.state);
    const input: FeedbackSurfaceInput = {
      online: true,
      open: true,
      note: feedback.note,
      waiting: true,
      error: null,
      sent: false,
    };
    return feedbackSurface(input);
  }
  if ("fail" in reply) {
    assert.equal(state.state, "Offline", state.state);
    await assert.rejects(sendFeedback(body, fetchFn), (error: unknown) =>
      error instanceof TypeError && error.message === "Failed to fetch");
    const input: FeedbackSurfaceInput = {
      online: false,
      open: false,
      note: "",
      waiting: false,
      error: null,
      sent: false,
    };
    return feedbackSurface(input);
  }
  if (reply.status >= 400) {
    assert.equal(state.state, "Refused", state.state);
    const reason = (reply.body as { error: string }).error;
    await assert.rejects(sendFeedback(body, fetchFn), { message: reason });
    const input: FeedbackSurfaceInput = {
      online: true,
      open: true,
      note: feedback.note,
      waiting: false,
      error: reason,
      sent: false,
    };
    return feedbackSurface(input);
  }
  const closed = state.state === "Closed";
  const empty = state.state === "Empty";
  const long = state.state === "Long note";
  const sent = state.state === "Sent";
  assert.equal(
    closed || empty || state.state === "Ready" || long || sent,
    true,
    state.state,
  );
  const note = long ? longFeedbackNote : closed || empty ? "" : feedback.note;
  const checked = checkFeedback({ kind: feedback.kind, about: feedback.about, note });
  assert.equal(checked.ok, true, state.state);
  if (!checked.ok) throw new Error("expected a valid made-up feedback draft");
  await sendFeedback(checked.body, fetchFn);
  const input: FeedbackSurfaceInput = {
    online: true,
    open: !closed && !sent,
    note,
    waiting: false,
    error: null,
    sent,
  };
  return feedbackSurface(input);
}

test("the small gallery lists shortcuts, feedback and account states with plain notes and reply keys", () => {
  assert.deepEqual(
    [...new Set(states.map((state) => state.surface))],
    ["Shortcuts", "This was wrong", "Account"],
  );
  assert.deepEqual(
    statesFor("Shortcuts").map((state) => state.state),
    Object.keys(EXPECTED_SHORTCUTS),
  );
  assert.deepEqual(
    statesFor("This was wrong").map((state) => state.state),
    Object.keys(EXPECTED_FEEDBACK),
  );
  assert.deepEqual(
    statesFor("Account").map((state) => state.state),
    Object.keys(EXPECTED_ACCOUNT),
  );
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.ok(state.note && state.note.length > 0, state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    const keys = Object.keys(state.replies);
    assert.ok(keys.length >= 1, state.state);
    const prefix = state.surface === "Shortcuts"
      ? "GET /api/shortcuts"
      : state.surface === "This was wrong"
        ? "POST /api/feedback"
        : "GET /api/about";
    assert.deepEqual(keys, [prefix], state.state);
  }
  assert.equal(feedback.kind, "answer");
  assert.match(feedback.about, /family/i);
  assert.doesNotMatch(`${feedback.about} ${feedback.note}`, /!/);
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const where = `${state.surface}: ${state.state} / ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", where);
      if (key === "GET /api/shortcuts") {
        if (reply.status >= 400) {
          exactKeys(reply.body, ["error"], where);
          const reason = (reply.body as { error: unknown }).error;
          assert.ok(typeof reason === "string" && reason.trim().length > 0, where);
          assert.doesNotMatch(String(reason), /!/, where);
          continue;
        }
        assert.equal(reply.status, 200, where);
        exactKeys(reply.body, ["shortcuts"], where);
        const shortcuts = (reply.body as { shortcuts: unknown }).shortcuts;
        assert.ok(Array.isArray(shortcuts), where);
        for (const value of shortcuts) checkShortcut(value, where);
      } else if (key === "POST /api/feedback") {
        if (reply.status >= 400) {
          exactKeys(reply.body, ["error"], where);
          const reason = (reply.body as { error: unknown }).error;
          assert.ok(typeof reason === "string" && reason.trim().length > 0, where);
          assert.doesNotMatch(String(reason), /!/, where);
          continue;
        }
        assert.equal(reply.status, 201, where);
        exactKeys(reply.body, ["id"], where);
        const id = (reply.body as { id: unknown }).id;
        assert.ok(typeof id === "number" && Number.isSafeInteger(id) && id > 0, where);
      } else if (key === "GET /api/about") {
        if (reply.status >= 400) {
          exactKeys(reply.body, ["error"], where);
          const reason = (reply.body as { error: unknown }).error;
          assert.ok(typeof reason === "string" && reason.trim().length > 0, where);
          assert.doesNotMatch(String(reason), /!/, where);
          continue;
        }
        assert.equal(reply.status, 200, where);
        exactKeys(reply.body, ["release", "schema"], where);
        assert.equal(isAboutReply(reply.body), true, where);
        const schema = (reply.body as { schema: unknown }).schema;
        assert.equal(typeof schema, "number", where);
        assert.ok(typeof schema === "number" && Number.isSafeInteger(schema) && schema >= 0, where);
      } else {
        assert.fail(`${where}: unexpected reply key`);
      }
    }
  }
});

test("each shortcuts state's replies pass through its reader and model to its named state", async () => {
  for (const state of statesFor("Shortcuts")) {
    const surface = await readShortcuts(state);
    assert.equal(surface.kind, EXPECTED_SHORTCUTS[state.state], state.state);
  }

  const loading = await readShortcuts(stateNamed("Shortcuts", "Loading"));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, SHORTCUTS_LOADING_LABEL);

  const empty = await readShortcuts(stateNamed("Shortcuts", "Empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind !== "empty") throw new Error("expected empty");
  assert.equal(empty.title, SHORTCUTS_EMPTY_TITLE);
  assert.equal(empty.body, SHORTCUTS_EMPTY_BODY);
  assert.equal(empty.action, SHORTCUTS_EMPTY_ACTION);

  const one = await readShortcuts(stateNamed("Shortcuts", "One"));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.rows.length, 1);
  assert.ok(one.rows[0].keys.length > 0);

  const many = await readShortcuts(stateNamed("Shortcuts", "Many"));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.rows.length, SHORTCUTS.length);
  assert.ok(many.rows.length > 1);

  const long = await readShortcuts(stateNamed("Shortcuts", "Long descriptions"));
  assert.equal(long.kind, "many");
  if (long.kind !== "many") throw new Error("expected many");
  assert.ok(long.rows.some((row) => row.description.length > 60));
  assert.equal(long.rows.every((row) => row.description.length > 60), true);

  const error = await readShortcuts(stateNamed("Shortcuts", "Error"));
  assert.equal(error.kind, "error");
  if (error.kind !== "error") throw new Error("expected error");
  assert.equal(error.title, SHORTCUTS_ERROR_TITLE);
  assert.equal(error.reason, "The shortcuts could not be loaded.");

  const offline = await readShortcuts(stateNamed("Shortcuts", "Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, SHORTCUTS_OFFLINE_TITLE);
  assert.equal(offline.body, SHORTCUTS_OFFLINE_BODY);
  assert.equal(offline.why, SHORTCUTS_OFFLINE_WHY);
});

test("each feedback state's draft and reply pass through sendFeedback and the feedback model to its named state", async () => {
  const body = feedbackBody();
  assert.deepEqual(body, { kind: "answer", about: feedback.about, note: feedback.note });
  for (const state of statesFor("This was wrong")) {
    const surface = await readFeedback(state);
    assert.equal(surface.kind, EXPECTED_FEEDBACK[state.state], state.state);
  }

  const closed = await readFeedback(stateNamed("This was wrong", "Closed"));
  assert.equal(closed.kind, "empty");
  if (closed.kind !== "empty") throw new Error("expected empty");
  assert.equal(closed.open, false);
  assert.equal(closed.hint, null);

  const empty = await readFeedback(stateNamed("This was wrong", "Empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind !== "empty") throw new Error("expected empty");
  assert.equal(empty.open, true);
  assert.equal(empty.hint, FEEDBACK_EMPTY_HINT);

  const ready = await readFeedback(stateNamed("This was wrong", "Ready"));
  assert.equal(ready.kind, "one");
  if (ready.kind !== "one") throw new Error("expected one");
  assert.equal(ready.note, feedback.note);

  assert.ok(longFeedbackNote.length > 200 && longFeedbackNote.length <= 500);
  assert.doesNotMatch(longFeedbackNote, /!/);
  const long = await readFeedback(stateNamed("This was wrong", "Long note"));
  assert.equal(long.kind, "one");
  if (long.kind !== "one") throw new Error("expected one");
  assert.equal(long.note, longFeedbackNote);

  const sending = await readFeedback(stateNamed("This was wrong", "Sending"));
  assert.equal(sending.kind, "loading");
  if (sending.kind !== "loading") throw new Error("expected loading");
  assert.equal(sending.label, FEEDBACK_SENDING_LABEL);

  const sent = await readFeedback(stateNamed("This was wrong", "Sent"));
  assert.equal(sent.kind, "sent");
  if (sent.kind !== "sent") throw new Error("expected sent");
  assert.equal(sent.status, FEEDBACK_SENT_STATUS);

  const refused = await readFeedback(stateNamed("This was wrong", "Refused"));
  assert.equal(refused.kind, "error");
  if (refused.kind !== "error") throw new Error("expected error");
  assert.equal(refused.title, FEEDBACK_ERROR_TITLE);
  assert.equal(refused.reason, "The note could not be kept. Try again later.");

  const offline = await readFeedback(stateNamed("This was wrong", "Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, FEEDBACK_OFFLINE_TITLE);
  assert.equal(offline.body, FEEDBACK_OFFLINE_BODY);
  assert.equal(offline.why, FEEDBACK_OFFLINE_WHY);
});

test("each account state's reply passes through getAbout and aboutLine to its named state", async () => {
  for (const state of statesFor("Account")) {
    const reply = state.replies["GET /api/about"];
    if (!reply) throw new Error(`missing account reply: ${state.state}`);
    const expected = EXPECTED_ACCOUNT[state.state];
    assert.ok(expected, state.state);
    if ("wait" in reply) {
      assert.equal(expected, "loading", state.state);
      assert.equal(await outcome(getAbout(standIn(state.replies))), "pending", state.state);
      continue;
    }
    if ("fail" in reply) {
      assert.equal(expected, "offline", state.state);
      await assert.rejects(getAbout(standIn(state.replies)), (error: unknown) =>
        error instanceof TypeError && error.message === "Failed to fetch");
      assert.equal(aboutLine(null), null);
      continue;
    }
    if (reply.status >= 400) {
      assert.equal(expected, "error", state.state);
      await assert.rejects(getAbout(standIn(state.replies)), {
        message: (reply.body as { error: string }).error,
      });
      assert.equal(aboutLine(null), null);
      continue;
    }
    assert.equal(expected, "one", state.state);
    const about = await getAbout(standIn(state.replies));
    assert.deepEqual(about, reply.body, state.state);
    assert.equal(isAboutReply(about), true, state.state);
    assert.ok(aboutLine(about) !== null, state.state);
  }

  const withVersion = await getAbout(standIn(stateNamed("Account", "With version").replies));
  assert.equal(aboutLine(withVersion), "Version 2026.12.20, record schema 9");

  const noVersion = await getAbout(standIn(stateNamed("Account", "No version set").replies));
  assert.equal(aboutLine(noVersion), "Version not set, record schema 9");

  const longRelease = await getAbout(standIn(stateNamed("Account", "Long release").replies));
  assert.ok((longRelease.release ?? "").length > 30);
  const longLine = aboutLine(longRelease);
  assert.ok(longLine !== null && longLine.length > 50);

  const largeSchema = await getAbout(standIn(stateNamed("Account", "Large schema").replies));
  assert.equal(largeSchema.schema, Number.MAX_SAFE_INTEGER);
  assert.equal(aboutLine(largeSchema), "Version 2026.12.20, record schema 9007199254740991");
});

// Many items cannot happen for This was wrong (one optional note, not a list); the account sheet's version is one line, so an empty or many-item version state cannot happen there. Signed out, nothing found and something waiting for a yes cannot happen on these surfaces: a 401 signs out and leaves for the sign in screen, none has search, and none has approvals. A very large number cannot happen on Shortcuts or This was wrong because no number is shown; the account version line covers it with Large schema.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", async () => {
  for (const surface of ["Shortcuts", "This was wrong", "Account"]) {
    const group = statesFor(surface);
    const names = group.map((state) => state.state);
    assert.equal(new Set(names).size, names.length, surface);
    for (const name of names) {
      assert.match(name, /^[A-Z]/, `${surface}: ${name}`);
      assert.doesNotMatch(name, /!/, `${surface}: ${name}`);
      assert.doesNotMatch(name, /^state-/i, `${surface}: ${name}`);
    }
    const leads = group.filter((state) => state.lead === true);
    assert.equal(leads.length, 1, surface);
    const expectedLead = surface === "Shortcuts"
      ? "Many"
      : surface === "This was wrong"
        ? "Sent"
        : "With version";
    assert.equal(leads[0]?.state, expectedLead, surface);
  }

  const shortcutKinds = new Set(Object.values(EXPECTED_SHORTCUTS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(shortcutKinds.has(kind as ShortcutsSurfaceState["kind"]), kind);
  }
  const feedbackKinds = new Set(Object.values(EXPECTED_FEEDBACK));
  for (const kind of ["loading", "empty", "one", "error", "offline"]) {
    assert.ok(feedbackKinds.has(kind as FeedbackSurfaceState["kind"]), kind);
  }
  const accountKinds = new Set(Object.values(EXPECTED_ACCOUNT));
  for (const kind of ["loading", "one", "error", "offline"]) {
    assert.ok(accountKinds.has(kind), kind);
  }

  const specials: [string, string[]][] = [
    ["Shortcuts", ["Long descriptions"]],
    ["This was wrong", ["Closed", "Empty", "Long note"]],
    ["Account", ["Loading", "No version set", "Long release", "Large schema", "Offline", "Everything set up", "Factory not set up"]],
  ];
  for (const [surface, names] of specials) {
    for (const name of names) {
      assert.ok(statesFor(surface).some((state) => state.state === name), `${surface}: ${name}`);
    }
  }

  const many = await readShortcuts(stateNamed("Shortcuts", "Many"));
  assert.equal(many.kind, "many");
  if (many.kind === "many") {
    assert.ok(many.rows.length >= 6, "many shortcuts plus the Chat and Add rows scroll on a phone");
  }
  const longShortcuts = await readShortcuts(stateNamed("Shortcuts", "Long descriptions"));
  assert.equal(longShortcuts.kind, "many");
  if (longShortcuts.kind === "many") {
    assert.ok(longShortcuts.rows.some((row) => row.description.length > 60));
  }
  const longFeedback = await readFeedback(stateNamed("This was wrong", "Long note"));
  assert.equal(longFeedback.kind, "one");
  if (longFeedback.kind === "one") assert.equal(longFeedback.note, longFeedbackNote);
  const longAccount = await getAbout(standIn(stateNamed("Account", "Long release").replies));
  assert.ok((longAccount.release ?? "").length > 30);
  const largeAccount = await getAbout(standIn(stateNamed("Account", "Large schema").replies));
  assert.equal(largeAccount.schema, Number.MAX_SAFE_INTEGER);

  const expectedKey: Record<string, string> = {
    Shortcuts: "GET /api/shortcuts",
    "This was wrong": "POST /api/feedback",
    Account: "GET /api/about",
  };
  for (const state of states) {
    assert.deepEqual(
      Object.keys(state.replies),
      [expectedKey[state.surface]],
      `${state.surface}: ${state.state}`,
    );
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("the entries file draws the real shortcuts sheet, feedback button and account sheet", () => {
  const path = fileURLToPath(new URL("../src/gallery/small-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/shortcuts-sheet\.tsx"/);
  assert.match(source, /from "\.\.\/feedback-button\.tsx"/);
  assert.match(source, /from "\.\.\/account-sheet\.tsx"/);
  assert.match(source, /<ShortcutsSheet/);
  assert.match(source, /<WrongButton/);
  assert.match(source, /<AccountSheet/);
  assert.doesNotMatch(source, /state\.surface !== "Account"/);
  assert.doesNotMatch(source, /from "\.\/brief-data\.ts"/);
  assert.doesNotMatch(source, /from "\.\/projects-data\.ts"/);
});

// Account, passkey not set up and Account, a new version waiting are left out: the account sheet's
// model has no passkey status or waiting-version flag, so it cannot truly be in either state.
test("the account sheet is drawn by its real component in every state its model can be in", () => {
  const names = statesFor("Account").map((state) => state.state);
  for (const name of [
    "Loading",
    "With version",
    "No version set",
    "Long release",
    "Large schema",
    "Without version",
    "Offline",
    "Everything set up",
    "Factory not set up",
  ]) {
    assert.ok(names.includes(name), name);
  }
  assert.equal(names.includes("Passkey not set up"), false);
  assert.equal(names.includes("A new version waiting"), false);

  const sheetPath = fileURLToPath(new URL("../src/account-sheet.tsx", import.meta.url));
  const sheet = readFileSync(sheetPath, "utf8");
  assert.match(sheet, /export function AccountSheet/);
  assert.match(sheet, /rows: readonly FrameAccountRow\[\]/);
  assert.match(sheet, /about: unknown/);
  assert.match(sheet, /theme: ThemeChoice/);
  assert.match(sheet, /open: boolean/);
  assert.match(sheet, /onClose: \(\) => void/);
  assert.doesNotMatch(sheet, /from "[^"]*gallery/);
  assert.doesNotMatch(sheet, /from "[^"]*App\.tsx"/);

  const app = readFileSync(fileURLToPath(new URL("../src/App.tsx", import.meta.url)), "utf8");
  assert.match(app, /from "\.\/account-sheet\.tsx"/);
  assert.match(app, /<AccountSheet\b/);
});

test("the shortcuts sheet groups rows with true counts and draws empty and offline as quiet rows", () => {
  const path = fileURLToPath(new URL("../src/shortcuts-sheet.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /const groups = state\.kind === "one" \|\| state\.kind === "many" \? grouped\(state\.rows\) : \[\]/);
  assert.match(source, /<SectionHeader title=\{group\.title\} count=\{group\.rows\.length\}/);
  assert.match(source, /<ListGroup label=\{group\.title\}>/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
  assert.match(source, /\{state\.kind === "empty" && \([\s\S]*?<ListGroup label="Keyboard shortcuts">[\s\S]*?<ListRow[\s\S]*?line=\{state\.body\} \/>/);
  assert.match(source, /\{state\.kind === "offline" && \([\s\S]*?<ListGroup label="Keyboard shortcuts">[\s\S]*?<ListRow[\s\S]*?line=\{state\.body\}/);
});

test("the feedback note has one primary Send button and hides its trigger while open or sent", () => {
  const path = fileURLToPath(new URL("../src/feedback-button.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  const primaries = source.match(/look="primary"/g) ?? [];
  assert.equal(primaries.length, 1);
  assert.match(source, /look="primary"[\s\S]*?\{FEEDBACK_SEND_LABEL\}/);
  assert.match(source, /const showTrigger = onLeave === undefined && !panelOpen && sentStatus === null;/);
  assert.match(source, /\{showTrigger && \(/);
});
