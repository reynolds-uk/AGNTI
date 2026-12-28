import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/share-data.ts";
import {
  SHARE_EMPTY_BODY,
  SHARE_EMPTY_TITLE,
  SHARE_LIMIT,
  SHARE_TOO_LONG_REASON,
  SHARE_TOO_LONG_TITLE,
  shareState,
} from "../src/share-model.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { frameModel } from "../src/frame-model.ts";

type GalleryState = (typeof states)[number];

const STATE_NAMES = [
  "A short note",
  "A long note",
  "Too long to keep",
  "A link with a title",
  "Nothing usable was shared",
  "Signed out",
  "Saving",
  "Saved",
  "The server refused it",
  "Offline",
];

const EXPECTED_KINDS: Record<string, string> = {
  "A short note": "ready",
  "A long note": "ready",
  "Too long to keep": "too-long",
  "A link with a title": "ready",
  "Nothing usable was shared": "empty",
  "Signed out": "ready",
  Saving: "ready",
  Saved: "ready",
  "The server refused it": "ready",
  Offline: "ready",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing share gallery state: ${name}`);
  return found;
}

test("the share gallery lists its ten named states with plain notes and one lead", () => {
  assert.equal(states.every((state) => state.surface === "Share to AGNTI"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A link with a title");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.doesNotMatch(state.note ?? "", /\n/, state.state);
    for (const key of ["title", "text", "url"] as const) {
      assert.equal(typeof state.words[key], "string", `${state.state}: ${key}`);
    }
    assert.equal(typeof state.replies, "object", state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    words: state.words,
    replies: state.replies,
    signedOut: state.signedOut === true,
    keep: state.keep === true,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every state's made-up words reach its named state through shareState", () => {
  for (const state of states) {
    assert.equal(shareState(state.words).kind, EXPECTED_KINDS[state.state], state.state);
  }

  const short = shareState(stateNamed("A short note").words);
  assert.equal(short.kind, "ready");
  if (short.kind !== "ready") throw new Error("expected a ready short note");
  assert.ok(short.text.length > 0);
  assert.equal(short.source, null);

  const long = shareState(stateNamed("A long note").words);
  assert.equal(long.kind, "ready");
  if (long.kind !== "ready") throw new Error("expected a ready long note");
  assert.ok([...long.text].length > 300);
  assert.ok([...long.text].length <= SHARE_LIMIT);

  const tooLong = shareState(stateNamed("Too long to keep").words);
  assert.deepEqual(tooLong, {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
    source: "https://example.test/notes",
  });

  const link = stateNamed("A link with a title");
  const linked = shareState(link.words);
  assert.equal(linked.kind, "ready");
  if (linked.kind !== "ready") throw new Error("expected a ready link");
  assert.equal(linked.text, link.words.title);
  assert.equal(linked.source, link.words.url);

  assert.deepEqual(shareState(stateNamed("Nothing usable was shared").words), {
    kind: "empty",
    title: SHARE_EMPTY_TITLE,
    body: SHARE_EMPTY_BODY,
  });

  const signedOut = stateNamed("Signed out");
  assert.deepEqual(frameModel({
    signedIn: false,
    tab: "today",
    phase: "online",
    toast: null,
    share: shareState(signedOut.words),
    galleryAddress: "/share",
  }), { kind: "sign-in" });
});

test("the made-up replies carry saving, saved, refused and offline as the screen reads them", async () => {
  const saving = stateNamed("Saving");
  assert.deepEqual(saving.replies["POST /api/records"], { wait: true });
  assert.equal(saving.keep, true);

  const saved = stateNamed("Saved");
  assert.equal(saved.keep, true);
  const savedReply = saved.replies["POST /api/records"];
  assert.ok(savedReply && "status" in savedReply);
  assert.equal(savedReply.status, 201);
  const savedBody = savedReply.body as {
    item: { kind: string; text: string; importedAt: string };
    undoUntil: string;
  };
  const savedState = shareState(saved.words);
  assert.equal(savedState.kind, "ready");
  if (savedState.kind !== "ready") throw new Error("expected a ready saved note");
  assert.equal(savedBody.item.kind, "note");
  assert.equal(savedBody.item.text, savedState.text);
  assert.ok(Number.isFinite(Date.parse(savedBody.item.importedAt)));
  assert.ok(Number.isFinite(Date.parse(savedBody.undoUntil)));

  for (const name of ["Saving", "Saved", "The server refused it", "Offline"]) {
    const reply = stateNamed(name).replies["GET /api/projects"];
    assert.ok(reply && "status" in reply, name);
    assert.equal(reply.status, 200, name);
  }

  const savedRes = await fetchFromGallery(saved.replies, "/api/records", {
    method: "POST",
    body: JSON.stringify({ text: savedState.text, kind: "note" }),
  });
  assert.equal(savedRes.status, 201);
  const fetched = await savedRes.json() as { item: { text: string }; undoUntil: string };
  assert.equal(fetched.item.text, savedState.text);
  assert.ok(Number.isFinite(Date.parse(fetched.undoUntil)));

  const refused = stateNamed("The server refused it");
  assert.equal(refused.keep, true);
  const refusedReply = refused.replies["POST /api/records"];
  assert.ok(refusedReply && "status" in refusedReply);
  assert.equal(refusedReply.status, 400);
  const errorBody = refusedReply.body as { error: string };
  assert.equal(typeof errorBody.error, "string");
  assert.ok(errorBody.error.trim().length > 0);
  assert.doesNotMatch(errorBody.error, /!/);
  assert.equal(errorBody.error, "The note could not be saved. Try again.");
  const refusedRes = await fetchFromGallery(refused.replies, "/api/records", { method: "POST", body: "{}" });
  assert.equal(refusedRes.status, 400);
  const fetchedError = await refusedRes.json() as { error: string };
  assert.equal(fetchedError.error, errorBody.error);

  const offline = stateNamed("Offline");
  assert.deepEqual(offline.replies["POST /api/records"], { fail: true });

  const signedOut = stateNamed("Signed out");
  const sessionReply = signedOut.replies["GET /api/session"];
  assert.ok(sessionReply && "status" in sessionReply);
  assert.deepEqual(sessionReply.body, { signedIn: false });
});

test("the entries draw the real share screen and sign-in from the data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/share-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /export const entries = states\.map/);
  assert.match(entries, /from "\.\.\/share-note\.tsx"/);
  assert.match(entries, /from "\.\.\/screens\/SignIn\.tsx"/);
  assert.match(entries, /from "\.\/share-data\.ts"/);
  assert.match(entries, /<ShareNote\b/);
  assert.match(entries, /state=\{shareState\(state\.words\)\}/);
  assert.match(entries, /online=\{online\}/);
  assert.match(entries, /offlineWhy=\{online \? null : FRAME_OFFLINE_WHY\}/);
  assert.match(entries, /onDontKeep=\{/);
  assert.match(entries, /onOpenItem=\{/);
  assert.match(entries, /<SignIn\b/);
  assert.match(entries, /function AutoKeep\b/);
  assert.match(entries, /button\.click\(\)/);
  assert.doesNotMatch(entries, /from "\.\.\/screens\/Chat\.tsx"/);
  assert.doesNotMatch(entries, /from "\.\/(?!share-data\.ts)[a-z-]+-data\.ts"/);
  assert.doesNotMatch(entries, /function ShareNote\b/);
});

test("the share screen draws every branch it has with made-up text", () => {
  const component = readFileSync(
    fileURLToPath(new URL("../src/share-note.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(component, /from "\.\/share-model\.ts"/);
  assert.match(component, /from "\.\/capture\.tsx"/);
  assert.match(component, /<Page title=\{SHARE_TITLE\}>/);
  assert.match(component, /<Empty\b/);
  assert.match(component, /<ErrorState\b/);
  assert.match(component, /shareCheck\(draft\.text\)/);
  assert.match(component, /const off = reason !== null/);
  assert.match(component, /<Button type="submit" look="primary" wide waiting=\{busy\} disabled=\{off\} why=\{reason \?\? undefined\}>/);
  assert.match(component, /SHARE_KEEP_LABEL/);
  assert.match(component, /SHARE_DONT_KEEP_LABEL/);
  assert.match(component, /look="quiet"\s+wide/);
  assert.match(component, /SHARE_UNDO_LABEL/);
  assert.match(component, /SHARE_OPEN_ITEM_LABEL/);
  assert.match(component, /Couldn't keep the note:/);
  assert.match(component, /Keeping the note/);
  assert.doesNotMatch(component, /from "[^"]*gallery/);
});
