// T84-02: Chat asks for questions narrowed to the project it is asking in.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchChatSuggestions } from "../src/chat-suggest-model.ts";
import { states } from "../src/gallery/chat-data.ts";

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  return handler as typeof fetch;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function chatSource(): string {
  return readFileSync(fileURLToPath(new URL("../src/screens/Chat.tsx", import.meta.url)), "utf8");
}

test("a project number asks for that project's questions", async () => {
  let seenUrl: string | undefined;
  let seenInit: RequestInit | undefined;
  const status = await fetchChatSuggestions(
    7,
    fakeFetch(async (url, init) => {
      seenUrl = String(url);
      seenInit = init;
      return jsonResponse({
        suggestions: [{ text: 'Why did we decide "Use a quartz worktop"?', about: "Use a quartz worktop" }],
      });
    }),
  );
  assert.equal(seenUrl, "/api/chat/suggestions?project=7");
  assert.equal(seenInit?.method, "GET");
  assert.equal(seenInit?.credentials, "same-origin");
  assert.deepEqual(status, {
    kind: "ready",
    suggestions: [{ text: 'Why did we decide "Use a quartz worktop"?', about: "Use a quartz worktop" }],
  });
});

test("without a project or with a value that is not a positive whole number it asks the whole record", async () => {
  const values: Array<number | null | undefined> = [
    undefined,
    null,
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ];
  for (const value of values) {
    let seenUrl: string | undefined;
    const status = await fetchChatSuggestions(
      value,
      fakeFetch(async (url) => {
        seenUrl = String(url);
        return jsonResponse({ suggestions: [] });
      }),
    );
    assert.equal(seenUrl, "/api/chat/suggestions", String(value));
    assert.deepEqual(status, { kind: "ready", suggestions: [] }, String(value));
  }
});

test("a project's empty questions come back empty and a failed request never throws", async () => {
  const empty = await fetchChatSuggestions(
    3,
    fakeFetch(async () => jsonResponse({ suggestions: [] })),
  );
  assert.deepEqual(empty, { kind: "ready", suggestions: [] });

  let seenUrl: string | undefined;
  const failed = await fetchChatSuggestions(
    3,
    fakeFetch(async (url) => {
      seenUrl = String(url);
      throw new Error("network down");
    }),
  );
  assert.equal(seenUrl, "/api/chat/suggestions?project=3");
  assert.deepEqual(failed, { kind: "error", reason: "Couldn't load questions from your record." });
});

test("Chat asks again when the project changes and hides questions fetched for another project", () => {
  const chat = chatSource();
  assert.match(chat, /const projectForSuggestions = project\?\.id \?\? null;/);
  assert.match(chat, /setSuggestFor\(projectForSuggestions\)/);
  assert.match(chat, /fetchChatSuggestions\(projectForSuggestions\)/);
  assert.match(chat, /\}, \[online, said\.length, suggestTries, projectForSuggestions, refreshKey\]\);/);
  assert.match(chat, /suggestFor === projectForSuggestions \? suggestions : null/);
  assert.match(chat, /suggestFor === projectForSuggestions \? suggestError : null/);
});

test("the gallery's project state offers four questions all about that project in the new words", () => {
  const asking = states.find((state) => state.state === "Asking in a project");
  assert.ok(asking);
  assert.deepEqual(asking.project, { id: 1, name: "Kitchen refit" });
  const reply = asking.replies["GET /api/chat/suggestions"];
  assert.ok(reply && "status" in reply);
  assert.equal(reply.status, 200);
  const list = (reply.body as { suggestions: Array<{ text: string; about: string }> }).suggestions;
  assert.equal(list.length, 4);
  assert.deepEqual(list.map((item) => item.about), [
    "Fit the quartz worktop",
    "Kitchen refit",
    "Use a quartz worktop",
    "Kitchen plan",
  ]);
  assert.match(list[0]?.text ?? "", /^What is still to do on ".*"\?$/);
  assert.match(list[1]?.text ?? "", /^Where did we get to on Kitchen refit\?$/);
  assert.match(list[2]?.text ?? "", /^Why did we decide ".*"\?$/);
  assert.match(list[3]?.text ?? "", /^Summarise Kitchen plan$/);
  for (const item of list) {
    assert.doesNotMatch(`${item.text} ${item.about}`, /garden room|Ring the builder/i);
  }
});
