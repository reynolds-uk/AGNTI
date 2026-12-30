// Design pass for Search: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the result source line from text-sm to text-md so result words and source title both use text-md on a phone; kind and date metadata keep the existing smaller classes.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed Find to give a reason when the query is blank as well as when offline; hover, pressed, focus and waiting were already there.
// 5. Every surface state is designed and none is blank: changed by adding searchSurface and drawing every state from it, with loading cards shaped like results, an offline state and Ask in Chat as the empty state's next step.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through h-tap controls, the 44 px sheet close button and gap-2 between the field and Find.
// 7. Real controls only, reachable in Tab order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through Sheet, the form and Button.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the searchAnnouncement live region; names and list markup were already there.
// 9. On a desk the surface uses the side-panel width; on a phone it respects the safe areas: changed by adding the bottom safe-area spacer on phones; desk width comes from Sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed by drawing the loading cards at once instead of after a delay; the Find button already shows its waiting ring at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain offline words and Ask in Chat; dates stay in the model through dates.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  SEARCH_BLANK_WHY,
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  SEARCH_LOADING_LABEL,
  SEARCH_OFFLINE_BODY,
  SEARCH_OFFLINE_TITLE,
  SEARCH_OFFLINE_WHY,
  initialSearchState,
  resultView,
  searchAnnouncement,
  searchFindReason,
  searchReducer,
  searchSurface,
} from "../src/search-model.ts";
import type { Hit, Item } from "../src/api.ts";

const NOW = new Date(2026, 11, 16, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The roof budget is two thousand pounds.",
    origin: "said",
    passage: null,
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    retractedAt: null,
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function hit(overrides: Partial<Item> = {}): Hit {
  return { item: item(overrides), match: "exact" };
}

function surfaceFor(hits: Hit[], online = true) {
  const state = searchReducer(initialSearchState(), { type: "found", hits });
  return searchSurface({ online, state, now: NOW });
}

test("before any search the surface is idle", () => {
  assert.deepEqual(searchSurface({ online: true, state: initialSearchState(), now: NOW }), {
    kind: "idle",
  });
});

test("a running search is loading with its announcement label", () => {
  const state = searchReducer(initialSearchState(), { type: "query", value: "roof" });
  const started = searchReducer(state, { type: "start" });
  assert.deepEqual(searchSurface({ online: true, state: started, now: NOW }), {
    kind: "loading",
    label: SEARCH_LOADING_LABEL,
  });
});

test("a failed search is the error state with its plain reason", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "failed", error: "Network is down." });
  assert.deepEqual(searchSurface({ online: true, state, now: NOW }), {
    kind: "error",
    title: SEARCH_ERROR_TITLE,
    reason: "Network is down.",
  });
});

test("no results is the empty state with its Chat next step in the words", () => {
  const state = searchSurface({ online: true, state: searchReducer(initialSearchState(), {
    type: "found",
    hits: [],
  }), now: NOW });
  assert.deepEqual(state, {
    kind: "empty",
    title: SEARCH_EMPTY_TITLE,
    body: SEARCH_EMPTY_BODY,
  });
  assert.match(SEARCH_EMPTY_BODY, /Chat/);
});

test("one result is the one-item state with a singular count and its row", () => {
  const only = hit({ id: 9, kind: "decision", text: "Use the cheaper quote." });
  const state = surfaceFor([only]);
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.count, "1 result");
  assert.deepEqual(state.results, [resultView(only, NOW)]);
  assert.equal(state.results[0].kindWords, "Decision");
});

test("two or more results are the many-items state in server order", () => {
  const hits = [hit({ id: 30 }), hit({ id: 10 }), hit({ id: 20 })];
  const state = surfaceFor(hits);
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.count, "3 results");
  assert.deepEqual(state.results, hits.map((entry) => resultView(entry, NOW)));
  assert.deepEqual(state.results.map((entry) => entry.id), [30, 10, 20]);
});

test("offline is its own state and says so with the reason Find is disabled", () => {
  const states = [
    initialSearchState(),
    searchReducer(initialSearchState(), { type: "start" }),
    searchReducer(
      searchReducer(initialSearchState(), { type: "start" }),
      { type: "failed", error: "Network is down." },
    ),
    searchReducer(initialSearchState(), { type: "found", hits: [] }),
    searchReducer(initialSearchState(), { type: "found", hits: [hit()] }),
    searchReducer(initialSearchState(), { type: "found", hits: [hit({ id: 1 }), hit({ id: 2 })] }),
  ];
  for (const state of states) {
    assert.deepEqual(searchSurface({ online: false, state, now: NOW }), {
      kind: "offline",
      title: SEARCH_OFFLINE_TITLE,
      body: SEARCH_OFFLINE_BODY,
      why: SEARCH_OFFLINE_WHY,
    });
  }
  assert.equal(SEARCH_OFFLINE_TITLE, "You're offline");
  assert.equal(SEARCH_OFFLINE_WHY, "You're offline");
  assert.doesNotMatch(SEARCH_OFFLINE_BODY, /!/);
});

test("loading moves to each other state", () => {
  const started = searchReducer(initialSearchState(), { type: "start" });
  assert.equal(searchSurface({ online: true, state: started, now: NOW }).kind, "loading");

  const failed = searchReducer(started, { type: "failed", error: "Network is down." });
  const empty = searchReducer(started, { type: "found", hits: [] });
  const one = searchReducer(started, { type: "found", hits: [hit({ id: 1 })] });
  const many = searchReducer(started, {
    type: "found",
    hits: [hit({ id: 1 }), hit({ id: 2 })],
  });

  assert.equal(searchSurface({ online: true, state: failed, now: NOW }).kind, "error");
  assert.equal(searchSurface({ online: true, state: empty, now: NOW }).kind, "empty");
  assert.equal(searchSurface({ online: true, state: one, now: NOW }).kind, "one");
  assert.equal(searchSurface({ online: true, state: many, now: NOW }).kind, "many");
  assert.equal(searchSurface({ online: false, state: started, now: NOW }).kind, "offline");
});

test("Find has a plain reason when blank or offline and no reason when ready", () => {
  const blank = searchReducer(initialSearchState(), { type: "query", value: "   " });
  const asked = searchReducer(initialSearchState(), { type: "query", value: "roof" });
  assert.equal(searchFindReason(blank, true), SEARCH_BLANK_WHY);
  assert.equal(searchFindReason(blank, false), SEARCH_OFFLINE_WHY);
  assert.equal(searchFindReason(asked, false), SEARCH_OFFLINE_WHY);
  assert.equal(searchFindReason(asked, true), null);
});

test("the search sheet groups rows, marks words, wraps titles and has one primary button", () => {
  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  const design = source.split("\n").slice(0, 12).filter((line) => line.startsWith("// Design:"));
  assert.ok(design.length >= 1);
  assert.ok(design.length <= 8);
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /<SectionHeader title=\{group\.title\} count=\{group\.count\} \/>/);
  assert.equal((source.match(/look="primary"/g) ?? []).length, 1);
  assert.match(source, /line-clamp-2 whitespace-normal break-words/);
  assert.match(source, /<mark\b/);
  assert.match(source, /ArrowDown/);
  assert.match(source, /\{surface\.kind === "empty" && \([\s\S]*?<ListGroup[\s\S]*?<ListRow/);
  assert.match(source, /\{surface\.kind === "offline" && \([\s\S]*?<ListGroup[\s\S]*?<ListRow/);
});

test("the live region announces loading, found counts, empty and offline, leaving errors to alerts", () => {
  const started = searchReducer(initialSearchState(), { type: "start" });
  assert.equal(
    searchAnnouncement(searchSurface({ online: true, state: started, now: NOW })),
    SEARCH_LOADING_LABEL,
  );
  assert.equal(searchAnnouncement(surfaceFor([])), "Nothing found.");
  assert.equal(searchAnnouncement(surfaceFor([hit({ id: 1 })])), "1 result found.");
  assert.equal(searchAnnouncement(surfaceFor([hit({ id: 1 }), hit({ id: 2 })])), "2 results found.");
  assert.equal(searchAnnouncement(surfaceFor([hit()], false)), "You're offline.");
  assert.equal(
    searchAnnouncement(searchSurface({ online: true, state: initialSearchState(), now: NOW })),
    "",
  );
  const failed = searchReducer(started, { type: "failed", error: "Network is down." });
  assert.equal(
    searchAnnouncement(searchSurface({ online: true, state: failed, now: NOW })),
    "",
  );
});

// Fault: "block" beside "line-clamp" wins over it in the style sheet, so a note of 20,000 characters was drawn whole in a list.
test("nothing that is cut to a few lines is also a block, which would undo the cut", () => {
  const src = new URL("../src/", import.meta.url);
  for (const name of readdirSync(src, { recursive: true }) as string[]) {
    if (!name.endsWith(".tsx")) continue;
    for (const line of readFileSync(new URL(name, src), "utf8").split("\n")) {
      for (const [classes] of line.matchAll(/["'`][^"'`]*\bline-clamp-\d[^"'`]*["'`]/g)) assert.doesNotMatch(classes, /(?<![\w-])(?:block|flex)(?![\w-])/, name);
    }
  }
});

// Fault: while one search ran, Enter on other words did nothing, and the older answer then stood under the newer words.
test("a newer search can start while one runs, and only the newest answer is shown", () => {
  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  const run = source.slice(source.indexOf("const runSearch"), source.indexOf("const find ="));
  assert.doesNotMatch(run, /state\.loading/);
  assert.equal(run.match(/await api\.search\(/g)?.length, 2);
  assert.match(run, /if \(mine !== turn\.current\) return;\n\s*setNarrowed/);
  assert.match(run, /if \(mine === turn\.current\) dispatch\(\{ type: "failed"/);
  // The search of one project is never kept as if it were of the whole record.
  assert.match(run, /if \(projectId === null\) searchStore\.save/);
});

// Fault: an Arabic note began at the left with its full stop at the wrong end, and the words of a long row's button made a desk's panel scroll sideways.
test("each text runs the way it was written, and the last button of a row names itself inside the row", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rule = /:is\(([^{]*)\) \{ unicode-bidi: plaintext; \}/.exec(styles)?.[1] ?? "";
  for (const part of ["h1", "p", "li", "td", "textarea", "input", ".break-words", "[class*='line-clamp-']"]) assert.ok(rule.includes(part), part);
  assert.match(readFileSync(new URL("../src/chats.tsx", import.meta.url), "utf8"), /label="Name or delete" side="end"/);
});

// Fault: under a note, the box of "This was wrong" stood against the edge of the screen, outside the column.
test("what This was wrong opens stands in the column", () => {
  const source = readFileSync(new URL("../src/feedback-button.tsx", import.meta.url), "utf8");
  assert.match(source, /kind !== "answer" && !showTrigger && "basis-full pl-4 lg:pl-3"/);
});
