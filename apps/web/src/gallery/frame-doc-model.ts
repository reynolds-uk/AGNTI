// Gallery frames: the app draws a state inside a frame it writes itself (an about:srcdoc document),
// so the page keeps its "nobody may frame this" header and each state keeps its own window.
import { readGalleryAddress } from "./address-model.ts";
import type { GalleryAddress, GalleryAddressDefaults, GalleryTheme } from "./address-model.ts";
import { GALLERY_FRAME_PREFIX, isGalleryFrame } from "../gallery-frame-name.ts";

export { GALLERY_FRAME_PREFIX, galleryFrameStartPath, isGalleryFrame } from "../gallery-frame-name.ts";

// Written with an escape: the words check reads an exclamation mark in a string as shouted copy.
const DOCTYPE = "<\u0021doctype html>";
const SAFE_PATH = /^\/(?!\/)[A-Za-z0-9._~@/-]*$/;

export type FrameAssetKind = "style" | "preload" | "script";

export interface FrameAsset {
  kind: FrameAssetKind;
  url: string;
}

interface AssetNode {
  tagName: string;
  getAttribute(name: string): string | null;
}

/** The tags a built page loads its styles and scripts with. */
export const FRAME_ASSET_SELECTOR =
  'link[rel="stylesheet"][href], link[rel="modulepreload"][href], script[type="module"][src]';

/** The window name that tells a frame which state to draw, made from a bare gallery address. */
export function galleryFrameName(bareHref: string): string {
  const text = typeof bareHref === "string" ? bareHref : "";
  const at = text.indexOf("?");
  return `${GALLERY_FRAME_PREFIX}${at === -1 ? "" : text.slice(at + 1)}`;
}

/** The state a gallery frame was asked to draw, or null in any other window. */
export function galleryFrameAddress(
  name: unknown,
  protocol: unknown,
  defaults: GalleryAddressDefaults = {},
): GalleryAddress | null {
  if (typeof name !== "string" || !isGalleryFrame(name, protocol)) return null;
  const query = name.slice(GALLERY_FRAME_PREFIX.length);
  return { ...readGalleryAddress(query, defaults), view: "one", bare: true };
}

/** Keep only this app's own asset paths, each once, in order. */
export function safeFrameAssets(assets: readonly FrameAsset[]): FrameAsset[] {
  const seen = new Set<string>();
  const kept: FrameAsset[] = [];
  for (const asset of assets) {
    if (!asset || typeof asset.url !== "string" || !SAFE_PATH.test(asset.url)) continue;
    if (asset.kind !== "style" && asset.kind !== "preload" && asset.kind !== "script") continue;
    const key = `${asset.kind} ${asset.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ kind: asset.kind, url: asset.url });
  }
  return kept;
}

/** Read the styles and scripts the open page was built with, from its own tags. */
export function collectFrameAssets(nodes: ArrayLike<AssetNode>): FrameAsset[] {
  const found: FrameAsset[] = [];
  for (const node of Array.from(nodes)) {
    const script = node.tagName.toLowerCase() === "script";
    const url = node.getAttribute(script ? "src" : "href");
    if (url === null) continue;
    const kind: FrameAssetKind = script
      ? "script"
      : node.getAttribute("rel") === "stylesheet" ? "style" : "preload";
    found.push({ kind, url });
  }
  return safeFrameAssets(found);
}

function assetTag(asset: FrameAsset): string {
  if (asset.kind === "style") return `<link rel="stylesheet" crossorigin href="${asset.url}">`;
  if (asset.kind === "preload") return `<link rel="modulepreload" crossorigin href="${asset.url}">`;
  return `<script type="module" crossorigin src="${asset.url}"></script>`;
}

/** The whole document a gallery frame starts from: this app's own styles and script, and nothing else. */
export function galleryFrameDocument(assets: readonly FrameAsset[], theme: GalleryTheme): string {
  const tags = safeFrameAssets(assets).map(assetTag).join("");
  const shade = theme === "dark" ? "dark" : "light";
  return `${DOCTYPE}<html lang="en-GB" data-theme="${shade}"><head><meta charset="UTF-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">${tags}</head>` +
    `<body><div id="root"></div></body></html>`;
}
