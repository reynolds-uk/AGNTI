import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiError } from "../src/api.ts";
import { replaceItem } from "../src/item-api.ts";
import type { FetchLike } from "../src/item-api.ts";
import {
  CORRECT_KIND_OPTIONS,
  ITEM_CORRECT_CONFIDENTIAL_LINE,
  ITEM_CORRECT_ERROR_REASON,
  ITEM_CORRECT_HINT,
  ITEM_CORRECT_OFFLINE_BODY,
  ITEM_CORRECT_OFFLINE_TITLE,
  ITEM_CORRECT_OFFLINE_WHY,
  ITEM_CORRECT_PROMISE_WHY,
  ITEM_CORRECT_REPLACED_WHY,
  ITEM_CORRECT_SAVING_LABEL,
  ITEM_CORRECT_SAVING_WHY,
  ITEM_CORRECT_TAKEN_BACK_WHY,
  ITEM_CORRECT_TEXT_EMPTY,
  ITEM_CORRECT_TEXT_TOO_LONG,
  ITEM_CORRECT_UNCHANGED,
  checkCorrection,
  correctStartDraft,
  correctTextRows,
  correctionAnnouncement,
  correctionOffer,
  correctionSurface,
} from "../src/item-correct-model.ts";
import type { CorrectDraft } from "../src/item-correct-model.ts";

const SAVED = "2026-12-26T10:00:00.000Z";

function draft(text: string, kind: CorrectDraft["kind"], originalText = "Use oak cladding.", originalKind: CorrectDraft["kind"] = "decision"): CorrectDraft {
  return {
    text,
    kind,
    originalText,
    originalKind,
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  };
}

const ITEM_REPLY = {
  id: 13,
  kind: "decision",
  text: "Use birch cladding.",
  origin: "said",
  passage: null,
  importedAt: SAVED,
  retractedAt: null,
  source: {
    id: 2,
    kind: "conversation",
    title: "Corrected in AGNTI",
    locator: "record:12:corrected",
    importedAt: SAVED,
  },
};

test("Correct is offered for a current fact, decision or note", () => {
  for (const kind of ["fact", "decision", "note"] as const) {
    assert.deepEqual(correctionOffer({ kind, supersededBy: null, retracted: false }), { offered: true });
    assert.deepEqual(correctionOffer({ kind }), { offered: true });
  }
});

test("Correct is not offered for a promise, a replaced version or one taken back, with the quiet reason", () => {
  assert.deepEqual(correctionOffer({ kind: "commitment" }), {
    offered: false,
    why: "A promise is changed with Done or a new due day",
  });
  assert.equal(ITEM_CORRECT_PROMISE_WHY, "A promise is changed with Done or a new due day");
  assert.deepEqual(correctionOffer({ kind: "note", supersededBy: { id: 20 } }), {
    offered: false,
    why: "This version has been replaced: correct the newest one",
  });
  assert.equal(ITEM_CORRECT_REPLACED_WHY, "This version has been replaced: correct the newest one");
  assert.deepEqual(correctionOffer({ kind: "fact", retracted: true }), {
    offered: false,
    why: ITEM_CORRECT_TAKEN_BACK_WHY,
  });
  assert.equal(ITEM_CORRECT_TAKEN_BACK_WHY, "This item was taken back");
});

test("the correction sheet starts on the item's words and kind, and offers only the three kinds", () => {
  assert.deepEqual(correctStartDraft({ kind: "fact", text: "The gate is green." }), {
    text: "The gate is green.",
    kind: "fact",
    originalText: "The gate is green.",
    originalKind: "fact",
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  });
  assert.deepEqual(correctStartDraft({ kind: "decision", text: "Use oak." }), {
    text: "Use oak.",
    kind: "decision",
    originalText: "Use oak.",
    originalKind: "decision",
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  });
  assert.deepEqual(correctStartDraft({ kind: "note", text: "Ask the joiner." }), {
    text: "Ask the joiner.",
    kind: "note",
    originalText: "Ask the joiner.",
    originalKind: "note",
    projectId: null,
    projectName: "",
    originalProjectId: null,
    originalProjectName: "",
  });
  assert.deepEqual(CORRECT_KIND_OPTIONS.map((option) => option.value), ["note", "decision", "fact"]);
  assert.deepEqual(CORRECT_KIND_OPTIONS.map((option) => option.label), ["Note", "Decision", "Fact"]);
  assert.equal(CORRECT_KIND_OPTIONS.some((option) => String(option.value) === "commitment"), false);
});

test("Save is allowed once the words or kind have changed, and sends trimmed words and the kind", () => {
  const words = checkCorrection(draft("  Use birch cladding.  ", "decision"));
  assert.deepEqual(words, { ok: true, body: { text: "Use birch cladding.", kind: "decision" } });

  const kind = checkCorrection(draft("Use oak cladding.", "fact"));
  assert.deepEqual(kind, { ok: true, body: { text: "Use oak cladding.", kind: "fact" } });

  const both = checkCorrection(draft("Use birch.", "note"));
  assert.deepEqual(both, { ok: true, body: { text: "Use birch.", kind: "note" } });

  const atLimit = checkCorrection(draft("x".repeat(20_000), "decision"));
  assert.equal(atLimit.ok, true);
});

test("Save is refused for empty words, over 20,000 characters, or nothing changed, with the reason", () => {
  for (const text of ["", "   ", "\n\t"]) {
    assert.deepEqual(checkCorrection(draft(text, "decision")), {
      ok: false,
      reason: "Type the corrected words.",
      field: "text",
    });
  }
  assert.equal(ITEM_CORRECT_TEXT_EMPTY, "Type the corrected words.");

  assert.deepEqual(checkCorrection(draft("x".repeat(20_001), "decision")), {
    ok: false,
    reason: "Keep the words under 20,000 characters.",
    field: "text",
  });
  assert.equal(ITEM_CORRECT_TEXT_TOO_LONG, "Keep the words under 20,000 characters.");

  assert.deepEqual(checkCorrection(draft("Use oak cladding.", "decision")), {
    ok: false,
    reason: "Change the words, kind or project to save.",
    field: "unchanged",
  });
  assert.deepEqual(checkCorrection(draft("  Use oak cladding.  ", "decision")), {
    ok: false,
    reason: "Change the words, kind or project to save.",
    field: "unchanged",
  });
  assert.equal(ITEM_CORRECT_UNCHANGED, "Change the words, kind or project to save.");
});

test("the sheet says it is saving, shows the server's plain refusal words, and says it is offline", () => {
  const ready = correctionSurface({ online: true, draft: draft("Use birch cladding.", "decision") });
  assert.equal(ready.kind, "ready");
  if (ready.kind !== "ready") throw new Error("expected ready");
  assert.deepEqual(ready.body, { text: "Use birch cladding.", kind: "decision" });

  const offline = correctionSurface({ online: false, draft: draft("Use birch cladding.", "decision") });
  assert.deepEqual(offline, {
    kind: "offline",
    title: ITEM_CORRECT_OFFLINE_TITLE,
    body: ITEM_CORRECT_OFFLINE_BODY,
    why: ITEM_CORRECT_OFFLINE_WHY,
    draft: draft("Use birch cladding.", "decision"),
  });
  assert.equal(correctionAnnouncement(offline), "You're offline.");

  const saving = correctionSurface({
    online: true,
    draft: draft("Use birch cladding.", "decision"),
    saving: true,
  });
  assert.deepEqual(saving, {
    kind: "saving",
    label: ITEM_CORRECT_SAVING_LABEL,
    why: ITEM_CORRECT_SAVING_WHY,
    draft: draft("Use birch cladding.", "decision"),
  });
  assert.equal(correctionAnnouncement(saving), ITEM_CORRECT_SAVING_LABEL);

  for (const words of [
    "a promise is not corrected: mark it done or move its due day",
    "this item has already been replaced",
    "this item was taken back",
    "a correction cannot be undone; correct it again",
  ]) {
    const refused = correctionSurface({
      online: true,
      draft: draft("Use birch cladding.", "decision"),
      failure: words,
    });
    assert.equal(refused.kind, "error");
    if (refused.kind !== "error") throw new Error("expected error");
    assert.equal(refused.reason, words);
    assert.equal(refused.draft.text, "Use birch cladding.");
    assert.equal(correctionAnnouncement(refused), "");
  }

  const blankFailure = correctionSurface({
    online: true,
    draft: draft("Use birch cladding.", "decision"),
    failure: "   ",
  });
  assert.equal(blankFailure.kind, "error");
  if (blankFailure.kind !== "error") throw new Error("expected error");
  assert.equal(blankFailure.reason, ITEM_CORRECT_ERROR_REASON);
});

test("the correction sheet keeps the earlier version's line and the confidential line plain", () => {
  assert.equal(ITEM_CORRECT_HINT, "The earlier version is kept.");
  assert.equal(ITEM_CORRECT_CONFIDENTIAL_LINE, "The corrected item stays confidential.");
  assert.equal(correctTextRows(""), 3);
  assert.equal(correctTextRows("One line"), 3);
  assert.equal(correctTextRows("A ".repeat(100)), 5);
  assert.equal(correctTextRows(Array.from({ length: 20 }, () => "line").join("\n")), 12);
});

test("replaceItem sends the corrected words and kind once, and returns the new item", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ item: ITEM_REPLY, replaced: 12 }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  const reply = await replaceItem(12, { text: "Use birch cladding.", kind: "decision" }, fetchFn);
  assert.equal(reply.replaced, 12);
  assert.equal(reply.item.id, 13);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/records/12/replace");
  assert.equal(calls[0]?.init.method, "POST");
  const headers = calls[0]?.init.headers as Record<string, string>;
  assert.equal(headers["X-AGNTI"], "1");
  assert.equal(headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
    text: "Use birch cladding.",
    kind: "decision",
  });

  const omitted: RequestInit[] = [];
  const omitKind: FetchLike = async (_url, init) => {
    omitted.push(init);
    return new Response(JSON.stringify({ item: ITEM_REPLY, replaced: 12 }), { status: 201 });
  };
  await replaceItem(12, { text: "Use birch cladding." }, omitKind);
  assert.deepEqual(JSON.parse(String(omitted[0]?.body)), { text: "Use birch cladding." });
});

test("replaceItem shows the server's refusal words and reports sign-in loss", async () => {
  const refused: FetchLike = async () => new Response(
    JSON.stringify({ error: "this item has already been replaced" }),
    { status: 409, headers: { "Content-Type": "application/json" } },
  );
  await assert.rejects(
    () => replaceItem(12, { text: "Use birch cladding.", kind: "decision" }, refused),
    (error: unknown) => error instanceof ApiError
      && error.status === 409
      && error.message === "This was corrected already, perhaps on another device. Close it and open the newer one.",
  );
  await assert.rejects(() => replaceItem(0, { text: "Use birch cladding." }, refused));
});

test("nothing typed by the correction sheet is written to storage or to the address", () => {
  const source = readFileSync(fileURLToPath(new URL("../src/item-correct.tsx", import.meta.url)), "utf8");
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(source, /location|history|searchParams|pushState|replaceState|URLSearchParams/);
  assert.doesNotMatch(source, /Undo/);
});
