// T66-01: the actions under a Chat answer are quiet icon buttons with full accessible names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COPY_ANSWER_LABEL } from "../src/copy-model.ts";
import { FEEDBACK_BUTTON_LABEL } from "../src/feedback-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("both answer actions are present with their accessible names and titles", () => {
  assert.equal(COPY_ANSWER_LABEL, "Copy answer");
  assert.equal(FEEDBACK_BUTTON_LABEL, "This was wrong");

  const chat = source("screens/chat-parts.tsx");
  assert.match(chat, /aria-label=\{label\}/);
  assert.match(chat, /title=\{label\}/);
  assert.match(chat, /COPY_ANSWER_LABEL/);
  assert.match(chat, /className="answer-action size-11 shrink-0"/);
  assert.match(chat, /<WrongButton kind="answer" about=\{about\.slice\(0, 120\)\} quiet \/>/);

  const feedback = source("feedback-button.tsx");
  assert.match(feedback, /quiet\?: boolean/);
  assert.match(feedback, /aria-label=\{FEEDBACK_BUTTON_LABEL\}/);
  assert.match(feedback, /title=\{outerWhy \?\? FEEDBACK_BUTTON_LABEL\}/);
  assert.match(feedback, /<Flag aria-hidden className="size-4 shrink-0"/);
  assert.match(feedback, /className="answer-action size-11 shrink-0"/);
});

test("the quiet prop is used only under a Chat answer, not by the job screens", () => {
  const chat = source("screens/chat-parts.tsx");
  assert.match(chat, /<WrongButton kind="answer" about=\{about\.slice\(0, 120\)\} quiet \/>/);

  const result = source("result-view.tsx");
  assert.match(result, /<WrongButton kind="job" about=\{view\.title\} \/>/);
  assert.doesNotMatch(result, /<WrongButton[^>]*quiet/);
  assert.doesNotMatch(result, /<CopyButton[^>]*quiet/);

  const item = source("item-reader.tsx");
  assert.match(item, /<WrongButton kind="screen" about=\{`Item \$\{view\.id\}`\} \/>/);
  assert.doesNotMatch(item, /<WrongButton[^>]*quiet/);

  const answer = source("answer.tsx");
  assert.doesNotMatch(answer, /<WrongButton[^>]*quiet/);
});

test("the quiet icons are secondary, 44 px, and tertiary on a desk pointer device until the answer is hovered or focused", () => {
  const css = source("styles.css");
  assert.match(css, /\.answer-action\s*\{/);
  assert.match(css, /width: var\(--tap\);/);
  assert.match(css, /background: transparent;/);
  assert.match(css, /border: 0;/);
  assert.match(css, /@media \(min-width: 64rem\) and \(hover: hover\)/);
  assert.match(css, /\.chat-answer:hover \.answer-action,/);
  assert.match(css, /\.chat-answer:focus-within \.answer-action \{ color: var\(--text-secondary\); \}/);
  assert.match(css, /\.answer-action \{ color: var\(--text-tertiary\); \}/);
  assert.match(css, /\.answer-action:disabled,/);
  assert.match(css, /\.answer-action:enabled:hover \{/);
  assert.match(css, /\.answer-action:enabled:active \{/);
});
