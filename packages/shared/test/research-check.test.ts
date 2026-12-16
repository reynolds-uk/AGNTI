import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSources } from "../src/research-check.ts";

const clean = () => ({
  answer: "The sky is blue.",
  claims: [{ text: "The sky is blue.", sources: [1] }],
  sources: [
    {
      n: 1,
      url: "https://example.com/sky",
      title: "The sky",
      retrievedAt: "2000-01-01T00:00:00.000Z",
      quote: "the sky is blue",
    },
  ],
});

const pages = () => ({ "https://example.com/sky": "On a clear day, the sky is blue." });

test("a clean result gives no findings", () => {
  assert.deepEqual(checkSources(clean(), pages()), []);
});

test("rule 1: a claim citing a number with no source fails", () => {
  const r = clean();
  r.claims[0].sources = [1, 2];
  const f = checkSources(r, pages());
  assert.ok(f.some((x) => x.level === "fail" && /2/.test(x.what)));
});

test("rule 2: two sources sharing a number or url fails", () => {
  const sameNumber = clean();
  sameNumber.sources.push({ ...sameNumber.sources[0], url: "https://example.com/other" });
  assert.ok(checkSources(sameNumber, pages()).some((x) => x.level === "fail" && /number/.test(x.what)));

  const sameUrl = clean();
  sameUrl.sources.push({ ...sameUrl.sources[0], n: 2 });
  sameUrl.claims[0].sources = [1, 2];
  assert.ok(checkSources(sameUrl, pages()).some((x) => x.level === "fail" && /url/.test(x.what)));
});

test("rule 3: a quote that is not in the page fails", () => {
  const r = clean();
  r.sources[0].quote = "the sky is green";
  assert.ok(checkSources(r, pages()).some((x) => x.level === "fail" && /quote/.test(x.what)));
});

test("rule 3: quote comparison ignores whitespace and curly quotes/dashes", () => {
  const r = clean();
  r.sources[0].quote = "THE  SKY\n is \t blue";
  const p = { "https://example.com/sky": "On a clear day, the sky is blue." };
  assert.deepEqual(checkSources(r, p), []);

  const curly = clean();
  curly.sources[0].quote = "\u201Cthe sky\u2019s blue\u201D";
  const curlyPage = { "https://example.com/sky": "It said \"the sky's blue\" \u2014 clearly." };
  assert.deepEqual(checkSources(curly, curlyPage), []);

  const dash = clean();
  dash.sources[0].quote = "on a clear\u2014day";
  const dashPage = { "https://example.com/sky": "On a clear-day, the sky is blue." };
  assert.deepEqual(checkSources(dash, dashPage), []);
});

test("rule 4: a source url with no fetched page fails", () => {
  const f = checkSources(clean(), {});
  assert.ok(f.some((x) => x.level === "fail" && /page/.test(x.what)));
});

test("rule 5: a source cited by no claim warns", () => {
  const r = clean();
  r.sources.push({
    n: 2,
    url: "https://example.com/extra",
    title: "Extra",
    retrievedAt: "2000-01-01T00:00:00.000Z",
    quote: "extra",
  });
  const p = { ...pages(), "https://example.com/extra": "some extra text" };
  const f = checkSources(r, p);
  assert.deepEqual(f, [{ level: "warn", what: f[0].what }]);
  assert.match(f[0].what, /2/);
});

test("rule 6: a claim with no sources warns", () => {
  const r = clean();
  r.claims.push({ text: "An uncited claim.", sources: [] });
  const f = checkSources(r, pages());
  assert.ok(f.some((x) => x.level === "warn" && /claim/.test(x.what)));
});

test("rule 7: a source retrieved in the future by more than a day warns", () => {
  const r = clean();
  r.sources[0].retrievedAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const f = checkSources(r, pages());
  assert.ok(f.some((x) => x.level === "warn" && /future/.test(x.what)));

  const soon = clean();
  soon.sources[0].retrievedAt = new Date(Date.now() + 60 * 1000).toISOString();
  assert.deepEqual(checkSources(soon, pages()), []);
});
