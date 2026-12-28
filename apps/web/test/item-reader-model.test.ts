import { test } from "node:test";
import assert from "node:assert/strict";
import { recentDay, when } from "../src/dates.ts";
import {
  ITEM_READER_ERROR_REASON,
  ITEM_READER_ERROR_TITLE,
  ITEM_READER_LOADING_LABEL,
  ITEM_READER_NOT_FOUND_BODY,
  ITEM_READER_NOT_FOUND_TITLE,
  ITEM_READER_OFFLINE_BODY,
  ITEM_READER_OFFLINE_TITLE,
  ITEM_READER_OFFLINE_WHY,
  ITEM_READER_REPLACED_BY_LABEL,
  ITEM_READER_TITLE,
  itemAddress,
  itemKindTitle,
  itemReaderAnnouncement,
  itemReaderSurface,
  itemReaderView,
  readItemId,
  searchWithItem,
} from "../src/item-reader-model.ts";
import type { ReadItemData } from "../src/item-reader-model.ts";

const NOW = new Date(2026, 11, 24, 10, 0, 0);
const SAVED = new Date(2026, 11, 23, 15, 30, 0).toISOString();

function sample(overrides: Partial<ReadItemData> = {}): ReadItemData {
  return {
    item: {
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
    },
    project: { id: 4, name: "Garden room", life: "work" },
    source: {
      id: 2,
      kind: "conversation",
      title: "Call with the joiner",
      locator: "Phone call",
      contentHash: null,
      sourceDate: null,
      importedAt: SAVED,
    },
    supersedes: null,
    supersededBy: null,
    ...overrides,
  };
}

test("the item number is read from the address and kept across other query words", () => {
  assert.equal(readItemId("?item=12"), 12);
  assert.equal(readItemId("?view=all&item=7&theme=dark"), 7);
  assert.equal(readItemId("item=5"), 5);
  for (const bad of ["", "?item=", "?item=0", "?item=-2", "?item=1.5", "?item=abc", "?item=12x", null, undefined, 7]) {
    assert.equal(readItemId(bad), null, String(bad));
  }
  assert.equal(searchWithItem("", 12), "?item=12");
  assert.equal(searchWithItem("?view=all&item=3", 12), "?view=all&item=12");
  assert.equal(searchWithItem("?view=all&item=3", null), "?view=all");
  assert.equal(searchWithItem("?item=3", null), "");
  assert.equal(itemAddress("/chat", "?view=all", 9), "/chat?view=all&item=9");
  assert.equal(itemAddress("/chat", "?item=9", null), "/chat");
});

test("the view says the kind, plain date, text, project link and source of a note", () => {
  const view = itemReaderView(sample(), NOW);
  assert.equal(view.id, 12);
  assert.equal(view.kind, "decision");
  assert.equal(view.kindWords, "Decision");
  assert.equal(view.title, "Decision");
  assert.equal(view.itemTitle, "Use oak cladding on the garden room.");
  assert.equal(view.text, "Use oak cladding on the garden room.");
  assert.equal(view.dateWords, recentDay(new Date(SAVED), NOW));
  assert.equal(view.dateWords, "yesterday");
  assert.equal(view.savedAt, when(new Date(SAVED)));
  assert.equal(view.dateLine, `Saved ${when(new Date(SAVED))}`);
  assert.equal(view.project?.name, "Garden room");
  assert.equal(view.project?.href, "/projects?project=4");
  assert.equal(view.source.title, "Call with the joiner");
  assert.equal(view.source.kindWords, "Conversation");
  assert.equal(view.source.originWords, "You said it");
  assert.equal(view.source.locator, "Phone call");
  assert.equal(view.eventDateLine, "Event date 22nd December");
  assert.equal(view.copyText, view.text);
  assert.equal(view.replacedLine, null);
  assert.match(view.label, /^Decision, Saved .*Use oak cladding/);
});

test("the sheet title is each kind in a word, source when named so, and Item for an unknown kind", () => {
  const expected: Record<string, string> = {
    note: "Note",
    decision: "Decision",
    fact: "Fact",
    commitment: "Promise",
  };
  for (const [kind, words] of Object.entries(expected)) {
    const data = sample();
    data.item.kind = kind as ReadItemData["item"]["kind"];
    const view = itemReaderView(data, NOW);
    assert.equal(view.title, words, kind);
    assert.equal(itemKindTitle(kind), words, kind);
  }
  assert.equal(itemKindTitle("source"), "Source");
  const unknown = sample();
  (unknown.item as { kind: string }).kind = "mystery";
  assert.equal(itemReaderView(unknown, NOW).title, ITEM_READER_TITLE);
  assert.equal(itemReaderView(unknown, NOW).title, "Item");
});

test("the project row is whole in the model when there is one and left out when there is none", () => {
  const longName = "Roof repair and the long garden room quote for the whole summer and the long hallway beside it";
  const withProject = itemReaderView(sample({
    project: { id: 4, name: longName, life: "work" },
  }), NOW);
  assert.equal(withProject.project?.name, longName);
  assert.equal(withProject.project?.href, "/projects?project=4");
  assert.equal(withProject.project?.lifeWords, "Work");

  const withoutProject = itemReaderView(sample({ project: null }), NOW);
  assert.equal(withoutProject.project, null);
});

test("a superseded item names its replacement and a replaced item names what came before", () => {
  const data = sample();
  data.item.supersededBy = 13;
  data.item.replacedBy = {
    id: 13,
    kind: "decision",
    text: "Use birch cladding on the garden room.",
    importedAt: SAVED,
  };
  data.supersededBy = data.item.replacedBy;
  data.supersedes = {
    id: 11,
    kind: "decision",
    text: "Use cedar cladding on the garden room.",
    importedAt: SAVED,
  };
  data.item.supersedes = data.supersedes;

  const view = itemReaderView(data, NOW);
  assert.equal(view.supersededBy?.id, 13);
  assert.equal(view.supersededBy?.kindWords, "Decision");
  assert.equal(view.supersededBy?.text, "Use birch cladding on the garden room.");
  assert.equal(view.supersedes?.id, 11);
  assert.equal(view.replacedLine, `${ITEM_READER_REPLACED_BY_LABEL} Decision: Use birch cladding on the garden room.`);
  assert.match(view.replacedLine ?? "", /^Replaced by/);
});

test("a source with a long passage and locator is kept whole for reading", () => {
  const long = "Scaffold hire is included for two working days. Clearing the gutters and the old felt is priced separately. ".repeat(4).trim();
  const data = sample();
  data.item.kind = "fact";
  data.item.origin = "checked";
  data.item.passage = long;
  data.item.source.kind = "pack";
  data.item.source.title = "Quotes and measurements for the roof repair and the garden room";
  data.item.source.locator = "quotes-and-measurements.md, line 42";
  data.source = data.item.source;
  data.item.confidential = true;
  data.item.retractedAt = SAVED;

  const view = itemReaderView(data, NOW);
  assert.equal(view.kindWords, "Fact");
  assert.equal(view.source.kindWords, "Pack");
  assert.equal(view.source.originWords, "Checked against its source");
  assert.equal(view.source.passage, long);
  assert.equal(view.source.locator, "quotes-and-measurements.md, line 42");
  assert.equal(view.confidential, true);
  assert.equal(view.retracted, true);
});

test("the reader has designed offline, loading, not found, error and one states", () => {
  const offline = itemReaderSurface({ online: false, data: sample(), now: NOW });
  assert.deepEqual(offline, {
    kind: "offline",
    title: ITEM_READER_OFFLINE_TITLE,
    body: ITEM_READER_OFFLINE_BODY,
    why: ITEM_READER_OFFLINE_WHY,
  });
  assert.equal(itemReaderAnnouncement(offline), "You're offline.");

  const loading = itemReaderSurface({ online: true, loading: true, now: NOW });
  assert.deepEqual(loading, { kind: "loading", label: ITEM_READER_LOADING_LABEL });
  assert.equal(itemReaderAnnouncement(loading), ITEM_READER_LOADING_LABEL);

  const missing = itemReaderSurface({ online: true, notFound: true, now: NOW });
  assert.deepEqual(missing, {
    kind: "not-found",
    title: ITEM_READER_NOT_FOUND_TITLE,
    body: ITEM_READER_NOT_FOUND_BODY,
  });
  assert.equal(itemReaderAnnouncement(missing), `${ITEM_READER_NOT_FOUND_TITLE}.`);

  const failed = itemReaderSurface({ online: true, error: "no such record", now: NOW });
  assert.deepEqual(failed, {
    kind: "error",
    title: ITEM_READER_ERROR_TITLE,
    reason: "no such record",
  });
  assert.equal(itemReaderSurface({ online: true, error: "   ", now: NOW }).kind, "error");
  const fallback = itemReaderSurface({ online: true, error: "", now: NOW });
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, ITEM_READER_ERROR_REASON);
  assert.equal(itemReaderAnnouncement(failed), "");

  const loaded = itemReaderSurface({ online: true, data: sample(), now: NOW });
  assert.equal(loaded.kind, "one");
  if (loaded.kind !== "one") throw new Error("expected one");
  assert.equal(loaded.view.project?.href, "/projects?project=4");
  assert.equal(itemReaderAnnouncement(loaded), "Item loaded.");
});
