// T47-07: one test notice, sent through the same push topic and timeout as other notices.
import { pushSettings } from "./push.ts";

export const TEST_NOTICE_WORDS = "AGNTI can reach this device.";
const PUSH_TIMEOUT_MS = 5000;

export interface TestNoticeTarget {
  url: string;
}

export interface TestNoticeReply {
  sent: number;
  failed: number;
  reason?: string;
}

function sendOne(url: string, fetchFn: typeof fetch): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("push timed out"));
    }, PUSH_TIMEOUT_MS);
  });

  return Promise.race([
    // T92-01: the call is made inside a promise, so a sender that throws at once is one failed
    // send and not an error; and a redirect is an error, so the notice never goes on to another
    // address than the one the phone registered.
    new Promise<Response>((resolve) => {
      resolve(fetchFn(url, {
        method: "POST",
        headers: { Title: TEST_NOTICE_WORDS },
        body: TEST_NOTICE_WORDS,
        signal: controller.signal,
        redirect: "error",
      }));
    }).then((response) => Boolean(response && response.ok === true)),
    timeout,
  ])
    .catch(() => false)
    .finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
}

/** Sends one fixed test notice to each device. A failed endpoint is counted, never thrown. */
export async function sendTestNotice(
  targets: readonly TestNoticeTarget[] | TestNoticeTarget | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<TestNoticeReply> {
  const list: unknown[] = Array.isArray(targets)
    ? targets
    : targets !== null && typeof targets === "object"
      ? [targets]
      : [];
  if (list.length === 0) {
    return { sent: 0, failed: 0, reason: "No phone is registered for notices." };
  }
  if (typeof fetchFn !== "function") {
    return { sent: 0, failed: list.length };
  }

  let sent = 0;
  let failed = 0;
  await Promise.all(list.map(async (target) => {
    let url: string | null = null;
    try {
      const raw = target !== null && typeof target === "object"
        ? (target as { url?: unknown }).url
        : undefined;
      const checked = pushSettings({ AGNTI_PUSH_URL: raw as string });
      if (checked !== null) url = checked.url;
    } catch {
      url = null;
    }
    if (url === null) {
      failed += 1;
      return;
    }
    if (await sendOne(url, fetchFn)) sent += 1;
    else failed += 1;
  }));

  return { sent, failed };
}
