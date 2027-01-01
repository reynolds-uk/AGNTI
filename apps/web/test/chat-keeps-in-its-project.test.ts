// T78-03: what Chat keeps goes into its project, a missing project loses nothing,
// and an answer inside a project with no sources offers Ask about all your notes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keepRecord, keepRecordBody } from "../src/chat-store.ts";
import { chatKeptLine, chatWholeRecordOfferShown } from "../src/chat-composer-model.ts";
import type { Item } from "../src/api.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function item(): Item {
  return {
    id: 5,
    kind: "note",
    text: "The spare key is in the drawer.",
    origin: "said",
    passage: null,
    importedAt: "2026-12-20T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
  };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Keep sends projectId only when a project is chosen, with the kind and the words", async () => {
  const bodies: string[] = [];
  const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    return jsonResponse({ item: item(), undoUntil: "2026-12-20T10:05:00.000Z" }, 201);
  }) as typeof fetch;

  const words = "The spare key is in the drawer.";
  await keepRecord(words, "note", null, fetchFn);
  await keepRecord(words, "fact", 7, fetchFn);

  assert.deepEqual(bodies, [
    JSON.stringify({ text: words, kind: "note" }),
    JSON.stringify({ text: words, kind: "fact", projectId: 7 }),
  ]);
  assert.deepEqual(keepRecordBody(words, "note", null), { text: words, kind: "note" });
  assert.deepEqual(keepRecordBody(words, "fact", 7), { text: words, kind: "fact", projectId: 7 });

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /const project = chatStore\.get\(\)\.project;/);
  assert.match(chat, /const r = await keepRecord\(words, k, project\?\.id \?\? null\);/);
  assert.match(chat, /text: chatKeptLine\(KIND_LABEL\[k\], project\?\.name\)/);
});

test("the keep line names the project when one is chosen and stays as before when none is", () => {
  assert.equal(chatKeptLine("Note", "Kitchen refit"), "Kept in Kitchen refit");
  assert.equal(chatKeptLine("Note", "  Kitchen refit  "), "Kept in Kitchen refit");
  assert.equal(chatKeptLine("Promise", null), "Kept as a promise");
  assert.equal(chatKeptLine("Fact", ""), "Kept as a fact");
});

test("a missing project is refused with the server's words and Keep puts the words back", async () => {
  const bodies: string[] = [];
  const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    return jsonResponse({ error: "no such project" }, 404);
  }) as typeof fetch;

  await assert.rejects(
    () => keepRecord("The spare key is in the drawer.", "note", 99, fetchFn),
    (error: unknown) => error instanceof Error && error.message === "no such project",
  );
  assert.equal(JSON.parse(bodies[0] ?? "{}").projectId, 99);

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /if \(isNoSuchProject\("refused", message\)\) \{[\s\S]*?project: null[\s\S]*?setText\(words\)[\s\S]*?box\.current\?\.focus\(\);[\s\S]*?\}/);
  assert.match(chat, /text: `Not kept\. \$\{plainReason\(message\)\}`/);
});

test("the whole-record offer shows only under a finished answer given in a project with no sources", () => {
  const answer = {
    text: "Use the spare key.",
    sources: [],
    used: [],
    writing: false,
    error: null,
  };
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer }), true);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer: { ...answer, sources: [{ n: 1 }], used: [1] } }), false);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer: { ...answer, sources: [{ n: 1 }], used: [] } }), true);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: false, answer }), false);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer: { ...answer, writing: true } }), false);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer: { ...answer, error: "no model" } }), false);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true, answer: { ...answer, text: "  " } }), false);
  assert.equal(chatWholeRecordOfferShown({ askedInProject: true }), false);

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /askedInProject: chatStore\.get\(\)\.project !== null/);
  assert.match(chat, /chatWholeRecordOfferShown\(\{ askedInProject: s\.askedInProject === true && s\.files === undefined && s\.web === undefined && s\.code === undefined && s\.picked === undefined && all\.length === 1, answer \}\)/);
  assert.match(chat, /<Button look="quiet" onClick=\{\(\) => askWholeRecord\(s\.text\)\}>\{CHAT_WHOLE_RECORD_LABEL\}<\/Button>/);
  assert.match(chat, /const askWholeRecord = \(question: string\) => \{[\s\S]*?project: null[\s\S]*?setText\(question\)[\s\S]*?box\.current\?\.focus\(\);[\s\S]*?\};/);
  const handler = /const askWholeRecord = \(question: string\) => \{([\s\S]*?)\};/.exec(chat)?.[1] ?? "";
  assert.doesNotMatch(handler, /\b(?:ask|send|submit)\(/);
});
