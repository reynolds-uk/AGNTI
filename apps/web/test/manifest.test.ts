import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

function blockTokens(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  assert.notEqual(open, -1, `missing opening brace for ${selector}`);
  assert.notEqual(close, -1, `missing closing brace for ${selector}`);
  const values = new Map<string, string>();
  for (const match of css.slice(open + 1, close).matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    values.set(match[1], match[2]!.trim());
  }
  return values;
}

function metaThemeColors(html: string): { content: string | null; media: string | null }[] {
  return [...html.matchAll(/<meta\b[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => /\bname=["']theme-color["']/.test(tag))
    .map((tag) => ({
      content: tag.match(/\bcontent=["']([^"']*)["']/)?.[1] ?? null,
      media: tag.match(/\bmedia=["']([^"']*)["']/)?.[1] ?? null,
    }));
}

test("the web app manifest has every field the home screen needs", () => {
  const manifest = JSON.parse(readFileSync(at("../public/manifest.webmanifest"), "utf8")) as Record<string, unknown>;
  assert.equal(manifest.name, "AGNTI");
  assert.equal(manifest.short_name, "AGNTI");
  assert.equal(typeof manifest.description, "string");
  assert.ok((manifest.description as string).trim().length > 0);
  assert.doesNotMatch(manifest.description as string, /[\r\n]/);
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.deepEqual(manifest.icons, [
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ]);
});

test("manifest and page colours match the Light and Dark tokens", () => {
  const css = readFileSync(at("../src/tokens.css"), "utf8");
  const light = blockTokens(css, ":root, [data-theme='light']");
  const dark = blockTokens(css, "[data-theme='dark']");
  assert.equal(light.get("canvas"), "#FFFFFF");
  assert.equal(dark.get("canvas"), "#121212");

  const manifest = JSON.parse(readFileSync(at("../public/manifest.webmanifest"), "utf8")) as Record<string, unknown>;
  assert.equal(manifest.background_color, light.get("canvas"));
  assert.equal(manifest.theme_color, light.get("canvas"));

  const html = readFileSync(at("../index.html"), "utf8");
  const colors = metaThemeColors(html);
  const lightMeta = colors.find((meta) => meta.media?.includes("prefers-color-scheme: light"));
  const darkMeta = colors.find((meta) => meta.media?.includes("prefers-color-scheme: dark"));
  assert.equal(lightMeta?.content, light.get("canvas"));
  assert.equal(darkMeta?.content, dark.get("canvas"));
});

test("the manifest offers a share target for a page, selected text and its address", () => {
  const manifest = JSON.parse(readFileSync(at("../public/manifest.webmanifest"), "utf8")) as Record<string, unknown>;
  const share = manifest.share_target as Record<string, unknown>;
  assert.deepEqual(share, {
    action: "/share",
    method: "GET",
    enctype: "application/x-www-form-urlencoded",
    params: { title: "title", text: "text", url: "url" },
  });
  assert.equal(Object.hasOwn(share, "files"), false);
});

test("the page links the manifest", () => {
  const html = readFileSync(at("../index.html"), "utf8");
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((match) => match[0]);
  assert.ok(
    links.some((tag) => /\brel=["']manifest["']/.test(tag) && /\bhref=["']\/manifest\.webmanifest["']/.test(tag)),
    "index.html should link /manifest.webmanifest with rel=manifest",
  );
});
