// T94-21: a second reader of Add a note's model, draft storage and the sheet's one guarded request.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CAPTURE_CHECK_TITLE,
  CAPTURE_CONFIDENTIAL_SAVED_LINE,
  CAPTURE_DRAFT_KEY,
  CAPTURE_DUE_MISSING,
  CAPTURE_EMPTY_BODY,
  CAPTURE_EMPTY_TITLE,
  CAPTURE_ERROR_REASON,
  CAPTURE_ERROR_TITLE,
  CAPTURE_LAST_PROJECT_KEY,
  CAPTURE_OFFLINE_BODY,
  CAPTURE_OFFLINE_TITLE,
  CAPTURE_OFFLINE_WHY,
  CAPTURE_SAVING_LABEL,
  CAPTURE_SAVING_WHY,
  CAPTURE_TEXT_EMPTY,
  CAPTURE_TEXT_LIMIT,
  CAPTURE_TEXT_TOO_LONG,
  CAPTURE_TITLE,
  captureAnnouncement,
  captureDueLine,
  captureProjects,
  captureRecordText,
  captureRequestBody,
  captureStartDraft,
  captureSurface,
  captureTextRows,
  checkCapture,
  clearCaptureDraft,
  emptyCaptureDraft,
  loadCaptureDraft,
  loadLastProject,
  normalizeCaptureDraft,
  parseCaptureDue,
  renameCaptureProject,
  saveCaptureDraft,
  saveLastProject,
  savedToLine,
} from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";

// A fixed local clock at midnight on the 28th of December 2026: no test depends on today.
const NOW = new Date(2026, 11, 28, 0, 0);
const KITCHEN = { id: 3, name: "Kitchen refit" };
const ROOF = { id: 9, name: "Roof repair" };

function draft(over: Partial<CaptureDraft> = {}): CaptureDraft {
  return {
    text: "Ring the joiner about the worktop template",
    kind: "note",
    projectId: KITCHEN.id,
    projectName: KITCHEN.name,
    due: "",
    ...over,
  };
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string): string | null {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      items.set(key, value);
    },
    removeItem(key: string): void {
      items.delete(key);
    },
  };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("a due day is a real calendar day and trims only around the whole day", () => {
  assert.deepEqual(parseCaptureDue("2024-02-29"), {
    key: "2024-02-29",
    date: new Date(2024, 1, 29),
  });
  assert.equal(parseCaptureDue("2000-02-29")?.key, "2000-02-29");
  assert.equal(parseCaptureDue("2026-12-31")?.date.getFullYear(), 2026);
  assert.equal(parseCaptureDue("2026-12-31")?.date.getMonth(), 11);
  assert.equal(parseCaptureDue("2026-12-31")?.date.getDate(), 31);
  assert.equal(parseCaptureDue(" 2026-12-31 ")?.key, "2026-12-31");
  assert.equal(parseCaptureDue("9999-12-31")?.key, "9999-12-31");

  for (const bad of [
    "2026-02-29", "1900-02-29", "2026-04-31", "2026-00-10", "2026-12-00",
    "2026-12-32", "2026-13-01", "0000-01-01", "2026-12-31T00:00", "2026-1-05",
    "20261231", "31-12-2026", "tomorrow", "", "   ", "2026-12-31 extra",
  ]) {
    assert.equal(parseCaptureDue(bad), null, bad);
  }
  for (const bad of [null, undefined, 20261231, {}, [], true, new Date(2026, 11, 31)]) {
    assert.equal(parseCaptureDue(bad), null, String(bad));
  }
});

// Fault: parseCaptureDue rejects valid dates in years 1 to 99 because the Date constructor maps those years to 1900 to 1999.
test("a due day in the first century is a real calendar day", () => {
  const parsed = parseCaptureDue("0099-01-01");
  assert.ok(parsed);
  assert.equal(parsed?.key, "0099-01-01");
  assert.equal(parsed?.date.getFullYear(), 99);
  assert.equal(captureDueLine("0099-01-01", NOW), "Due 1st January 99");
});

test("due lines name this month's day, another month's day and a promise dated yesterday", () => {
  assert.equal(captureDueLine("2026-12-28", NOW), "Due the 28th");
  assert.equal(captureDueLine("2026-12-27", NOW), "Due the 27th");
  assert.equal(captureDueLine(" 2026-12-31 ", NOW), "Due the 31st");
  assert.equal(captureDueLine("2026-11-30", NOW), "Due 30th November");
  assert.equal(captureDueLine("2027-01-01", NOW), "Due 1st January");
  assert.equal(captureDueLine("2026-01-01", NOW), "Due 1st January");
  assert.equal(captureDueLine("2026-03-29", new Date(2026, 2, 29, 0, 0)), "Due the 29th");
  assert.equal(captureDueLine("2026-10-25", new Date(2026, 9, 25, 0, 0)), "Due the 25th");
  assert.equal(captureDueLine("2026-12-28", new Date(NaN)), "Due 28th December");

  for (const bad of ["", "   ", "2026-02-30", "tomorrow", null, undefined, 20261228, {}, []]) {
    assert.equal(captureDueLine(bad, NOW), null, String(bad));
  }
});

test("a promise dated yesterday keeps its words and its day", () => {
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote", due: "2026-12-27" }), NOW),
    "Send the quote, by 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote.", due: "2026-12-27" }), NOW),
    "Send the quote. By 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote!", due: "2026-12-27" }), NOW),
    "Send the quote! By 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote?", due: "2026-12-27" }), NOW),
    "Send the quote? By 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote…", due: "2026-12-27" }), NOW),
    "Send the quote… By 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "  Send the quote  ", due: "2026-12-27" }), NOW),
    "Send the quote, by 27th December 2026",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote", due: "2026-12-28" }), NOW),
    "Send the quote, by 28th December 2026",
    "midnight on the due day still names that day, on a computer that is a day ahead too",
  );
  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Send the quote", due: "2026-02-30" }), NOW),
    "Send the quote",
  );
  assert.equal(
    captureRecordText(draft({ kind: "note", text: "Send the quote", due: "2026-12-27" }), NOW),
    "Send the quote",
    "only a promise carries a due day into its words",
  );

  const checked = checkCapture(
    draft({ kind: "promise", text: "Send the quote", due: "2026-12-27" }),
    NOW,
  );
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.body.kind, "commitment");
    assert.equal(checked.body.text, "Send the quote, by 27th December 2026");
  }
});

test("every kind checks with and without a due day", () => {
  const rows = [
    ["note", "note", "The tiles are in stock."],
    ["decision", "decision", "Use cedar cladding."],
    ["fact", "fact", "The stopcock is under the sink."],
  ] as const;

  for (const [kind, record, text] of rows) {
    for (const due of ["", "2026-12-31", "not a day"]) {
      const checked = checkCapture(draft({ kind, text, due }), NOW);
      assert.equal(checked.ok, true, `${kind}:${due}`);
      if (checked.ok) {
        assert.deepEqual(checked.body, {
          text,
          kind: record,
          projectId: KITCHEN.id,
          projectName: KITCHEN.name,
        });
      }
    }
  }

  const missing = checkCapture(draft({ kind: "promise", text: "Send the quote." }), NOW);
  assert.deepEqual(missing, { ok: false, errors: { due: CAPTURE_DUE_MISSING } });
  const badDay = checkCapture(draft({ kind: "promise", text: "Send the quote.", due: "2026-02-30" }), NOW);
  assert.deepEqual(badDay, { ok: false, errors: { due: CAPTURE_DUE_MISSING } });

  const promised = checkCapture(
    draft({ kind: "promise", text: "Send the quote.", due: "2026-12-31" }),
    NOW,
  );
  assert.equal(promised.ok, true);
  if (promised.ok) {
    assert.deepEqual(promised.body, {
      text: "Send the quote. By the 31st",
      kind: "commitment",
      projectId: KITCHEN.id,
      projectName: KITCHEN.name,
    });
  }

  const noProject = checkCapture(
    draft({ kind: "fact", text: "No project.", projectId: null, projectName: "Stale name" }),
    NOW,
  );
  assert.equal(noProject.ok, true);
  if (noProject.ok) {
    assert.deepEqual(noProject.body, {
      text: "No project.",
      kind: "fact",
      projectId: null,
      projectName: "",
    });
  }
});

test("the note check limits the kept words and keeps control, markup and right-to-left marks as plain words", () => {
  assert.deepEqual(checkCapture(draft({ text: "   " }), NOW), {
    ok: false,
    errors: { text: CAPTURE_TEXT_EMPTY },
  });
  assert.deepEqual(checkCapture(null as never, NOW), {
    ok: false,
    errors: { text: CAPTURE_TEXT_EMPTY },
  });

  assert.equal(checkCapture(draft({ text: "a".repeat(CAPTURE_TEXT_LIMIT) }), NOW).ok, true);
  assert.deepEqual(
    checkCapture(draft({ text: "a".repeat(CAPTURE_TEXT_LIMIT + 1) }), NOW),
    { ok: false, errors: { text: CAPTURE_TEXT_TOO_LONG } },
  );
  const combined = "e\u0301";
  assert.equal(checkCapture(draft({ text: combined.repeat(CAPTURE_TEXT_LIMIT) }), NOW).ok, true);
  assert.deepEqual(
    checkCapture(draft({ text: combined.repeat(CAPTURE_TEXT_LIMIT + 1) }), NOW),
    { ok: false, errors: { text: CAPTURE_TEXT_TOO_LONG } },
  );

  const tenThousand = "k".repeat(10_000);
  const long = checkCapture(draft({ text: tenThousand }), NOW);
  assert.equal(long.ok, true);
  if (long.ok) assert.equal(long.body.text.length, 10_000);

  const awkward = "  \u0007\u202e<img src=x onerror=\"alert(1)\"><script>alert(1)</script>\nline two  ";
  const kept = checkCapture(draft({ text: awkward }), NOW);
  assert.equal(kept.ok, true);
  if (kept.ok) {
    assert.equal(
      kept.body.text,
      "\u0007\u202e<img src=x onerror=\"alert(1)\"><script>alert(1)</script>\nline two",
    );
  }

  const suffixPushesOver = checkCapture(
    draft({ kind: "promise", text: "a".repeat(CAPTURE_TEXT_LIMIT - 1), due: "2026-12-28" }),
    NOW,
  );
  assert.deepEqual(suffixPushesOver, { ok: false, errors: { text: CAPTURE_TEXT_TOO_LONG } });
});

test("the saved request carries only the record fields and positive whole project ids", () => {
  const checked = checkCapture(draft({ text: "  The tiles are in stock.  " }), NOW);
  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error("expected the note to pass its checks");
  const request = captureRequestBody(checked.body);
  assert.deepEqual(request, {
    text: "The tiles are in stock.",
    kind: "note",
    projectId: KITCHEN.id,
  });
  assert.equal("projectName" in request, false);
  assert.equal("confidential" in request, false);

  const marked = checkCapture(draft({ text: "A private note." }), NOW, true);
  assert.equal(marked.ok, true);
  if (marked.ok) {
    assert.deepEqual(captureRequestBody(marked.body), {
      text: "A private note.",
      kind: "note",
      projectId: KITCHEN.id,
      confidential: true,
    });
  }

  const body = {
    text: "Project name stays out.",
    kind: "fact" as const,
    projectId: 7,
    projectName: "Kitchen refit",
    confidential: false,
  };
  assert.deepEqual(captureRequestBody(body), {
    text: "Project name stays out.",
    kind: "fact",
    projectId: 7,
  });
  assert.equal(body.projectName, "Kitchen refit", "the input body is left alone");

  for (const badId of [0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, "3", null, undefined]) {
    const out = captureRequestBody({
      text: "No project",
      kind: "note",
      projectId: badId as never,
      projectName: "Not a number",
    });
    assert.equal("projectId" in out, false, String(badId));
    assert.equal("projectName" in out, false, String(badId));
  }
  assert.equal(
    captureRequestBody({
      text: "Big project",
      kind: "decision",
      projectId: Number.MAX_SAFE_INTEGER,
      projectName: "",
    }).projectId,
    Number.MAX_SAFE_INTEGER,
  );

  assert.deepEqual(captureRequestBody(null as never), { text: "", kind: "note" });
  assert.deepEqual(captureRequestBody(undefined as never), { text: "", kind: "note" });
  assert.deepEqual(
    captureRequestBody({ text: 42, kind: "promise" } as never),
    { text: "", kind: "note" },
  );
  assert.deepEqual(
    captureRequestBody({ text: "A commitment", kind: "commitment" }),
    { text: "A commitment", kind: "commitment" },
  );
  assert.deepEqual(
    captureRequestBody({ text: "A note", kind: "fact", confidential: "true" } as never),
    { text: "A note", kind: "fact" },
  );
  assert.deepEqual(
    captureRequestBody({ text: "A note", kind: "fact", confidential: 1 } as never),
    { text: "A note", kind: "fact" },
  );
});

test("confidentiality never puts the note words on the saved line, announcement or device draft", () => {
  const words = "The private words of the note must not leak.";
  const base = draft({ text: words });
  const off = checkCapture(base, NOW);
  const on = checkCapture(base, NOW, true);
  assert.equal(off.ok, true);
  assert.equal(on.ok, true);
  if (off.ok) assert.equal("confidential" in off.body, false);
  if (on.ok) assert.equal(on.body.confidential, true);

  const storage = memoryStorage();
  saveCaptureDraft(base, storage);
  const storedOff = storage.items.get(CAPTURE_DRAFT_KEY) ?? "";
  assert.ok(storedOff.includes(words));
  assert.equal(storedOff.includes("confidential"), false);

  const markedDraft = { ...base, confidential: true } as unknown as CaptureDraft;
  saveCaptureDraft(markedDraft, storage);
  const storedOn = storage.items.get(CAPTURE_DRAFT_KEY) ?? "";
  assert.equal(storedOn, storedOff);
  assert.equal(storedOn.includes("confidential"), false);
  assert.deepEqual(loadCaptureDraft(storage), base);
  assert.equal("confidential" in loadCaptureDraft(storage), false);

  const saved = captureSurface({
    online: true,
    draft: base,
    saved: { id: 44, projectName: KITCHEN.name, undo: true, confidential: true },
    now: NOW,
  });
  assert.equal(saved.kind, "saved");
  if (saved.kind === "saved") {
    assert.equal(saved.line, CAPTURE_CONFIDENTIAL_SAVED_LINE);
    assert.equal(saved.line, "Saved as confidential");
    assert.equal(saved.undo, true);
  }
  assert.equal(JSON.stringify(saved).includes(words), false);
  assert.equal(captureAnnouncement(saved), CAPTURE_CONFIDENTIAL_SAVED_LINE);
  assert.equal(captureAnnouncement(saved).includes(words), false);

  const plain = captureSurface({
    online: true,
    draft: base,
    saved: { id: 45, projectName: `  ${KITCHEN.name}  `, undo: true },
    now: NOW,
  });
  assert.equal(plain.kind, "saved");
  if (plain.kind === "saved") assert.equal(plain.line, "Saved to Kitchen refit");

  assert.equal(savedToLine(KITCHEN.name, true), "Saved as confidential");
  assert.equal(savedToLine("", true), "Saved as confidential");
  assert.equal(savedToLine(null, true), "Saved as confidential");
  assert.equal(savedToLine("  Kitchen refit  "), "Saved to Kitchen refit");
  assert.equal(savedToLine("   "), "Saved to your record");
  assert.equal(savedToLine(null), "Saved to your record");
  assert.equal(savedToLine(42), "Saved to your record");
  assert.equal(savedToLine("<b>Kitchen</b>"), "Saved to <b>Kitchen</b>");

  for (const state of [
    captureSurface({ online: false, draft: base, now: NOW }),
    captureSurface({ online: true, draft: draft({ kind: "promise", due: "" }), now: NOW }),
    captureSurface({ online: true, draft: base, failure: "No", now: NOW }),
    captureSurface({ online: true, draft: base, saving: true, now: NOW }),
  ]) {
    assert.equal(captureAnnouncement(state).includes(words), false, state.kind);
  }
});

test("a project chosen and then removed leaves no project on the request or stored draft", () => {
  const storage = memoryStorage();
  const chosen = emptyCaptureDraft(KITCHEN);
  const filled = { ...chosen, text: "Order the tiles." };
  const withProject = checkCapture(filled, NOW);
  assert.equal(withProject.ok, true);
  if (withProject.ok) {
    assert.equal(captureRequestBody(withProject.body).projectId, KITCHEN.id);
  }

  const removed: CaptureDraft = { ...filled, projectId: null, projectName: "" };
  const without = checkCapture(removed, NOW);
  assert.equal(without.ok, true);
  if (without.ok) {
    assert.equal(without.body.projectId, null);
    assert.equal(without.body.projectName, "");
    const request = captureRequestBody(without.body);
    assert.equal("projectId" in request, false);
    assert.equal("projectName" in request, false);
  }

  saveCaptureDraft(removed, storage);
  const loaded = loadCaptureDraft(storage);
  assert.equal(loaded.projectId, null);
  assert.equal(loaded.projectName, "");
  assert.deepEqual(captureProjects([KITCHEN], loaded), [KITCHEN]);

  saveLastProject(KITCHEN, storage);
  assert.deepEqual(loadLastProject(storage), KITCHEN);
  saveLastProject(null, storage);
  assert.equal(storage.items.has(CAPTURE_LAST_PROJECT_KEY), false);
  assert.equal(loadLastProject(storage), null);

  renameCaptureProject(KITCHEN.id, "Pantry", storage);
  assert.equal(loadCaptureDraft(storage).projectId, null);
  assert.equal(loadCaptureDraft(storage).projectName, "");
});

test("stored drafts and partial values normalize to plain safe drafts", () => {
  assert.deepEqual(normalizeCaptureDraft(null), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft(undefined), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft([]), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft("text"), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft(42), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft(new Date(2026, 11, 28)), emptyCaptureDraft(null));

  for (const badId of [0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, "3", null, undefined]) {
    const normalized = normalizeCaptureDraft({
      text: "Kept",
      kind: "fact",
      projectId: badId,
      projectName: "Dropped",
      due: "",
    });
    assert.deepEqual(normalized, {
      text: "Kept",
      kind: "fact",
      projectId: null,
      projectName: "",
      due: "",
    }, String(badId));
  }
  assert.deepEqual(normalizeCaptureDraft({
    text: "  Kept  ",
    kind: "promise",
    projectId: KITCHEN.id,
    projectName: `  ${KITCHEN.name}  `,
    due: "2026-12-31",
    confidential: true,
    extra: "dropped",
  }), {
    text: "  Kept  ",
    kind: "promise",
    projectId: KITCHEN.id,
    projectName: KITCHEN.name,
    due: "2026-12-31",
  });

  for (const badKind of ["commitment", "Decision", "unknown", "", 3, null, undefined]) {
    assert.equal(normalizeCaptureDraft({ kind: badKind }).kind, "note", String(badKind));
  }
  assert.deepEqual(normalizeCaptureDraft({
    text: 42,
    kind: "decision",
    projectId: Number.MAX_SAFE_INTEGER,
    projectName: 17,
    due: null,
  }), {
    text: "",
    kind: "decision",
    projectId: Number.MAX_SAFE_INTEGER,
    projectName: "",
    due: "",
  });

  assert.deepEqual(emptyCaptureDraft(null), {
    text: "",
    kind: "note",
    projectId: null,
    projectName: "",
    due: "",
  });
  assert.deepEqual(emptyCaptureDraft({ id: 0, name: "Not a project" }), emptyCaptureDraft(null));
  assert.deepEqual(emptyCaptureDraft({ id: -3, name: "Not a project" }), emptyCaptureDraft(null));
  assert.deepEqual(emptyCaptureDraft({ id: KITCHEN.id, name: `  ${KITCHEN.name}  ` }), {
    text: "",
    kind: "note",
    projectId: KITCHEN.id,
    projectName: KITCHEN.name,
    due: "",
  });

  const storage = memoryStorage();
  for (const raw of ["", "   ", "{not json", "null", "[]", "\"text\"", "42"]) {
    storage.setItem(CAPTURE_DRAFT_KEY, raw);
    assert.deepEqual(loadCaptureDraft(storage), emptyCaptureDraft(null), raw);
  }
});

test("a draft starts on the chosen project unless a draft is already being written", () => {
  assert.deepEqual(captureStartDraft([], KITCHEN, ROOF), emptyCaptureDraft(KITCHEN));
  assert.deepEqual(captureStartDraft("broken", KITCHEN, ROOF), emptyCaptureDraft(KITCHEN));
  assert.deepEqual(captureStartDraft({ text: 42, kind: "bad", projectId: "3" }, null, ROOF), emptyCaptureDraft(ROOF));
  assert.deepEqual(captureStartDraft(null, null, null), emptyCaptureDraft(null));

  const written = draft({ text: "Measure the shelves.", projectId: ROOF.id, projectName: ROOF.name });
  assert.deepEqual(captureStartDraft(written, KITCHEN, ROOF), written);
  const chosenKind = draft({ text: "", kind: "decision", projectId: ROOF.id, projectName: ROOF.name });
  assert.deepEqual(captureStartDraft(chosenKind, KITCHEN, ROOF), chosenKind);
  const chosenDue = draft({ text: "", kind: "promise", due: "2026-12-31", projectId: ROOF.id, projectName: ROOF.name });
  assert.deepEqual(captureStartDraft(chosenDue, KITCHEN, ROOF), chosenDue);

  const blankOnRoof = draft({ text: "   ", projectId: ROOF.id, projectName: ROOF.name });
  assert.deepEqual(captureStartDraft(blankOnRoof, null, KITCHEN), {
    text: "   ",
    kind: "note",
    projectId: ROOF.id,
    projectName: ROOF.name,
    due: "",
  });
  assert.deepEqual(captureStartDraft(blankOnRoof, KITCHEN, ROOF), emptyCaptureDraft(KITCHEN));

  const blank = draft({ text: "", projectId: null, projectName: "" });
  assert.deepEqual(captureStartDraft(blank, null, ROOF), emptyCaptureDraft(ROOF));
  assert.deepEqual(captureStartDraft(blank, null, null), emptyCaptureDraft(null));
});

test("draft storage removes blank copies, ignores blocked storage and keeps the last project safely", () => {
  const storage = memoryStorage();
  const kept = draft({ kind: "decision", text: "Use cedar cladding.", due: "" });
  saveCaptureDraft(kept, storage);
  assert.deepEqual(loadCaptureDraft(storage), kept);
  assert.equal(storage.items.has(CAPTURE_DRAFT_KEY), true);

  clearCaptureDraft(storage);
  assert.equal(storage.items.has(CAPTURE_DRAFT_KEY), false);
  assert.deepEqual(loadCaptureDraft(storage), emptyCaptureDraft(null));

  saveCaptureDraft(draft({ kind: "decision", text: "", projectId: null, projectName: "", due: "" }), storage);
  assert.equal(storage.items.has(CAPTURE_DRAFT_KEY), true, "a chosen kind is a draft being written");
  saveCaptureDraft(draft({ kind: "note", text: "", projectId: null, projectName: "", due: "2026-12-31" }), storage);
  assert.equal(storage.items.has(CAPTURE_DRAFT_KEY), true, "a due day is part of the draft");
  saveCaptureDraft(draft({ kind: "note", text: "   ", projectId: KITCHEN.id, projectName: KITCHEN.name, due: "  " }), storage);
  assert.equal(storage.items.has(CAPTURE_DRAFT_KEY), false, "a blank note removes the stored copy");

  saveLastProject({ id: KITCHEN.id, name: `  ${KITCHEN.name}  ` }, storage);
  assert.deepEqual(loadLastProject(storage), KITCHEN);
  for (const raw of ["", "   ", "{not json", "null", "[]", "42"]) {
    storage.setItem(CAPTURE_LAST_PROJECT_KEY, raw);
    assert.equal(loadLastProject(storage), null, raw);
  }
  for (const bad of [
    JSON.stringify({ id: 0, name: "Kitchen" }),
    JSON.stringify({ id: KITCHEN.id, name: "   " }),
    JSON.stringify({ id: KITCHEN.id, name: 42 }),
    JSON.stringify({ id: "3", name: "Kitchen" }),
  ]) {
    storage.setItem(CAPTURE_LAST_PROJECT_KEY, bad);
    assert.equal(loadLastProject(storage), null, bad);
  }
  for (const bad of [
    { id: 0, name: "Not a project" },
    { id: KITCHEN.id, name: "   " },
    null,
  ]) {
    saveLastProject(KITCHEN, storage);
    saveLastProject(bad, storage);
    assert.equal(storage.items.has(CAPTURE_LAST_PROJECT_KEY), false, String(bad?.id));
  }

  const blocked = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("blocked"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  assert.doesNotThrow(() => saveCaptureDraft(kept, blocked));
  assert.doesNotThrow(() => clearCaptureDraft(blocked));
  assert.deepEqual(loadCaptureDraft(blocked), emptyCaptureDraft(null));
  assert.doesNotThrow(() => saveLastProject(KITCHEN, blocked));
  assert.equal(loadLastProject(blocked), null);
  assert.doesNotThrow(() => renameCaptureProject(KITCHEN.id, "Pantry", blocked));

  assert.deepEqual(loadCaptureDraft(null), emptyCaptureDraft(null));
  assert.equal(loadLastProject(null), null);
  assert.doesNotThrow(() => saveCaptureDraft(kept, null));
  assert.doesNotThrow(() => clearCaptureDraft(null));
  assert.doesNotThrow(() => saveLastProject(KITCHEN, null));
  assert.doesNotThrow(() => renameCaptureProject(KITCHEN.id, "Pantry", null));
});

test("renaming a project updates only matching stored draft and last project", () => {
  const storage = memoryStorage();
  storage.setItem(CAPTURE_DRAFT_KEY, JSON.stringify(draft({
    text: "Measure the shelves.",
    kind: "decision",
    projectId: ROOF.id,
    projectName: ROOF.name,
    due: "",
  })));
  storage.setItem(CAPTURE_LAST_PROJECT_KEY, JSON.stringify(ROOF));

  renameCaptureProject(KITCHEN.id, "Pantry", storage);
  assert.equal(loadCaptureDraft(storage).projectName, ROOF.name);
  assert.deepEqual(loadLastProject(storage), ROOF);

  renameCaptureProject(ROOF.id, "  New roof  ", storage);
  assert.deepEqual(loadCaptureDraft(storage), draft({
    text: "Measure the shelves.",
    kind: "decision",
    projectId: ROOF.id,
    projectName: "New roof",
    due: "",
  }));
  assert.deepEqual(loadLastProject(storage), { id: ROOF.id, name: "New roof" });

  renameCaptureProject(ROOF.id, "   ", storage);
  renameCaptureProject(0, "Bad id", storage);
  renameCaptureProject(-1, "Bad id", storage);
  renameCaptureProject(1.5, "Bad id", storage);
  assert.equal(loadCaptureDraft(storage).projectName, "New roof");
  assert.deepEqual(loadLastProject(storage), { id: ROOF.id, name: "New roof" });

  storage.setItem(CAPTURE_DRAFT_KEY, "{not json");
  storage.setItem(CAPTURE_LAST_PROJECT_KEY, "[]");
  assert.doesNotThrow(() => renameCaptureProject(ROOF.id, "New roof", storage));
  assert.deepEqual(loadCaptureDraft(storage), emptyCaptureDraft(null));
  assert.equal(loadLastProject(storage), null);
});

test("project choices skip bad entries, keep order and insert the stored project first", () => {
  const stored = draft({ projectId: ROOF.id, projectName: ROOF.name });
  const listed = [
    null,
    { id: KITCHEN.id, name: `  ${KITCHEN.name}  ` },
    { id: KITCHEN.id, name: "Duplicate kitchen" },
    { id: 0, name: "No number" },
    { id: -4, name: "Negative" },
    { id: 5.5, name: "Fraction" },
    { id: "6", name: "String id" },
    { id: 7, name: "   " },
    { id: 8, name: 42 },
  ] as never;
  const before = JSON.stringify(listed);
  assert.deepEqual(captureProjects(listed, stored), [
    { id: ROOF.id, name: ROOF.name },
    { id: KITCHEN.id, name: KITCHEN.name },
  ]);
  assert.equal(JSON.stringify(listed), before, "the listed projects are left alone");

  assert.deepEqual(captureProjects([{ id: ROOF.id, name: "Renamed roof" }], stored), [
    { id: ROOF.id, name: "Renamed roof" },
  ]);
  assert.deepEqual(captureProjects(undefined, stored), [{ id: ROOF.id, name: ROOF.name }]);
  assert.deepEqual(captureProjects({} as never, stored), [{ id: ROOF.id, name: ROOF.name }]);
  assert.deepEqual(captureProjects(null, draft({ projectId: null, projectName: "" })), []);
  assert.deepEqual(captureProjects(null, draft({ projectId: null, projectName: ROOF.name })), []);
});

// Fault: captureProjects trusts the draft without normalizing it, so it offers a project with an invalid id or a name of only spaces.
test("project choices never offer an invalid or blank stored project", () => {
  assert.deepEqual(captureProjects([], draft({ projectId: -3, projectName: "Roof repair" })), []);
  assert.deepEqual(captureProjects([], draft({ projectId: KITCHEN.id, projectName: "   " })), []);
});

test("the text box grows from three rows to twelve for long text", () => {
  for (const value of ["", null, undefined, 42, {}, []]) {
    assert.equal(captureTextRows(value), 3, String(value));
  }
  assert.equal(captureTextRows("One line"), 3);
  assert.equal(captureTextRows("a".repeat(44)), 3);
  assert.equal(captureTextRows("a".repeat(88)), 3);
  assert.equal(captureTextRows("a".repeat(132)), 3);
  assert.equal(captureTextRows("a".repeat(133)), 4);
  assert.equal(captureTextRows("a".repeat(220)), 5);
  assert.equal(captureTextRows("line\n".repeat(20)), 12);
  assert.equal(captureTextRows("a".repeat(10_000)), 12);
  assert.equal(captureTextRows("\n".repeat(10_000)), 12);

  let previous = 3;
  for (const length of [0, 1, 44, 45, 88, 89, 132, 133, 176, 177, 220, 440, 10_000]) {
    const rows = captureTextRows("a".repeat(length));
    assert.equal(Number.isInteger(rows), true, String(length));
    assert.ok(rows >= 3 && rows <= 12, String(length));
    assert.ok(rows >= previous, String(length));
    previous = rows;
  }
});

test("the sheet states follow offline, saving, saved, refused, empty, check and ready for any input", () => {
  const filled = draft({ kind: "promise", text: "Ring the joiner", due: "2026-12-31" });

  assert.equal(captureSurface(null as never).kind, "offline");
  assert.equal(captureSurface({ online: "yes" as never, draft: filled }).kind, "offline");
  const offline = captureSurface({
    online: false,
    draft: { ...filled, text: 42, kind: "bad", projectId: "3", due: 42 } as never,
    saving: true,
    saved: { id: 1, projectName: KITCHEN.name, undo: true },
    failure: "No",
    now: NOW,
  });
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, CAPTURE_OFFLINE_TITLE);
    assert.equal(offline.body, CAPTURE_OFFLINE_BODY);
    assert.equal(offline.why, CAPTURE_OFFLINE_WHY);
    assert.deepEqual(offline.draft, emptyCaptureDraft(null));
  }

  const saving = captureSurface({
    online: true,
    draft: filled,
    saving: true,
    saved: { id: 1, projectName: KITCHEN.name, undo: true },
    failure: "No",
    now: NOW,
  });
  assert.deepEqual(saving, {
    kind: "loading",
    label: CAPTURE_SAVING_LABEL,
    why: CAPTURE_SAVING_WHY,
    draft: filled,
  });

  const saved = captureSurface({
    online: true,
    draft: filled,
    saved: { id: 9, projectName: KITCHEN.name, undo: "yes" as never },
    failure: "No",
    now: NOW,
  });
  assert.deepEqual(saved, {
    kind: "saved",
    line: "Saved to Kitchen refit",
    undo: false,
    projectName: KITCHEN.name,
  });
  const savedBadName = captureSurface({
    online: true,
    draft: filled,
    saved: { id: 9, projectName: 42, undo: true } as never,
    now: NOW,
  });
  assert.equal(savedBadName.kind, "saved");
  if (savedBadName.kind === "saved") assert.equal(savedBadName.line, "Saved to your record");
  const savedArray = captureSurface({
    online: true,
    draft: filled,
    saved: [] as never,
    now: NOW,
  });
  assert.equal(savedArray.kind, "ready");

  for (const failure of ["", "   ", "  Try later.  ", 500, {}, false]) {
    const refused = captureSurface({ online: true, draft: filled, failure: failure as never, now: NOW });
    assert.equal(refused.kind, "error", String(failure));
    if (refused.kind === "error") {
      assert.equal(refused.title, CAPTURE_ERROR_TITLE);
      assert.equal(
        refused.reason,
        typeof failure === "string" && failure.trim() !== "" ? failure.trim() : CAPTURE_ERROR_REASON,
      );
      assert.deepEqual(refused.draft, filled);
    }
  }
  assert.equal(captureSurface({ online: true, draft: filled, failure: null, now: NOW }).kind, "ready");
  assert.equal(captureSurface({ online: true, draft: filled, failure: undefined, now: NOW }).kind, "ready");

  const empty = captureSurface({
    online: true,
    draft: draft({ text: "   ", kind: "promise", due: "2026-12-31" }),
    now: NOW,
  });
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") {
    assert.equal(empty.title, CAPTURE_EMPTY_TITLE);
    assert.equal(empty.body, CAPTURE_EMPTY_BODY);
    assert.equal(empty.why, CAPTURE_TEXT_EMPTY);
  }

  const missingDue = captureSurface({ online: true, draft: draft({ kind: "promise", due: "" }), now: NOW });
  assert.equal(missingDue.kind, "check");
  if (missingDue.kind === "check") {
    assert.equal(missingDue.title, CAPTURE_CHECK_TITLE);
    assert.equal(missingDue.reason, CAPTURE_DUE_MISSING);
    assert.deepEqual(missingDue.errors, { due: CAPTURE_DUE_MISSING });
  }
  const bothWrong = captureSurface({
    online: true,
    draft: draft({ text: "a".repeat(CAPTURE_TEXT_LIMIT + 1), kind: "promise", due: "2026-02-30" }),
    now: NOW,
  });
  assert.equal(bothWrong.kind, "check");
  if (bothWrong.kind === "check") {
    assert.equal(bothWrong.reason, CAPTURE_TEXT_TOO_LONG);
    assert.deepEqual(bothWrong.errors, {
      text: CAPTURE_TEXT_TOO_LONG,
      due: CAPTURE_DUE_MISSING,
    });
  }

  const ready = captureSurface({ online: true, draft: filled, now: NOW });
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") {
    assert.equal(ready.title, CAPTURE_TITLE);
    assert.equal(ready.dueLine, "Due the 31st");
    assert.equal(ready.body.kind, "commitment");
    assert.match(ready.body.text, /by the 31st$/);
  }
  const noteWithDue = captureSurface({
    online: true,
    draft: { ...draft({ text: "A plain note.", due: "2026-12-31" }), confidential: true } as never,
    now: NOW,
  });
  assert.equal(noteWithDue.kind, "ready");
  if (noteWithDue.kind === "ready") {
    assert.equal(noteWithDue.dueLine, null);
    assert.equal("confidential" in noteWithDue.body, false);
    assert.equal("confidential" in noteWithDue.draft, false);
    assert.equal("due" in noteWithDue.body, false);
  }
  const badClock = captureSurface({ online: true, draft: filled, now: new Date(NaN) });
  assert.equal(badClock.kind, "ready");
  if (badClock.kind === "ready") assert.match(badClock.dueLine ?? "", /^Due /);

  const announcements = [
    [captureSurface({ online: false, draft: filled, now: NOW }), "You're offline."],
    [saving, CAPTURE_SAVING_LABEL],
    [saved, "Saved to Kitchen refit"],
    [captureSurface({ online: true, draft: filled, failure: "No", now: NOW }), ""],
    [missingDue, ""],
    [empty, ""],
    [ready, ""],
    [{ kind: "loading", label: "", why: "", draft: filled }, CAPTURE_SAVING_LABEL],
    [{ kind: "loading", label: 42, why: "", draft: filled }, CAPTURE_SAVING_LABEL],
    [{ kind: "saved", line: 42, undo: true, projectName: "" }, ""],
    [{ kind: "unknown" }, ""],
    [null as never, ""],
    [[] as never, ""],
  ] as const;
  for (const [state, expected] of announcements) {
    assert.equal(captureAnnouncement(state as never), expected);
  }
});

test("the Add a note sheet turns a typed note into one guarded request", () => {
  const capture = source("capture.tsx");
  assert.match(capture, /const canSave = online && !waiting && checked\.ok;/);
  assert.match(capture, /if \(waiting \|\| !online\) return;/);
  assert.match(capture, /const save = async \(\) => \{\s*if \(waiting \|\| !online\) return;\s*const current = checkCapture\(draft, undefined, confidential\);\s*if \(!current\.ok\) return;\s*setWaiting\(true\);/);
  assert.equal((capture.match(/await saveCaptureBody\(current\)/g) ?? []).length, 1);
  assert.ok(
    capture.indexOf("if (waiting || !online) return;") < capture.indexOf("setWaiting(true)"),
    "the guard runs before the sheet starts waiting",
  );
  assert.ok(
    capture.indexOf("setWaiting(true)") < capture.indexOf("await saveCaptureBody(current)"),
    "the sheet is marked busy before the request starts",
  );
  assert.match(capture, /waiting=\{waiting\}[\s\S]*?disabled=\{!canSave\}[\s\S]*?onClick=\{\(\) => \{ void save\(\); \}\}/);
  assert.match(capture, /onSubmit=\{\(event\) => \{ event\.preventDefault\(\); void save\(\); \}\}/);
  assert.match(capture, /if \(!online \|\| waiting\) return;\s*if \(checkCapture\(draft\)\.ok\) void save\(\);/);
  assert.match(capture, /if \(canSave\) void save\(\);/);
  assert.match(capture, /headers: \{ "X-AGNTI": "1", "Content-Type": "application\/json" \}/);
  assert.match(capture, /body: JSON\.stringify\(captureRequestBody\(body\)\)/);
  assert.equal((capture.match(/fetch\("\/api\/records"/g) ?? []).length, 1);
  assert.doesNotMatch(capture, /dangerouslySetInnerHTML|innerHTML/);
});

// Fault: Add a note's window keydown listener keeps an old save closure because confidential is missing from its effect dependencies, so Cmd+Enter can save a confidential note as public.
test("the keyboard shortcut saves with the confidential switch as it is now", () => {
  const capture = source("capture.tsx");
  const effect = /const onKey = \(event: KeyboardEvent\) => \{[\s\S]*?\n  \}, \[([^\]]*)\]\);/.exec(capture);
  assert.ok(effect, "the keyboard listener effect is present");
  assert.match(effect?.[1] ?? "", /\bconfidential\b/);
});

// Fault: the listener's own list of what a save reads was kept by hand, so a choice left out of it went stale.
test("the keyboard shortcut and the button always run the same save", () => {
  const capture = source("capture.tsx");
  const effect = /useLayoutEffect\(\(\) => \{\s*if \(!open\) return;\s*const onKey = [\s\S]*?\n  \}, \[([^\]]*)\]\);/.exec(capture);
  assert.ok(effect, "the listener is replaced before the screen is painted");
  const names = (effect?.[1] ?? "").split(",").map((name) => name.trim());
  assert.ok(names.includes("save"), "a new save always replaces the listener's old one");
  assert.doesNotMatch(capture, /const save = use/);
  assert.equal((capture.match(/checkCapture\(draft, undefined, confidential\)/g) ?? []).length, 1);
});

// Fault: pressing the Add a note key again over a project's open sheet changed its project, which turned Confidential off.
test("only opening the sheet or saving a note turns Confidential off", () => {
  const capture = source("capture.tsx");
  assert.match(capture, /if \(!open\) return;\s*setConfidential\(false\);\s*\}, \[open\]\);/);
  assert.equal((capture.match(/setConfidential\(false\)/g) ?? []).length, 2);
});
