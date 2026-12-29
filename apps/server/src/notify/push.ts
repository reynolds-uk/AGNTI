import { gateNotice } from "./notice-rules.ts";
import type { NoticeGateOptions, NoticeKind } from "./notice-rules.ts";

const PUSH_BODY = "Open AGNTI to see it.";
const PUSH_TIMEOUT_MS = 5000;

const TITLES: Record<NoticeKind, string> = {
  approval: "A spend needs your yes",
  "job-finished": "A job finished",
  "job-failed": "A job failed",
  brief: "Your morning brief is ready",
  "factory-idle": "The factory has run out of work",
  "factory-needs-you": "The factory needs you",
};

function invalid(): Error {
  return new Error("AGNTI_PUSH_URL must be an https address with one topic path");
}

export function pushSettings(
  env: Record<string, string | undefined> | null | undefined,
): { url: string } | null {
  if (env === null || env === undefined || typeof env !== "object") return null;
  const raw = Object.hasOwn(env, "AGNTI_PUSH_URL")
    ? env.AGNTI_PUSH_URL
    : undefined;
  if (raw === undefined || raw === "") return null;
  if (typeof raw !== "string" || /\s/.test(raw)) throw invalid();

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalid();
  }

  if (parsed.protocol !== "https:") throw invalid();
  if (!/^https:\/\//i.test(raw)) throw invalid();
  if (parsed.username !== "" || parsed.password !== "" || raw.includes("@")) {
    throw invalid();
  }
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    raw.includes("?") ||
    raw.includes("#")
  ) {
    throw invalid();
  }
  const pathStart = raw.indexOf("/", "https://".length);
  if (pathStart < 0 || raw.slice(pathStart) !== parsed.pathname) throw invalid();
  if (!/^\/[A-Za-z0-9_-]{8,64}$/.test(parsed.pathname)) throw invalid();

  return { url: raw };
}

export interface PushNoticeOptions extends NoticeGateOptions {
  /** The app path a tap opens. Omitted when the notice names no screen. */
  open?: string | null;
}

function openPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length < 2 || value.length > 512) return null;
  // The Factory's own address, exactly: it carries nothing about any task.
  if (value === "/factory") return value;
  // A standing job's conversation, by a name made at random.
  if (/^\/chat\/standing-[0-9a-f-]{36}$/.test(value)) return value;
  // A change to a project's code, named the same way.
  if (/^\/build\/[0-9a-f-]{36}$/.test(value)) return value;
  if (!value.startsWith("/work?") || /[\s\r\n]/.test(value)) return null;
  return value;
}

export async function pushNotice(
  s: { url: string },
  what: NoticeKind,
  fetchFn: typeof fetch = fetch,
  options: PushNoticeOptions = {},
  open?: string | null,
): Promise<boolean> {
  const title =
    typeof what === "string" && Object.hasOwn(TITLES, what)
      ? TITLES[what as NoticeKind]
      : undefined;
  if (title === undefined) return false;

  let settings: { url: string } | null = null;
  try {
    if (s === null || typeof s !== "object") return false;
    settings = pushSettings({ AGNTI_PUSH_URL: s.url });
  } catch {
    return false;
  }
  if (settings === null) return false;
  if (typeof fetchFn !== "function") return false;
  const target = settings.url;
  let targetOpen: string | null = null;
  try {
    const value = open ?? (options !== null && typeof options === "object"
      ? ((options as PushNoticeOptions).open)
      : null);
    targetOpen = openPath(value);
  } catch {
    targetOpen = null;
  }

  const send = async (): Promise<boolean> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("push timed out"));
      }, PUSH_TIMEOUT_MS);
    });

    try {
      const headers: Record<string, string> = { Title: title };
      if (targetOpen !== null) headers.Click = targetOpen;
      const response = await Promise.race([
        fetchFn(target, {
          method: "POST",
          headers,
          body: PUSH_BODY,
          signal: controller.signal,
          // T92-01: a redirect is an error, so a notice never goes on to another address.
          redirect: "error",
        }),
        timeout,
      ]);
      return Boolean(response && response.ok === true);
    } catch {
      return false;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  return gateNotice(what as NoticeKind, options, send);
}
