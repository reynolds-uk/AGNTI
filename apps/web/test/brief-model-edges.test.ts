import test from "node:test";
import assert from "node:assert/strict";
import { briefView } from "../src/brief-model.ts";
import type { Brief } from "../src/brief-model.ts";

function at(hours: number, minutes: number): Date {
  return new Date(2026, 11, 17, hours, minutes, 0, 0);
}

function brief(overrides: Partial<Brief> = {}): Brief {
  return {
    headline: "Today",
    sections: [{ title: "Work", lines: ["One"] }],
    madeAt: at(9, 0).toISOString(),
    ...overrides,
  };
}

test("empty headline and no sections are returned as given", () => {
  const view = briefView(brief({ headline: "", sections: [] }), at(9, 0));
  assert.deepEqual(
    { headline: view.headline, sections: view.sections },
    { headline: "", sections: [] },
  );
});

test("five lines are kept without a more count", () => {
  const lines = ["One", "Two", "Three", "Four", "Five"];
  const [section] = briefView(
    brief({ sections: [{ title: "Work", lines }] }),
    at(9, 0),
  ).sections;
  assert.deepEqual(section, {
    title: "Work",
    lines,
    more: 0,
  });
});

test("six lines are cut to five with one more", () => {
  const lines = ["One", "Two", "Three", "Four", "Five", "Six"];
  const [section] = briefView(
    brief({ sections: [{ title: "Work", lines }] }),
    at(9, 0),
  ).sections;
  assert.deepEqual(section, {
    title: "Work",
    lines: lines.slice(0, 5),
    more: 1,
  });
});

test("four lines are kept without a more count", () => {
  const lines = ["One", "Two", "Three", "Four"];
  const [section] = briefView(
    brief({ sections: [{ title: "Work", lines }] }),
    at(9, 0),
  ).sections;
  assert.deepEqual(section, {
    title: "Work",
    lines,
    more: 0,
  });
});

test("a section with no lines has an empty list and no more count", () => {
  const [section] = briefView(
    brief({ sections: [{ title: "Empty", lines: [] }] }),
    at(9, 0),
  ).sections;
  assert.deepEqual(section, { title: "Empty", lines: [], more: 0 });
});

test("exactly twelve hours old is not stale", () => {
  const now = at(21, 0);
  const madeAt = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
  assert.equal(briefView(brief({ madeAt }), now).stale, false);
});

test("one millisecond past twelve hours old is stale", () => {
  const now = at(21, 0);
  const madeAt = new Date(
    now.getTime() - 12 * 60 * 60 * 1000 - 1,
  ).toISOString();
  assert.equal(briefView(brief({ madeAt }), now).stale, true);
});

test("one millisecond short of twelve hours old is not stale", () => {
  const now = at(21, 0);
  const madeAt = new Date(
    now.getTime() - 12 * 60 * 60 * 1000 + 1,
  ).toISOString();
  assert.equal(briefView(brief({ madeAt }), now).stale, false);
});

test("an unreadable madeAt is not stale", () => {
  assert.equal(briefView(brief({ madeAt: "not a date" }), at(9, 0)).stale, false);
});

test("spaces, quotes, emoji and non-English letters are kept", () => {
  const headline = '  "Café" — 日本語 😀  ';
  const view = briefView(brief({ headline }), at(9, 0));
  assert.equal(view.headline, headline);
});

test("very long headline and line are not truncated", () => {
  const longText = "a".repeat(10000);
  const view = briefView(
    brief({
      headline: longText,
      sections: [{ title: longText, lines: [longText] }],
    }),
    at(9, 0),
  );
  assert.equal(view.headline, longText);
  assert.equal(view.sections[0].lines[0], longText);
});

test("repeated and out-of-order sections keep their order", () => {
  const sections = [
    { title: "Second", lines: ["b"] },
    { title: "First", lines: ["a"] },
    { title: "Second", lines: ["b"] },
  ];
  const view = briefView(brief({ sections }), at(9, 0));
  assert.deepEqual(
    view.sections.map((section) => section.title),
    ["Second", "First", "Second"],
  );
});

test("the same call twice gives the same answer", () => {
  const input = brief({
    headline: "Café 😀",
    sections: [
      { title: "Work", lines: ["One", "Two", "Three", "Four", "Five", "Six"] },
    ],
  });
  const now = at(15, 0);
  assert.deepEqual(briefView(input, now), briefView(input, now));
});
