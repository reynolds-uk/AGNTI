import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiError } from "../src/api.ts";
import { markItemChecked } from "../src/item-api.ts";
import type { FetchLike } from "../src/item-api.ts";
import {
  ITEM_CHECKED_DONE_ANNOUNCEMENT,
  ITEM_CHECKED_DONE_LINE,
  ITEM_CHECKED_ERROR_REASON,
  ITEM_CHECKED_LABEL,
  ITEM_CHECKED_OFFLINE_WHY,
  ITEM_CHECKED_REPLACED_WHY,
  ITEM_CHECKED_TAKEN_BACK_WHY,
  ITEM_CHECKED_WAITING_LABEL,
  ITEM_CHECKED_WAITING_WHY,
  checkedActionSurface,
  checkedOffer,
  itemReaderView,
  withCheckedReply,
} from "../src/item-reader-model.ts";
import type { ItemData, ReadItemData } from "../src/item-reader-model.ts";
import { plainReason } from "../src/went-wrong.ts";

const NOW = new Date(2026, 11, 24, 10, 0, 0);
const SAVED = new Date(2026, 11, 23, 15, 30, 0).toISOString();

function item(overrides: Partial<ItemData> = {}): ItemData {
  return {
    id: 12,
    projectId: 4,
    kind: "decision",
    text: "Use oak cladding on the garden room.",
    origin: "said",
    passage: null,
    eventDate: "2026-12-22",
    validFrom: SAVED,
    validUntil: null,
    lastChecked: null,
    importedAt: SAVED,
    supersededBy: null,
    confidential: false,
    retractedAt: null,
    source: {
      id: 2,
      kind: "conversation",
      title: "Call with the joiner",
      locator: "Phone call",
      contentHash: null,
      sourceDate: null,
      importedAt: SAVED,
    },
    ...overrides,
  };
}

function sample(overrides: Partial<ReadItemData> = {}): ReadItemData {
  const record = item();
  return {
    item: record,
    project: { id: 4, name: "Garden room", life: "work" },
    source: record.source,
    supersedes: null,
    supersededBy: null,
    ...overrides,
  };
}

test("Mark as checked is offered for a current item of any kind, and not for a replaced or taken-back one", () => {
  assert.equal(ITEM_CHECKED_LABEL, "Mark as checked");
  assert.equal(ITEM_CHECKED_DONE_LINE, "Checked today");
  assert.equal(ITEM_CHECKED_DONE_ANNOUNCEMENT, "Marked as checked today.");
  for (const kind of ["fact", "decision", "commitment", "note"]) {
    assert.deepEqual(checkedOffer({ kind }), { offered: true }, kind);
  }
  assert.deepEqual(checkedOffer({ supersededBy: null, retracted: false }), { offered: true });
  assert.deepEqual(checkedOffer({ supersededBy: { id: 20 } }), {
    offered: false,
    why: ITEM_CHECKED_REPLACED_WHY,
  });
  assert.equal(ITEM_CHECKED_REPLACED_WHY, "This version has been replaced");
  assert.deepEqual(checkedOffer({ retracted: true }), {
    offered: false,
    why: ITEM_CHECKED_TAKEN_BACK_WHY,
  });
  assert.equal(ITEM_CHECKED_TAKEN_BACK_WHY, "This item was taken back");
});

test("the action says it is offline, waiting or refused with the server's words", () => {
  assert.deepEqual(checkedActionSurface({ online: true, item: {} }), {
    kind: "ready",
    label: ITEM_CHECKED_LABEL,
  });
  assert.deepEqual(checkedActionSurface({ online: false, item: {} }), {
    kind: "offline",
    label: ITEM_CHECKED_LABEL,
    why: ITEM_CHECKED_OFFLINE_WHY,
  });
  assert.equal(ITEM_CHECKED_OFFLINE_WHY, "You're offline");
  assert.deepEqual(checkedActionSurface({ online: true, item: {}, waiting: true }), {
    kind: "waiting",
    label: ITEM_CHECKED_WAITING_LABEL,
    why: ITEM_CHECKED_WAITING_WHY,
  });
  assert.equal(ITEM_CHECKED_WAITING_LABEL, "Marking as checked");
  assert.equal(ITEM_CHECKED_WAITING_WHY, "Marking as checked. Wait for it to finish.");

  for (const words of [
    "this item has already been replaced",
    "this item was taken back",
    "no such record",
  ]) {
    const refused = checkedActionSurface({
      online: true,
      item: {},
      failure: words,
    });
    assert.deepEqual(refused, { kind: "error", label: ITEM_CHECKED_LABEL, reason: words });
  }
  assert.deepEqual(checkedActionSurface({ online: true, item: {}, failure: "   " }), {
    kind: "error",
    label: ITEM_CHECKED_LABEL,
    reason: ITEM_CHECKED_ERROR_REASON,
  });
  assert.deepEqual(checkedActionSurface({
    online: true,
    item: { retracted: true },
  }), { kind: "not-offered", why: ITEM_CHECKED_TAKEN_BACK_WHY });
});

test("the line after the reply reads Checked today and only lastChecked changes", () => {
  const data = sample();
  assert.equal(itemReaderView(data, NOW).checkedLine, null);

  const reply = {
    item: {
      ...data.item,
      text: "Words changed by the reply are ignored.",
      kind: "fact",
      projectId: 99,
      lastChecked: NOW.toISOString(),
    },
  };
  const updated = withCheckedReply(data, reply);
  const view = itemReaderView(updated, NOW);
  assert.equal(view.checkedLine, ITEM_CHECKED_DONE_LINE);
  assert.equal(updated.item.lastChecked, NOW.toISOString());
  assert.equal(updated.item.text, data.item.text);
  assert.equal(updated.item.kind, data.item.kind);
  assert.equal(updated.item.projectId, data.item.projectId);
  assert.deepEqual(updated.item.source, data.item.source);
  assert.deepEqual(updated.project, data.project);
  assert.deepEqual(updated.supersedes, data.supersedes);
  assert.deepEqual(updated.supersededBy, data.supersededBy);

  const yesterday = new Date(NOW.getTime() - 24 * 60 * 60_000).toISOString();
  const earlier = withCheckedReply(data, { item: { ...data.item, lastChecked: yesterday } });
  assert.equal(itemReaderView(earlier, NOW).checkedLine, "Checked yesterday");

  const alreadyToday = withCheckedReply(updated, {
    item: { ...updated.item, lastChecked: new Date(NOW.getTime() + 60_000).toISOString() },
  });
  assert.equal(itemReaderView(alreadyToday, NOW).checkedLine, ITEM_CHECKED_DONE_LINE);

  assert.equal(withCheckedReply(data, { item: { ...data.item, lastChecked: null } }), data);
  assert.equal(withCheckedReply(data, { item: { ...data.item, id: 99, lastChecked: NOW.toISOString() } }), data);
  assert.equal(withCheckedReply(data, { item: { ...data.item, lastChecked: "not a date" } }), data);
});

test("markItemChecked sends one empty POST to the checked address and returns the item", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({
      item: { ...item(), lastChecked: NOW.toISOString() },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const reply = await markItemChecked(12, fetchFn);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/records/12/checked");
  assert.equal(calls[0]?.init.method, "POST");
  assert.equal(calls[0]?.init.credentials, "same-origin");
  const headers = calls[0]?.init.headers as Record<string, string>;
  assert.equal(headers["X-AGNTI"], "1");
  assert.equal(headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {});
  assert.equal(reply.item.id, 12);
  assert.equal(reply.item.lastChecked, NOW.toISOString());
});

test("markItemChecked shows the server's refusal words for each refusal", async () => {
  const refusals: Array<[number, string]> = [
    [409, "this item has already been replaced"],
    [409, "this item was taken back"],
    [404, "no such record"],
  ];
  for (const [status, words] of refusals) {
    const refused: FetchLike = async () => new Response(
      JSON.stringify({ error: words }),
      { status, headers: { "Content-Type": "application/json" } },
    );
    await assert.rejects(
      () => markItemChecked(12, refused),
      (error: unknown) => error instanceof ApiError
        && error.status === status
        && error.message === plainReason(words)
        && error.message !== words,
      `${status} ${words}`,
    );
  }
  await assert.rejects(() => markItemChecked(0, async () => new Response("{}")));
  const unreadable: FetchLike = async () => new Response(JSON.stringify({ item: { id: 12 } }), { status: 200 });
  await assert.rejects(
    () => markItemChecked(12, unreadable),
    (error: unknown) => error instanceof Error && error.message === "The answer from AGNTI could not be read. Try again.",
  );
});

test("the item reader sends the checked action and shows the reply without reading the item again", () => {
  const component = readFileSync(fileURLToPath(new URL("../src/item-reader.tsx", import.meta.url)), "utf8");
  assert.match(component, /markItemChecked/);
  assert.match(component, /withCheckedReply/);
  assert.match(component, /ITEM_CHECKED_LABEL/);
  assert.match(component, /ITEM_CHECKED_DONE_ANNOUNCEMENT/);
  assert.match(component, /role="status"/);
  assert.match(component, /role="alert"/);
});
