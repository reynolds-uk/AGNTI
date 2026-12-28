// T47-07: the "Send a test notice" button and its one plain line: what happened, or why it is switched off.
import { useState } from "react";
import { signedOut } from "./signed-out.ts";
import { Button, useOnline } from "./ui.tsx";
import {
  NOTICE_TEST_REFUSED,
  NOTICE_TEST_SIGNED_OUT,
  NOTICE_TEST_UNREADABLE,
  noticeTestSurface,
  parseNoticeTestReply,
} from "./notice-test-model.ts";
import type { NoticeTestReply } from "./notice-test-model.ts";

async function requestTestNotice(fetchFn: typeof fetch = fetch): Promise<NoticeTestReply> {
  const response = await fetchFn("/api/notify/test", {
    method: "POST",
    headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
    credentials: "same-origin",
    body: "{}",
  });
  if (response.status === 401) {
    signedOut();
    throw new Error(NOTICE_TEST_SIGNED_OUT);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    throw new Error(NOTICE_TEST_UNREADABLE);
  }
  if (!response.ok) {
    const words = data !== null && typeof data === "object" && !Array.isArray(data)
      && typeof (data as { error?: unknown }).error === "string"
      ? (data as { error: string }).error.trim()
      : "";
    throw new Error(words || NOTICE_TEST_REFUSED);
  }
  const reply = parseNoticeTestReply(data);
  if (reply === null) throw new Error(NOTICE_TEST_UNREADABLE);
  return reply;
}

export function NoticeTest({ setUp = null }: {
  /** Whether phone notices are set up, when the screen knows. Left out, the button can be used. */
  setUp?: boolean | null;
} = {}) {
  const online = useOnline();
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<NoticeTestReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = noticeTestSurface({ online, sending, reply, error, setUp });

  const send = async () => {
    if (sending || !online || setUp === false) return;
    setSending(true);
    setError(null);
    try {
      const next = await requestTestNotice();
      setReply(next);
    } catch (cause) {
      setReply(null);
      setError(cause instanceof Error && cause.message ? cause.message : NOTICE_TEST_REFUSED);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-2 flex min-w-0 flex-col gap-2">
      <div>
        <Button
          look="secondary"
          waiting={state.waiting}
          disabled={state.disabled}
          why={state.why ?? undefined}
          onClick={() => { void send(); }}
        >
          {state.buttonLabel}
          {state.why !== null && (
            <span className="sr-only">{". "}{state.why}</span>
          )}
        </Button>
      </div>
      <p role="status" className="min-w-0 break-words text-sm text-text-secondary">{state.line}</p>
    </div>
  );
}
