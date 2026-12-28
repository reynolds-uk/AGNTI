import { useEffect, useState } from "react";
import { FRAME_COUNTS_REFRESH_MS, frameCounts, pageTitle } from "./frame-model.ts";
import type { FrameTabCounts, PageTitleScreen } from "./frame-model.ts";
import { RECORD_CHANGED } from "./record-changed.ts";
import { getToday } from "./today-api.ts";
import { getAbout } from "./about-api.ts";
import type { AboutReply } from "./about-model.ts";

/** Sets the browser tab's title when the screen changes, and once on first load. */
export function usePageTitle(screen: PageTitleScreen): void {
  useEffect(() => {
    document.title = pageTitle(screen);
  }, [screen]);
}

/** True while a phone's keyboard is likely open: a text field has focus. The tab bar hides then (B7). */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(t.type));
    const on = (e: FocusEvent) => setTyping(isField(e.target));
    const off = () => setTyping(false);
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => { document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);
  return typing;
}

/** True once the page has scrolled past `threshold` px: the phone top bar shows its bottom edge then (B9). */
export function useScrolled(threshold = 4): boolean {
  const [s, setS] = useState(false);
  useEffect(() => {
    const on = () => setS(window.scrollY > threshold);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [threshold]);
  return s;
}

export function useFrameCounts(active: boolean): FrameTabCounts {
  const [counts, setCounts] = useState<FrameTabCounts>({});
  useEffect(() => {
    if (!active) {
      setCounts({});
      return;
    }
    let live = true;
    let inFlight = false;
    let again = false;
    const read = () => {
      if (inFlight) return;
      inFlight = true;
      again = false;
      void getToday()
        .then((today) => {
          if (live) setCounts(frameCounts(today, new Date()));
        })
        .catch(() => {
          if (live) setCounts({});
        })
        .finally(() => {
          inFlight = false;
          if (live && again) read();
        });
    };
    // A change made while the counts are being read may not be in that reply, so they are read once more.
    const onChange = () => {
      again = true;
      read();
    };
    read();
    const timer = window.setInterval(read, FRAME_COUNTS_REFRESH_MS);
    window.addEventListener(RECORD_CHANGED, onChange);
    const onReturn = () => {
      if (document.visibilityState !== "hidden") read();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener(RECORD_CHANGED, onChange);
    };
  }, [active]);
  return counts;
}

export function useAbout(active: boolean): { reply: AboutReply | null; loading: boolean; error: string | null } {
  const [reply, setReply] = useState<AboutReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setLoading(true);
    setError(null);
    setReply(null);
    void getAbout()
      .then((next) => { if (live) setReply(next); })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : "The version could not be loaded.");
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [active]);
  return { reply, loading, error };
}

/** Sets a controlled field's value through React's own listener, for a screen opened with words ready. */
export function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
