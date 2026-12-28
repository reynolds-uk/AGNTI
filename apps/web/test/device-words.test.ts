import test from "node:test";
import assert from "node:assert/strict";
import { deviceWords } from "../src/device-words.ts";

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPOD_UA = "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1";

test("an iPhone says Face ID", () => {
  assert.equal(deviceWords(IPHONE_UA), "Face ID");
});

test("an iPad says Face ID", () => {
  assert.equal(deviceWords(IPAD_UA), "Face ID");
});

test("a Mac says Touch ID", () => {
  assert.equal(deviceWords(MAC_UA), "Touch ID");
});

test("an Android phone says your device's sign-in", () => {
  assert.equal(deviceWords(ANDROID_UA), "your device's sign-in");
});

test("a Windows desk says your device's sign-in", () => {
  assert.equal(deviceWords(WINDOWS_UA), "your device's sign-in");
});

test("an unknown device says your device's sign-in", () => {
  assert.equal(deviceWords(""), "your device's sign-in");
  assert.equal(deviceWords("unknown"), "your device's sign-in");
});

test("an iPod touch is not mistaken for a Mac", () => {
  assert.equal(deviceWords(IPOD_UA), "your device's sign-in");
});
