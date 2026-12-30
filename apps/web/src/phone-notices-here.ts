// What the browser itself is asked about notices: what it can do, letting AGNTI send them, and ending that.
import { api } from "./api.ts";
import { passkeyDefaultName } from "./device-words.ts";
import { NOTICES_NOT_ALLOWED, NOTICES_NOT_READY, NOTICES_NO_SERVICE, keyBytes, noticePath } from "./phone-notices-model.ts";
import type { NoticesHere, NoticesView } from "./phone-notices-model.ts";

const WAIT_MS = 10_000;

function inTime<T>(work: Promise<T>, words: string): Promise<T> {
  return new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error(words)), WAIT_MS);
    work.then(ok, no).finally(() => clearTimeout(late));
  });
}

/** What AGNTI's own part of the browser (public/sw.js) holds. There is none until it was registered once. */
async function subscription(): Promise<PushSubscription | null> {
  const there = await navigator.serviceWorker.getRegistration("/");
  return await there?.pushManager.getSubscription() ?? null;
}

export async function noticesHere(): Promise<NoticesHere> {
  const able = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return {
    userAgent: navigator.userAgent, touch: navigator.maxTouchPoints > 1, secure: window.isSecureContext, able,
    standalone: (navigator as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches,
    permission: able ? Notification.permission : "default",
    subscribed: able ? await subscription().then((s) => s !== null, () => false) : false,
  };
}

const sameKey = (has: ArrayBuffer | null | undefined, key: Uint8Array): boolean => {
  const is = has ? new Uint8Array(has) : null;
  return is !== null && is.length === key.length && is.every((b, i) => b === key[i]);
};

/** Call it in the press itself: a phone asks its owner only while the press lasts. */
export async function turnNoticesOn(view: NoticesView): Promise<NoticesView> {
  const asked = Notification.requestPermission();
  if (await asked !== "granted") throw new Error(NOTICES_NOT_ALLOWED);
  await navigator.serviceWorker.register("/sw.js").catch(() => { throw new Error(NOTICES_NOT_READY); });
  const { pushManager } = await inTime(navigator.serviceWorker.ready, NOTICES_NOT_READY);
  const key = keyBytes(view.key);
  const was = await pushManager.getSubscription();
  // Made for another key, as after AGNTI was set up anew, it would bring nothing.
  if (was !== null && !sameKey(was.options.applicationServerKey, key)) await was.unsubscribe();
  const made = await inTime(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), NOTICES_NO_SERVICE).catch(() => { throw new Error(NOTICES_NO_SERVICE); });
  const { endpoint, keys } = made.toJSON();
  return await api.noticesOn({ endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "", name: passkeyDefaultName(navigator.userAgent) });
}

export async function turnNoticesOff(): Promise<NoticesView> {
  const view = await api.noticesOff();
  // AGNTI sends nothing more, whether or not the browser could be told.
  await subscription().then((s) => s?.unsubscribe()).catch(() => {});
  return view;
}

/** Hears from public/sw.js that a notice was pressed, says that the page is there, and goes where it leads. */
export function onNoticePressed(go: (path: string) => void): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const heard = (e: MessageEvent): void => {
    const path = noticePath(e.data);
    if (path === null) return;
    e.ports[0]?.postMessage(true);
    go(path);
  };
  navigator.serviceWorker.addEventListener("message", heard);
  return () => navigator.serviceWorker.removeEventListener("message", heard);
}
