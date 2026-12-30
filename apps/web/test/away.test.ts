import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const read = (name: string): string => readFileSync(fileURLToPath(new URL(`../public/${name}`, import.meta.url)), "utf8");
const KEPT = `agnti-away-${createHash("sha256").update(read("away.html")).digest("hex").slice(0, 8)}`;
const PAGE = { status: 200, page: true };

/** The file as a browser runs it, with a network that does what `net` says and a clock that is moved by hand. */
function worker(net: () => Promise<unknown>) {
  const on: Record<string, (e: any) => void> = {}, kept: string[] = [], gone: string[] = [];
  let late: (() => void) | null = null;
  runInNewContext(read("sw.js"), {
    URL, Promise, Request: class { url: string; constructor(url: string) { this.url = url; } }, Response: { error: () => ({ status: 0 }) },
    setTimeout: (f: () => void) => { late = f; return 1; }, clearTimeout: () => { late = null; }, fetch: net,
    self: { addEventListener: (name: string, f: (e: any) => void) => { on[name] = f; }, skipWaiting: () => {} },
    caches: { open: async () => ({ add: async (r: { url: string }) => { kept.push(r.url); } }), keys: async () => ["agnti-away-0", KEPT, "other"], delete: async (n: string) => { gone.push(n); }, match: async () => PAGE },
  });
  const ask = (path: string, more: object = {}): Promise<unknown> | null => { let said: Promise<unknown> | null = null; on.fetch!({ request: { mode: "navigate", method: "GET", url: `https://agnti.example${path}`, ...more }, respondWith: (p: Promise<unknown>) => { said = p; } }); return said; };
  const done = async (name: string): Promise<void> => { let p: Promise<unknown> = Promise.resolve(); on[name]!({ waitUntil: (w: Promise<unknown>) => { p = w; } }); await p; };
  return { ask, done, kept, gone, tooLate: () => late?.() };
}

test("a page that can't be fetched is the one that says what to look at, and every other page is AGNTI's own", async () => {
  const here = worker(async () => ({ status: 200 }));
  assert.deepEqual(await here.ask("/chat"), { status: 200 });
  assert.deepEqual(await worker(async () => ({ status: 404 })).ask("/x"), { status: 404 });
  assert.equal(await worker(async () => { throw new TypeError("no network"); }).ask("/"), PAGE);
  assert.equal(await worker(async () => ({ status: 502 })).ask("/"), PAGE);
  const asleep = worker(() => new Promise(() => {})), waits = asleep.ask("/");
  asleep.tooLate();
  assert.equal(await waits, PAGE);
});

test("it never comes between the app and what it asks for, and keeps nothing but that page", async () => {
  const w = worker(async () => ({ status: 200 }));
  for (const [path, more] of [["/api/today", { mode: "cors" }], ["/assets/a.js", { mode: "no-cors" }], ["/api/export", {}], ["/share", { method: "POST" }]] as const) assert.equal(w.ask(path, more), null, path);
  await w.done("install");
  await w.done("activate");
  assert.deepEqual([w.kept, w.gone], [["/away.html"], ["agnti-away-0"]]);
  assert.ok(read("sw.js").includes(`"${KEPT}"`), `away.html has changed, so sw.js must name its new mark: ${KEPT}`);
  assert.doesNotMatch(read("sw.js"), /\.put\(/);
});

test("the page needs nothing from a server that can't be reached", () => {
  assert.doesNotMatch(read("away.html"), /<script|<link|<img|url\(|src=|https?:/);
});

/** The same file with the parts it needs for notices: the windows that are open, and what was done with them. */
function noticer(windows: { focused?: boolean; answers?: boolean; focus?: () => Promise<void> }[]) {
  const on: Record<string, (e: any) => void> = {}, did: string[] = [], shown: { title: string; open: string }[] = [];
  const late: (() => void)[] = [];
  const all = windows.map((w, i) => ({
    focused: w.focused === true, focus: async () => { did.push(`focus ${i}`); await w.focus?.(); }, navigate: async (p: string) => { did.push(`navigate ${i} ${p}`); },
    postMessage: (m: { open: string }, [port]: { other: { onmessage: () => void } }[]) => { did.push(`tell ${i} ${m.open}`); if (w.answers !== false) port!.other.onmessage(); else late.forEach((f) => f()); },
  }));
  class MessageChannel { port1 = { onmessage: () => {} }; port2 = { other: this.port1 }; }
  runInNewContext(read("sw.js"), {
    URL, Promise, MessageChannel, setTimeout: (f: () => void) => { late.push(f); }, fetch: () => { did.push("fetch"); },
    caches: { open: () => { did.push("kept"); } },
    self: {
      location: { origin: "https://agnti.example" }, addEventListener: (name: string, f: (e: any) => void) => { on[name] = f; },
      registration: { showNotification: async (title: string, o: { data: { open: string } }) => { assert.deepEqual(Object.keys(o), ["data"], "nothing has to be fetched to show it"); shown.push({ title, open: o.data.open }); } },
      clients: { matchAll: async (o: object) => { assert.deepEqual({ ...o }, { type: "window", includeUncontrolled: true }); return all; }, openWindow: async (p: string) => { did.push(`open ${p}`); } },
    },
  });
  const wait = async (name: string, e: object): Promise<void> => { let p: Promise<unknown> | null = null; on[name]!({ ...e, waitUntil: (w: Promise<unknown>) => { p = w; } }); assert.ok(p !== null, "the browser is told to wait"); await p; };
  return {
    did, shown,
    push: (data: string | null) => wait("push", { data: data === null ? null : { json: () => JSON.parse(data) } }),
    press: (open: unknown) => wait("notificationclick", { notification: { data: { open }, close: () => { did.push("close"); } } }),
  };
}

test("whatever is sent, a notice is shown, and it leads to a page of AGNTI's own", async () => {
  const w = noticer([]);
  for (const data of ['{"title":"A job finished","open":"/work?job=1"}', '{"title":"A job failed"}', '{"title":"","open":"https://evil.example/a"}', "not json", "null", null]) await w.push(data);
  const plain = "There is something to see in AGNTI";
  assert.deepEqual(w.shown, [{ title: "A job finished", open: "/work?job=1" }, { title: "A job failed", open: "/" }, { title: plain, open: "/" }, { title: plain, open: "/" }, { title: plain, open: "/" }, { title: plain, open: "/" }]);
  assert.deepEqual(w.did, [], "nothing is kept and nothing is asked for");
});

test("a pressed notice opens in the window that is there, and in a new one when there is none", async () => {
  const none = noticer([]);
  await none.press("/factory");
  assert.deepEqual(none.did, ["close", "open /factory"]);
  const two = noticer([{}, { focused: true }]);
  await two.press("/work?job=1");
  assert.deepEqual(two.did, ["close", "tell 1 /work?job=1", "focus 1"]);
  // The page that says what to look at can't hear, so it is taken there.
  const deaf = noticer([{ answers: false }]);
  await deaf.press("/work?job=1");
  assert.deepEqual(deaf.did, ["close", "tell 0 /work?job=1", "focus 0", "navigate 0 /work?job=1"]);
  const stuck = noticer([{ focus: async () => { throw new Error("not allowed"); } }]);
  await stuck.press("//evil.example/a");
  assert.deepEqual(stuck.did, ["close", "tell 0 /", "focus 0", "open /"]);
});
