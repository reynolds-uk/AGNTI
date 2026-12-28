// Choose notes in every state, and its gallery, drawn from the same rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHOOSE_EMPTY_BODY,
  CHOOSE_OFFLINE_BODY,
  chooseAnnouncement,
  chooseRowLabel,
  chooseSurface,
  chosenWords,
} from "../src/choose-notes-model.ts";
import type { ChooseSurface } from "../src/choose-notes-model.ts";
import { initialSearchState } from "../src/search-model.ts";
import type { SearchState } from "../src/search-model.ts";
import { NOTE_TOO_LONG, noteFromHit } from "../src/job-notes-model.ts";
import { BOILER_HITS, starts, states } from "../src/gallery/choose-notes-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";

const NOW = new Date("2026-12-20T09:00:00.000Z");
const idle = initialSearchState();
const found = (over: Partial<SearchState> = {}): SearchState => ({ ...idle, query: "boiler", hits: BOILER_HITS, ...over });
const surface = (state: SearchState, chosen = BOILER_HITS.slice(0, 0).map(noteFromHit), online = true) =>
  chooseSurface({ online, state, chosen, now: NOW });

test("offline wins, then loading, then a blank search, then an error, nothing found and what was found", () => {
  assert.equal(surface(found({ loading: true, error: "x" }), [], false).kind, "offline");
  assert.equal(surface(found({ loading: true })).kind, "loading");
  assert.equal(surface(idle).kind, "idle");
  assert.equal(surface({ ...idle, query: "typed, not searched" }).kind, "idle");
  assert.equal(surface(found({ query: "  " })).kind, "idle");
  const failed = surface(found({ error: "The Record machine did not answer." }));
  assert.equal(failed.kind === "error" && failed.reason, "The Record machine did not answer.");
  const none = surface(found({ hits: [] }));
  assert.equal(none.kind === "empty" && none.body, CHOOSE_EMPTY_BODY);
  assert.match(CHOOSE_EMPTY_BODY, /Confidential notes are never listed/);
  assert.match(CHOOSE_OFFLINE_BODY, /Your choices stay here/);
  assert.equal(surface(found()).kind, "found");
});

test("a found row knows its tick, marks the words searched for and is off only at ten or when it can't go", () => {
  const view = surface(found(), [noteFromHit(BOILER_HITS[1]!)]);
  if (view.kind !== "found") throw new Error("expected notes");
  assert.deepEqual(view.rows.map((row) => row.chosen), [false, true, false, false, false]);
  assert.equal(view.rows.some((row) => row.off), false);
  assert.equal(view.rows[0]!.parts.some((part) => part.match && part.text === "boiler"), true);
  assert.equal(view.more, false);
  const ten = [noteFromHit(BOILER_HITS[0]!), ...Array.from({ length: 9 }, (_, i) => ({ ...noteFromHit(BOILER_HITS[0]!), id: 900 + i }))];
  const full = surface(found(), ten);
  if (full.kind !== "found") throw new Error("expected notes");
  assert.deepEqual(full.rows.map((row) => row.off), [false, true, true, true, true]);
  const long = { ...BOILER_HITS[0]!, item: { ...BOILER_HITS[0]!.item, text: "x".repeat(20_001) } };
  const tooLong = surface(found({ hits: [long] }));
  assert.equal(tooLong.kind === "found" && tooLong.rows[0]!.off, true);
  assert.ok(tooLong.kind === "found" && chooseRowLabel(tooLong.rows[0]!).endsWith(NOTE_TOO_LONG));
});

test("a confidential result is dropped here too, and a list of only those is nothing found", () => {
  const secret = { ...BOILER_HITS[0]!, item: { ...BOILER_HITS[0]!.item, confidential: true } };
  assert.equal(surface(found({ hits: [secret] })).kind, "empty");
});

test("with nothing typed a note just unticked stays in the list to be ticked again", () => {
  const listed = BOILER_HITS.slice(0, 2).map(noteFromHit);
  const view = chooseSurface({ online: true, state: idle, chosen: listed.slice(1), listed, now: NOW });
  assert.deepEqual(view.kind === "idle" && view.rows.map((row) => [row.note.id, row.chosen]), [[412, false], [398, true]]);
});

test("the live region says each end of a search and the count is one plain figure", () => {
  assert.equal(chooseAnnouncement(surface(found())), "5 notes found.");
  assert.equal(chooseAnnouncement(surface(found({ hits: [] }))), "Nothing found.");
  assert.equal(chooseAnnouncement(surface(found({ loading: true }))), "Finding notes");
  assert.equal(chooseAnnouncement(surface(idle, [], false)), "You're offline.");
  assert.equal(chooseAnnouncement(surface(idle)), "");
  assert.equal(chosenWords(3), "3 of 10 chosen");
});

const EXPECTED: Record<string, ChooseSurface["kind"]> = {
  "Nothing typed": "idle",
  "Nothing typed, three chosen": "idle",
  Searching: "loading",
  "Notes found, two ticked": "found",
  "Ten chosen": "found",
  "Long notes": "found",
  "Nothing found": "empty",
  "Couldn't search": "error",
  Offline: "offline",
};

test("each gallery state's reply, search and choices reach the state it is named for", async () => {
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED));
  assert.equal(states.filter((state) => state.lead === true).length, 1);
  for (const state of states) {
    assert.equal(state.surface, "Choose notes");
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    const start = starts[state.state]!;
    const reply = state.replies["GET /api/search"]!;
    let search: SearchState = { ...idle, query: start.query ?? "" };
    if ("wait" in reply) search = { ...search, loading: true };
    else if (!("fail" in reply) && start.query !== undefined) {
      const res = await fetchFromGallery(state.replies, `/api/search?q=${encodeURIComponent(start.query)}`);
      const body = await res.json() as { hits?: typeof BOILER_HITS; error?: string };
      search = res.ok ? { ...search, hits: body.hits ?? [] } : { ...search, error: body.error ?? "" };
    }
    const view = chooseSurface({ online: !("fail" in reply), state: search, chosen: start.chosen, now: NOW });
    assert.equal(view.kind, EXPECTED[state.state], state.state);
    if (state.state === "Ten chosen") assert.equal(start.chosen.length, 10);
  }
});

test("a row is a real checkbox for a screen reader, thumb-sized, and Done sits beside the count", () => {
  const sheet = readFileSync(new URL("../src/choose-notes.tsx", import.meta.url), "utf8");
  assert.match(sheet, /role="checkbox" aria-checked=\{row\.chosen\}/);
  assert.match(sheet, /aria-disabled=\{row\.off \|\| undefined\}/);
  assert.match(sheet, /<p role="status"[^>]*>\{chosenWords\(chosen\.length\)\}<\/p>\s*<Button onClick=\{onClose\}>\{CHOOSE_DONE_LABEL\}<\/Button>/);
  assert.match(sheet, /surface\.kind === "loading" && shownLoading/);
  assert.match(sheet, /<form role="search"/);
});
