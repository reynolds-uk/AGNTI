import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTHING_ON, Outbox, Resampler, loudness, noMicrophone, recorderLine } from "../src/recorder-model.ts";
import { lengthWords } from "../../../packages/shared/src/recording.ts";

const tone = (hz: number, rate: number, seconds: number, loud = 0.5): Float32Array => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / rate));
const through = (sound: Float32Array, rate: number, piece: number): Int16Array => {
  const r = new Resampler(rate), out: number[] = [];
  for (let i = 0; i < sound.length; i += piece) out.push(...r.take(sound.slice(i, i + piece)));
  return Int16Array.from([...out, ...r.end()]);
};
const strength = (s: Int16Array): number => Math.sqrt(s.slice(800, -800).reduce((n, v) => n + v * v, 0) / (s.length - 1_600)) / 32_768;

test("sound of any rate comes out at 16,000 a second, as long and as loud as it was", () => {
  for (const rate of [8_000, 16_000, 44_100, 48_000, 96_000]) {
    const out = through(tone(440, rate, 1), rate, 2_048);
    assert.ok(Math.abs(out.length - 16_000) <= 2, `${rate}: ${out.length}`);
    assert.ok(Math.abs(strength(out) - 0.3536) < 0.02, `${rate}: ${strength(out)}`);
    // And at its place: the same tone stands against it with hardly a difference.
    const same = tone(440, 16_000, 1); let off = 0; for (let i = 800; i < 15_000; i++) off = Math.max(off, Math.abs(out[i]! / 32_767 - same[i]!));
    assert.ok(off < 0.05, `${rate}: ${off}`);
  }
});

test("how the pieces are cut makes no difference", () => {
  const sound = tone(700, 44_100, 0.5);
  assert.deepEqual(through(sound, 44_100, 128), through(sound, 44_100, 5_000));
});

test("what lies too high to be kept is taken out, and does not come back as another tone", () => {
  assert.ok(strength(through(tone(11_000, 48_000, 1), 48_000, 2_048)) < 0.01);
  assert.throws(() => new Resampler(0));
});

test("how loud it is goes from nothing to all", () => {
  assert.equal(loudness(new Int16Array(100)), 0); assert.equal(loudness(new Int16Array(0)), 0); assert.equal(loudness(new Int16Array(100).fill(32_000)), 1);
  const quiet = loudness(new Int16Array(100).fill(300)); assert.ok(quiet > 0.2 && quiet < 0.6);
});

test("sound is held until AGNTI has it, whatever is lost on the way", () => {
  const box = new Outbox(), server: number[] = [];
  let n = 0;
  const say = (k: number): void => box.add(Int16Array.from({ length: k }, () => n++ % 30_000));
  const arrives = (at: number, sound: Uint8Array): number => { if (at <= server.length) server.push(...sound.slice(server.length - at)); return server.length; };
  say(1_000); say(37);
  let p = box.next(900); assert.equal(p.sound.length, 900); arrives(p.at, p.sound);
  // Its answer was lost, so it goes again, with more behind it.
  say(500); p = box.next(1_501); assert.equal(p.at, 0); assert.equal(p.sound.length, 1_500); box.has(arrives(p.at, p.sound));
  assert.equal(box.bytes, 1_537 * 2 - 1_500);
  while (box.bytes > 0) { p = box.next(700); box.has(arrives(p.at, p.sound)); }
  const back = new Int16Array(Uint8Array.from(server).buffer);
  assert.deepEqual([...back], Array.from({ length: 1_537 }, (_, i) => i));
  assert.equal(box.waiting, 0); assert.equal(box.seconds, 1_537 / 16_000);
});

test("when AGNTI has less than it had, the hole is silence and the rest stays at its time", () => {
  const box = new Outbox(); box.add(new Int16Array(100).fill(7)); box.has(200); box.add(new Int16Array(10).fill(9)); box.has(120);
  const { at, sound } = box.next(); assert.equal(at, 120); assert.equal(sound.length, 100);
  assert.deepEqual([...new Int16Array(sound.buffer)], [...Array(40).fill(0), ...Array(10).fill(9)]);
});

test("one line says what matters most", () => {
  const on = { ...NOTHING_ON, phase: "on" as const }, words = (v: object): string => recorderLine({ ...on, ...v }, lengthWords)?.words ?? "";
  assert.equal(words({}), ""); assert.equal(words({ reached: false, waiting: 4 }), "");
  assert.match(words({ reached: false, waiting: 90 }), /goes on recording.*2 minutes/); assert.match(words({ silent: true }), /Nothing is heard/); assert.match(words({ missed: 130 }), /stood still for 2 minutes/);
  assert.match(words({ phase: "ending", waiting: 40 }), /Sending the last 40 seconds/); assert.match(words({ phase: "ending", waiting: 40, reached: false }), /Keep this page open/); assert.match(words({ phase: "lost" }), /microphone went away/);
  assert.match(noMicrophone("NotAllowedError", true), /Allow it/); assert.match(noMicrophone("NotAllowedError", false), /https/); assert.match(noMicrophone("Odd", true), /Try again/);
});
