// T94-22: a second reader of the item sheet and the Correct sheet: what the server sends,
// what a screen shows, and the words a confidential item keeps to itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import {
  ITEM_CHECKED_ERROR_REASON,
  ITEM_CHECKED_LABEL,
  ITEM_CHECKED_OFFLINE_WHY,
  ITEM_READER_BAD_DATA_REASON,
  ITEM_READER_ERROR_REASON,
  ITEM_READER_ERROR_TITLE,
  ITEM_READER_LOADING_LABEL,
  ITEM_READER_NOT_FOUND_TITLE,
  ITEM_READER_OFFLINE_TITLE,
  ITEM_READER_TITLE,
  checkedActionSurface,
  checkedOffer,
  itemAddress,
  itemKindTitle,
  itemReaderAnnouncement,
  itemReaderSurface,
  itemReaderView,
  readItemId,
  searchWithItem,
  withCheckedReply,
} from "../src/item-reader-model.ts";
import type { ItemData, ReadItemData } from "../src/item-reader-model.ts";
import {
  ITEM_CORRECT_ERROR_REASON,
  ITEM_CORRECT_ERROR_TITLE,
  ITEM_CORRECT_OFFLINE_TITLE,
  ITEM_CORRECT_SAVING_LABEL,
  ITEM_CORRECT_TEXT_EMPTY,
  ITEM_CORRECT_TEXT_TOO_LONG,
  ITEM_CORRECT_UNCHANGED,
  checkCorrection,
  correctProjectField,
  correctProjectOptions,
  correctStartDraft,
  correctTextRows,
  correctionAnnouncement,
  correctionSurface,
  normalizeCorrectDraft,
} from "../src/item-correct-model.ts";
import type { CorrectDraft } from "../src/item-correct-model.ts";

const NOW = new Date(2026, 11, 28, 10, 0, 0);
const SAVED = new Date(2026, 11, 27, 10, 0, 0).toISOString();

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

test("a kind name from the prototype chain is titled Item and unknown kinds keep their plain fallback", () => {
  for (const odd of ["toString", "constructor", "valueOf", "__proto__", "hasOwnProperty", ""]) {
    assert.equal(itemKindTitle(odd), ITEM_READER_TITLE, odd);
  }
  for (const bad of [null, undefined, 7, {}, []]) {
    assert.equal(itemKindTitle(bad), ITEM_READER_TITLE, String(bad));
  }
  assert.equal(itemKindTitle("note"), "Note");
  assert.equal(itemKindTitle("decision"), "Decision");
  assert.equal(itemKindTitle("fact"), "Fact");
  assert.equal(itemKindTitle("commitment"), "Promise");
});

test("an item with every optional field missing still reads with plain defaults", () => {
  const minimal = {
    item: {
      id: 12,
      kind: "note",
      text: "Only the words.",
      origin: "said",
      importedAt: SAVED,
      passage: null,
      source: { kind: "conversation", title: "A call", locator: null },
    },
  } as unknown as ReadItemData;
  const view = itemReaderView(minimal, NOW);
  assert.equal(view.id, 12);
  assert.equal(view.kind, "note");
  assert.equal(view.kindWords, "Note");
  assert.equal(view.title, "Note");
  assert.equal(view.itemTitle, "Only the words.");
  assert.equal(view.text, "Only the words.");
  assert.equal(view.dateLine, `Saved ${when(new Date(SAVED))}`);
  assert.equal(view.project, null);
  assert.equal(view.supersedes, null);
  assert.equal(view.supersededBy, null);
  assert.equal(view.replacedLine, null);
  assert.equal(view.confidential, false);
  assert.equal(view.retracted, false);
  assert.equal(view.eventDateLine, null);
  assert.equal(view.checkedLine, null);
  assert.equal(view.validUntilLine, null);
  assert.equal(view.source.title, "A call");
  assert.equal(view.source.kindWords, "Conversation");
  assert.equal(view.source.originWords, "You said it");
  assert.equal(view.source.locator, null);
  assert.equal(view.source.dateLine, null);
  assert.equal(view.source.passage, null);
  assert.equal(view.source.line, "A call · Conversation");

  const empty = itemReaderView(null as never, NOW);
  assert.equal(empty.id, 0);
  assert.equal(empty.kind, "note");
  assert.equal(empty.title, ITEM_READER_TITLE);
  assert.equal(empty.dateLine, "Date not known");
  assert.equal(empty.savedAt, "date not known");
  assert.equal(empty.source.line, "Source not named · Conversation");
});

test("item and source text of 10,000 characters with control marks, an override and markup stay plain text", () => {
  const long = "word ".repeat(2000);
  const awkward = "\u0007\u202e<img src=x onerror=\"alert(1)\"><script>alert(1)</script>\nsecond line";
  const data = sample();
  data.item.text = `${long}\n${awkward}`;
  data.item.passage = awkward;
  data.item.source.title = "<b>Kitchen</b> & \"quotes\"";
  data.item.source.locator = "<script>loc</script>";
  data.source = data.item.source;

  const view = itemReaderView(data, NOW);
  assert.equal(view.text, `${long}\n${awkward}`);
  assert.equal(view.copyText, view.text);
  assert.equal(view.itemTitle, long.trim());
  assert.equal(view.source.passage, awkward);
  assert.equal(view.source.title, "<b>Kitchen</b> & \"quotes\"");
  assert.equal(view.source.locator, "<script>loc</script>");
  assert.equal(view.source.line, "<b>Kitchen</b> & \"quotes\" · Conversation · <script>loc</script>");
  assert.equal(view.label.includes(long), true);
});

// Flagged: item-reader-model's sourceView looks up the source kind and origin through the object prototype, so names like toString become functions in the source line.
test("a source kind or origin from the prototype chain falls back to the plain source words", {
  skip: "Flagged: item-reader-model's sourceView looks up the source kind and origin through the object prototype, so names like toString become functions in the source line",
}, () => {
  for (const odd of ["toString", "constructor", "valueOf", "__proto__"]) {
    const data = sample();
    data.item.source.kind = odd;
    data.source = data.item.source;
    (data.item as { origin: string }).origin = odd;
    const view = itemReaderView(data, NOW);
    assert.equal(view.source.kindWords, "Source", odd);
    assert.equal(view.source.originWords, "From the record", odd);
    assert.equal(view.source.line.includes("function"), false, odd);
  }
});

// Flagged: item-reader-model's safeDate accepts impossible calendar dates such as 2026-02-30 and shows them as 2nd March.
test("an impossible calendar date is not shifted to another day", {
  skip: "Flagged: item-reader-model's safeDate accepts impossible calendar dates such as 2026-02-30 and shows them as 2nd March",
}, () => {
  const data = sample();
  data.item.importedAt = "2026-02-30";
  data.item.eventDate = "2026-02-30";
  data.item.validUntil = "2026-02-30";
  data.item.lastChecked = "2026-02-30";
  data.item.source.sourceDate = "2026-02-30";
  data.source = data.item.source;
  const view = itemReaderView(data, NOW);
  assert.equal(view.dateLine, "Date not known");
  assert.equal(view.savedAt, "date not known");
  assert.equal(view.eventDateLine, null);
  assert.equal(view.validUntilLine, null);
  assert.equal(view.checkedLine, null);
  assert.equal(view.source.dateLine, null);

  const before = sample();
  const after = withCheckedReply(before, {
    item: { ...before.item, lastChecked: "2026-02-30" },
  });
  assert.equal(after, before);
});

test("dates at midnight, on a clock-change day and far in the future read in plain words", () => {
  const midnightNow = new Date(2026, 11, 28, 0, 0, 0);
  const data = sample();
  data.item.importedAt = new Date(2026, 11, 28, 0, 0, 0).toISOString();
  data.item.eventDate = "2026-03-29";
  data.item.validUntil = "9999-12-31";
  data.item.lastChecked = new Date(2026, 11, 28, 0, 0, 0).toISOString();
  data.item.source.sourceDate = "2026-03-29";
  data.source = data.item.source;
  const view = itemReaderView(data, midnightNow);
  assert.equal(view.dateWords, "today");
  assert.equal(view.dateLine, `Saved ${when(new Date(data.item.importedAt))}`);
  assert.match(view.dateLine, /28th December, 00:00$/);
  assert.equal(view.checkedLine, "Checked today");
  assert.equal(view.eventDateLine, "Event date 29th March");
  assert.equal(view.validUntilLine, "Valid until 31st December");
  assert.equal(view.source.dateLine, "Source dated 29th March");

  for (const bad of ["", "   ", "not a date", "2026-13-01"]) {
    const broken = sample();
    broken.item.importedAt = bad;
    broken.item.eventDate = bad;
    broken.item.validUntil = bad;
    broken.item.lastChecked = bad;
    broken.item.source.sourceDate = bad;
    broken.source = broken.item.source;
    const plain = itemReaderView(broken, NOW);
    assert.equal(plain.dateLine, "Date not known", bad);
    assert.equal(plain.savedAt, "date not known", bad);
    assert.equal(plain.dateWords, "", bad);
    assert.equal(plain.eventDateLine, null, bad);
    assert.equal(plain.validUntilLine, null, bad);
    assert.equal(plain.checkedLine, null, bad);
    assert.equal(plain.source.dateLine, null, bad);
  }
});

test("the reader surface follows offline, not found, error, loading and the item for any input", () => {
  const data = sample();
  const offline = itemReaderSurface({
    online: false,
    notFound: true,
    error: "bad",
    loading: true,
    data,
    now: NOW,
  });
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") assert.equal(offline.title, ITEM_READER_OFFLINE_TITLE);
  assert.equal(itemReaderSurface(null as never).kind, "offline");

  const missing = itemReaderSurface({
    online: true,
    notFound: true,
    error: "bad",
    loading: true,
    data,
    now: NOW,
  });
  assert.equal(missing.kind, "not-found");
  if (missing.kind === "not-found") assert.equal(missing.title, ITEM_READER_NOT_FOUND_TITLE);

  const failed = itemReaderSurface({ online: true, error: "bad", loading: true, data, now: NOW });
  assert.equal(failed.kind, "error");
  if (failed.kind === "error") {
    assert.equal(failed.title, ITEM_READER_ERROR_TITLE);
    assert.equal(failed.reason, "bad");
  }
  const blank = itemReaderSurface({
    online: true,
    error: 500 as unknown as string,
    now: NOW,
  });
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, ITEM_READER_ERROR_REASON);

  const loading = itemReaderSurface({ online: true, loading: true, data, now: NOW });
  assert.deepEqual(loading, { kind: "loading", label: ITEM_READER_LOADING_LABEL });
  assert.equal(itemReaderSurface({ online: true, data: null, reply: data, now: NOW }).kind, "one");

  for (const bad of [
    {},
    [],
    { item: null },
    { item: {} },
    { item: { id: 0 } },
    { item: { id: 1.5 } },
    { item: { id: "12" } },
  ]) {
    const state = itemReaderSurface({ online: true, data: bad as never, now: NOW });
    assert.equal(state.kind, "error", JSON.stringify(bad));
    if (state.kind === "error") {
      assert.equal(state.title, ITEM_READER_ERROR_TITLE);
      assert.equal(state.reason, ITEM_READER_BAD_DATA_REASON);
    }
  }
  assert.equal(itemReaderSurface({ online: true, data, now: new Date(NaN) }).kind, "one");
});

test("Mark as checked treats wrong shapes plainly, and not offered wins over offline", () => {
  assert.deepEqual(checkedOffer({ supersededBy: undefined, retracted: false }), { offered: true });
  assert.equal(checkedOffer({ supersededBy: 0 }).offered, false);
  assert.deepEqual(checkedActionSurface(null as never), {
    kind: "offline",
    label: ITEM_CHECKED_LABEL,
    why: ITEM_CHECKED_OFFLINE_WHY,
  });
  assert.equal(checkedActionSurface({ online: true, item: null as never }).kind, "ready");
  assert.equal(
    checkedActionSurface({ online: false, item: { supersededBy: { id: 2 } } }).kind,
    "not-offered",
  );
  assert.equal(
    checkedActionSurface({ online: false, item: {}, failure: "no" }).kind,
    "offline",
  );
  assert.equal(
    checkedActionSurface({ online: true, item: {}, waiting: true, failure: "no" }).kind,
    "waiting",
  );
  const wrongFailure = checkedActionSurface({
    online: true,
    item: {},
    failure: 500 as unknown as string,
  });
  assert.equal(wrongFailure.kind, "error");
  if (wrongFailure.kind === "error") {
    assert.equal(wrongFailure.reason, ITEM_CHECKED_ERROR_REASON);
  }
});

// Flagged: item-reader-model's withCheckedReply accepts a reply whose item id is missing or not a number, so a malformed reply still replaces lastChecked.
test("a checked reply without the item's own number changes nothing", {
  skip: "Flagged: item-reader-model's withCheckedReply accepts a reply whose item id is missing or not a number, so a malformed reply still replaces lastChecked",
}, () => {
  const data = sample();
  for (const reply of [
    { item: { lastChecked: NOW.toISOString() } },
    { item: { id: "12", lastChecked: NOW.toISOString() } },
    { item: { id: null, lastChecked: NOW.toISOString() } },
    { item: { id: 12.5, lastChecked: NOW.toISOString() } },
  ]) {
    assert.equal(withCheckedReply(data, reply), data, JSON.stringify(reply));
  }
});

test("a confidential item's kind title and live announcements never carry its words", () => {
  const hidden = "The private roof quote must not leave the item sheet.";
  const data = sample({
    item: item({ text: hidden, confidential: true, title: `Private: ${hidden}` }),
  });
  const loaded = itemReaderSurface({ online: true, data, now: NOW });
  assert.equal(loaded.kind, "one");
  if (loaded.kind !== "one") throw new Error("expected one");
  assert.equal(loaded.view.confidential, true);
  assert.equal(loaded.view.title, "Decision");
  assert.equal(loaded.view.title.includes("quote"), false);
  const announcement = itemReaderAnnouncement(loaded);
  assert.equal(announcement, "Item loaded.");
  assert.equal(announcement.includes(hidden), false);
  for (const state of [
    itemReaderSurface({ online: false, data, now: NOW }),
    itemReaderSurface({ online: true, loading: true, data, now: NOW }),
    itemReaderSurface({ online: true, notFound: true, data, now: NOW }),
    itemReaderSurface({ online: true, error: hidden, data, now: NOW }),
  ]) {
    assert.equal(itemReaderAnnouncement(state).includes(hidden), false, state.kind);
  }
  assert.equal(itemReaderAnnouncement({ kind: "error", title: hidden, reason: hidden }).includes(hidden), false);
});

// Flagged: item-reader-model's itemReaderView builds label from a confidential item's words, so its screen-reader name carries them.
test("a confidential item's words stay out of the label built for its screen-reader name", {
  skip: "Flagged: item-reader-model's itemReaderView builds label from a confidential item's words, so its screen-reader name carries them",
}, () => {
  const hidden = "The private roof quote must not reach any label.";
  const view = itemReaderView(
    sample({ item: item({ text: hidden, confidential: true, title: hidden }) }),
    NOW,
  );
  assert.equal(view.text, hidden);
  assert.equal(view.label.includes(hidden), false);
});

// Flagged: item-reader-model's sourceView shows a source address with a user name and password, keeping the password in the locator, line and label.
test("a source address with a user name and password does not show the password", {
  skip: "Flagged: item-reader-model's sourceView shows a source address with a user name and password, keeping the password in the locator, line and label",
}, () => {
  const pass = "p".repeat(12);
  const address = "https://reader:" + pass + "@example.test/page";
  for (const place of ["locator", "title"] as const) {
    const data = sample();
    data.item.source.kind = "web";
    data.item.source.title = place === "title" ? address : "A page";
    data.item.source.locator = place === "locator" ? address : null;
    data.source = data.item.source;
    const view = itemReaderView(data, NOW);
    assert.equal(JSON.stringify(view.source).includes(pass), false, place);
    assert.equal(view.label.includes(pass), false, place);
  }
});

test("the item address reads only a positive whole number and keeps other query words safe", () => {
  for (const bad of [
    "?item=7/../9",
    "?item=..",
    "?item=%2e%2e",
    "?item=12%2F2",
    "?item=12%25",
    "?item=12%00",
    "?item=999999999999999999999999",
    "?item=1e3",
    "?item=1%202",
    "?item=+",
    "?item=0x10",
    "?item=NaN",
    "?item=Infinity",
  ]) {
    assert.equal(readItemId(bad), null, bad);
  }
  for (const bad of [null, undefined, 12, {}, [], ["item=5"]]) {
    assert.equal(readItemId(bad), null, String(bad));
  }
  assert.equal(readItemId("?item=%31%32"), 12);

  assert.equal(searchWithItem("", 9), "?item=9");
  assert.equal(searchWithItem("?q=..%2F..&item=3", 9), "?q=..%2F..&item=9");
  assert.equal(searchWithItem("?q=a%2Fb&item=../x", null), "?q=a%2Fb");
  assert.equal(itemAddress("/projects/7", "?q=a%2Fb&item=../../x", 5), "/projects/7?q=a%2Fb&item=5");
  assert.equal(itemAddress("/projects/7", "?item=5", null), "/projects/7");

  for (const bad of [
    { id: "../x", name: "Bad" },
    { id: "9/../2", name: "Bad" },
    { id: 9.5, name: "Bad" },
    { id: 0, name: "Bad" },
  ]) {
    assert.equal(itemReaderView(sample({ project: bad as never }), NOW).project, null);
  }
  const ref = itemReaderView(
    sample({ supersedes: { id: "../9", kind: "note", text: "Old" } as never }),
    NOW,
  );
  assert.equal(ref.supersedes, null);
});

test("correction drafts and start drafts normalize missing, null and wrong-typed fields to plain values", () => {
  const empty = {
    text: "",
    kind: "note",
    originalText: "",
    originalKind: "note",
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  };
  for (const bad of [null, undefined, [], "text", 42, new Date(2026, 11, 28)]) {
    assert.deepEqual(normalizeCorrectDraft(bad), empty, String(bad));
    assert.deepEqual(correctStartDraft(bad), empty, String(bad));
  }
  assert.deepEqual(normalizeCorrectDraft({
    text: " Kept words ",
    kind: "fact",
    originalText: " Earlier ",
    originalKind: "decision",
    projectId: 7,
    projectName: "  Kitchen  ",
    originalProjectId: 8,
    originalProjectName: "  Garden  ",
    confidential: true,
  }), {
    text: " Kept words ",
    kind: "fact",
    originalText: " Earlier ",
    originalKind: "decision",
    projectId: 7,
    projectName: "Kitchen",
    originalProjectId: 8,
    originalProjectName: "Garden",
  });
  assert.deepEqual(normalizeCorrectDraft({
    text: 42,
    kind: "commitment",
    originalText: null,
    originalKind: "Decision",
    projectId: 0,
    projectName: "Kitchen",
    originalProjectId: "7",
    originalProjectName: "Garden",
  }), empty);
  const fallback = normalizeCorrectDraft({
    text: "Words",
    kind: "decision",
    projectId: 5,
    projectName: " Loft ",
  });
  assert.equal(fallback.originalText, "Words");
  assert.equal(fallback.originalKind, "decision");
  assert.equal(fallback.originalProjectId, 5);
  assert.equal(fallback.originalProjectName, "Loft");

  assert.deepEqual(correctStartDraft({
    kind: "fact",
    text: "The shed needs a new roof.",
    project: { id: 9, name: "  Loft  " },
    extra: "dropped",
  }), {
    text: "The shed needs a new roof.",
    kind: "fact",
    originalText: "The shed needs a new roof.",
    originalKind: "fact",
    projectId: 9,
    projectName: "Loft",
    originalProjectId: 9,
    originalProjectName: "Loft",
  });
});

test("Save needs a real change and counts characters, not UTF-16 units, up to 20,000", () => {
  const base: CorrectDraft = {
    text: "Use oak cladding.",
    kind: "decision",
    originalText: "Use oak cladding.",
    originalKind: "decision",
    projectId: 7,
    projectName: "Garden room",
    originalProjectId: 7,
    originalProjectName: "Garden room",
  };
  assert.deepEqual(checkCorrection(base), {
    ok: false,
    reason: ITEM_CORRECT_UNCHANGED,
    field: "unchanged",
  });
  assert.deepEqual(checkCorrection({ ...base, projectName: "A different name" }), {
    ok: false,
    reason: ITEM_CORRECT_UNCHANGED,
    field: "unchanged",
  });
  assert.deepEqual(checkCorrection({ ...base, text: "  Use oak cladding.  " }), {
    ok: false,
    reason: ITEM_CORRECT_UNCHANGED,
    field: "unchanged",
  });
  assert.deepEqual(checkCorrection({ ...base, text: "" }), {
    ok: false,
    reason: ITEM_CORRECT_TEXT_EMPTY,
    field: "text",
  });
  assert.deepEqual(checkCorrection(null as never), {
    ok: false,
    reason: ITEM_CORRECT_TEXT_EMPTY,
    field: "text",
  });

  const combined = "e\u0301";
  const atLimit = checkCorrection({ ...base, text: combined.repeat(20000) });
  assert.equal(atLimit.ok, true);
  if (atLimit.ok) assert.equal(atLimit.body.text, combined.repeat(20000));
  assert.deepEqual(checkCorrection({ ...base, text: combined.repeat(20001) }), {
    ok: false,
    reason: ITEM_CORRECT_TEXT_TOO_LONG,
    field: "text",
  });
  const tenK = checkCorrection({ ...base, text: "k".repeat(10000) });
  assert.equal(tenK.ok, true);
  if (tenK.ok) {
    assert.equal(tenK.body.text.length, 10000);
    assert.equal("projectId" in tenK.body, false);
  }
});

// Flagged: item-correct-model's checkCorrection keeps a null character in corrected words and sends it, while the Record machine may cut the text there.
test("a null character in corrected words is removed or refused before it is sent", {
  skip: "Flagged: item-correct-model's checkCorrection keeps a null character in corrected words and sends it, while the Record machine may cut the text there",
}, () => {
  for (const bad of ["\u0000", "   \u0000   ", "Ring\u0000the joiner"]) {
    const checked = checkCorrection({
      text: bad,
      kind: "note",
      originalText: "",
      originalKind: "note",
      projectId: null,
      projectName: "",
      originalProjectId: null,
      originalProjectName: "",
    });
    if (checked.ok) {
      assert.equal(checked.body.text.includes("\u0000"), false, JSON.stringify(bad));
    } else {
      assert.equal(checked.reason, ITEM_CORRECT_TEXT_EMPTY, JSON.stringify(bad));
    }
  }
});

test("a Work item is never offered a Personal project even when the draft names one", () => {
  const projects = [
    { id: 7, name: "Garden room", life: "work" as const },
    { id: 8, name: "Kitchen", life: "personal" as const },
    { id: 9, name: "Loft", life: "work" as const },
  ];
  const draft = {
    ...correctStartDraft({ kind: "fact", text: "The shed needs a roof.", project: projects[0] }),
    projectId: 8,
    projectName: "Kitchen",
  };
  const field = correctProjectField({ projects, draft });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.equal(field.options.some((option) => option.id === 8), false);
  assert.deepEqual(field.options.map((option) => option.id), [7, 9]);
  assert.equal(field.notice, "Only Work projects are shown: an item stays in Work or in Personal.");
  assert.equal(field.allowNone, false);
});

test("the project choices keep their order through 1,500 projects and skip bad or repeated entries", () => {
  const projects: { id: number; name: string; life: "work" | "personal" }[] = [];
  for (let i = 1; i <= 1500; i++) {
    projects.push({
      id: i,
      name: `Project ${i}`,
      life: i % 2 === 0 ? "personal" : "work",
    });
  }
  projects.splice(
    3,
    0,
    null as never,
    { id: 0, name: "No", life: "work" },
    { id: 2, name: "Repeat", life: "work" },
    { id: 5, name: "   ", life: "work" },
  );
  const options = correctProjectOptions(projects);
  assert.equal(options.length, 1500);
  assert.equal(options[0]?.id, 1);
  assert.equal(options[1499]?.id, 1500);
  assert.equal(options.some((option) => option.id === 2 && option.name === "Repeat"), false);

  const field = correctProjectField({
    projects,
    draft: correctStartDraft({ kind: "note", text: "Words" }),
  });
  assert.equal(field.kind, "choose");
  if (field.kind === "choose") {
    assert.equal(field.options.length, 1500);
    assert.equal(field.allowNone, true);
    assert.equal(field.notice, null);
  }
});

test("the correction text box rows stay between three and twelve for wrong, empty and 10,000-character words", () => {
  for (const bad of [null, undefined, 42, {}, [], true]) {
    assert.equal(correctTextRows(bad), 3, String(bad));
  }
  assert.equal(correctTextRows(""), 3);
  assert.equal(correctTextRows("   "), 3);
  assert.equal(correctTextRows("a".repeat(10_000)), 12);
  assert.equal(correctTextRows("line\n".repeat(20)), 12);
  assert.equal(correctTextRows("a".repeat(133)), 4);
  let previous = 3;
  for (const length of [0, 1, 44, 45, 88, 89, 132, 133, 220, 440, 10_000]) {
    const rows = correctTextRows("a".repeat(length));
    assert.equal(Number.isInteger(rows), true, String(length));
    assert.ok(rows >= 3 && rows <= 12, String(length));
    assert.ok(rows >= previous, String(length));
    previous = rows;
  }
});

test("the correction states follow offline, saving, failure and the check, and the announcement stays plain", () => {
  const readyDraft = {
    text: "Use birch cladding.",
    kind: "decision" as const,
    originalText: "Use oak cladding.",
    originalKind: "decision" as const,
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  };
  const offline = correctionSurface({
    online: false,
    saving: true,
    failure: "bad",
    draft: readyDraft,
  });
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, ITEM_CORRECT_OFFLINE_TITLE);
    assert.equal(offline.draft.text, readyDraft.text);
  }
  assert.equal(correctionAnnouncement(offline), "You're offline.");

  const saving = correctionSurface({
    online: true,
    saving: true,
    failure: "bad",
    draft: readyDraft,
  });
  assert.equal(saving.kind, "saving");
  if (saving.kind === "saving") assert.equal(saving.label, ITEM_CORRECT_SAVING_LABEL);
  assert.equal(correctionAnnouncement(saving), ITEM_CORRECT_SAVING_LABEL);

  for (const failure of ["  ", 500 as unknown as string, { message: "x" } as unknown as string]) {
    const failed = correctionSurface({ online: true, draft: { ...readyDraft, text: "" }, failure });
    assert.equal(failed.kind, "error", String(failure));
    if (failed.kind === "error") {
      assert.equal(failed.title, ITEM_CORRECT_ERROR_TITLE);
      assert.equal(failed.reason, ITEM_CORRECT_ERROR_REASON);
    }
  }

  const unchanged = correctionSurface({
    online: true,
    draft: { ...readyDraft, text: readyDraft.originalText },
  });
  assert.equal(unchanged.kind, "check");
  if (unchanged.kind === "check") assert.equal(unchanged.reason, ITEM_CORRECT_UNCHANGED);

  const ready = correctionSurface({
    online: true,
    draft: { ...readyDraft, confidential: true } as never,
  });
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") {
    assert.deepEqual(ready.body, { text: "Use birch cladding.", kind: "decision" });
    assert.equal("confidential" in ready.body, false);
  }

  for (const [state, expected] of [
    [null, ""],
    [[], ""],
    [{ kind: "unknown" }, ""],
    [{ kind: "saving", label: "", why: "", draft: readyDraft }, ITEM_CORRECT_SAVING_LABEL],
    [{ kind: "saving", label: 42, why: "", draft: readyDraft }, ITEM_CORRECT_SAVING_LABEL],
    [ready, ""],
    [unchanged, ""],
  ] as const) {
    assert.equal(correctionAnnouncement(state as never), expected);
  }
});
