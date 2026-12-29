import assert from "node:assert/strict";
import { test } from "node:test";
import { answerShape, lineRuns, openable, tableCells } from "../src/answer-shape.ts";
import { citeRuns } from "../src/cite-split.ts";

const p = (text: string) => ({ kind: "paragraph", text });

test("plain paragraphs keep their words and their line breaks", () => {
  assert.deepEqual(answerShape("One\ntwo\n\nThree"), [p("One\ntwo"), p("Three")]);
  assert.deepEqual(answerShape(""), []);
  assert.deepEqual(answerShape(null), []);
});

test("headings are told apart from words that begin with a hash", () => {
  assert.deepEqual(answerShape("## Costs ##\nText\n#not one\n#"), [
    { kind: "heading", level: 2, text: "Costs" }, p("Text\n#not one\n#"),
  ]);
});

test("a list with empty lines between its items is one list", () => {
  assert.deepEqual(answerShape("1. One\n\n2. Two\n\n3) Three\n\nAfter"), [
    { kind: "list", start: 1, items: [[p("One")], [p("Two")], [p("Three")]] }, p("After"),
  ]);
});

test("a numbered list keeps the number it starts from", () => {
  assert.deepEqual(answerShape("4. Four\n5. Five"), [{ kind: "list", start: 4, items: [[p("Four")], [p("Five")]] }]);
});

test("a list inside a list, and code inside an item, stay inside it", () => {
  assert.deepEqual(answerShape("- One\n  - Inner\n  - Second\n- Two\n\n  ```sh\n  ls\n  ```"), [
    { kind: "list", start: null, items: [
      [p("One"), { kind: "list", start: null, items: [[p("Inner")], [p("Second")]] }],
      [p("Two"), { kind: "code", language: "sh", text: "ls" }],
    ] },
  ]);
});

test("words straight after a list are not part of it", () => {
  assert.deepEqual(answerShape("- One\nThen this"), [{ kind: "list", start: null, items: [[p("One")]] }, p("Then this")]);
  assert.deepEqual(answerShape("- One\n1. First"), [
    { kind: "list", start: null, items: [[p("One")]] }, { kind: "list", start: 1, items: [[p("First")]] },
  ]);
});

test("a year at the start of a line in a paragraph is not a list", () => {
  assert.deepEqual(answerShape("It opened in\n1987. Then it closed."), [p("It opened in\n1987. Then it closed.")]);
});

test("a table has its columns, its sides and its short rows filled", () => {
  assert.deepEqual(answerShape("| Name | Price |\n|:--|--:|\n| A \\| B | £3 |\n| C |\n\nEnd"), [
    { kind: "table", head: ["Name", "Price"], align: ["left", "right"], rows: [["A | B", "£3"], ["C", ""]] }, p("End"),
  ]);
  assert.deepEqual(answerShape("a | b\nno table"), [p("a | b\nno table")]);
  assert.deepEqual(tableCells("| `a|b` | c |"), ["`a|b`", "c"]);
});

test("code keeps every mark in it, also while it is still being written", () => {
  assert.deepEqual(answerShape("```ts\nconst a = `**x**`;\n# no heading"), [
    { kind: "code", language: "ts", text: "const a = `**x**`;\n# no heading" },
  ]);
  assert.deepEqual(answerShape("````\n```\n````"), [{ kind: "code", language: "", text: "```" }]);
});

test("quotes and rules", () => {
  assert.deepEqual(answerShape("> Said\n> - so\n\n---\nx"), [
    { kind: "quote", blocks: [p("Said"), { kind: "list", start: null, items: [[p("so")]] }] }, { kind: "rule" }, p("x"),
  ]);
});

test("very deep or very long writing ends, and nothing is lost", () => {
  const deep = `${"> ".repeat(500)}end`;
  assert.match(JSON.stringify(answerShape(deep)), /end/);
  const wide = Array.from({ length: 400 }, (_, i) => `${"  ".repeat(i)}- ${i}`).join("\n");
  assert.match(JSON.stringify(answerShape(wide)), /399/);
});

test("bold, softer, struck and code words", () => {
  assert.deepEqual(lineRuns("A **b** *c* ~~d~~ `e**f`"), [
    { text: "A " }, { text: "b", strong: true }, { text: " " }, { text: "c", em: true }, { text: " " },
    { text: "d", struck: true }, { text: " " }, { text: "e**f", code: true },
  ]);
  assert.deepEqual(lineRuns("***both***"), [{ text: "both", strong: true, em: true }]);
  assert.deepEqual(lineRuns("**a *b* c**"), [
    { text: "a ", strong: true }, { text: "b", strong: true, em: true }, { text: " c", strong: true },
  ]);
});

test("marks that are only marks are left as they were written", () => {
  for (const words of ["2*3*4", "a * b * c", "snake_case_name", "__init__.py", "5 ** 2", "~5 minutes~", "a ` b", "**", "** no **"]) {
    assert.equal(lineRuns(words).map((r) => r.text).join(""), words, words);
    assert.ok(lineRuns(words).every((r) => !r.strong && !r.em && !r.struck && !r.code), words);
  }
  assert.deepEqual(lineRuns("\\*not\\*"), [{ text: "*not*" }]);
});

test("bold words that are still being written are bold already", () => {
  assert.deepEqual(lineRuns("The **tot", true), [{ text: "The " }, { text: "tot", strong: true }]);
  assert.deepEqual(lineRuns("The **total*", true), [{ text: "The " }, { text: "total", strong: true }]);
  assert.deepEqual(lineRuns("The **tot"), [{ text: "The **tot" }]);
});

test("an address cannot be made to read as another one, and a source number beside it stays a number", () => {
  assert.deepEqual(answerShape("[\u202egro.knab\u202c](https://elsewhere.example)"), [p("[gro.knab](https://elsewhere.example)")]);
  assert.deepEqual(citeRuns(lineRuns("https://example.com/a[1]"), 1), [{ text: "https://example.com/a\u2060", href: "https://example.com/a" }, { cite: 1 }]);
  assert.deepEqual(lineRuns("https://example.com/a_(b))")[0], { text: "https://example.com/a_(b)", href: "https://example.com/a_(b)" });
});

test("only the web and mail can be opened, and a picture is never one", () => {
  assert.deepEqual(lineRuns("See [the page](https://example.com/a_(b)) now"), [
    { text: "See " }, { text: "the page", href: "https://example.com/a_(b)" }, { text: " now" },
  ]);
  assert.deepEqual(lineRuns("(https://example.com/x)."), [
    { text: "(" }, { text: "https://example.com/x", href: "https://example.com/x" }, { text: ")." },
  ]);
  assert.deepEqual(lineRuns("[x](javascript:alert)"), [{ text: "x (javascript:alert)" }]);
  assert.deepEqual(lineRuns("![a cat](https://example.com/c.png)"), [{ text: "a cat", href: "https://example.com/c.png" }]);
  for (const no of ["javascript:alert(1)", "data:text/html,x", "file:///etc", "/today", `https://u${":"}p@example.com`]) assert.equal(openable(no), null, no);
});

test("source numbers stand beside bold words, and never inside code or a link", () => {
  assert.deepEqual(citeRuns(lineRuns("**Yes** [1]."), 2), [
    { text: "Yes", strong: true }, { cite: 1 }, { text: "\u2060." },
  ].map((x) => ("text" in x && x.text === "Yes" ? { ...x, text: "Yes\u2060" } : x)));
  assert.deepEqual(citeRuns(lineRuns("`a[1]`"), 2), [{ text: "a[1]", code: true }]);
  assert.deepEqual(citeRuns(lineRuns("A lone ` then [1]"), 1).at(-1), { cite: 1 });
});

test("a line made only of marks is read in good time", () => {
  // No clock is read here: a pattern that tries letters twice would not end before the test runner gives up.
  const gap = " ".repeat(200_000);
  const lines = ["*", "_", "~", "`", "[", "**a", "](", "<", "|", "> ", "- ", "*a ", "_a ", "**a ", "~~a ", "[a](", "``a "].map((mark) => mark.repeat(60_000));
  lines.push(`# a${gap}x`, `# ${"#".repeat(200_000)}x`, `https://a.b/${")".repeat(200_000)}`, `https://a.b/${"(".repeat(200_000)}`, `|a|\n|${gap}x`, `|a|\n|${"-".repeat(200_000)}x`,
    `\`\`\`${gap}\``, `\`${gap}\``, `a${gap}x [1] ${gap}y`, `${"a  ".repeat(60_000)}[9]`, `-${gap}-${gap}x`, `1.${gap}x`, `[a](${gap}x)`, `[a](https://a.b/${"(a".repeat(50_000)}`);
  for (const words of lines) {
    for (const block of answerShape(words)) if (block.kind === "paragraph" || block.kind === "heading") citeRuns(lineRuns(block.text, true), 3);
    citeRuns(lineRuns(words), 3);
  }
});
