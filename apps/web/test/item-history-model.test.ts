import { test } from "node:test";
import assert from "node:assert/strict";
import { getItemHistory } from "../src/item-api.ts";
import type { FetchLike } from "../src/item-api.ts";
import { itemAddress } from "../src/item-reader-model.ts";
import type { ItemData, ItemReaderView } from "../src/item-reader-model.ts";
import {
  ITEM_HISTORY_ERROR_REASON,
  ITEM_HISTORY_ERROR_TITLE,
  ITEM_HISTORY_LOADING_LINE,
  ITEM_HISTORY_NO_PROJECT_THEN,
  ITEM_HISTORY_OFFLINE_BODY,
  ITEM_HISTORY_OFFLINE_WHY,
  ITEM_HISTORY_RETRY_LABEL,
  ITEM_HISTORY_THIS_ONE_LABEL,
  ITEM_HISTORY_TITLE,
  itemHasHistory,
  itemHistoryRows,
  itemHistorySurface,
  parseItemHistoryReply,
} from "../src/item-history-model.ts";

const NOW = new Date(2026, 11, 24, 10, 0, 0);

function at(day: number, hour = 9): string {
  return new Date(2026, 11, day, hour, 0, 0).toISOString();
}

function version(id: number, kind: ItemData["kind"], text: string, extra: Partial<ItemData> = {}): ItemData {
  const importedAt = extra.importedAt ?? at(20);
  return {
    id,
    projectId: null,
    kind,
    text,
    origin: "said",
    passage: null,
    eventDate: null,
    validFrom: importedAt,
    validUntil: null,
    lastChecked: null,
    importedAt,
    supersededBy: null,
    confidential: false,
    retractedAt: null,
    source: {
      id: 1,
      kind: "conversation",
      title: "Call with the joiner",
      locator: null,
      contentHash: null,
      sourceDate: null,
      importedAt,
    },
    ...extra,
  };
}

const OLD = version(11, "decision", "Use cedar cladding on the garden room.", {
  importedAt: at(20),
  validUntil: at(22),
  supersededBy: 12,
});
const MIDDLE = version(12, "note", "The cedar quote is held until Friday.", {
  importedAt: at(21),
  validUntil: at(23),
  supersededBy: 13,
});
const NEW = version(13, "decision", "Use birch cladding on the garden room.", {
  importedAt: at(23),
});
const HISTORY = [OLD, MIDDLE, NEW];

function viewWithHistory(current: ItemData = NEW): ItemReaderView {
  return {
    id: current.id,
    kind: current.kind,
    kindWords: "Decision",
    title: "Decision",
    itemTitle: current.text,
    text: current.text,
    dateWords: "yesterday",
    dateLine: "Saved 23rd December, 09:00",
    savedAt: "23rd December, 09:00",
    eventDateLine: null,
    checkedLine: null,
    validUntilLine: null,
    confidential: current.confidential === true,
    retracted: false,
    project: null,
    source: {
      title: "Call with the joiner",
      kind: "conversation",
      kindWords: "Conversation",
      locator: null,
      originWords: "You said it",
      passage: null,
      dateLine: null,
      line: "Call with the joiner · Conversation",
    },
    supersedes: current.id === 11 ? null : {
      id: 11,
      kind: "decision",
      kindWords: "Decision",
      text: OLD.text,
      dateLine: "",
      label: "Decision",
    },
    supersededBy: current.id === 13 ? null : {
      id: 13,
      kind: "decision",
      kindWords: "Decision",
      text: NEW.text,
      dateLine: "",
      label: "Decision",
    },
    replacedLine: null,
    copyText: current.text,
    label: current.text,
  };
}

test("an item has history only when it has a replacement either way", () => {
  assert.equal(itemHasHistory(viewWithHistory(NEW)), true);
  assert.equal(itemHasHistory(viewWithHistory(OLD)), true);
  const single = viewWithHistory(NEW);
  single.supersedes = null;
  single.supersededBy = null;
  assert.equal(itemHasHistory(single), false);
  assert.equal(itemHasHistory({ item: { id: 1, kind: "note", text: "One version" } }), false);
});

test("each version is one row newest first with its words, kind when different, until line and marks", () => {
  const rows = itemHistoryRows(HISTORY, { id: 13, kind: "decision" }, NOW);
  assert.deepEqual(rows.map((row) => row.id), [13, 12, 11]);
  assert.equal(rows[0]?.text, NEW.text);
  assert.equal(rows[0]?.showKind, false);
  assert.equal(rows[0]?.current, true);
  assert.equal(rows[0]?.untilLine, null);
  assert.match(rows[0]?.label ?? "", new RegExp(ITEM_HISTORY_THIS_ONE_LABEL));

  assert.equal(rows[1]?.text, MIDDLE.text);
  assert.equal(rows[1]?.showKind, true);
  assert.equal(rows[1]?.kindWords, "Note");
  assert.equal(rows[1]?.untilLine, "until the 23rd");
  assert.equal(rows[1]?.current, false);

  assert.equal(rows[2]?.text, OLD.text);
  assert.equal(rows[2]?.showKind, false);
  assert.equal(rows[2]?.untilLine, "until the 22nd");
  assert.equal(rows[2]?.confidential, false);

  assert.deepEqual(HISTORY.map((item) => item.id), [11, 12, 13], "the list is not changed");
});

test("a confidential version keeps the Confidential mark and an older date says its month", () => {
  const older = version(9, "fact", "The old roof quote was £900.", {
    importedAt: new Date(2026, 10, 28, 9, 0, 0).toISOString(),
    validUntil: new Date(2026, 10, 30, 9, 0, 0).toISOString(),
    confidential: true,
  });
  const rows = itemHistoryRows([older, NEW], { id: 13, kind: "decision" }, NOW);
  assert.equal(rows[1]?.confidential, true);
  assert.equal(rows[1]?.untilLine, "until 30th November");
  assert.match(rows[1]?.label ?? "", /Confidential/);
});

test("a version that was in another project says which project, and an unknown project is left out", () => {
  const movedOld = version(21, "note", "Order the tiles.", {
    projectId: 6,
    importedAt: at(20),
    validUntil: at(22),
    supersededBy: 22,
  });
  const movedNew = version(22, "note", "Order the tiles and the grout.", {
    projectId: 7,
    importedAt: at(22),
  });
  const projects = [{ id: 6, name: "Kitchen" }, { id: 7, name: "Garden room" }];
  const rows = itemHistoryRows([movedOld, movedNew], { id: 22, kind: "note", projectId: 7, projects }, NOW);
  assert.equal(rows[0]?.projectLine, null);
  assert.equal(rows[1]?.projectLine, "In Kitchen then");
  assert.match(rows[1]?.label ?? "", /In Kitchen then/);

  const toNoProject = version(21, "note", "Order the tiles.", { projectId: null });
  const fromNone = version(21, "note", "Order the tiles.", { projectId: 6 });
  const nowInProject = itemHistoryRows([toNoProject, movedNew], {
    id: 22, kind: "note", projectId: 7, projects,
  }, NOW);
  assert.equal(nowInProject[1]?.projectLine, ITEM_HISTORY_NO_PROJECT_THEN);
  assert.equal(ITEM_HISTORY_NO_PROJECT_THEN, "In no project then");
  const nowNoProject = itemHistoryRows([fromNone, movedNew], {
    id: 22, kind: "note", projectId: null, projects,
  }, NOW);
  assert.equal(nowNoProject[1]?.projectLine, "In Kitchen then");

  const unknown = itemHistoryRows([movedOld, movedNew], {
    id: 22, kind: "note", projectId: 7, projects: [{ id: 7, name: "Garden room" }],
  }, NOW);
  assert.equal(unknown[1]?.projectLine, null);
  assert.doesNotMatch(unknown[1]?.label ?? "", /In 6|Kitchen/);
});

test("the section is hidden for one version and for a history in an unexpected shape", () => {
  const single = viewWithHistory(NEW);
  single.supersedes = null;
  single.supersededBy = null;
  assert.deepEqual(itemHistorySurface({ online: true, view: single, open: false }), { kind: "hidden" });
  assert.deepEqual(
    itemHistorySurface({ online: true, hasVersions: true, open: true, history: [NEW] }),
    { kind: "hidden" },
  );
  for (const bad of [
    { history: "not a list" },
    { items: HISTORY },
    { history: [{ id: "13", kind: "decision", text: "Broken", importedAt: at(23) }] },
    { history: [{ id: 13, kind: "unknown", text: "Broken", importedAt: at(23) }] },
  ]) {
    assert.deepEqual(
      itemHistorySurface({ online: true, hasVersions: true, open: true, history: bad }),
      { kind: "hidden" },
      JSON.stringify(bad),
    );
  }
});

test("the section starts closed with no count, then asks and shows loading, error and offline states", () => {
  const view = viewWithHistory(NEW);
  assert.deepEqual(itemHistorySurface({ online: true, view, open: false }), {
    kind: "closed",
    title: ITEM_HISTORY_TITLE,
    count: null,
  });
  assert.deepEqual(itemHistorySurface({ online: true, view, open: false, history: HISTORY }), {
    kind: "closed",
    title: ITEM_HISTORY_TITLE,
    count: 3,
  });
  assert.deepEqual(itemHistorySurface({ online: true, view, open: true, loading: true }), {
    kind: "loading",
    title: ITEM_HISTORY_TITLE,
    count: null,
    label: ITEM_HISTORY_LOADING_LINE,
  });
  assert.deepEqual(
    itemHistorySurface({ online: true, view, open: true, error: ITEM_HISTORY_ERROR_REASON }),
    {
      kind: "error",
      title: ITEM_HISTORY_TITLE,
      count: null,
      errorTitle: ITEM_HISTORY_ERROR_TITLE,
      reason: ITEM_HISTORY_ERROR_REASON,
      retryLabel: ITEM_HISTORY_RETRY_LABEL,
    },
  );
  assert.deepEqual(itemHistorySurface({ online: false, view, open: true }), {
    kind: "offline",
    title: ITEM_HISTORY_TITLE,
    count: null,
    why: ITEM_HISTORY_OFFLINE_WHY,
    body: ITEM_HISTORY_OFFLINE_BODY,
  });
});

test("an opened section with a valid history shows every version newest first and its count", () => {
  const surface = itemHistorySurface({
    online: true,
    view: viewWithHistory(NEW),
    open: true,
    history: { history: HISTORY },
    now: NOW,
  });
  assert.equal(surface.kind, "versions");
  if (surface.kind !== "versions") throw new Error("expected versions");
  assert.equal(surface.title, ITEM_HISTORY_TITLE);
  assert.equal(surface.count, 3);
  assert.deepEqual(surface.rows.map((row) => row.id), [13, 12, 11]);
  assert.equal(surface.rows[2]?.untilLine, "until the 22nd");
});

test("the history request goes to the item's history address and keeps only the item number in the page address", async () => {
  const urls: string[] = [];
  const inits: RequestInit[] = [];
  const fake: FetchLike = async (url, init) => {
    urls.push(url);
    inits.push(init);
    return {
      status: 200,
      ok: true,
      json: async () => ({ history: HISTORY }),
    } as unknown as Response;
  };
  const items = await getItemHistory(12, fake);
  assert.deepEqual(urls, ["/api/records/12/history"]);
  assert.equal(inits[0]?.method, "GET");
  assert.equal(inits[0]?.credentials, "same-origin");
  assert.equal(items?.length, 3);
  assert.equal(parseItemHistoryReply({ history: HISTORY })?.length, 3);

  const badFake: FetchLike = async () => ({
    status: 200,
    ok: true,
    json: async () => ({ history: "not a list" }),
  } as unknown as Response);
  assert.equal(await getItemHistory(12, badFake), null);

  assert.equal(itemAddress("/chat", "?item=13&view=all", 12), "/chat?item=12&view=all");
  assert.doesNotMatch(itemAddress("/chat", "?item=13", 12), /version|history/);
});
