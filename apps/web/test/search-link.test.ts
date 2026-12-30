import { test } from "node:test";
import assert from "node:assert/strict";
import { searchLink } from "../src/search-link.ts";

test("the address of Search gives its words, and no other address does", () => {
  assert.equal(searchLink("/search", "?q=back+wall%20post"), "back wall post");
  assert.equal(searchLink("/search/", ""), "");
  assert.equal(searchLink("/search", `?q=${"a".repeat(900)}`)!.length, 300);
  for (const path of ["/", "/today", "/searching", "/chat/search"]) assert.equal(searchLink(path, "?q=x"), null, path);
});
