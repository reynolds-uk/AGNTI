import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalSpeech, SPEECH_SITE, languageName } from "../../src/recordings/adapters/speech.ts";

const kit = (t: { after: (f: () => void) => void }, answer: (url: string, init: RequestInit) => Promise<Response>) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-speech-")), asked: { url: string; init: RequestInit }[] = [];
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, asked, speech: new LocalSpeech(dir, { fetchFn: ((url: string, init: RequestInit) => { asked.push({ url, init }); return answer(url, init); }) as typeof fetch }) };
};
const files = (dir: string): string[] => { try { return readdirSync(join(dir, "speech")); } catch { return []; } };

test("nothing is fetched until it is asked for, and then from one fixed version", async (t) => {
  const { speech, asked } = kit(t, async () => new Response("x"));
  assert.equal(speech.ready("en"), false); assert.equal(asked.length, 0);
  assert.equal(speech.fetch("xx").ok, false); assert.equal(asked.length, 0);
  assert.equal(speech.fetch("en").ok, true); assert.equal(speech.view().fetching?.language, "en");
  // Asked twice, it is fetched once; another language waits.
  assert.equal(speech.fetch("en").ok, true); assert.equal(speech.fetch("fr").ok, false);
  await speech.settled();
  assert.equal(asked.length, 1);
  assert.match(asked[0]!.url, /^https:\/\/raw\.githubusercontent\.com\/dkaraush\/tinyasr\/[0-9a-f]{40}\/web\//); assert.equal(asked[0]!.init.redirect, "error");
});

test("a file that is not the one that was looked at is never used", async (t) => {
  const wrong = kit(t, async () => new Response(new Uint8Array(885_977)));
  wrong.speech.fetch("en"); await wrong.speech.settled();
  assert.match(wrong.speech.view().wrong ?? "", /thrown away/); assert.deepEqual(files(wrong.dir), []); assert.equal(wrong.speech.ready("en"), false);
  // One that never ends is not read to its end.
  let sent = 0;
  const endless = kit(t, async () => new Response(new ReadableStream({ pull(c) { sent += 65_536; c.enqueue(new Uint8Array(65_536)); } })));
  endless.speech.fetch("en"); await endless.speech.settled();
  assert.ok(sent < 2_000_000); assert.deepEqual(files(endless.dir), []);
});

test("a lost line is said, and stopping it is no fault", async (t) => {
  const lost = kit(t, async () => { throw new TypeError("fetch failed"); });
  lost.speech.fetch("de"); await lost.speech.settled();
  assert.ok(lost.speech.view().wrong?.includes(SPEECH_SITE));
  const slow = kit(t, (_u, init) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason))));
  slow.speech.fetch("de"); slow.speech.stop(); await slow.speech.settled();
  assert.equal(slow.speech.view().wrong, null); assert.equal(slow.speech.view().fetching, null);
});

test("a file that was changed on the disk is thrown away when it is wanted", async (t) => {
  const { dir, speech } = kit(t, async () => new Response("x"));
  mkdirSync(join(dir, "speech"));
  // Named as the real ones are, with something else in them.
  for (const name of ["feaf674f85b66ff8-tinyasr.wasm", "4f4fd094f7d05a85-silero_vad.onnx.gz", "e8b35212b43fd673-tinypar.tpar.gz", "7f2dcfcf16abd076-en-es-it-pt.tzf.gz"]) writeFileSync(join(dir, "speech", name), "not it");
  assert.equal(speech.ready("en"), true);
  await assert.rejects(speech.open("en", ""), /not what it should be/);
  assert.equal(speech.ready("en"), false);
  await speech.close();
});

test("each language that is offered has a name and a size", (t) => {
  const { speech } = kit(t, async () => new Response("x")), { languages } = speech.view();
  assert.ok(languages.length >= 6); for (const l of languages) { assert.equal(languageName(l.id), l.name); assert.ok(l.size > 30 && l.size < 50); }
  assert.equal(languageName("xx"), null);
});
