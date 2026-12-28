// The test notice button in every state, with made-up replies and no server.
interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  /** Press the quiet button once after it appears, so its made-up reply is read. */
  send?: boolean;
  replies: Record<string, Reply>;
}

const NOTICE_TEST_KEY = "POST /api/notify/test";

const NO_DEVICE_REASON =
  "No device is signed up for notices. Open AGNTI on your phone and add it to your home screen to sign up.";

const LONG_REASON =
  "The notice service refused this test notice because the address given for phone notices is not a secure web address, so no notice was sent. Check the notice address in the configuration file and restart the server, then send the test notice again.";

export const states: GalleryState[] = [
  {
    surface: "Test notice",
    state: "Ready to send",
    note: "The quiet Send a test notice button before it is pressed, with no test notice sent yet.",
    replies: {},
  },
  {
    surface: "Test notice",
    state: "Sending",
    note: "The button waits while the test notice is on its way to the notice service.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: { wait: true },
    },
  },
  {
    surface: "Test notice",
    state: "Sent to two devices",
    lead: true,
    note: "The test notice reached two devices and the line says so.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: { status: 200, body: { sent: 2, failed: 0 } },
    },
  },
  {
    surface: "Test notice",
    state: "Sent, but no device is signed up",
    note: "No device is signed up for notices, so the line says what to do about it.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: {
        status: 200,
        body: { sent: 0, failed: 0, reason: NO_DEVICE_REASON },
      },
    },
  },
  {
    surface: "Test notice",
    state: "Refused by the notice service",
    note: "The notice service refused a second test notice within 30 seconds, with its plain reason under the button.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: {
        status: 429,
        body: { error: "Send one test notice every 30 seconds at most." },
      },
    },
  },
  {
    surface: "Test notice",
    state: "The server could not be reached",
    note: "The Record machine could not be reached, with a plain reason under the button.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: {
        status: 503,
        body: { error: "The server could not be reached." },
      },
    },
  },
  {
    surface: "Test notice",
    state: "Offline",
    note: "The test notice button is disabled with You're offline while there is no connection.",
    replies: {
      [NOTICE_TEST_KEY]: { fail: true },
    },
  },
  {
    surface: "Test notice",
    state: "A very long reason",
    note: "A long plain reason under the button that wraps to several lines on a phone.",
    send: true,
    replies: {
      [NOTICE_TEST_KEY]: {
        status: 200,
        body: { sent: 0, failed: 0, reason: LONG_REASON },
      },
    },
  },
];
