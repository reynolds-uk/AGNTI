import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/frame-data.ts";
import {
  FRAME_ATTENTION_WORDS,
  FRAME_LOADING_LABEL,
  frameCounts,
  frameModel,
} from "../src/frame-model.ts";
import type { FrameInput } from "../src/frame-model.ts";
import { BACK_WORDS, OFFLINE_WORDS } from "../src/online-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const SESSION_KEY = "GET /api/session";
const TODAY_KEY = "GET /api/today";
const NOW = new Date("2026-12-20T12:00:00.000Z");

const TODAY_FIELDS = ["approvals", "needsYou", "failed", "running", "stuck", "commitments"];
const APPROVAL_FIELDS = ["id", "jobTitle", "amountPence", "expiresAt"];
const COMMITMENT_FIELDS = ["id", "text", "due"];

const STATE_NAMES = [
  "Loading",
  "Signed out",
  "Nothing waiting",
  "One due today",
  "Three need you",
  "Nine plus",
  "Something needs a look",
  "Back online",
  "Error",
  "Offline",
];

const EXPECTED_COUNTS: Record<string, { today?: number; work?: number }> = {
  Loading: {},
  "Signed out": {},
  "Nothing waiting": {},
  "One due today": { today: 1 },
  "Three need you": { work: 3 },
  "Nine plus": { work: 12 },
  "Something needs a look": { today: 1, work: 1 },
  "Back online": {},
  Error: {},
  Offline: {},
};

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "Signed out": "signed-out",
  "Nothing waiting": "empty",
  "One due today": "one",
  "Three need you": "many",
  "Nine plus": "many",
  "Something needs a look": "attention",
  "Back online": "back",
  Error: "error",
  Offline: "offline",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing frame gallery state: ${name}`);
  return found;
}

function successfulBody(reply: Reply | undefined): Record<string, unknown> | null {
  if (!reply || "wait" in reply || "fail" in reply || reply.status >= 400) return null;
  return reply.body as Record<string, unknown>;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value as Record<string, unknown>).sort(), [...expected].sort(), label);
}

function countsFor(state: GalleryState) {
  const body = successfulBody(state.replies[TODAY_KEY]);
  return body === null ? {} : frameCounts(body, NOW);
}

function signedInFor(state: GalleryState): boolean | null {
  const reply = state.replies[SESSION_KEY];
  if (!reply) return true;
  if ("wait" in reply) return null;
  if ("fail" in reply || reply.status >= 400) return false;
  const body = reply.body as { signedIn?: unknown } | null;
  return body?.signedIn === true;
}

function inputFor(state: GalleryState): FrameInput {
  const phase = state.phase ?? "online";
  return {
    signedIn: signedInFor(state),
    tab: "work",
    phase,
    toast: null,
    share: null,
    galleryAddress: "/work",
    statusAttention: state.statusAttention === true,
    counts: countsFor(state),
  };
}

function viewKindFor(state: GalleryState): string {
  const view = frameModel(inputFor(state));
  if (view.kind === "loading") return "loading";
  if (view.kind === "sign-in") return "signed-out";
  if (view.kind !== "app") return view.kind;
  if (state.state === "Something needs a look") return "attention";
  if (state.state === "Back online") return "back";
  if (state.state === "Error") return "error";
  if (state.state === "Offline") return "offline";
  const counts = countsFor(state);
  const total = (counts.today ?? 0) + (counts.work ?? 0);
  return total === 0 ? "empty" : total === 1 ? "one" : "many";
}

test("the frame gallery lists its states with plain notes and the replies the frame asks for", () => {
  assert.equal(states.every((state) => state.surface === "Frame"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const keys = Object.keys(state.replies).sort();
    const expected = state.state === "Loading" || state.state === "Signed out"
      ? [SESSION_KEY]
      : [SESSION_KEY, TODAY_KEY];
    assert.deepEqual(keys, expected, state.state);
  }
});

test("every made-up session and Today reply holds only fields its reader knows and valid dates", () => {
  const now = NOW.getTime();
  for (const state of states) {
    const session = state.replies[SESSION_KEY];
    assert.ok(session, state.state);
    if ("wait" in session) {
      assert.equal(state.state, "Loading");
    } else if ("fail" in session) {
      assert.fail(`${state.state}: session should answer or wait`);
    } else {
      assert.equal(session.status, 200, state.state);
      exactKeys(session.body, ["signedIn"], state.state);
      const signedIn = (session.body as { signedIn: unknown }).signedIn;
      assert.equal(typeof signedIn, "boolean", state.state);
    }

    const reply = state.replies[TODAY_KEY];
    if (!reply || "wait" in reply || "fail" in reply) continue;
    assert.equal(typeof reply.status, "number", state.state);
    if (reply.status >= 400) {
      exactKeys(reply.body, ["error"], state.state);
      const error = (reply.body as { error: unknown }).error;
      assert.equal(typeof error, "string", state.state);
      assert.ok(typeof error === "string" && error.length > 0, state.state);
      continue;
    }
    exactKeys(reply.body, TODAY_FIELDS, state.state);
    const body = reply.body as Record<string, unknown>;
    for (const listName of TODAY_FIELDS) {
      assert.ok(Array.isArray(body[listName]), `${state.state}: ${listName}`);
    }
    for (const value of body.approvals as unknown[]) {
      exactKeys(value, APPROVAL_FIELDS, state.state);
      const approval = value as Record<string, unknown>;
      assert.equal(typeof approval.id, "string", state.state);
      assert.equal(typeof approval.jobTitle, "string", state.state);
      assert.doesNotMatch(approval.jobTitle as string, /!/, state.state);
      assert.equal(typeof approval.amountPence, "number", state.state);
      assert.ok(Number.isInteger(approval.amountPence) && (approval.amountPence as number) > 0, state.state);
      assert.equal(typeof approval.expiresAt, "string", state.state);
      assert.ok(Number.isFinite(Date.parse(approval.expiresAt as string)), state.state);
      assert.ok(Date.parse(approval.expiresAt as string) > now, state.state);
    }
    for (const value of body.needsYou as unknown[]) {
      exactKeys(value, ["id", "title"], state.state);
    }
    for (const value of body.running as unknown[]) {
      exactKeys(value, ["id", "title"], state.state);
    }
    for (const value of body.stuck as unknown[]) {
      exactKeys(value, ["id", "title", "minutes"], state.state);
    }
    for (const value of body.failed as unknown[]) {
      exactKeys(value, ["id", "title", "endedAt"], state.state);
    }
    for (const value of body.commitments as unknown[]) {
      exactKeys(value, COMMITMENT_FIELDS, state.state);
      const commitment = value as Record<string, unknown>;
      assert.equal(typeof commitment.text, "string", state.state);
      assert.doesNotMatch(commitment.text as string, /!/, state.state);
      if (commitment.due !== null) {
        assert.match(commitment.due as string, /^\d{4}-\d{2}-\d{2}$/, state.state);
      }
    }
  }
});

test("every frame state reaches its named count, badge and frame view through the model", () => {
  for (const state of states) {
    assert.deepEqual(countsFor(state), EXPECTED_COUNTS[state.state], state.state);
  }

  const loading = frameModel(inputFor(stateNamed("Loading")));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, FRAME_LOADING_LABEL);
  assert.equal(FRAME_LOADING_LABEL, "Loading");

  const signedOut = frameModel(inputFor(stateNamed("Signed out")));
  assert.equal(signedOut.kind, "sign-in");

  const three = countsFor(stateNamed("Three need you"));
  const input: FrameInput = {
    signedIn: true,
    tab: "today",
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: "/today",
    counts: three,
  };
  const view = frameModel(input);
  assert.equal(view.kind, "app");
  if (view.kind !== "app") throw new Error("expected the app frame");
  const work = view.nav.find((item) => item.tab === "work");
  assert.equal(work?.badge, "3");
  assert.equal(work?.ariaLabel, "Work, 3 need you");

  const many = countsFor(stateNamed("Nine plus"));
  const manyView = frameModel({ ...input, counts: many });
  assert.equal(manyView.kind, "app");
  if (manyView.kind !== "app") throw new Error("expected the app frame");
  const manyWork = manyView.nav.find((item) => item.tab === "work");
  assert.equal(manyWork?.count, 12);
  assert.equal(manyWork?.badge, "9+");
  assert.equal(manyWork?.ariaLabel, "Work, 9+ need you");

  const one = frameModel({ ...input, counts: countsFor(stateNamed("One due today")) });
  assert.equal(one.kind, "app");
  if (one.kind !== "app") throw new Error("expected the app frame");
  const today = one.nav.find((item) => item.tab === "today");
  assert.equal(today?.badge, "1");
  assert.equal(today?.ariaLabel, "Today, 1 needs you, current tab");

  for (const name of ["Nothing waiting", "Error", "Offline", "Back online"]) {
    const quiet = frameModel(inputFor(stateNamed(name)));
    assert.equal(quiet.kind, "app");
    if (quiet.kind !== "app") throw new Error("expected the app frame");
    assert.equal(quiet.nav.every((item) => item.badge === null), true, name);
  }

  const attention = frameModel(inputFor(stateNamed("Something needs a look")));
  assert.equal(attention.kind, "app");
  if (attention.kind !== "app") throw new Error("expected the app frame");
  assert.equal(attention.header.accountAttention, true);
  assert.equal(attention.header.accountAttentionWords, FRAME_ATTENTION_WORDS);
  assert.equal(attention.header.accountOpens, "account");
  assert.match(attention.header.accountLabel, /Something needs a look/);

  const back = frameModel(inputFor(stateNamed("Back online")));
  assert.equal(back.kind, "app");
  if (back.kind !== "app") throw new Error("expected the app frame");
  assert.equal(back.online, true);
  assert.equal(back.connection.phase, "back");
  assert.equal(back.connection.line, BACK_WORDS);
  assert.equal(back.connection.tone, "ok");

  const offline = frameModel(inputFor(stateNamed("Offline")));
  assert.equal(offline.kind, "app");
  if (offline.kind !== "app") throw new Error("expected the app frame");
  assert.equal(offline.online, false);
  assert.equal(offline.connection.phase, "offline");
  assert.equal(offline.connection.line, OFFLINE_WORDS);
  assert.equal(offline.connection.tone, "offline");
});

test("the entries file draws the real app frame and its own states on phone and desk under the map", () => {
  const path = fileURLToPath(new URL("../src/gallery/frame-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/frame-preview\.tsx"/);
  assert.match(source, /<FramePreview\b/);
  assert.match(source, /counts=\{countsFor\(state\)\}/);
  assert.match(source, /from "\.\/frame-data\.ts"/);
  assert.match(source, /from "\.\.\/frame-model\.ts"/);
  assert.match(source, /frameMap\("phone"\)/);
  assert.match(source, /frameMap\("desk"\)/);
  assert.match(source, /frameMap\("desk", \{ factory: FRAME_FACTORY_SAMPLE \}\)/);
  assert.match(source, /from "\.\/frame-data\.ts"/);
  assert.match(source, /Account<\/span>: \{account\.map/);
  assert.match(source, /accountSheetRows\(/);
  assert.match(source, /<FramePreview layout="phone"/);
  assert.match(source, /<FramePreview layout="desk"/);
  assert.match(source, /updated="Updated just now"/);
  assert.match(source, /<ShellLoading\b/);
  assert.match(source, /FRAME_LOADING_LABEL/);
  assert.match(source, /from "\.\.\/screens\/SignIn\.tsx"/);
  assert.match(source, /<SignIn\b/);
  assert.match(source, /<ErrorState\b[\s\S]*?onRetry=/);
  assert.match(source, /OFFLINE_WORDS/);
  assert.match(source, /BACK_WORDS/);
  assert.match(source, /from "\.\.\/online-model\.ts"/);
  assert.doesNotMatch(source, /from "\.\/(?!frame-data\.ts)[a-z-]+-data\.ts"/);
});

test("the app reads counts from the existing Today route without blocking and clears them on failure", () => {
  const path = fileURLToPath(new URL("../src/App.tsx", import.meta.url));
  const hooksPath = fileURLToPath(new URL("../src/frame-hooks.ts", import.meta.url));
  const navPath = fileURLToPath(new URL("../src/frame-nav.tsx", import.meta.url));
  const source = readFileSync(path, "utf8") + "\n" + readFileSync(hooksPath, "utf8") + "\n" + readFileSync(navPath, "utf8");
  assert.match(source, /FRAME_COUNTS_REFRESH_MS/);
  assert.match(source, /getToday\(\)/);
  assert.match(source, /frameCounts\(today, new Date\(\)\)/);
  assert.match(source, /setInterval\(read, FRAME_COUNTS_REFRESH_MS\)/);
  assert.match(source, /visibilitychange/);
  assert.match(source, /setCounts\(\{\}\)/);
  assert.match(source, /aria-label=\{item\.ariaLabel\}/);
  assert.match(source, /item\.badge !== null/);
});

// Nothing found cannot happen for the frame: it has no search box or list of results.
// A long name that must wrap cannot happen: tab names are fixed and the frame heading truncates.
// A very large number draws the same picture as Nine plus because the badge stops at 9+.
test("the gallery covers every kind of state, one lead, unique names and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Nine plus");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(kinds.has(kind), kind);
  }
  for (const special of ["Signed out", "Three need you", "Something needs a look", "Back online"]) {
    assert.ok(names.includes(special), special);
  }

  const nine = successfulBody(stateNamed("Nine plus").replies[TODAY_KEY]);
  assert.ok(Array.isArray(nine?.approvals), "Nine plus holds approvals");
  assert.ok((nine?.approvals as unknown[]).length >= 8, "many items must be enough to scroll on a phone");

  for (const state of states) {
    const keys = Object.keys(state.replies).sort();
    const expected = state.state === "Loading" || state.state === "Signed out"
      ? [SESSION_KEY]
      : [SESSION_KEY, TODAY_KEY];
    assert.deepEqual(keys, expected, state.state);
    assert.equal(viewKindFor(state), EXPECTED_KINDS[state.state], state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    phase: state.phase ?? null,
    statusAttention: state.statusAttention === true,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T23:59:59.999Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const checkIso = (value: string, label: string) => {
    assert.match(value, iso, label);
    const time = Date.parse(value);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, label);
  };

  for (const state of states) {
    const body = successfulBody(state.replies[TODAY_KEY]);
    if (body === null) continue;
    for (const value of body.approvals as unknown[]) {
      const approval = value as Record<string, unknown>;
      checkIso(approval.expiresAt as string, `${state.state}: ${String(approval.id)} expires`);
      assert.ok(Date.parse(approval.expiresAt as string) > NOW.getTime(), state.state);
      assert.doesNotMatch(approval.jobTitle as string, /!/, state.state);
    }
    for (const value of body.commitments as unknown[]) {
      const commitment = value as Record<string, unknown>;
      if (commitment.due !== null) {
        assert.match(commitment.due as string, /^\d{4}-\d{2}-\d{2}$/, state.state);
        const [year, month, day] = (commitment.due as string).split("-").map(Number);
        const date = new Date(year, month - 1, day);
        assert.equal(date.getFullYear(), year, state.state);
        assert.equal(date.getMonth(), month - 1, state.state);
        assert.equal(date.getDate(), day, state.state);
        const dueTime = Date.parse(commitment.due as string);
        assert.ok(dueTime >= from && dueTime <= to, state.state);
      }
      assert.doesNotMatch(commitment.text as string, /!/, state.state);
    }
  }

  const source = readFileSync(
    fileURLToPath(new URL("../src/gallery/frame-data.ts", import.meta.url)),
    "utf8",
  );
  assert.doesNotMatch(source, /new Date\(\s*\)/);
  assert.match(source, /"2026-12-20T12:00:00\.000Z"/);
});
