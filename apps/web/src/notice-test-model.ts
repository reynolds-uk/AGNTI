// T47-07: the "Send a test notice" button's plain states and its one result line.

export interface NoticeTestReply {
  sent: number;
  failed: number;
  reason?: string;
}

export interface NoticeTestInput {
  online: boolean;
  sending: boolean;
  reply: NoticeTestReply | null;
  error: string | null;
  /** Whether phone notices are set up: true, false, or null or left out when not known. */
  setUp?: boolean | null;
}

export type NoticeTestState =
  | {
    kind: "offline";
    buttonLabel: string;
    line: string;
    why: string;
    disabled: true;
    waiting: false;
  }
  | {
    kind: "off";
    buttonLabel: string;
    line: string;
    why: string;
    disabled: true;
    waiting: false;
  }
  | {
    kind: "sending";
    buttonLabel: string;
    line: string;
    why: string;
    disabled: true;
    waiting: true;
  }
  | {
    kind: "error";
    buttonLabel: string;
    line: string;
    why: null;
    disabled: false;
    waiting: false;
  }
  | {
    kind: "result";
    buttonLabel: string;
    line: string;
    why: null;
    disabled: false;
    waiting: false;
    reply: NoticeTestReply;
  }
  | {
    kind: "idle";
    buttonLabel: string;
    line: string;
    why: null;
    disabled: false;
    waiting: false;
  };

export const NOTICE_TEST_LABEL = "Send a test notice";
export const NOTICE_TEST_SENDING_LINE = "Sending the test notice.";
export const NOTICE_TEST_SENDING_WHY = "Wait for the test notice to finish.";
export const NOTICE_TEST_OFFLINE_WHY = "You're offline";
export const NOTICE_TEST_OFFLINE_LINE = "The test notice can't be sent until you're back online.";
export const NOTICE_TEST_OFF_WHY = "Phone notices are off";
export const NOTICE_TEST_OFF_LINE = "Phone notices are off. Where they are sent is a line in the settings file. The guide has it.";
export const NOTICE_TEST_IDLE_LINE = "No test notice has been sent yet.";
export const NOTICE_TEST_NONE_LINE = "No test notice was sent.";
export const NOTICE_TEST_SENT_ONE = "The test notice was sent.";
export const NOTICE_TEST_FAILED_LINE = "The test notice could not be sent.";
export const NOTICE_TEST_REFUSED = "The test notice could not be sent.";
export const NOTICE_TEST_UNREADABLE = "The answer from AGNTI could not be read. Try again.";
export const NOTICE_TEST_SIGNED_OUT = "You're signed out. Sign in again to continue.";

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Reads only a well-formed notice-test reply; creates a clean copy and never throws. */
export function parseNoticeTestReply(value: unknown): NoticeTestReply | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    if (!Object.hasOwn(raw, "sent") || !Object.hasOwn(raw, "failed")) return null;
    if (!isCount(raw.sent) || !isCount(raw.failed)) return null;
    let reason: string | undefined;
    if (Object.hasOwn(raw, "reason")) {
      if (typeof raw.reason !== "string") return null;
      const words = raw.reason.trim();
      if (words !== "") reason = words;
    }
    return reason === undefined
      ? { sent: raw.sent, failed: raw.failed }
      : { sent: raw.sent, failed: raw.failed, reason };
  } catch {
    return null;
  }
}

/** One plain sentence naming what happened to the test notice. */
export function noticeTestLine(reply: NoticeTestReply | null | undefined): string {
  const clean = parseNoticeTestReply(reply);
  if (clean === null) return NOTICE_TEST_IDLE_LINE;
  if (clean.reason !== undefined) return clean.reason;
  if (clean.sent === 0 && clean.failed === 0) return NOTICE_TEST_NONE_LINE;
  if (clean.failed > 0 && clean.sent === 0) return NOTICE_TEST_FAILED_LINE;
  if (clean.sent > 0 && clean.failed > 0) {
    const sent = clean.sent === 1 ? "1 test notice" : `${clean.sent} test notices`;
    return `Sent ${sent}; ${clean.failed} failed.`;
  }
  if (clean.sent === 1) return NOTICE_TEST_SENT_ONE;
  return `Sent ${clean.sent} test notices.`;
}

/** The button's state and its one line for any input. Offline wins over all else; not known behaves as set up. */
export function noticeTestSurface(input: NoticeTestInput): NoticeTestState {
  const raw: Partial<NoticeTestInput> =
    input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const online = raw.online === true;
  const sending = raw.sending === true;
  const reply = parseNoticeTestReply(raw.reply);
  const error = typeof raw.error === "string" && raw.error.trim() !== ""
    ? raw.error.trim()
    : null;

  if (!online) {
    return {
      kind: "offline",
      buttonLabel: NOTICE_TEST_LABEL,
      line: NOTICE_TEST_OFFLINE_LINE,
      why: NOTICE_TEST_OFFLINE_WHY,
      disabled: true,
      waiting: false,
    };
  }
  if (sending) {
    return {
      kind: "sending",
      buttonLabel: NOTICE_TEST_LABEL,
      line: NOTICE_TEST_SENDING_LINE,
      why: NOTICE_TEST_SENDING_WHY,
      disabled: true,
      waiting: true,
    };
  }
  if (raw.setUp === false) {
    return {
      kind: "off",
      buttonLabel: NOTICE_TEST_LABEL,
      line: NOTICE_TEST_OFF_LINE,
      why: NOTICE_TEST_OFF_WHY,
      disabled: true,
      waiting: false,
    };
  }
  if (error !== null) {
    return {
      kind: "error",
      buttonLabel: NOTICE_TEST_LABEL,
      line: error,
      why: null,
      disabled: false,
      waiting: false,
    };
  }
  if (reply !== null) {
    return {
      kind: "result",
      buttonLabel: NOTICE_TEST_LABEL,
      line: noticeTestLine(reply),
      why: null,
      disabled: false,
      waiting: false,
      reply,
    };
  }
  return {
    kind: "idle",
    buttonLabel: NOTICE_TEST_LABEL,
    line: NOTICE_TEST_IDLE_LINE,
    why: null,
    disabled: false,
    waiting: false,
  };
}
