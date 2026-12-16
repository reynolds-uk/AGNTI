import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBrief, checkResult } from "../src/research.ts";

const brief = () => ({
  briefVersion: 1,
  question: "What changed in the public standard this year?",
  why: "To brief the team",
  scope: "public-web",
  maxSources: 5,
  mustCite: true,
});

const source = () => ({
  n: 1,
  url: "https://example.org/standard",
  title: "The standard",
  retrievedAt: "2026-12-16T09:00:00Z",
  quote: "The standard was revised in March.",
});

const result = () => ({
  resultVersion: 1,
  answer: "The standard was revised.",
  claims: [{ text: "It was revised in March.", sources: [1] }],
  sources: [source()],
});

test("a good brief passes", () => {
  const r = checkBrief(brief());
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("a good result passes", () => {
  const r = checkResult(result());
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("brief refuses extra fields anywhere", () => {
  assert.equal(checkBrief({ ...brief(), extra: true }).ok, false);
});

test("brief refuses a wrong version", () => {
  assert.equal(checkBrief({ ...brief(), briefVersion: 2 }).ok, false);
});

test("brief refuses a short question", () => {
  assert.equal(checkBrief({ ...brief(), question: "too short" }).ok, false);
});

test("brief refuses a long question", () => {
  assert.equal(checkBrief({ ...brief(), question: "x".repeat(1001) }).ok, false);
});

test("brief refuses a missing question", () => {
  const b = brief() as Record<string, unknown>;
  delete b.question;
  assert.equal(checkBrief(b).ok, false);
});

test("brief refuses a too-long why", () => {
  assert.equal(checkBrief({ ...brief(), why: "x".repeat(501) }).ok, false);
});

test("brief accepts no why", () => {
  const b = brief() as Record<string, unknown>;
  delete b.why;
  assert.equal(checkBrief(b).ok, true);
});

test("brief refuses a scope other than public-web", () => {
  assert.equal(checkBrief({ ...brief(), scope: "private-web" }).ok, false);
});

test("brief refuses maxSources outside 1 to 20", () => {
  for (const v of [0, 21, 1.5, "5"]) {
    assert.equal(checkBrief({ ...brief(), maxSources: v }).ok, false, String(v));
  }
});

test("brief refuses mustCite other than true", () => {
  assert.equal(checkBrief({ ...brief(), mustCite: false }).ok, false);
});

test("result refuses extra fields at every level", () => {
  assert.equal(checkResult({ ...result(), extra: true }).ok, false);
  const r1 = result();
  (r1.claims[0] as Record<string, unknown>).extra = true;
  assert.equal(checkResult(r1).ok, false);
  const r2 = result();
  (r2.sources[0] as Record<string, unknown>).extra = true;
  assert.equal(checkResult(r2).ok, false);
});

test("result refuses a wrong version", () => {
  assert.equal(checkResult({ ...result(), resultVersion: 2 }).ok, false);
});

test("result refuses claim counts outside 1 to 50", () => {
  assert.equal(checkResult({ ...result(), claims: [] }).ok, false);
  const many = Array.from({ length: 51 }, () => ({ text: "a claim", sources: [1] }));
  assert.equal(checkResult({ ...result(), claims: many }).ok, false);
});

test("result refuses source counts outside 0 to 20", () => {
  const okEmpty = { ...result(), claims: [{ text: "a claim", sources: [1] }], sources: [] };
  assert.equal(checkResult(okEmpty).ok, true);
  const manySources = Array.from({ length: 21 }, (_, i) => ({ ...source(), n: i + 1 }));
  assert.equal(checkResult({ ...result(), sources: manySources }).ok, false);
});

test("result refuses claim sources outside 1 to 10 numbers", () => {
  const r1 = result();
  r1.claims[0].sources = [];
  assert.equal(checkResult(r1).ok, false);
  const r2 = result();
  r2.claims[0].sources = Array.from({ length: 11 }, (_, i) => i + 1);
  assert.equal(checkResult(r2).ok, false);
  const r3 = result();
  r3.claims[0].sources = [0];
  assert.equal(checkResult(r3).ok, false);
  const r4 = result();
  r4.claims[0].sources = [1.5];
  assert.equal(checkResult(r4).ok, false);
  const r5 = result();
  r5.claims[0].sources = ["1" as unknown as number];
  assert.equal(checkResult(r5).ok, false);
});

test("result refuses a url not starting with https://", () => {
  for (const url of ["http://example.org", "ftp://example.org", "example.org", "https:/example.org"]) {
    const r = result();
    r.sources[0].url = url;
    assert.equal(checkResult(r).ok, false, url);
  }
});

test("result refuses a retrievedAt that is not an ISO date-time", () => {
  for (const v of ["2026-12-16", "2026-12-16 09:00", "not a date", "2026-12-16T09:00:00"]) {
    const r = result();
    r.sources[0].retrievedAt = v;
    assert.equal(checkResult(r).ok, false, v);
  }
});

test("result refuses a quote outside 1 to 600 characters", () => {
  const r1 = result();
  r1.sources[0].quote = "";
  assert.equal(checkResult(r1).ok, false);
  const r2 = result();
  r2.sources[0].quote = "x".repeat(601);
  assert.equal(checkResult(r2).ok, false);
});

test("result refuses n not a whole number from 1", () => {
  for (const n of [0, -1, 1.5, "1"]) {
    const r = result();
    (r.sources[0] as Record<string, unknown>).n = n;
    assert.equal(checkResult(r).ok, false, String(n));
  }
});
