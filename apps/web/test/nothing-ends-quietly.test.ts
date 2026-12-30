// A press that cannot be done says so. A sheet takes a call that ends well for one that was done, and would say "Sent".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const body = (text: string, start: string) => text.slice(text.indexOf(start), text.indexOf("\n  };", text.indexOf(start)));

test("with AGNTI out of reach, stopping, redirecting, starting and answering on Work say that nothing was sent", () => {
  const work = source("screens/Work.tsx");
  for (const name of ["const stop = async", "const redirect = async", "const start = async"]) {
    assert.match(body(work, name), /if \(!canAct\) throw new Error\(WORK_NOT_SENT\);/, name);
  }
  assert.match(body(work, "const answer = async"), /if \(!canAct\) \{ setToast\(\{[^}]*text: WORK_NOT_SENT/);
  assert.doesNotMatch(work, /if \(!canAct[^)]*\) return;/);
});

test("a change that is open stays on the screen when the line drops, and an empty page looks, so that it can say why", () => {
  const page = source("change-page.tsx");
  assert.match(page, /useEffect\(\(\) => \{ setChange\(null\);[^}]*\}, \[id\]\);/);
  assert.match(page, /useEffect\(look, \[id, online\]\);/);
});
