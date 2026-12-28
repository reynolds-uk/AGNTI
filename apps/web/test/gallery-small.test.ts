import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { feedback, states } from "../src/gallery/small-data.ts";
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

const SHORTCUT_IDS = ["search", "today", "chat", "projects", "work", "shortcuts"];
const SHORTCUT_KEYS = ["id", "steps", "description", "deskOnly"];
const SHORTCUT_REQUIRED = ["id", "steps", "description"];
const STEP_KEYS = ["key", "mod"];

const EXPECTED_SHORTCUTS: Record<string, ShortcutsSurfaceState["kind"]> = {
  Loading: "loading",
  Empty: "empty",
  One: "one",
  Many: "many",
  Error: "error",
  Offline: "offline",
};

const EXPECTED_FEEDBACK: Record<string, FeedbackSurfaceState["kind"]> = {
  Ready: "one",
  Sending: "loading",
  Sent: "sent",
  Refused: "error",
  Offline: "offline",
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
  await sendFeedback(body, fetchFn);
  const input: FeedbackSurfaceInput = state.state === "Ready"
    ? { online: true, open: true, note: feedback.note, waiting: false, error: null, sent: false }
    : { online: true, open: false, note: feedback.note, waiting: false, error: null, sent: true };
  return feedbackSurface(input);
}

test("the small gallery lists shortcuts, feedback and account states with plain notes and reply keys", () => {
  assert.deepEqual(
    [...new Set(states.map((state) => state.surface))],
    ["Shortcuts", "This was wrong", "Account"],
  );
  assert.deepEqual(
    statesFor("Shortcuts").map((state) => state.state),
    ["Loading", "Empty", "One", "Many", "Error", "Offline"],
  );
  assert.deepEqual(
    statesFor("This was wrong").map((state) => state.state),
    ["Ready", "Sending", "Sent", "Refused", "Offline"],
  );
  assert.deepEqual(
    statesFor("Account").map((state) => state.state),
    ["With version", "Without version"],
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

  const ready = await readFeedback(stateNamed("This was wrong", "Ready"));
  assert.equal(ready.kind, "one");
  if (ready.kind !== "one") throw new Error("expected one");
  assert.equal(ready.note, feedback.note);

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

test("the account states read through getAbout and give a version line or none", async () => {
  const withVersion = stateNamed("Account", "With version");
  const reply = withVersion.replies["GET /api/about"];
  if (!reply || !("status" in reply)) throw new Error("expected an about reply");
  const about = await getAbout(standIn(withVersion.replies));
  assert.deepEqual(about, reply.body);
  const line = aboutLine(about);
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const release = `${now.getUTCFullYear()}.${pad(now.getUTCMonth() + 1)}.${pad(now.getUTCDate())}`;
  assert.equal(line, `Version ${release}, record schema 9`);

  const withoutVersion = stateNamed("Account", "Without version");
  const failed = withoutVersion.replies["GET /api/about"];
  if (!failed || !("status" in failed)) throw new Error("expected an about error reply");
  await assert.rejects(getAbout(standIn(withoutVersion.replies)), {
    message: (failed.body as { error: string }).error,
  });
  assert.equal(aboutLine(null), null);
});

test("the entries file draws the real shortcuts sheet and feedback button and leaves the account sheet out", () => {
  const path = fileURLToPath(new URL("../src/gallery/small-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/shortcuts-sheet\.tsx"/);
  assert.match(source, /from "\.\.\/feedback-button\.tsx"/);
  assert.match(source, /<ShortcutsSheet/);
  assert.match(source, /<WrongButton/);
  assert.match(source, /state\.surface !== "Account"/);
  assert.doesNotMatch(source, /from "\.\/brief-data\.ts"/);
  assert.doesNotMatch(source, /from "\.\/projects-data\.ts"/);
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
  assert.match(source, /const showTrigger = !panelOpen && sentStatus === null;/);
  assert.match(source, /\{showTrigger && \(/);
});
