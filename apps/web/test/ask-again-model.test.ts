import { test } from "node:test";
import assert from "node:assert/strict";
import { BOTH, UNFINISHED, UNFINISHED_FILE, askAgain, countsWords, isUnfinished, leans, otherAiWords, readFrom, whenSaid } from "../src/ask-again-model.ts";
import type { FromAnswer } from "../src/ask-again-model.ts";
import { EMPTY_FORM } from "../src/standing-model.ts";
import type { StandingForm } from "../src/standing-model.ts";

const from = (ask: string, more: Partial<FromAnswer> = {}): FromAnswer => ({ chatId: "c", turnId: 4, ask, project: null, ai: "a", aiName: "Strong AI", web: true, follows: false, first: null, files: [], told: [], earlier: false, counts: false, ...more });
const NOW = new Date(2026, 11, 29, 8, 10);

test("a question that needs the one before it is told from one that does not", () => {
  for (const q of ["And the price of a flat white?", "What about the Boat Shed?", "Also look at their job adverts", "How much is it?", "Is it the cheapest of the three?", "Which of these is best for us?", "Why did they do that?", "Why?", "How much?",
    "Can you explain that in one line?", "Is that the best price for coffee?", "What are its opening hours?", "What is the price of their coffee?", "What does this mean for the cafe?", "Which one should I choose first?", "You said the grill was hiring, is that so?",
    "Ok, and at Harbour Grill?", "What else needs doing in the kitchen?", "What did he say about the lease?", "How far is the second one from the harbour?", "Look at those again on Friday", "What does it cost and who sells it?", "Make it shorter please, two lines", "Is that still open on Sundays?"]) assert.equal(leans(q), true, q);
  for (const q of ["What needs me this week, in all my projects?", "What changed at these three cafes: Quayside, The Boat Shed and Harbour Grill?", "What did Quayside Coffee do to its prices?", "Is it going to rain in Leeds tomorrow?", "How long does it take to train a barista?",
    "What are my latest decisions, and do they still hold?", "Which promises are due this month?", "What are the things that I promised the landlord?", "Is the licence through, and when does it start?", "So what is outstanding in the garden wall project?", "How much is a flat white and where is it cheapest?",
    "What do cafes charge for their coffee in Leeds?", "Every Monday at seven, tell me what changed at these three competitors: A, B, C", "Who has not answered my mail, and what did they ask?", "What do those who came last week say about the cafe?"]) assert.equal(leans(q), false, q);
});

test("one that leans is asked together with the first question, or left for the person to complete", () => {
  const two = askAgain(from("and the price of a flat white?", { follows: true, first: "What changed at the three cafes by the harbour?" }));
  assert.equal(two.start.ask, "What changed at the three cafes by the harbour?\nAnd the price of a flat white?");
  assert.deepEqual([two.note, two.unfinished], [BOTH, null]);
  assert.match(askAgain(from("Why?", { follows: true, first: "Look up what the three cafes changed" })).start.ask!, /changed\.\nWhy\?/);
  // There is no first question that can go with it, it leans itself, or it is the answer that is meant.
  for (const more of [{ first: null }, { first: "And what about them?" }]) assert.equal(askAgain(from("and the price of a flat white?", { follows: true, ...more })).note, UNFINISHED);
  const said = askAgain(from("Is what you said about the grill still so?", { follows: true, first: "What changed at the three cafes?" }));
  assert.equal(said.start.ask, "Is what you said about the grill still so?");
  assert.equal(isUnfinished(said, " Is what you said about the grill still so? "), true);
  assert.equal(isUnfinished(said, "Is Harbour Grill still hiring?"), false);
  // The first of a conversation had nothing to lean on, however short it is.
  assert.deepEqual([askAgain(from("Weather in Leeds")).note, askAgain(from("Weather in Leeds")).unfinished], [null, null]);
});

test("what the answer had and the job will not is said in one line", () => {
  assert.equal(askAgain(from("Which promises are due this month?", { files: ["lease.pdf"] })).note, "This answer also had lease.pdf to go on. The job won't have that.");
  assert.equal(askAgain(from("Which promises are due this month?", { files: ["a", "b"], told: ["calendar", "mail"], earlier: true, follows: true })).note, "This answer also had 2 files, your calendar and mail and what was said before it to go on. The job won't have that.");
  assert.equal(askAgain(from("What does this say about the rent?", { files: ["lease.pdf"] })).note, UNFINISHED_FILE);
  assert.equal(askAgain(from("Sum up the attached quote for the oven", { files: ["quote.pdf"] })).note, UNFINISHED_FILE);
});

test("when it is asked is read from the question", () => {
  const week = (weekday: string, time = "07:00") => ({ every: "week", weekday, time });
  for (const [q, want] of [
    ["What changed at the three cafes?", week("1")], ["What needs me this week?", week("1")], ["Every Friday, what is outstanding?", week("5")], ["Every Monday at seven, tell me what changed", week("1", "07:00")],
    ["On Thursdays at 4, who is waiting?", week("4", "16:00")], ["Every morning, what is new?", { every: "day", weekday: "1", time: "07:00" }], ["Every day at 7.30 what is new?", { every: "day", weekday: "1", time: "07:30" }],
    ["Tell me each evening what is left", { every: "day", weekday: "1", time: "18:00" }], ["Every evening at 9, what is left?", { every: "day", weekday: "1", time: "21:00" }], ["What does today look like?", { every: "day", weekday: "1", time: "07:00" }],
    ["Every weekday at noon, who wrote?", { every: "weekday", weekday: "1", time: "12:00" }], ["What did we spend each month?", { every: "month", weekday: "1", time: "07:00" }], ["What is due this month?", { every: "month", weekday: "1", time: "07:00" }],
    ["Does the shop at the corner open at 9?", week("1")], ["Every Monday at 25, what is new?", week("1")], ["Every Monday at twelve, what is new?", week("1", "12:00")],
  ] as const) assert.deepEqual(whenSaid(q), want, q);
});

test("the answer counts as the first only while nothing of the question is changed", () => {
  const again = askAgain(from("What changed at the three cafes?", { counts: true, project: { id: 3, name: "Cafe" } }));
  const ais = [{ id: "a", name: "Strong AI" }, { id: "b", name: "Other AI" }];
  const form: StandingForm = { ...EMPTY_FORM, ...again.start };
  assert.equal(countsWords(again, form, "a", NOW), "The answer you have counts as its first. It runs next on Monday the 4th at 07:00, and then says what changed.");
  assert.match(countsWords(again, { ...form, every: "day" }, "a", NOW)!, /runs next tomorrow at 07:00/);
  for (const [more, ai] of [[{ ask: "What changed at the four cafes?" }, "a"], [{ web: false }, "a"], [{ projectId: null }, "a"], [{}, "b"], [{ time: "" }, "a"]] as const) assert.equal(countsWords(again, { ...form, ...more }, ai, NOW), null);
  assert.equal(countsWords(askAgain(from("What changed?")), { ...EMPTY_FORM, ask: "What changed?", web: true, ai: "a" }, "a", NOW), null);
  assert.equal(otherAiWords(again, form, "b", ais), "Strong AI can't look on the web from here, so Other AI does it.");
  assert.equal(otherAiWords(again, { ...form, web: false }, "b", ais), "Strong AI may not read your notes, so Other AI does it.");
  assert.equal(otherAiWords(again, form, "b", ais.slice(1)), "Strong AI can't be asked now, so Other AI does it.");
  assert.equal(otherAiWords(again, form, "a", ais), null);
  assert.equal(otherAiWords(again, { ...form, ai: "b" }, "b", ais), null, "the person chose it");
});

test("what AGNTI says of an answer is read with care", () => {
  assert.equal(readFrom({ chatId: "c", turnId: "4", ask: "x" }), null);
  assert.equal(readFrom(null), null);
  assert.deepEqual(readFrom({ chatId: "c", turnId: 4, ask: "x", told: ["calendar", "secrets"], files: [1, "a"], project: { id: "x" } }), from("x", { ai: "", aiName: "", web: false, told: ["calendar"], files: ["a"] }));
});
