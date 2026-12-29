import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeFilesAnswer } from "../../../packages/engines/src/files-research.ts";
import { leftOutLine, plainReasons, plainVerdict } from "../src/verdict-words.ts";

const files = [{ name: "page-1", text: "A small porch takes four square metres of tiles, at \u00a340 a square metre." }];
const good = { resultVersion: 1, answer: "Tiles are \u00a340 a square metre [1].", claims: [{ text: "Tiles are \u00a340 a square metre.", sources: [1] }],
  sources: [{ n: 1, url: "file:page-1", title: "Tiles", retrievedAt: "2026-12-29T01:00:00Z", quote: "at \u00a340 a square metre" }] };

/** Words that belong to the machine, and mean nothing on a phone. */
const MACHINE = /\b(claim|JSON|file|engine|lease|quote does|cited|resultVersion|schema|Record side)\b|\$/i;

test("every reason the check of an answer can give is said in a reader's words", () => {
  const wrong: [string, object | string][] = [
    ["a figure in a claim", { ...good, claims: [{ text: "Tiles are \u00a385 a square metre.", sources: [1] }] }],
    ["a figure in the answer", { ...good, answer: "It costs \u00a385 [1]." }],
    ["a quote that is not there", { ...good, sources: [{ ...good.sources[0], quote: "the tiles are free of charge" }] }],
    ["a quote too short", { ...good, sources: [{ ...good.sources[0], quote: "a" }] }],
    ["a file it was not given", { ...good, sources: [{ ...good.sources[0], url: "file:page-9" }] }],
    ["a mark with no source", { ...good, answer: "Tiles are \u00a340 a square metre [7]." }],
    ["a claim that rests on no source of its number", { ...good, claims: [{ text: "Tiles cost money.", sources: [1, 4] }] }],
    ["a claim with no source", { ...good, claims: [...good.claims, { text: "Porches are pleasant.", sources: [] }] }],
    ["two sources of one number", { ...good, sources: [good.sources[0], good.sources[0]] }],
    ["not JSON", "I could not do it."],
    ["broken JSON", '{"resultVersion": 1,,}'],
    ["the wrong shape", { verdict: "passed" }],
  ];
  assert.equal(judgeFilesAnswer(JSON.stringify(good), files).verdict, "passed");
  for (const [what, answer] of wrong) {
    const judged = judgeFilesAnswer(typeof answer === "string" ? answer : JSON.stringify(answer), files);
    assert.ok(judged.reasons.length > 0, what);
    const said = plainVerdict(judged.reasons.join("; "));
    assert.notEqual(said, "", what);
    assert.doesNotMatch(said, MACHINE, `${what}: ${said}`);
  }
});

test("reasons are said once each, three at most, and one not known is shown as it is", () => {
  assert.equal(plainVerdict("a claim gives a figure that is not in the file it names: \u00a385; the job ran past its time limit"),
    "It gives \u00a385, and the source it names for that does not say so. It ran out of time.");
  assert.deepEqual(plainReasons("$: verdict is not allowed; $.answer: is required"), ["Its answer did not come back in a form that can be checked."]);
  assert.equal(plainVerdict("one; two; three; four"), "One. Two. Three. There is one more reason.");
  assert.equal(plainVerdict("one; two; three; four; five"), "One. Two. Three. There are 2 more reasons.");
  assert.equal(plainVerdict("Not approved"), "Not approved.");
  assert.equal(plainVerdict("the workshop refused the job: the queue is full"), "The workshop refused the job: the queue is full.");
  assert.equal(plainVerdict(null), "");
  assert.equal(plainVerdict(""), "");
});

test("a stop that was not verified, and money, are always said in full, and first", () => {
  const all = "$: x; source 1 quote does not appear in its page; source 2 quote does not appear in its page; the stop was not verified: process: 812 node, gateway key: not closed; what the job spent could not be read back; the job went over its budget; the engine gave no answer";
  assert.equal(plainVerdict(all), "It could not be confirmed that everything the job started has stopped: process: 812 node, gateway key: not closed. What the job spent could not be read back. The job went over its budget. There are 3 more reasons.");
});

test("a machine that could not be reached, one that refused, and one that forgot the job are told apart", () => {
  const said = (detail: string) => plainVerdict(`the workshop could not be reached: ${detail}`);
  assert.equal(said("helper is unreachable"), "The machine that runs jobs could not be reached.");
  assert.equal(said("helper did not answer within 10000 ms"), "The machine that runs jobs could not be reached.");
  assert.match(said("helper refused the request: HTTP 401"), /answered and refused/);
  assert.match(said("helper replied with unexpected HTTP 404"), /no longer knows this job/);
  assert.match(said("helper sent a status that is not JSON"), /could not be read/);
});

test("the same fault in several sources is said once, and an answer with a part left out says so", () => {
  assert.equal(plainVerdict("source 1 quote does not appear in its page; $: x; source 3 quote does not appear in its page"), "It quotes words that are not in sources 1 and 3. Its answer did not come back in a form that can be checked.");
  assert.equal(leftOutLine("left out 2 of 7 points that did not hold"), "2 of its 7 points did not hold and were left out. The rest passed every check.");
  assert.match(leftOutLine("left out the summary, which did not hold"), /^Its summary did not hold/);
  assert.equal(leftOutLine("Found three suppliers."), "");
  assert.equal(leftOutLine(null), "");
});
