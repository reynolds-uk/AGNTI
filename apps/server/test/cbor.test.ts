import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeCbor, decodeFirst } from "../src/auth/cbor.ts";

function hex(text: string): Uint8Array {
  const digits = text.replace(/\s+/g, "");
  if (digits.length % 2 !== 0) throw new Error("odd hex length");
  const out = new Uint8Array(digits.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

test("decodes unsigned integers of every length", () => {
  assert.equal(decodeCbor(hex("00")), 0);
  assert.equal(decodeCbor(hex("17")), 23);
  assert.equal(decodeCbor(hex("18 18")), 24);
  assert.equal(decodeCbor(hex("19 01 00")), 256);
  assert.equal(decodeCbor(hex("1a 00 01 00 00")), 65536);
  assert.equal(decodeCbor(hex("1b 00 00 00 00 00 00 00 01")), 1);
});

test("accepts the largest safe unsigned integer", () => {
  assert.equal(decodeCbor(hex("1b 00 1f ff ff ff ff ff ff")), Number.MAX_SAFE_INTEGER);
});

test("decodes negative integers of every length", () => {
  assert.equal(decodeCbor(hex("20")), -1);
  assert.equal(decodeCbor(hex("37")), -24);
  assert.equal(decodeCbor(hex("38 18")), -25);
  assert.equal(decodeCbor(hex("39 01 00")), -257);
  assert.equal(decodeCbor(hex("3a 00 01 00 00")), -65537);
  assert.equal(decodeCbor(hex("3b 00 00 00 00 00 00 00 01")), -2);
});

test("accepts the smallest safe negative integer", () => {
  assert.equal(decodeCbor(hex("3b 00 1f ff ff ff ff ff fe")), Number.MIN_SAFE_INTEGER);
});

test("decodes byte strings as Uint8Array", () => {
  assert.deepEqual(decodeCbor(hex("40")), new Uint8Array([]));
  assert.deepEqual(decodeCbor(hex("43 01 02 03")), new Uint8Array([1, 2, 3]));
  assert.deepEqual(decodeCbor(hex("58 03 aa bb cc")), new Uint8Array([0xaa, 0xbb, 0xcc]));
  assert.deepEqual(
    decodeCbor(hex("5b 00 00 00 00 00 00 00 02 01 02")),
    new Uint8Array([1, 2]),
  );
});

test("decodes UTF-8 text strings", () => {
  assert.equal(decodeCbor(hex("60")), "");
  assert.equal(decodeCbor(hex("61 61")), "a");
  assert.equal(decodeCbor(hex("62 c3 a9")), "é");
  assert.equal(decodeCbor(hex("64 f0 9f 98 80")), "😀");
  assert.equal(decodeCbor(hex("78 03 61 62 63")), "abc");
});

test("decodes arrays", () => {
  assert.deepEqual(decodeCbor(hex("80")), []);
  assert.deepEqual(decodeCbor(hex("83 01 02 03")), [1, 2, 3]);
  assert.deepEqual(decodeCbor(hex("82 01 81 26")), [1, [-7]]);
  assert.deepEqual(decodeCbor(hex("98 02 f5 f6")), [true, null]);
});

test("decodes maps with number and string keys", () => {
  const example = decodeCbor(hex("a2 01 02 03 26"));
  assert.ok(example instanceof Map);
  assert.deepEqual(example, new Map<number | string, unknown>([[1, 2], [3, -7]]));

  const named = decodeCbor(hex("a1 63 61 62 63 02"));
  assert.deepEqual(named, new Map<number | string, unknown>([["abc", 2]]));

  assert.deepEqual(decodeCbor(hex("a0")), new Map());
});

test("decodes false, true and null", () => {
  assert.equal(decodeCbor(hex("f4")), false);
  assert.equal(decodeCbor(hex("f5")), true);
  assert.equal(decodeCbor(hex("f6")), null);
});

test("decodeFirst returns the end and ignores bytes after it", () => {
  const bytes = hex("a1 01 02 ff ff");
  assert.deepEqual(decodeFirst(bytes), {
    value: new Map<number | string, unknown>([[1, 2]]),
    end: 3,
  });
});

test("decodeFirst starts at an offset", () => {
  const bytes = hex("ff 18 2a 62 68 69");
  assert.deepEqual(decodeFirst(bytes, 1), { value: 42, end: 3 });
  assert.deepEqual(decodeFirst(bytes, 3), { value: "hi", end: 6 });
});

test("decodeCbor refuses trailing bytes and empty input", () => {
  assert.throws(() => decodeCbor(hex("01 02")), /trailing/);
  assert.throws(() => decodeCbor(new Uint8Array()), /end/);
  assert.throws(() => decodeFirst(new Uint8Array()), /end/);
  assert.throws(() => decodeFirst(hex("01"), -1), /offset/);
  assert.throws(() => decodeFirst(hex("01"), 2), /offset/);
});

test("refuses integers larger than the safe range", () => {
  assert.throws(() => decodeCbor(hex("1b 00 20 00 00 00 00 00 00")), /too large/);
  assert.throws(() => decodeCbor(hex("1b ff ff ff ff ff ff ff ff")), /too large/);
  assert.throws(() => decodeCbor(hex("3b 00 1f ff ff ff ff ff ff")), /too large/);
  assert.throws(() => decodeCbor(hex("3b ff ff ff ff ff ff ff ff")), /too large/);
});

test("refuses indefinite lengths", () => {
  assert.throws(() => decodeCbor(hex("5f ff")), /indefinite/);
  assert.throws(() => decodeCbor(hex("7f ff")), /indefinite/);
  assert.throws(() => decodeCbor(hex("9f ff")), /indefinite/);
  assert.throws(() => decodeCbor(hex("bf ff")), /indefinite/);
  assert.throws(() => decodeCbor(hex("1f")), /indefinite/);
});

test("refuses tags", () => {
  assert.throws(() => decodeCbor(hex("c0 00")), /tag/);
  assert.throws(() => decodeCbor(hex("d8 18 00")), /tag/);
});

test("refuses floats and other simple values", () => {
  assert.throws(() => decodeCbor(hex("f9 00 00")), /floating point/);
  assert.throws(() => decodeCbor(hex("fa 00 00 00 00")), /floating point/);
  assert.throws(() => decodeCbor(hex("fb 00 00 00 00 00 00 00 00")), /floating point/);
  assert.throws(() => decodeCbor(hex("e0")), /simple/);
  assert.throws(() => decodeCbor(hex("f7")), /simple/);
  assert.throws(() => decodeCbor(hex("f8 20")), /simple/);
  assert.throws(() => decodeCbor(hex("fc")), /simple/);
  assert.throws(() => decodeCbor(hex("ff")), /simple|indefinite/);
});

test("refuses lengths that run past the end", () => {
  assert.throws(() => decodeCbor(hex("18")), /end/);
  assert.throws(() => decodeCbor(hex("19 01")), /end/);
  assert.throws(() => decodeCbor(hex("43 01 02")), /past the end/);
  assert.throws(() => decodeCbor(hex("62 61")), /past the end/);
  assert.throws(() => decodeCbor(hex("82 01")), /end|past the end/);
  assert.throws(() => decodeCbor(hex("a1 01")), /end|past the end/);
  assert.throws(() => decodeCbor(hex("5b ff ff ff ff ff ff ff ff")), /past the end/);
});

test("refuses invalid UTF-8 text", () => {
  assert.throws(() => decodeCbor(hex("61 ff")), /UTF-8/);
  assert.throws(() => decodeCbor(hex("62 c3 28")), /UTF-8/);
  assert.throws(() => decodeCbor(hex("63 ed a0 80")), /UTF-8/);
});

test("refuses unsupported map keys and repeated keys", () => {
  assert.throws(() => decodeCbor(hex("a1 80 01")), /key type/);
  assert.throws(() => decodeCbor(hex("a1 41 00 01")), /key type/);
  assert.throws(() => decodeCbor(hex("a1 f4 01")), /key type/);
  assert.throws(() => decodeCbor(hex("a2 01 02 01 03")), /repeated/);
  assert.throws(() => decodeCbor(hex("a2 61 61 01 61 61 02")), /repeated/);
});

test("allows nesting up to 16 levels and refuses deeper", () => {
  const nested = (levels: number) =>
    new Uint8Array([...new Array(levels).fill(0x81), 0x00]);

  let value: unknown = decodeCbor(nested(16));
  for (let i = 0; i < 16; i++) {
    assert.ok(Array.isArray(value));
    value = value[0];
  }
  assert.equal(value, 0);

  assert.throws(() => decodeCbor(nested(17)), /nesting/);
  assert.throws(() => decodeCbor(nested(20)), /nesting/);
});

test("refuses more than 10,000 items in all", () => {
  const arrayOf = (count: number) =>
    new Uint8Array([0x99, (count >> 8) & 0xff, count & 0xff, ...new Array(count).fill(0x00)]);

  const atLimit = decodeCbor(arrayOf(9999)) as unknown[];
  assert.equal(atLimit.length, 9999);

  assert.throws(() => decodeCbor(arrayOf(10_000)), /too many items/);
  assert.throws(() => decodeCbor(arrayOf(10_001)), /too many items/);
});
