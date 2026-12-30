// The words of an answer that rest on the owner's notes: which sentence a source number marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Part } from "../src/cite-split.ts";
import { markParts } from "../src/mark-parts.ts";

const drawn = (parts: Part[]): string => markParts(parts).map((p) => { const t = "cite" in p ? `(${p.cite})` : p.text; return p.mark ? `<${t}>` : t; }).join("").replaceAll("><", "");

test("a number marks its own sentence, its stop, and no other", () => {
  assert.equal(drawn([{ text: "Paint it white. The fence comes first" }, { cite: 1 }, { text: ". Then rest." }]), "Paint it white. <The fence comes first(1).> Then rest.");
  assert.equal(drawn([{ text: "Nothing here is yours." }]), "Nothing here is yours.");
});

test("a number after the stop belongs to the sentence that has just ended", () => {
  assert.equal(drawn([{ text: "Go first. The fence comes first." }, { cite: 1 }, { text: " Then rest." }]), "Go first. <The fence comes first.(1)> Then rest.");
});

test("two numbers mark one sentence, and each of two sentences has its own", () => {
  assert.equal(drawn([{ text: "Oak" }, { cite: 1 }, { cite: 2 }, { text: ". Then pine" }, { cite: 3 }, { text: "." }]), "<Oak(1)(2). Then pine(3).>");
});

test("a stop in a price, a name or code does not end a sentence", () => {
  assert.equal(drawn([{ text: "It cost £1.40 at J. Smith, e.g. for oak" }, { cite: 1 }]), "<It cost £1.40 at J. Smith, e.g. for oak(1)>");
  assert.equal(drawn([{ text: "Run " }, { text: "a. b", code: true }, { text: " now" }, { cite: 1 }]), "<Run a. b now(1)>");
});
