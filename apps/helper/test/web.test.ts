// The helper's way to the web: what it refuses to open, and what it makes of what it is sent.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer as createSocketServer } from "node:net";
import { request } from "node:http";
import { MAX_PAGE_BYTES, Web, getOnce, isOwnNetwork, isPublicAddress, readableUrl } from "../src/web.ts";
import type { Reply, WebDeps } from "../src/web.ts";

const open: { close(): void }[] = [];
after(() => { for (const s of open) s.close(); });
async function serve(handle: (req: IncomingMessage, res: ServerResponse) => void): Promise<number> {
  const s = createServer(handle);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  open.push(s);
  return (s.address() as AddressInfo).port;
}
/** An address by its numbers: the names check refuses private ones written out. */
const ip = (...n: number[]) => n.join(".");
const WORDS = "A heat pump costs about nine thousand pounds to buy and fit in most houses. ".repeat(4);
const page = (body: string, over: Partial<Reply> = {}): Reply => ({ status: 200, type: "text/html; charset=utf-8", location: null, body: Buffer.from(body), cut: false, ...over });
const signal = () => new AbortController().signal;

test("only an address on the public internet is public", () => {
  for (const a of ["93.184.215.14", "8.8.8.8", "100.63.255.255", "100.128.0.1", "172.32.0.1", "2606:4700::1111"]) assert.equal(isPublicAddress(a), true, a);
  for (const a of [
    "127.0.0.1", "0.0.0.0", ip(10, 1, 2, 3), ip(172, 16, 0, 1), ip(172, 31, 255, 255), ip(192, 168, 1, 1), "169.254.169.254", ip(100, 64, 0, 1), ip(100, 100, 100, 100), ip(100, 127, 255, 255),
    "192.0.0.8", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.5", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fe80::1%en0", "fc00::1", "fd7a:115c:a1e0::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2001:db8::1", "2002:7f00:1::", "2001::1", "ff02::1",
    "", "example.org", "127.1", "0x7f.1", "2130706433",
  ]) assert.equal(isPublicAddress(a), false, a);
});

test("only a plain https address of a named host may be read", () => {
  assert.equal(readableUrl("https://Example.org/a?b=c#d")?.href, "https://example.org/a?b=c");
  assert.equal(readableUrl("/b", "https://example.org/a")?.href, "https://example.org/b");
  for (const u of [
    "http://example.org/", "file:///etc/passwd", "ftp://example.org", "javascript:alert(1)", "data:text/html,x", "https://example.org:8443/", "https://user@example.org/", "https://u:p@example.org/",
    "https://127.0.0.1/", "https://0x7f.1/", "https://2130706433/", "https://[::1]/", "https://localhost/", "https://workshop/", `https://a.${"local"}/`, "https://a.internal/", "https://a.internal./", `https://x.home.${"arpa"}/`,
    "", null, 5, "https://", `https://example.org/${"a".repeat(3000)}`,
  ]) assert.equal(readableUrl(u), null, String(u).slice(0, 60));
});

test("a page is read; each redirect is checked again, at the address that was checked", async () => {
  const asked: string[] = [];
  const deps: WebDeps = {
    resolve: async (host) => ({ "example.org": ["93.184.215.14"], "www.example.org": ["93.184.215.15"] })[host] ?? [ip(10, 0, 0, 5)],
    get: async (url, address) => {
      asked.push(`${url.href} at ${address}`);
      if (url.pathname === "/moved") return page("", { status: 301, location: "https://www.example.org/there" });
      if (url.pathname === "/inside") return page("", { status: 302, location: "https://printer.example.net/" });
      if (url.pathname === "/plain") return page("", { status: 302, location: "http://example.org/" });
      if (url.pathname === "/loop") return page("", { status: 302, location: "/loop" });
      if (url.pathname === "/nowhere") return page("", { status: 302 });
      return page(`<title>Pumps</title><p>${WORDS}</p>`);
    },
  };
  const web = new Web(1, deps);
  const good = await web.read("https://example.org/moved", signal());
  assert.equal(good.ok && good.page.url, "https://www.example.org/there");
  assert.equal(good.ok && good.page.title, "Pumps");
  assert.deepEqual(asked, ["https://example.org/moved at 93.184.215.14", "https://www.example.org/there at 93.184.215.15"]);
  asked.length = 0;
  assert.deepEqual(await web.read("https://example.org/inside", signal()), { ok: false, why: "its address is not on the public web" });
  assert.deepEqual(asked, ["https://example.org/inside at 93.184.215.14"], "the inside address was never asked");
  for (const p of ["plain", "loop", "nowhere"]) assert.equal((await web.read(`https://example.org/${p}`, signal())).ok, false, p);
  assert.ok(asked.length < 8, "a loop of redirects ends");
});

test("a host with even one address that is not public is refused, and so is one with none", async () => {
  for (const found of [["93.184.215.14", ip(192, 168, 1, 1)], ["::1"], []]) {
    let got = 0;
    const web = new Web(1, { resolve: async () => found, get: async () => { got++; return page(WORDS); } });
    assert.equal((await web.read("https://example.org/", signal())).ok, false);
    assert.equal(got, 0);
  }
});

test("what is not a page of text is left alone", async () => {
  const replies: [string, Partial<Reply>, boolean][] = [
    [`<p>${WORDS}</p>`, {}, true], [WORDS, { type: "text/plain" }, true], [WORDS, { type: "application/pdf" }, false], [WORDS, { type: "" }, false],
    [`<p>${WORDS}</p>`, { status: 403 }, false], [`<p>${WORDS}</p>`, { status: 206 }, false], ["<p>Turn on JavaScript.</p>", {}, false], [`<p>${WORDS}</p>`, { cut: true }, true],
  ];
  for (const [body, over, ok] of replies) {
    const web = new Web(1, { resolve: async () => ["93.184.215.14"], get: async () => page(body, over) });
    assert.equal((await web.read("https://example.org/", signal())).ok, ok, JSON.stringify(over));
  }
  const latin = new Web(1, { resolve: async () => ["93.184.215.14"], get: async () => page("", { type: "text/html; charset=iso-8859-1", body: Buffer.from(`<p>caf\u00e9 ${WORDS}</p>`, "latin1") }) });
  const r = await latin.read("https://example.org/", signal());
  assert.ok(r.ok && r.page.text.startsWith("café"));
});

test("one request reads up to its limit, refuses a compressed reply, and ends when it is told to", async () => {
  const port = await serve((req, res) => {
    if (req.url === "/big") { res.writeHead(200, { "content-type": "text/html" }); const b = Buffer.alloc(200_000, "a"); const more = () => { while (!res.destroyed && res.write(b)); if (!res.destroyed) res.once("drain", more); }; more(); return; }
    if (req.url === "/gz") { res.writeHead(200, { "content-encoding": "gzip" }); res.end("x"); return; }
    if (req.url === "/slow") return;
    res.end("ok");
  });
  const go = (path: string, timeoutMs = 5000, s = signal()) => getOnce(request, { host: "127.0.0.1", port, path }, { maxBytes: MAX_PAGE_BYTES, timeoutMs }, s);
  const big = await go("/big");
  assert.equal(big.cut, true);
  assert.equal(big.body.length, MAX_PAGE_BYTES);
  assert.equal((await go("/")).body.toString(), "ok");
  await assert.rejects(go("/gz"), /compressed/);
  await assert.rejects(go("/slow", 100));
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(go("/slow", 60_000, stop.signal));
});

test("the search is asked on this machine alone; one page to a site, best results of each phrase first", async () => {
  const asked: string[] = [];
  const hits: Record<string, unknown> = {
    one: { results: [{ url: "https://a.example.org/1", title: "A" }, { url: "https://a.example.org/2" }, { url: "http://plain.example.org/" }, { url: `https://${ip(192, 168, 1, 1)}/` }, null, { url: 5 }, { url: "https://c.example.org/" }] },
    two: { results: [{ url: "https://b.example.org/1", title: "B" }] },
  };
  const port = await serve((req, res) => {
    asked.push(req.url!);
    const q = new URL(req.url!, "http://x").searchParams.get("q")!;
    if (q === "down") { res.writeHead(500); res.end(); return; }
    if (q === "odd") { res.end("<html>"); return; }
    res.end(JSON.stringify(hits[q]));
  });
  const read: string[] = [];
  const web = new Web(port, { resolve: async () => ["93.184.215.14"], get: async (url) => { read.push(url.href); return page(`<p>${WORDS}</p>`); } });
  const g = await web.gather(["one", "two", "down"], 3, signal());
  assert.deepEqual(read, ["https://a.example.org/1", "https://b.example.org/1", "https://c.example.org/"]);
  assert.equal(g.tried, 3);
  assert.deepEqual(g.pages.map((p) => p.title), ["A", "B", ""]);
  assert.equal(asked[0], "/search?q=one&format=json&safesearch=1");
  await assert.rejects(web.gather(["down"], 3, signal()), /answered 500/);
  await assert.rejects(web.gather(["odd"], 3, signal()), /could not be read/);
});

test("a reply that is no reply still ends, and one sent a byte at a time costs no more than any other", async () => {
  const say: Record<string, string> = {
    "/switch": "HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n",
    "/bytes": `HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n${"1\r\na\r\n".repeat(3000)}0\r\n\r\n`,
  };
  const s = createSocketServer((c) => { c.on("error", () => {}); c.once("data", (b) => c.write(say[b.toString().split(" ")[1]])); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  open.push(s);
  const go = (path: string) => getOnce(request, { host: "127.0.0.1", port: (s.address() as AddressInfo).port, path }, { maxBytes: 2000, timeoutMs: 1000 }, signal());
  const late = new Promise((r) => { const t = setTimeout(() => r("never settled"), 5000); t.unref(); });
  let connections = 0;
  s.on("connection", () => { connections++; });
  await assert.rejects(getOnce(request, { host: "127.0.0.1", port: (s.address() as AddressInfo).port, path: "/bytes" }, { maxBytes: 2000, timeoutMs: 1000 }, AbortSignal.abort()));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(connections, 0, "nothing is opened once the job has ended");
  assert.equal(await Promise.race([go("/switch").catch(() => "refused"), late]), "refused");
  const bytes = await go("/bytes");
  assert.deepEqual([bytes.body.toString(), bytes.cut], ["a".repeat(2000), true]);
});

test("a name that is never looked up, and pages that are never sent, end in time; what was read is kept", async () => {
  const keep = setInterval(() => {}, 1000);
  try {
    const never = new Promise<never>(() => {});
    const times = { lookupMs: 50, gatherMs: 400 };
    const lost = new Web(1, { resolve: () => never, get: () => never }, times);
    assert.deepEqual(await lost.read("https://example.org/", signal()), { ok: false, why: "it did not answer" });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    assert.equal((await new Web(1, { resolve: () => never, get: () => never }).read("https://example.org/", stop.signal)).ok, false);
    const port = await serve((_req, res) => { res.end(JSON.stringify({ results: ["a", "b", "c"].map((h) => ({ url: `https://${h}.example.org/` })) })); });
    const slow = new Web(port, {
      resolve: async () => ["93.184.215.14"],
      get: (url, _a, _l, s) => url.hostname.startsWith("a.") ? Promise.resolve(page(`<p>${WORDS}</p>`)) : new Promise((_r, no) => s.addEventListener("abort", () => no(new Error("ended")))),
    }, times);
    const g = await slow.gather(["x"], 3, signal());
    assert.deepEqual([g.pages.length, g.tried], [1, 3], "read side by side: one that never comes holds up no other");
  } finally { clearInterval(keep); }
});

test("an address on this machine's own network is refused, public or not", () => {
  const nets = { en0: [{ address: "2606:4700:1:2::5", netmask: "", family: "IPv6" as const, mac: "", internal: false, scopeid: 0, cidr: "2606:4700:1:2::5/64" }], lo0: undefined };
  assert.equal(isOwnNetwork("2606:4700:1:2::9", nets), true);
  assert.equal(isOwnNetwork("2606:4700:1:3::9", nets), false);
  assert.equal(isOwnNetwork("8.8.8.8", nets), false);
  assert.equal(readableUrl(`https://example.org/${"\u00e9".repeat(900)}`), null, "too long once it is written out in full");
});
