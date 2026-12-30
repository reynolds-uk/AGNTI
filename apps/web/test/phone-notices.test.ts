// Notices on this device: what is said in every browser, what the press asks of it, and that the screens offer it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { onNoticePressed, turnNoticesOff, turnNoticesOn } from "../src/phone-notices-here.ts";
import { NOTICES_ARE_ON, NOTICES_NOT_ALLOWED, NOTICES_NO_SERVICE, NOTICES_SAY, alsoWords, anyNotices, keyBytes, noticePath, noticesState, parseNotices } from "../src/phone-notices-model.ts";
import type { NoticesHere, NoticesView } from "../src/phone-notices-model.ts";
import { systemView } from "../src/system-model.ts";
import type { SystemReply } from "../src/system-model.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
const VIEW: NoticesView = { key: Buffer.alloc(65, 4).toString("base64url"), on: false, others: [], address: false };
const here = (over: Partial<NoticesHere> = {}): NoticesHere => ({ userAgent: ANDROID, touch: true, standalone: false, secure: true, able: true, permission: "default", subscribed: false, ...over });
const source = (name: string): string => readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

test("every browser is told where it stands, and a button is there only where it can work", () => {
  const said = (view: Partial<NoticesView>, h: Partial<NoticesHere>) => noticesState({ ...VIEW, ...view }, here(h));
  assert.deepEqual(said({}, {}), { kind: "off", line: NOTICES_SAY });
  assert.equal(said({}, { userAgent: IPHONE }).kind, "home-screen");
  assert.match(said({}, { userAgent: IPHONE, able: false }).line, /^An iPhone shows notices only from AGNTI on the Home Screen/);
  assert.match(said({}, { userAgent: MAC_SAFARI, touch: true }).line, /^An iPad /);
  assert.equal(said({}, { userAgent: MAC_SAFARI, touch: false }).kind, "off");
  assert.equal(said({}, { userAgent: IPHONE, standalone: true }).kind, "off");
  assert.match(said({}, { userAgent: IPHONE, standalone: true, able: false }).line, /iOS 16\.4/);
  assert.match(said({}, { able: false }).line, /can't show notices/);
  assert.match(said({}, { able: false, secure: false }).line, /https/);
  assert.match(said({}, { userAgent: IPHONE, standalone: true, permission: "denied" }).line, /Settings, then Notifications, then AGNTI/);
  for (const userAgent of [ANDROID, MAC_SAFARI, "Firefox"]) assert.deepEqual([said({}, { userAgent, touch: false, permission: "denied" }).kind, /To allow them/.test(said({}, { userAgent, touch: false, permission: "denied" }).line)], ["refused", true]);
  assert.deepEqual(said({ on: true }, { permission: "granted", subscribed: true }), { kind: "on", line: NOTICES_ARE_ON });
  // Half on is off, because nothing would be shown.
  assert.equal(said({ on: true }, { permission: "granted" }).kind, "off");
  assert.equal(said({}, { permission: "granted", subscribed: true }).kind, "off");
});

test("where else they go is said by name, and a test is offered only where they go somewhere", () => {
  assert.equal(alsoWords(VIEW), null);
  assert.equal(anyNotices(VIEW), false);
  assert.equal(alsoWords({ ...VIEW, others: ["iPhone"] }), "Also on for iPhone.");
  assert.equal(alsoWords({ ...VIEW, others: ["iPhone", "iPad", "Mac"], address: true }), "Also on for iPhone, iPad and Mac. They also go to the address in the settings file.");
  assert.ok(anyNotices({ ...VIEW, address: true }) && anyNotices({ ...VIEW, others: ["Mac"] }));
  for (const wrong of [null, {}, { ...VIEW, key: "short" }, { ...VIEW, others: [1] }, { ...VIEW, on: "yes" }]) assert.equal(parseNotices(wrong), null);
});

test("a pressed notice opens only a page of AGNTI's own", () => {
  for (const open of ["/", "/work?approval=a1", "/chat/standing-1", "/factory"]) assert.equal(noticePath({ open }), open);
  for (const open of ["//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)", "", "/a b", undefined, 4]) assert.equal(noticePath({ open }), null, String(open));
  assert.equal(noticePath(null), null);
});

/** The parts of a browser that notices need, and what was asked of them, in order. */
function fakeBrowser(more: { permission?: string; had?: Uint8Array | null; subscribes?: boolean } = {}) {
  const asked: string[] = [], heard: Record<string, (e: unknown) => void> = {};
  const sub = (key: Uint8Array) => ({ options: { applicationServerKey: key.buffer }, unsubscribe: async () => { asked.push("unsubscribe"); return true; }, toJSON: () => ({ endpoint: "https://push.example/a", keys: { p256dh: "p", auth: "a" } }) });
  const pushManager = {
    getSubscription: async () => (more.had ? sub(more.had) : null),
    subscribe: async (o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => { asked.push(`subscribe ${o.userVisibleOnly} ${o.applicationServerKey.length}`); if (more.subscribes === false) throw new Error("AbortError: Registration failed - push service error"); return sub(o.applicationServerKey); },
  };
  const set = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  set("Notification", { permission: "default", requestPermission: async () => { asked.push("ask"); return more.permission ?? "granted"; } });
  set("navigator", { userAgent: IPHONE, onLine: true, serviceWorker: { register: async () => { asked.push("register"); }, ready: Promise.resolve({ pushManager }), getRegistration: async () => ({ pushManager }), addEventListener: (n: string, f: (e: unknown) => void) => { heard[n] = f; }, removeEventListener: (n: string) => { delete heard[n]; } } });
  set("fetch", async (url: string, init: RequestInit) => { asked.push(`${init.method} ${url} ${init.body ?? ""}`); return new Response(JSON.stringify({ ...VIEW, on: init.method === "PUT" }), { status: 200 }); });
  return { asked, heard };
}

test("the press asks the owner first, then the browser, and then tells AGNTI", async () => {
  const b = fakeBrowser(), turning = turnNoticesOn(VIEW);
  assert.deepEqual(b.asked, ["ask"], "asked in the press itself, before anything is waited for");
  assert.equal((await turning).on, true);
  assert.deepEqual(b.asked, ["ask", "register", "subscribe true 65", 'PUT /api/notify {"endpoint":"https://push.example/a","p256dh":"p","auth":"a","name":"iPhone"}']);
});

test("one that was made for another key is ended first, and one for this key is kept", async () => {
  const other = fakeBrowser({ had: new Uint8Array(65) });
  await turnNoticesOn(VIEW);
  assert.deepEqual(other.asked.slice(2, 4), ["unsubscribe", "subscribe true 65"]);
  const same = fakeBrowser({ had: keyBytes(VIEW.key) });
  await turnNoticesOn(VIEW);
  assert.ok(!same.asked.includes("unsubscribe"));
  await turnNoticesOff();
  assert.deepEqual(same.asked.slice(-2), ["DELETE /api/notify {}", "unsubscribe"]);
});

test("not allowed, or no service, tells AGNTI nothing and says so in plain words", async () => {
  const no = fakeBrowser({ permission: "default" });
  await assert.rejects(turnNoticesOn(VIEW), new Error(NOTICES_NOT_ALLOWED));
  assert.deepEqual(no.asked, ["ask"]);
  const none = fakeBrowser({ subscribes: false });
  await assert.rejects(turnNoticesOn(VIEW), new Error(NOTICES_NO_SERVICE));
  assert.ok(!none.asked.some((a) => a.startsWith("PUT")));
});

test("the page says that it hears a pressed notice, and goes there", () => {
  const b = fakeBrowser(), went: string[] = [], said: unknown[] = [];
  const end = onNoticePressed((p) => { went.push(p); });
  const ports = [{ postMessage: (v: unknown) => { said.push(v); } }];
  b.heard.message!({ data: { open: "/work?job=1" }, ports });
  b.heard.message!({ data: { open: "https://evil.example/" }, ports });
  assert.deepEqual([went, said], [["/work?job=1"], [true]]);
  end();
  assert.equal(b.heard.message, undefined);
});

test("Status and the account sheet offer it, and the button that tests it is one that can be seen", () => {
  assert.match(source("system.tsx"), /row\.key === "notices" && <PhoneNotices /);
  assert.match(source("account-sheet.tsx"), /<PhoneNotices \/>/);
  // Fault: the quiet look is grey words with no edge, so nobody could tell that it was a button.
  assert.match(source("notice-test.tsx"), /look="secondary"/);
  const tone = (configured: boolean) => systemView({
    status: {
      version: null, schema: 1, record: "ok", recordReason: null, chatModel: { name: null, reachable: null }, workshop: { configured: false, reachable: null, running: null },
      notices: { configured, devices: configured ? 1 : 0 }, lastBackup: null, factory: { configured: false }, workers: [], startedAt: "2026-12-28T08:00:00.000Z",
    },
    settings: [], parts: [],
  } as SystemReply, new Date(2026, 11, 28, 12, 0)).rows.find((row) => row.key === "notices")?.tone;
  assert.deepEqual([tone(false), tone(true)], ["off", "good"]);
});
