// What a person reads when something fails: what happened, and how to go on. No number, no name from the inside.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { isOfflineFailure } from "../src/last-good-model.ts";
import { NOT_REACHED, lostLine, plainReason, statusReason, withLimit } from "../src/went-wrong.ts";

test("text runs the way it was written, and code from left to right whatever is in it", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const text = css.indexOf("{ unicode-bidi: plaintext; }"), code = css.indexOf(":is(pre, code, .font-mono), :is(pre, code, .font-mono) :is(*, .truncate, .break-words) { direction: ltr; unicode-bidi: isolate; }");
  assert.ok(text > 0 && code > text, "the rule for code comes last, so it wins");
  assert.match(readFileSync(new URL("../src/change-review.tsx", import.meta.url), "utf8"), /py-1 font-mono text-sm/);
});

test("every status gives a sentence with a way on and without the number", () => {
  for (const status of [400, 401, 403, 404, 409, 413, 418, 429, 500, 502, 503, 504]) {
    const words = statusReason(status);
    assert.doesNotMatch(words, /\d{3}|Record/, words);
    assert.match(words, /[Tt]ry again|Sign in again|look again/, words);
  }
});

test("the server's short refusals become sentences, and good sentences stay as they are", () => {
  for (const words of ["no such project", "this item has already been replaced", "too late to undo; supersede it instead", "something went wrong", "sign in first"]) {
    assert.match(plainReason(words), /^[A-Z].*\.$/, words);
    assert.doesNotMatch(plainReason(words), /no such|supersede/, words);
  }
  assert.equal(plainReason("Choose a model for Harbour under Your AIs."), "Choose a model for Harbour under Your AIs.");
});

test("a lost line is said in AGNTI's words, the screens know it for one, and a call that was given up stays so", () => {
  const lost = lostLine(new TypeError("Load failed"));
  assert.equal((lost as Error).message, NOT_REACHED);
  assert.equal(isOfflineFailure(lost), true);
  const given = Object.assign(new Error("stopped"), { name: "AbortError" });
  assert.equal(lostLine(given), given);
});

test("no sentence in the app is made with a status number in it", () => {
  const src = new URL("../src/", import.meta.url);
  // The calls for Face ID belong to signing in, which has its own words for every failure (sign-in-model.ts).
  for (const file of readdirSync(src).filter((f) => /\.tsx?$/.test(f) && f !== "passkey-api.ts")) {
    assert.doesNotMatch(readFileSync(new URL(file, src), "utf8"), /`[^`\n]*\$\{(?:res\.|response\.)?status\}[^`\n]*`/, file);
  }
});

// Fault: a project, a note or System that AGNTI never answered showed its grey lines for ever, and a button stayed busy.
test("a call that sets no limit of its own gets one, and one that has its own keeps it", () => {
  assert.ok(withLimit("/api/projects/1")?.signal instanceof AbortSignal);
  const init = withLimit("/api/records", { method: "POST", body: "{}" });
  assert.deepEqual([init?.method, init?.body, init?.signal?.aborted], ["POST", "{}", false]);
  const own = { signal: new AbortController().signal };
  assert.equal(withLimit("/api/chat", own), own);
  assert.equal(withLimit("/api/chat", { method: "POST" })?.signal, undefined, "an answer is written for as long as it takes");
  assert.match(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8"), /original\.call\(window, input, withLimit\(input, init\)\)/);
  assert.equal((lostLine(new DOMException("The operation timed out.", "TimeoutError")) as Error).message, NOT_REACHED);
});
