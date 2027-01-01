// A page of a changed project can be looked at before it goes in: whole, from the project alone, and with nothing that runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pagesOf } from "../src/building/page.ts";
import { BuildStore } from "../src/building/store.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
function pack(files: Record<string, string | Buffer>): Buffer {
  const parts = Object.entries(files).flatMap(([name, body]) => {
    const b = Buffer.from(body), h = Buffer.alloc(512);
    h.write(`top/${name}`); h.write("0000644\0", 100); h.write(`${b.length.toString(8).padStart(11, "0")}\0`, 124); h.write("0", 156); h.write("ustar\0", 257);
    return [h, b, Buffer.alloc((512 - (b.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
}
const PAGE = `<!doctype html><head><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"><link rel="icon" href="/logo.png"><link rel="stylesheet" href="/css/main.css?v=2"><script src="/app.js"></script></head><body onload="x()"><h1>Harbour Cafe</h1><img alt="Us" src="/logo.png" srcset="https://evil.example/2x.png 2x"><img src="https://evil.example/pixel.gif"><iframe src="https://evil.example"></iframe><a href="/menu">Menu</a><script>fetch("/api/projects")</script></body>`;
const SITE = { "index.html": PAGE, "about.html": "<h1>About</h1>", "css/main.css": `@import "./more.css"; @font-face { src: url("/fonts/a.woff2") } h1 { color: red; background: url(https://evil.example/bg.png) }`, "css/more.css": "p { margin: 0 } b { background: url('../logo.png') }", "logo.png": PNG, "fonts/a.woff2": PNG, "_archive/old.html": "<h1>Old</h1>" };

test("a page is drawn from its own project alone, as it was and as it would be", () => {
  const [page, ...rest] = pagesOf(pack(SITE), [{ path: "index.html", text: PAGE.replace("Harbour Cafe", "Coffee by the water") }]);
  assert.equal(rest.length, 0);
  assert.equal(page!.path, "index.html");
  assert.match(page!.before!, /Harbour Cafe/);
  assert.match(page!.after!, /Coffee by the water/);
  const at = `data:image/png;base64,${PNG.toString("base64")}`;
  assert.ok(page!.after!.includes(`<img alt="Us" src="${at}">`), page!.after!);
  assert.match(page!.after!, /p \{ margin: 0 \}/);
  assert.match(page!.after!, /src: url\("data:font\/woff2;base64,/);
  assert.ok(page!.after!.includes(`b { background: url("${at}") }`));
  assert.doesNotMatch(page!.after!, /evil\.example|<script|<iframe|<base|http-equiv/i);
});

test("a changed style shows the pages that use it, a new page has no before, and one that goes has no after", () => {
  assert.deepEqual(pagesOf(pack(SITE), [{ path: "css/main.css", text: "h1 { color: blue }" }]).map((p) => p.path), ["index.html"]);
  const pages = pagesOf(pack(SITE), [{ path: "new.html", text: "<h1>New</h1>" }, { path: "about.html", text: null }]);
  assert.deepEqual(pages.map((p) => [p.path, p.before === null, p.after === null]), [["about.html", false, true], ["new.html", true, false]]);
});

test("a project that is built first, or a change to something else, has no page to look at", () => {
  assert.deepEqual(pagesOf(pack({ ...SITE, "package.json": `{"scripts":{"build":"vite build"}}` }), [{ path: "index.html", text: "x" }]), []);
  assert.deepEqual(pagesOf(pack({ ...SITE, "package.json": "{" }), [{ path: "index.html", text: "x" }]), []);
  assert.deepEqual(pagesOf(pack(SITE), [{ path: "README.md", text: "x" }, { path: "_archive/old.html", text: "x" }]), []);
  assert.equal(pagesOf(pack({ ...SITE, "package.json": `{"scripts":{"test":"x"}}` }), [{ path: "index.html", text: "x" }]).length, 1);
});

test("a page made to be hard to read holds nothing up, and styles that call each other come to an end", () => {
  const n = 180_000;
  for (const [i, bad] of ["<!--", "<link ", "<style>", "<img ", "<script", "<meta ", "<", "<a b='", "<title>", `<img src="${"?".repeat(n)}\nx">`, `<link rel=stylesheet href="${"#".repeat(n)}\nx">`, "<p =", "</", "<x a"].entries()) assert.equal(pagesOf(pack({ "index.html": "<p>x" }), [{ path: "index.html", text: bad.repeat(Math.floor(n / bad.length)) }]).length, 1, String(i));
  for (const bad of ["@import x", "@import " + "a".repeat(n), "url(" + " ".repeat(n), `url("${"?".repeat(n)}\n`, `url(${"?".repeat(n)}\nx)`, "url(", "url(\"", "@import url(", "/*", "\\", "'"]) assert.equal(pagesOf(pack({ "index.html": `<link rel=stylesheet href=a.css>` }), [{ path: "a.css", text: bad.repeat(Math.floor(n / bad.length)) }]).length, 1, bad);
  const round = Object.fromEntries(["a", "b", "c", "d"].map((x) => [`${x}.css`, `@import "a.css";@import "b.css";@import "c.css";@import "d.css";`.repeat(20) + `.${x}{}`]));
  assert.equal(pagesOf(pack({ "index.html": "<link rel=stylesheet href=a.css>", ...round }), [{ path: "index.html", text: "<link rel=stylesheet href=a.css>!" }]).length, 1);
  const lines = `<p style="color: red">x</p>`.repeat(90);
  assert.equal(pagesOf(pack({ "index.html": "<p>x" }), [{ path: "index.html", text: lines }])[0]!.after!.split("color: red").length, 91, "each line keeps its colour");
  assert.equal(pagesOf(pack({ "index.html": "<p>x" }), [{ path: "index.html", text: "x".repeat(2_000_000) }])[0]!.after, null);
});

test("the pages are kept apart from the change, and go when it goes", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-page-")), store = new BuildStore(dir), id = "00000000-0000-4000-8000-000000000001";
  store.keepPages(id, [{ path: "index.html", before: "a", after: "b" }]);
  assert.deepEqual(new BuildStore(dir).pages(id), [{ path: "index.html", before: "a", after: "b" }]);
  assert.equal(new BuildStore(dir).list().length, 0);
  store.dropPages(id);
  assert.equal(store.pages(id), null);
});

test("whatever a page is made of, nothing in it can run, call outside or lead away", () => {
  const E = "https://evil.example/x";
  const draw = (html: string, more: Record<string, string> = {}): string => pagesOf(pack({ "index.html": "<p>x", ...more }), [{ path: "index.html", text: html }])[0]!.after!;
  for (const html of [
    `<link x="<" rel=prerender href="${E}">`, `<LINK REL='preconnect' HREF=${E}>`, `<link rel="stylesheet" href="${E}">`, `<img src=x onerror="a()" srcset="${E} 2x">`, `<img/src="${E}"/onload=a()>`, `<script/x>fetch("${E}")</script >`, `<scr<script>ipt src="${E}">`,
    `<svg><script href="${E}"/></svg>`, `<svg><image xlink:href="${E}"/><use href="${E}#a"/><a xlink:href="${E}"><set attributeName="href" to="${E}"/><animate attributeName="xlink:href" values="${E}"/></a></svg>`, `<svg><style><img src="${E}"><link rel=prefetch href="${E}"></style></svg>`,
    `<style></style ><link rel=prefetch href="${E}">`, `<style>a{}</sty`, `<style>@import "${E}"; b { background: url( "${E}" ) } c { background: URL(${E}) }</style>`, `<p style="background:url(&quot;${E}&quot;)">`, `<body background="${E}">`, `<form action="${E}"><button formaction="${E}">x</button></form>`,
    `<a href="${E}" ping="${E}" target=_top>x</a>`, `<a href="&#104;ttps://evil.example/x">x</a>`, `<a href="java&#10;script:a()">x</a>`, `<meta http-equiv=refresh content="0;url=${E}">`, `<base href="${E}">`, `<iframe srcdoc="<img src=${E}>"></iframe>`, `<object data="${E}"></object><embed src="${E}">`, `<!--><img src="${E}">-->`, `<title><img src="${E}"></title>`, `<textarea><link rel=prefetch href="${E}"></textarea>`,
    `<div style='background:image-set("${E}" 1x)'>x</div>`, `<div style="background:\\75 rl(${E})">x</div>`, `<style>p { color: red; background: -webkit-image-set( "${E}" 1x ) } b { background: u\\72l("${E}") }</style>`, `<video poster="${E}" src="${E}" autoplay><source src="${E}"></video>`, `<input type=image src="${E}">`, `<img attributionsrc="${E}" src="data:text/html,x">`, `<table background="${E}">`, `<html manifest="${E}">`,
  ]) {
    const out = draw(html), live = (out.match(/<[a-z!/][^<>]*>/gi) ?? []).join("\n") + (out.match(/<style[^>]*>[^<]*/g) ?? []).map((x) => x.replace(/\\3c [^}]*/g, "")).join("\n");
    assert.doesNotMatch(live, /evil\.example|\son[a-z]+=|<(?:script|link|meta|base|iframe|object|embed|set|animate)\b|javascript|_top/i, `${html}\n${out}`);
    assert.doesNotMatch(out, /<style[^>]*>[^<]*<(?!\/style>)/i, html);
  }
  assert.match(draw(`<p title='a "quoted" <b>'>1 < 2 &amp; 3</p>`), /^<p title="a &quot;quoted&quot; &lt;b>">1 &lt; 2 &amp; 3<\/p>/);
  assert.match(draw(`<a href="#top">Up</a><a class="btn" href="/menu">Menu</a>`), /<a href="#" tabindex="-1">Up<\/a><a class="btn" href="#" tabindex="-1">Menu<\/a>/);
});
