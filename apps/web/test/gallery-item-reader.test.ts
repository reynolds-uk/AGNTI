import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/item-reader-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { ApiError } from "../src/api.ts";
import { getItem } from "../src/item-api.ts";
import {
  ITEM_READER_ERROR_TITLE,
  ITEM_READER_LOADING_LABEL,
  ITEM_READER_NOT_FOUND_TITLE,
  ITEM_READER_OFFLINE_WHY,
  itemReaderSurface,
} from "../src/item-reader-model.ts";

type GalleryState = (typeof states)[number];

const NOW = new Date();
const STATE_NAMES = [
  "Loading",
  "A note",
  "A long source",
  "A superseded decision",
  "Not found",
  "Offline",
];

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "A note": "one",
  "A long source": "one",
  "A superseded decision": "one",
  "Not found": "not-found",
  Offline: "offline",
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

test("the item reader gallery lists its six named states with plain notes and one reply each", () => {
  assert.equal(states.every((state) => state.surface === "Item reader"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const key = keyFor(state);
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
  const longSurface = await surfaceFor(long);
  if (longSurface.kind !== "one") throw new Error("expected one");
  assert.match(longSurface.view.source.locator ?? "", /line 42/);

  const superseded = await surfaceFor(stateNamed("A superseded decision"));
  assert.equal(superseded.kind, "one");
  if (superseded.kind !== "one") throw new Error("expected one");
  assert.equal(superseded.view.supersededBy?.id, 305);
  assert.match(superseded.view.replacedLine ?? "", /^Replaced by Decision: Use birch/);

  const missing = await surfaceFor(stateNamed("Not found"));
  assert.equal(missing.kind, "not-found");
  if (missing.kind !== "not-found") throw new Error("expected not found");
  assert.equal(missing.title, ITEM_READER_NOT_FOUND_TITLE);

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

  const readable = stateNamed("A note");
  const itemReply = Object.values(readable.replies)[0];
  if (!itemReply || !("status" in itemReply)) throw new Error("expected a reply");
  assert.equal(itemReply.status, 200);
  assert.doesNotMatch(JSON.stringify(itemReply.body), /!/);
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
  assert.match(component, /view\.project\.href/);
  assert.match(component, /ITEM_READER_REPLACED_BY_LABEL/);
  assert.match(component, /<CopyButton\b/);
  assert.match(component, /<WrongButton\b/);
  assert.match(component, /role="status" className="sr-only"/);
});
