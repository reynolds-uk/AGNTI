import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/item-reader-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { ApiError } from "../src/api.ts";
import { getItem } from "../src/item-api.ts";
import {
  ITEM_READER_ERROR_REASON,
  ITEM_READER_ERROR_TITLE,
  ITEM_READER_LOADING_LABEL,
  ITEM_READER_NOT_FOUND_TITLE,
  ITEM_READER_OFFLINE_WHY,
  itemReaderSurface,
} from "../src/item-reader-model.ts";

type GalleryState = (typeof states)[number];

const NOW = new Date("2026-12-24T10:00:00.000Z");
const STATE_NAMES = [
  "Loading",
  "A note",
  "A long source",
  "A superseded decision",
  "Replaces an old decision",
  "A confidential note",
  "A taken-back item",
  "Not found",
  "Couldn't load the item",
  "Offline",
];

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "A note": "one",
  "A long source": "one",
  "A superseded decision": "one",
  "Replaces an old decision": "one",
  "A confidential note": "one",
  "A taken-back item": "one",
  "Not found": "not-found",
  "Couldn't load the item": "error",
  Offline: "offline",
};

const EXPECTED_REPLIES: Record<string, string> = {
  Loading: "GET /api/records/301",
  "A note": "GET /api/records/302",
  "A long source": "GET /api/records/303",
  "A superseded decision": "GET /api/records/304",
  "Replaces an old decision": "GET /api/records/305",
  "A confidential note": "GET /api/records/309",
  "A taken-back item": "GET /api/records/310",
  "Not found": "GET /api/records/306",
  "Couldn't load the item": "GET /api/records/308",
  Offline: "GET /api/records/307",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing item reader gallery state: ${name}`);
  return found;
}

function keyFor(state: GalleryState): string {
  const keys = Object.keys(state.replies);
  assert.equal(keys.length, 1, state.state);
  return keys[0]!;
}

function idFor(state: GalleryState): number {
  const match = /^GET \/api\/records\/(\d+)$/.exec(keyFor(state));
  if (!match) throw new Error(`unexpected item reader reply key: ${keyFor(state)}`);
  return Number(match[1]);
}

function fetchFn(state: GalleryState): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(state.replies, input, init)) as typeof fetch;
}

async function surfaceFor(state: GalleryState) {
  const reply = Object.values(state.replies)[0];
  if (!reply) throw new Error(`missing item reader reply: ${state.state}`);
  if ("wait" in reply) {
    return itemReaderSurface({ online: true, loading: true, now: NOW });
  }
  if ("fail" in reply) {
    return itemReaderSurface({ online: false, now: NOW });
  }
  try {
    const data = await getItem(idFor(state), fetchFn(state));
    if (reply.status >= 400) throw new Error("expected the reader to refuse the error reply");
    return itemReaderSurface({ online: true, data, now: NOW });
  } catch (error) {
    if (state.state === "Not found") {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 404);
      return itemReaderSurface({ online: true, notFound: true, now: NOW });
    }
    return itemReaderSurface({
      online: true,
      error: error instanceof Error ? error.message : "unknown",
      now: NOW,
    });
  }
}

test("the item reader gallery lists its ten named states with plain notes and one reply each", () => {
  assert.equal(states.every((state) => state.surface === "Item reader"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const key = keyFor(state);
    assert.equal(key, EXPECTED_REPLIES[state.state], state.state);
    assert.match(key, /^GET \/api\/records\/\d+$/);
    assert.ok(idFor(state) >= 1);
  }
});

test("every state passes through the item reader and gets its named state", async () => {
  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const loading = await surfaceFor(stateNamed("Loading"));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, ITEM_READER_LOADING_LABEL);

  const note = await surfaceFor(stateNamed("A note"));
  assert.equal(note.kind, "one");
  if (note.kind !== "one") throw new Error("expected one");
  assert.equal(note.view.kindWords, "Note");
  assert.equal(note.view.title, "Note");
  assert.equal(note.view.project?.name, "Garden room");
  assert.equal(note.view.project?.href, "/projects?project=7");
  assert.equal(note.view.source.title, "Call with the joiner");
  assert.equal(note.view.dateWords, "yesterday");

  const long = await stateNamed("A long source");
  const longReply = long.replies[keyFor(long)];
  if (!longReply || !("status" in longReply)) throw new Error("expected a reply");
  const longData = await getItem(idFor(long), fetchFn(long));
  assert.ok((longData.item.source.locator ?? "").length > 40);
  assert.ok((longData.item.passage ?? "").length > 100);
  assert.ok(longData.item.source.title.length > 40);
  assert.ok((longData.item.text.length + (longData.item.passage ?? "").length) > 300);
  const longSurface = await surfaceFor(long);
  if (longSurface.kind !== "one") throw new Error("expected one");
  assert.match(longSurface.view.source.locator ?? "", /line 42/);
  assert.equal(longSurface.view.title, "Fact");
  assert.ok((longSurface.view.project?.name.length ?? 0) > 40, "long project name must wrap");

  const superseded = await surfaceFor(stateNamed("A superseded decision"));
  assert.equal(superseded.kind, "one");
  if (superseded.kind !== "one") throw new Error("expected one");
  assert.equal(superseded.view.supersededBy?.id, 305);
  assert.match(superseded.view.replacedLine ?? "", /^Replaced by Decision: Use birch/);

  const replaces = await surfaceFor(stateNamed("Replaces an old decision"));
  assert.equal(replaces.kind, "one");
  if (replaces.kind !== "one") throw new Error("expected one");
  assert.equal(replaces.view.supersedes?.id, 304);
  assert.equal(replaces.view.supersedes?.kindWords, "Decision");
  assert.match(replaces.view.supersedes?.text ?? "", /^Use cedar cladding/);

  const confidential = await surfaceFor(stateNamed("A confidential note"));
  assert.equal(confidential.kind, "one");
  if (confidential.kind !== "one") throw new Error("expected one");
  assert.equal(confidential.view.confidential, true);
  assert.match(confidential.view.text, /£1,240/);

  const retracted = await surfaceFor(stateNamed("A taken-back item"));
  assert.equal(retracted.kind, "one");
  if (retracted.kind !== "one") throw new Error("expected one");
  assert.equal(retracted.view.retracted, true);
  assert.match(retracted.view.text, /£45/);

  const missing = await surfaceFor(stateNamed("Not found"));
  assert.equal(missing.kind, "not-found");
  if (missing.kind !== "not-found") throw new Error("expected not found");
  assert.equal(missing.title, ITEM_READER_NOT_FOUND_TITLE);

  const failed = await surfaceFor(stateNamed("Couldn't load the item"));
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.title, ITEM_READER_ERROR_TITLE);
  assert.equal(failed.reason, ITEM_READER_ERROR_REASON);

  const offline = await surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.why, ITEM_READER_OFFLINE_WHY);
});

test("the not-found reply is a plain 404 and every error reply has only error words", () => {
  const missing = stateNamed("Not found");
  const reply = Object.values(missing.replies)[0];
  assert.ok(reply && "status" in reply);
  assert.equal(reply.status, 404);
  assert.deepEqual(reply.body, { error: "no such record" });
  assert.equal(ITEM_READER_ERROR_TITLE, "Couldn't load the item");

  const failed = stateNamed("Couldn't load the item");
  const failedReply = Object.values(failed.replies)[0];
  assert.ok(failedReply && "status" in failedReply);
  assert.equal(failedReply.status, 500);
  assert.deepEqual(failedReply.body, { error: ITEM_READER_ERROR_REASON });

  const readable = stateNamed("A note");
  const itemReply = Object.values(readable.replies)[0];
  if (!itemReply || !("status" in itemReply)) throw new Error("expected a reply");
  assert.equal(itemReply.status, 200);
  assert.doesNotMatch(JSON.stringify(itemReply.body), /!/);
});

// An empty list, many items, signed out, something waiting for a yes and a very large number cannot happen on the item reader: it shows one item at a time, a missing number gives Not found, signing out leaves for the Sign in screen, and it has no approvals or counts.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A long source");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "not-found", "one", "error", "offline"]) {
    assert.ok(kinds.has(kind), kind);
  }
  for (const special of [
    "A long source",
    "A superseded decision",
    "Replaces an old decision",
    "A confidential note",
    "A taken-back item",
    "Not found",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const failedReply = stateNamed("Couldn't load the item").replies[EXPECTED_REPLIES["Couldn't load the item"]];
  assert.ok(failedReply && "status" in failedReply && failedReply.status >= 400, "failure can be tried again");

  for (const state of states) {
    assert.deepEqual(Object.keys(state.replies), [EXPECTED_REPLIES[state.state]], state.state);
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies).sort(([a], [b]) => a.localeCompare(b)),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("the entries draw the real reader and the component has its plain reader parts", () => {
  const entries = readFileSync(fileURLToPath(new URL("../src/gallery/item-reader-entries.tsx", import.meta.url)), "utf8");
  assert.match(entries, /from "\.\.\/item-reader\.tsx"/);
  assert.match(entries, /<ItemReader\b/);
  assert.match(entries, /SyncOnline/);

  const component = readFileSync(fileURLToPath(new URL("../src/item-reader.tsx", import.meta.url)), "utf8");
  assert.match(component, /<Sheet\b/);
  assert.match(component, /max-w-reading/);
  assert.match(component, /openItem/);
  assert.match(component, /project\.href/);
  assert.match(component, /ITEM_READER_PROJECT_LABEL/);
  assert.match(component, /title=\{project\.name\}/);
  assert.match(component, /ChevronRight/);
  assert.match(component, /surface\.view\.title/);
  assert.doesNotMatch(component, /<Tag>\{view\.kindWords\}<\/Tag>/);
  assert.match(component, /ITEM_READER_REPLACED_BY_LABEL/);
  assert.match(component, /ITEM_READER_REPLACES_LABEL/);
  assert.match(component, /<ErrorState[\s\S]*?onRetry=/);
  assert.match(component, /<CopyButton\b/);
  assert.match(component, /<WrongButton\b/);
  assert.match(component, /role="status" className="sr-only"/);
});

test("every made-up date is near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

  const checkIso = (value: unknown, label: string) => {
    assert.equal(typeof value, "string", label);
    assert.match(String(value), iso, label);
    const time = Date.parse(String(value));
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };
  const checkDay = (value: unknown, label: string) => {
    assert.equal(typeof value, "string", label);
    assert.match(String(value), dayPattern, label);
    const time = Date.parse(`${String(value)}T12:00:00.000Z`);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };

  for (const state of states) {
    for (const reply of Object.values(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const body = reply.body as {
        item: {
          text: string;
          importedAt: string;
          validFrom: string;
          eventDate: string | null;
          validUntil: string | null;
          lastChecked: string | null;
          retractedAt: string | null;
          passage: string | null;
          source: { title: string; locator: string | null; importedAt: string };
        };
        project: { name: string } | null;
        source: { title: string; importedAt: string };
        supersedes: { text: string; importedAt: string } | null;
        supersededBy: { text: string; importedAt: string } | null;
      };
      const label = state.state;
      checkIso(body.item.importedAt, `${label}: importedAt`);
      checkIso(body.item.validFrom, `${label}: validFrom`);
      checkIso(body.item.source.importedAt, `${label}: source importedAt`);
      checkIso(body.source.importedAt, `${label}: top source importedAt`);
      if (body.item.eventDate !== null) checkDay(body.item.eventDate, `${label}: eventDate`);
      if (body.item.validUntil !== null) checkIso(body.item.validUntil, `${label}: validUntil`);
      if (body.item.lastChecked !== null) checkIso(body.item.lastChecked, `${label}: lastChecked`);
      if (body.item.retractedAt !== null) checkIso(body.item.retractedAt, `${label}: retractedAt`);
      for (const ref of [body.supersedes, body.supersededBy]) {
        if (ref !== null) checkIso(ref.importedAt, `${label}: ref importedAt`);
      }
      assert.doesNotMatch(body.item.text, /!/, label);
      assert.doesNotMatch(body.item.source.title, /!/, label);
      assert.doesNotMatch(body.item.passage ?? "", /!/, label);
      assert.doesNotMatch(body.project?.name ?? "", /!/, label);
      assert.doesNotMatch(JSON.stringify(body), /[$€]/, `${label}: money in pounds`);
    }
  }
});
